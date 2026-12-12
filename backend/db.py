"""SQLite access: connections, schema, transactions and event deletion."""

import sqlite3
from contextlib import contextmanager
from typing import Iterator

SCHEMA_VERSION = 1

# Version 1. `events.id` is internal and never leaves the server; clients use
# `public_id`, which is not a secret. Keys are stored only as SHA-256 hashes.
# Only available days are stored: marking a day unavailable deletes its row.
_SCHEMA_V1 = """
CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    owner_key_hash TEXT NOT NULL,
    share_key_hash TEXT NOT NULL,
    share_epoch INTEGER NOT NULL DEFAULT 0,
    share_expiry_days INTEGER,
    share_expires_at TEXT,
    joins_locked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_activity_at TEXT NOT NULL
);
CREATE INDEX idx_events_activity ON events(last_activity_at);

CREATE TABLE participants (
    id TEXT PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_participants_event ON participants(event_id);

CREATE TABLE availability (
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    PRIMARY KEY (participant_id, date)
) WITHOUT ROWID;
"""


class SchemaError(RuntimeError):
    pass


def connect(path: str) -> sqlite3.Connection:
    # Autocommit mode; writes use transaction() for explicit BEGIN IMMEDIATE.
    # check_same_thread=False: FastAPI may run a request's dependency and
    # handler on different worker threads, never concurrently.
    conn = sqlite3.connect(path, timeout=10, isolation_level=None, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 10000")
    return conn


@contextmanager
def transaction(conn: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")


def init_db(path: str) -> None:
    conn = connect(path)
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            raise SchemaError(
                f"database schema v{version} is newer than this app (v{SCHEMA_VERSION})"
            )
        if version == 0:
            tables = conn.execute(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table'"
            ).fetchone()[0]
            if tables:
                raise SchemaError(
                    "found a database from before in-app auth (unversioned schema); "
                    "this version needs a fresh database file, see README"
                )
            with transaction(conn):
                for stmt in _SCHEMA_V1.split(";"):
                    if stmt.strip():
                        conn.execute(stmt)
                conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        # Future migrations: `if version < 2: ...` here, each in a transaction.
    finally:
        conn.close()


def delete_event(conn: sqlite3.Connection, event_id: int) -> None:
    """Delete one event and everything under it. Call inside a transaction."""
    conn.execute(
        "DELETE FROM availability WHERE participant_id IN "
        "(SELECT id FROM participants WHERE event_id = ?)",
        (event_id,),
    )
    conn.execute("DELETE FROM participants WHERE event_id = ?", (event_id,))
    conn.execute("DELETE FROM events WHERE id = ?", (event_id,))
