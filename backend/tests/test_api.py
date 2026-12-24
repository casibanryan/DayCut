import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


@pytest.fixture
def path(tmp_path):
    return str(tmp_path / "t.db")


@pytest.fixture
def client(path):
    return TestClient(create_app(path))


def auth(client):
    return {"Authorization": "Bearer " + client.post("/api/devices").json()["token"]}


def body(name="Beach day", at=100):
    return {"name": name, "doc": {"v": 1, "clips": []}, "duration": 3.5, "created_at": 1, "updated_at": at}


def test_project_round_trip(client):
    h = auth(client)
    assert client.put("/api/projects/p1", json=body(), headers=h).json() == {"saved": True}
    assert client.get("/api/projects/p1", headers=h).json()["doc"] == {"v": 1, "clips": []}
    assert [p["name"] for p in client.get("/api/projects", headers=h).json()] == ["Beach day"]
    assert client.delete("/api/projects/p1", headers=h).status_code == 204
    assert client.get("/api/projects/p1", headers=h).status_code == 404


def test_older_edit_does_not_overwrite_newer(client):
    h = auth(client)
    client.put("/api/projects/p1", json=body("new", 200), headers=h)
    assert client.put("/api/projects/p1", json=body("old", 100), headers=h).json() == {"saved": False}
    assert client.get("/api/projects/p1", headers=h).json()["name"] == "new"


def test_devices_cannot_see_each_other(client):
    a, b = auth(client), auth(client)
    client.put("/api/projects/p1", json=body(), headers=a)
    assert client.get("/api/projects", headers=b).json() == []
    assert client.get("/api/projects/p1", headers=b).status_code == 404
    client.delete("/api/projects/p1", headers=b)
    assert client.get("/api/projects/p1", headers=a).status_code == 200


def test_requires_a_known_device(client):
    assert client.get("/api/projects").status_code == 401
    assert client.get("/api/projects", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_rejects_media_sized_bodies(client):
    h = auth(client)
    big = body() | {"doc": {"blob": "x" * 1_100_000}}
    assert client.put("/api/projects/p1", json=big, headers=h).status_code == 413


def test_settings(client):
    h = auth(client)
    assert client.get("/api/settings", headers=h).json() == {"data": {}}
    client.put("/api/settings", json={"data": {"fps": 60}}, headers=h)
    assert client.get("/api/settings", headers=h).json() == {"data": {"fps": 60}}


def test_catalog_edits_survive_restart(client, path):
    with sqlite3.connect(path) as con:
        con.execute("UPDATE catalog SET enabled = 0 WHERE id = 'mono'")
    again = TestClient(create_app(path)).get("/api/catalog").json()
    assert "mono" not in [f["id"] for f in again["filters"]]
    assert [e["id"] for e in again["exports"]] == ["720", "1080", "2160"]


def test_token_is_not_stored(client, path):
    token = client.post("/api/devices").json()["token"]
    with sqlite3.connect(path) as con:
        assert token not in str(con.execute("SELECT * FROM devices").fetchall())
