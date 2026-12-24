"""DayCut config API: projects, settings and presets in SQLite. Media stays on the phone."""

import hashlib
import json
import os
import secrets
import time
import uuid
from typing import Annotated, Any

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, JsonValue

from .db import Database

MAX_BODY = 1_000_000  # bytes; an edit plan is a few KB, so anything bigger is not config
MAX_PROJECTS = 1000


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    doc: dict[str, JsonValue]
    duration: float = Field(ge=0, default=0)
    created_at: int = Field(ge=0)
    updated_at: int = Field(ge=0)


class SettingsIn(BaseModel):
    data: dict[str, JsonValue]


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_app(db_path: str | None = None) -> FastAPI:
    db = Database(db_path or os.getenv("DAYCUT_DB", "data/daycut.db"))
    app = FastAPI(title="DayCut config API", version="1.0.0")

    @app.middleware("http")
    async def limit_body(request: Request, call_next):  # type: ignore[no-untyped-def]
        if request.method in ("POST", "PUT", "PATCH"):
            size = request.headers.get("content-length")
            if size is None or not size.isdigit():
                return JSONResponse({"detail": "Content-Length is required"}, 411)
            if int(size) > MAX_BODY:
                return JSONResponse({"detail": "Too large. Send edit settings only, not media."}, 413)
        return await call_next(request)

    # Added last so it wraps every response, including the errors above.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=os.getenv("DAYCUT_ORIGINS", "*").split(","),
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def device(authorization: Annotated[str, Header()] = "") -> str:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() == "bearer" and token:
            with db.connect() as con:
                row = con.execute("SELECT id FROM devices WHERE token_hash = ?", (_hash(token),)).fetchone()
            if row:
                return str(row["id"])
        raise HTTPException(401, "Unknown device")

    Device = Annotated[str, Depends(device)]

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.post("/api/devices", status_code=201)
    def register() -> dict[str, str]:
        """Called once per install. The token is shown once; only its hash is stored."""
        device_id, token = uuid.uuid4().hex, secrets.token_urlsafe(32)
        with db.connect() as con:
            con.execute("INSERT INTO devices VALUES (?,?,?)", (device_id, _hash(token), int(time.time() * 1000)))
        return {"device_id": device_id, "token": token}

    @app.get("/api/catalog")
    def catalog() -> dict[str, list[dict[str, Any]]]:
        out: dict[str, list[dict[str, Any]]] = {}
        with db.connect() as con:
            for r in con.execute("SELECT * FROM catalog WHERE enabled = 1 ORDER BY kind, position"):
                out.setdefault(r["kind"], []).append({"id": r["id"], "label": r["label"], **json.loads(r["data"])})
        return out

    @app.get("/api/projects")
    def list_projects(device_id: Device) -> list[dict[str, Any]]:
        with db.connect() as con:
            rows = con.execute(
                "SELECT id, name, duration, created_at, updated_at FROM projects "
                "WHERE device_id = ? ORDER BY updated_at DESC",
                (device_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    @app.get("/api/projects/{project_id}")
    def get_project(project_id: str, device_id: Device) -> dict[str, Any]:
        with db.connect() as con:
            row = con.execute(
                "SELECT id, name, doc, duration, created_at, updated_at FROM projects WHERE device_id = ? AND id = ?",
                (device_id, project_id),
            ).fetchone()
        if not row:
            raise HTTPException(404, "Project not found")
        return {**dict(row), "doc": json.loads(row["doc"])}

    @app.put("/api/projects/{project_id}")
    def put_project(project_id: str, body: ProjectIn, device_id: Device) -> dict[str, bool]:
        """Create or update. An older edit never overwrites a newer one."""
        if not 1 <= len(project_id) <= 64:
            raise HTTPException(422, "Bad project id")
        with db.connect() as con:
            exists = con.execute(
                "SELECT 1 FROM projects WHERE device_id = ? AND id = ?", (device_id, project_id)
            ).fetchone()
            count = con.execute("SELECT COUNT(*) FROM projects WHERE device_id = ?", (device_id,)).fetchone()[0]
            if not exists and count >= MAX_PROJECTS:
                raise HTTPException(409, "Project limit reached")
            cur = con.execute(
                "INSERT INTO projects (device_id, id, name, doc, duration, created_at, updated_at) "
                "VALUES (?,?,?,?,?,?,?) ON CONFLICT (device_id, id) DO UPDATE SET "
                "name = excluded.name, doc = excluded.doc, duration = excluded.duration, "
                "updated_at = excluded.updated_at WHERE excluded.updated_at >= projects.updated_at",
                (device_id, project_id, body.name, json.dumps(body.doc), body.duration, body.created_at, body.updated_at),
            )
            return {"saved": cur.rowcount == 1}

    @app.delete("/api/projects/{project_id}", status_code=204)
    def delete_project(project_id: str, device_id: Device) -> Response:
        with db.connect() as con:
            con.execute("DELETE FROM projects WHERE device_id = ? AND id = ?", (device_id, project_id))
        return Response(status_code=204)

    @app.get("/api/settings")
    def get_settings(device_id: Device) -> dict[str, Any]:
        with db.connect() as con:
            row = con.execute("SELECT data FROM settings WHERE device_id = ?", (device_id,)).fetchone()
        return {"data": json.loads(row["data"]) if row else {}}

    @app.put("/api/settings")
    def put_settings(body: SettingsIn, device_id: Device) -> dict[str, bool]:
        with db.connect() as con:
            con.execute(
                "INSERT INTO settings VALUES (?,?) ON CONFLICT (device_id) DO UPDATE SET data = excluded.data",
                (device_id, json.dumps(body.data)),
            )
        return {"saved": True}

    return app
