import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from .analysis import digest

ROOT = Path(__file__).resolve().parents[1]
DB = Path(os.getenv("RR_DB", ROOT / "data" / "workspace.db"))


@contextmanager
def database():
    DB.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    connection = sqlite3.connect(DB, timeout=10)
    connection.execute("PRAGMA foreign_keys = ON")
    connection.row_factory = sqlite3.Row
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def migrate():
    with database() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
            password TEXT NOT NULL, demo INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
            expires INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS repositories (
            id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
            name TEXT NOT NULL, snapshot TEXT NOT NULL, git_sha TEXT, demo INTEGER NOT NULL DEFAULT 0,
            UNIQUE(user_id, name)
        );
        CREATE TABLE IF NOT EXISTS files (
            repo_id INTEGER NOT NULL REFERENCES repositories ON DELETE CASCADE,
            path TEXT NOT NULL, source TEXT NOT NULL, digest TEXT NOT NULL, metadata TEXT NOT NULL,
            PRIMARY KEY(repo_id, path)
        );
        CREATE TABLE IF NOT EXISTS credentials (
            repo_id INTEGER NOT NULL REFERENCES repositories ON DELETE CASCADE,
            module TEXT NOT NULL, maintainer TEXT NOT NULL, digest TEXT NOT NULL,
            kind TEXT NOT NULL, issued TEXT NOT NULL,
            PRIMARY KEY(repo_id, module, maintainer)
        );
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
            payload TEXT NOT NULL, previous TEXT NOT NULL, digest TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS events_user ON events(user_id, id);
        PRAGMA user_version = 1;
        """)


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def timestamp():
    return datetime.now(UTC).isoformat(timespec="seconds")


def record(db, user_id, action, **details):
    last = db.execute("SELECT digest FROM events WHERE user_id = ? ORDER BY id DESC LIMIT 1",
                      (user_id,)).fetchone()
    previous = last["digest"] if last else "0" * 64
    payload = canonical({"action": action, "time": timestamp(), **details})
    db.execute("INSERT INTO events(user_id, payload, previous, digest) VALUES(?, ?, ?, ?)",
               (user_id, payload.decode(), previous, digest(previous.encode() + payload)))


def verify(events):
    previous = "0" * 64
    for event in events:
        if event["previous"] != previous or event["digest"] != digest(previous.encode() + event["payload"].encode()):
            return False
        previous = event["digest"]
    return True
