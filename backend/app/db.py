"""SQLite storage. Holds configuration only: no video, photo or audio bytes."""

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS devices (
    id          TEXT PRIMARY KEY,
    token_hash  TEXT NOT NULL UNIQUE,
    created_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
    device_id   TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    id          TEXT NOT NULL,
    name        TEXT NOT NULL,
    doc         TEXT NOT NULL,
    duration    REAL NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (device_id, id)
);
CREATE INDEX IF NOT EXISTS projects_recent ON projects (device_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS settings (
    device_id   TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    data        TEXT NOT NULL
);
-- App-wide presets. Edit these rows to change what the app offers, no app release needed.
CREATE TABLE IF NOT EXISTS catalog (
    kind        TEXT NOT NULL,
    id          TEXT NOT NULL,
    position    INTEGER NOT NULL,
    label       TEXT NOT NULL,
    data        TEXT NOT NULL,
    enabled     INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (kind, id)
);
"""

SEED = Path(__file__).with_name("catalog.json")


class Database:
    def __init__(self, path: str) -> None:
        self.path = path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as con:
            con.execute("PRAGMA journal_mode = WAL")
            con.executescript(SCHEMA)
            self._seed(con)

    @contextmanager
    def connect(self) -> Iterator[sqlite3.Connection]:
        con = sqlite3.connect(self.path, timeout=10)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys = ON")
        try:
            with con:  # commit on success, roll back on error
                yield con
        finally:
            con.close()

    @staticmethod
    def _seed(con: sqlite3.Connection) -> None:
        """Add missing presets. Rows you have edited are left alone."""
        for kind, items in json.loads(SEED.read_text("utf-8")).items():
            for position, item in enumerate(items):
                data = {k: v for k, v in item.items() if k not in ("id", "label")}
                con.execute(
                    "INSERT OR IGNORE INTO catalog (kind, id, position, label, data) VALUES (?,?,?,?,?)",
                    (kind, item["id"], position, item["label"], json.dumps(data)),
                )
