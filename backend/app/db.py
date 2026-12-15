"""SQLite storage: schema, connections and small helpers."""

from __future__ import annotations

import os
import re
import json
import sqlite3
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

DATA_DIR = Path(os.environ.get("YIOME_DATA_DIR", "/data"))
DB_PATH = DATA_DIR / "yiome.db"
FILES_DIR = DATA_DIR / "files"

NOW = "(strftime('%Y-%m-%dT%H:%M:%SZ','now'))"

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('article','note','pdf','video')),
  title TEXT NOT NULL DEFAULT '',
  url TEXT,
  author TEXT,
  site_name TEXT,
  description TEXT,
  image_url TEXT,
  content_html TEXT,
  content_text TEXT NOT NULL DEFAULT '',
  file_name TEXT,
  page_count INTEGER,
  video_id TEXT,
  transcript TEXT,
  transcript_error TEXT,
  status TEXT NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox','later','archive')),
  favorite INTEGER NOT NULL DEFAULT 0,
  progress REAL NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  obsidian_path TEXT,
  created_at TEXT NOT NULL DEFAULT {NOW},
  updated_at TEXT NOT NULL DEFAULT {NOW}
);
CREATE INDEX IF NOT EXISTS idx_documents_kind ON documents(kind);
CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);

CREATE TABLE IF NOT EXISTS highlights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  position TEXT NOT NULL DEFAULT '{{}}',
  created_at TEXT NOT NULL DEFAULT {NOW},
  updated_at TEXT NOT NULL DEFAULT {NOW}
);
CREATE INDEX IF NOT EXISTS idx_highlights_document ON highlights(document_id);

CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS document_tags (
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, tag_id)
);
CREATE TABLE IF NOT EXISTS highlight_tags (
  highlight_id INTEGER NOT NULL REFERENCES highlights(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (highlight_id, tag_id)
);

CREATE TABLE IF NOT EXISTS feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT '',
  site_url TEXT,
  etag TEXT,
  modified TEXT,
  last_fetched_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT {NOW}
);

-- Every item ever seen per feed, so dismissed or expired items never come back.
CREATE TABLE IF NOT EXISTS feed_entries (
  feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
  guid TEXT NOT NULL,
  document_id INTEGER,
  PRIMARY KEY (feed_id, guid)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
  title, author, content_text,
  content='documents', content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
  INSERT INTO documents_fts(rowid, title, author, content_text)
  VALUES (new.id, new.title, coalesce(new.author,''), new.content_text);
END;
CREATE TRIGGER IF NOT EXISTS documents_ad AFTER DELETE ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, title, author, content_text)
  VALUES ('delete', old.id, old.title, coalesce(old.author,''), old.content_text);
END;
CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE OF title, author, content_text ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, title, author, content_text)
  VALUES ('delete', old.id, old.title, coalesce(old.author,''), old.content_text);
  INSERT INTO documents_fts(rowid, title, author, content_text)
  VALUES (new.id, new.title, coalesce(new.author,''), new.content_text);
END;

CREATE VIRTUAL TABLE IF NOT EXISTS highlights_fts USING fts5(
  text, note,
  content='highlights', content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS highlights_ai AFTER INSERT ON highlights BEGIN
  INSERT INTO highlights_fts(rowid, text, note) VALUES (new.id, new.text, new.note);
END;
CREATE TRIGGER IF NOT EXISTS highlights_ad AFTER DELETE ON highlights BEGIN
  INSERT INTO highlights_fts(highlights_fts, rowid, text, note) VALUES ('delete', old.id, old.text, old.note);
END;
CREATE TRIGGER IF NOT EXISTS highlights_au AFTER UPDATE OF text, note ON highlights BEGIN
  INSERT INTO highlights_fts(highlights_fts, rowid, text, note) VALUES ('delete', old.id, old.text, old.note);
  INSERT INTO highlights_fts(rowid, text, note) VALUES (new.id, new.text, new.note);
END;
"""

DEFAULT_SETTINGS = {
    "obsidian_folder": os.environ.get("OBSIDIAN_FOLDER", "yiome"),
    "obsidian_auto_sync": "1",
    "obsidian_enabled": "0",
}


# Columns added after the first release. SQLite can add, but not alter, columns.
LATER_COLUMNS = {
    # 0 = an RSS item waiting in the feed; 1 = saved to the library.
    "in_library": "INTEGER NOT NULL DEFAULT 1",
    "feed_id": "INTEGER REFERENCES feeds(id) ON DELETE SET NULL",
    "published_at": "TEXT",
    # Video length in seconds; NULL when not known yet.
    "duration": "INTEGER",
    # A PDF filed under Books instead of PDFs. Only the shelf changes, never the file.
    "is_book": "INTEGER NOT NULL DEFAULT 0",
}


def _add_columns(conn: sqlite3.Connection) -> None:
    have = {r["name"] for r in conn.execute("PRAGMA table_info(documents)")}
    for name, decl in LATER_COLUMNS.items():
        if name not in have:
            conn.execute(f"ALTER TABLE documents ADD COLUMN {name} {decl}")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_documents_library ON documents(in_library, feed_id)")


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    FILES_DIR.mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.executescript(SCHEMA)
        _add_columns(conn)
        for key, value in DEFAULT_SETTINGS.items():
            if key == "obsidian_enabled":
                continue  # decided by obsidian.migrate_settings on first start
            conn.execute("INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)", (key, value))
        conn.commit()
    finally:
        conn.close()


@contextmanager
def tx() -> Iterator[sqlite3.Connection]:
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# ---------- documents ----------

def insert_document(conn: sqlite3.Connection, ex, tags: list[str], file_name: str | None = None,
                    in_library: int = 1, feed_id: int | None = None, published_at: str | None = None,
                    is_book: bool = False) -> int:
    """Insert an extract.Extracted as a document and return its id."""
    cur = conn.execute(
        """INSERT INTO documents (kind, title, url, author, site_name, description, image_url, content_html,
             content_text, file_name, page_count, video_id, transcript, transcript_error, word_count,
             in_library, feed_id, published_at, duration, is_book)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            ex.kind, ex.title, ex.url, ex.author, ex.site_name, ex.description, ex.image_url, ex.content_html,
            ex.content_text, file_name, ex.page_count, ex.video_id,
            json.dumps(ex.transcript, ensure_ascii=False) if ex.transcript is not None else None,
            ex.transcript_error, len(re.findall(r"\w+", ex.content_text, flags=re.UNICODE)),
            in_library, feed_id, published_at, ex.duration, int(is_book and ex.kind == "pdf"),
        ),
    )
    doc_id = cur.lastrowid
    set_document_tags(conn, doc_id, tags)
    return doc_id


def thumb_path(file_name: str) -> Path:
    """Where the first-page picture of a stored PDF lives."""
    return FILES_DIR / "thumbs" / f"{Path(file_name).stem}.jpg"


def save_thumb(file_name: str, data: bytes) -> bool:
    """Render and store the first page of a PDF. Returns False when it can't be rendered."""
    from . import extract

    image = extract.pdf_thumbnail(data)
    if image is None:
        return False
    path = thumb_path(file_name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(image)
    return True


def save_file(data: bytes) -> str:
    name = f"{uuid.uuid4().hex}.pdf"
    (FILES_DIR / name).write_bytes(data)
    save_thumb(name, data)
    return name


def remove_files(names: list[str | None]) -> None:
    for name in names:
        if name:
            (FILES_DIR / name).unlink(missing_ok=True)
            thumb_path(name).unlink(missing_ok=True)


# ---------- settings ----------

def get_settings(conn: sqlite3.Connection) -> dict[str, str]:
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    out = dict(DEFAULT_SETTINGS)
    out.update({r["key"]: r["value"] for r in rows})
    return out


def set_setting(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


# ---------- tags ----------

def normalize_tags(names: list[str]) -> list[str]:
    seen: dict[str, str] = {}
    for raw in names:
        name = re.sub(r"\s+", "-", raw.strip().lstrip("#"))
        if name and name.lower() not in seen:
            seen[name.lower()] = name
    return list(seen.values())


def _tag_ids(conn: sqlite3.Connection, names: list[str]) -> list[int]:
    ids = []
    for name in normalize_tags(names):
        conn.execute("INSERT OR IGNORE INTO tags(name) VALUES (?)", (name,))
        ids.append(conn.execute("SELECT id FROM tags WHERE name = ?", (name,)).fetchone()["id"])
    return ids


def set_document_tags(conn: sqlite3.Connection, doc_id: int, names: list[str]) -> None:
    conn.execute("DELETE FROM document_tags WHERE document_id = ?", (doc_id,))
    for tag_id in _tag_ids(conn, names):
        conn.execute("INSERT OR IGNORE INTO document_tags VALUES (?, ?)", (doc_id, tag_id))


def set_highlight_tags(conn: sqlite3.Connection, hl_id: int, names: list[str]) -> None:
    conn.execute("DELETE FROM highlight_tags WHERE highlight_id = ?", (hl_id,))
    for tag_id in _tag_ids(conn, names):
        conn.execute("INSERT OR IGNORE INTO highlight_tags VALUES (?, ?)", (hl_id, tag_id))


def document_tags(conn: sqlite3.Connection, doc_ids: list[int]) -> dict[int, list[str]]:
    out: dict[int, list[str]] = {i: [] for i in doc_ids}
    if not doc_ids:
        return out
    marks = ",".join("?" * len(doc_ids))
    rows = conn.execute(
        f"SELECT dt.document_id, t.name FROM document_tags dt JOIN tags t ON t.id = dt.tag_id "
        f"WHERE dt.document_id IN ({marks}) ORDER BY t.name COLLATE NOCASE",
        doc_ids,
    ).fetchall()
    for r in rows:
        out[r["document_id"]].append(r["name"])
    return out


def highlight_tags(conn: sqlite3.Connection, hl_ids: list[int]) -> dict[int, list[str]]:
    out: dict[int, list[str]] = {i: [] for i in hl_ids}
    if not hl_ids:
        return out
    marks = ",".join("?" * len(hl_ids))
    rows = conn.execute(
        f"SELECT ht.highlight_id, t.name FROM highlight_tags ht JOIN tags t ON t.id = ht.tag_id "
        f"WHERE ht.highlight_id IN ({marks}) ORDER BY t.name COLLATE NOCASE",
        hl_ids,
    ).fetchall()
    for r in rows:
        out[r["highlight_id"]].append(r["name"])
    return out


def prune_tags(conn: sqlite3.Connection) -> None:
    conn.execute(
        "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM document_tags) "
        "AND id NOT IN (SELECT tag_id FROM highlight_tags)"
    )


# ---------- search ----------

def fts_query(q: str) -> str | None:
    """Turn free text into a safe FTS5 prefix query: every word must match."""
    words = re.findall(r"\w+", q, flags=re.UNICODE)
    if not words:
        return None
    return " ".join(f'"{w}"*' for w in words)
