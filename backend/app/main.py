"""yiome HTTP API and static frontend."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import db, extract, obsidian

STATIC_DIR = Path(os.environ.get("YIOME_STATIC_DIR", Path(__file__).resolve().parents[2] / "frontend" / "dist"))
MAX_PDF_BYTES = 200 * 1024 * 1024

Kind = Literal["article", "note", "pdf", "video"]
Status = Literal["inbox", "later", "archive"]
Color = Literal["yellow", "green", "blue", "pink", "purple"]


def _migrate_content() -> None:
    """One-off cleanup of documents saved before text extraction improved.

    Only plain text, titles and PDF summaries change; content_html stays as is,
    so highlight positions remain valid.
    """
    with db.tx() as conn:
        if db.get_settings(conn).get("migration_content_v2") == "1":
            return
        for row in conn.execute("SELECT id, kind, title, url, site_name, content_html, file_name FROM documents").fetchall():
            if row["kind"] == "article" and row["content_html"]:
                text = extract.html_to_text(row["content_html"])
                title = extract.clean_title(row["title"], row["site_name"], row["url"])
                conn.execute(
                    "UPDATE documents SET content_text = ?, word_count = ?, title = ? WHERE id = ?",
                    (text, extract.word_count(text), title, row["id"]),
                )
            elif row["kind"] == "pdf" and row["file_name"] and (db.FILES_DIR / row["file_name"]).is_file():
                try:
                    ex = extract.extract_pdf((db.FILES_DIR / row["file_name"]).read_bytes(), row["title"] + ".pdf")
                except extract.ExtractError:
                    continue
                conn.execute("UPDATE documents SET description = ? WHERE id = ?", (ex.description, row["id"]))
        db.set_setting(conn, "migration_content_v2", "1")


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    _migrate_content()
    yield


app = FastAPI(title="yiome", lifespan=lifespan)


# ---------- models ----------

class UrlIn(BaseModel):
    url: str = Field(min_length=3)
    tags: list[str] = []


class NoteIn(BaseModel):
    title: str = ""
    content: str = ""
    tags: list[str] = []


class DocumentPatch(BaseModel):
    title: str | None = None
    author: str | None = None
    status: Status | None = None
    favorite: bool | None = None
    progress: float | None = Field(default=None, ge=0, le=1)
    content: str | None = None  # notes only
    tags: list[str] | None = None


class HighlightIn(BaseModel):
    text: str = Field(min_length=1)
    note: str = ""
    color: Color = "yellow"
    position: dict = {}
    tags: list[str] = []


class HighlightPatch(BaseModel):
    note: str | None = None
    color: Color | None = None
    tags: list[str] | None = None


class SettingsIn(BaseModel):
    obsidian_folder: str | None = None
    obsidian_auto_sync: bool | None = None


class TagPatch(BaseModel):
    name: str = Field(min_length=1)


# ---------- helpers ----------

LIST_COLUMNS = (
    "d.id, d.kind, d.title, d.url, d.author, d.site_name, d.description, d.image_url, d.status, "
    "d.favorite, d.progress, d.word_count, d.page_count, d.created_at, d.updated_at, "
    "substr(d.content_text, 1, 280) AS excerpt, "
    "(SELECT COUNT(*) FROM highlights h WHERE h.document_id = d.id) AS highlight_count"
)


def _plain_markdown(md: str) -> str:
    """Rough Markdown → text for list excerpts."""
    text = re.sub(r"```.*?```", " ", md, flags=re.S)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+", "", text, flags=re.M)
    text = re.sub(r"[*_~`]+", "", text)
    return re.sub(r"\s+", " ", text).strip()


def _doc_summary(row: sqlite3.Row, tags: list[str]) -> dict:
    out = dict(row)
    out["favorite"] = bool(out["favorite"])
    if out["kind"] == "note":
        out["excerpt"] = _plain_markdown(out["excerpt"] or "")
    out["tags"] = tags
    return out


def _highlight_out(row: sqlite3.Row, tags: list[str]) -> dict:
    out = dict(row)
    out["position"] = json.loads(out["position"] or "{}")
    out["tags"] = tags
    return out


def _get_doc(conn: sqlite3.Connection, doc_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Document not found.")
    return row


def _full_doc(conn: sqlite3.Connection, doc_id: int) -> dict:
    row = _get_doc(conn, doc_id)
    out = dict(row)
    out["favorite"] = bool(out["favorite"])
    out["transcript"] = json.loads(out["transcript"]) if out["transcript"] else None
    out["tags"] = db.document_tags(conn, [doc_id])[doc_id]
    hls = conn.execute("SELECT * FROM highlights WHERE document_id = ? ORDER BY id", (doc_id,)).fetchall()
    tag_map = db.highlight_tags(conn, [h["id"] for h in hls])
    out["highlights"] = [_highlight_out(h, tag_map[h["id"]]) for h in hls]
    out["has_file"] = bool(row["file_name"])
    out.pop("file_name", None)
    return out


def _insert(conn: sqlite3.Connection, ex: extract.Extracted, tags: list[str], file_name: str | None = None) -> int:
    cur = conn.execute(
        """INSERT INTO documents (kind, title, url, author, site_name, description, image_url, content_html,
             content_text, file_name, page_count, video_id, transcript, transcript_error, word_count)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            ex.kind, ex.title, ex.url, ex.author, ex.site_name, ex.description, ex.image_url, ex.content_html,
            ex.content_text, file_name, ex.page_count, ex.video_id,
            json.dumps(ex.transcript, ensure_ascii=False) if ex.transcript is not None else None,
            ex.transcript_error, extract.word_count(ex.content_text),
        ),
    )
    doc_id = cur.lastrowid
    db.set_document_tags(conn, doc_id, tags)
    return doc_id


def _save_pdf(data: bytes) -> str:
    name = f"{uuid.uuid4().hex}.pdf"
    (db.FILES_DIR / name).write_bytes(data)
    return name


def _sync(conn: sqlite3.Connection, doc_id: int) -> None:
    try:
        obsidian.sync_document(conn, doc_id)
    except (obsidian.ObsidianError, OSError) as exc:
        # Saving a highlight should never fail because the vault is unavailable.
        print(f"[yiome] Obsidian sync failed for document {doc_id}: {exc}")


# ---------- documents ----------

@app.get("/api/documents")
def list_documents(
    q: str = "",
    kind: Kind | None = None,
    status: Status | None = None,
    tag: str | None = None,
    favorite: bool = False,
    sort: Literal["newest", "oldest", "title", "updated"] = "newest",
    limit: int = 200,
    offset: int = 0,
):
    where, params = ["1=1"], []
    if kind:
        where.append("d.kind = ?")
        params.append(kind)
    if status:
        where.append("d.status = ?")
        params.append(status)
    if favorite:
        where.append("d.favorite = 1")
    if tag:
        where.append(
            "d.id IN (SELECT dt.document_id FROM document_tags dt JOIN tags t ON t.id = dt.tag_id WHERE t.name = ?)"
        )
        params.append(tag)
    match = db.fts_query(q) if q.strip() else None
    if q.strip() and not match:
        return {"items": [], "total": 0}
    if match:
        where.append(
            "(d.id IN (SELECT rowid FROM documents_fts WHERE documents_fts MATCH ?) OR d.id IN "
            "(SELECT h.document_id FROM highlights h JOIN highlights_fts f ON f.rowid = h.id "
            "WHERE highlights_fts MATCH ?))"
        )
        params += [match, match]
    order = {
        "newest": "d.created_at DESC, d.id DESC",
        "oldest": "d.created_at ASC, d.id ASC",
        "title": "d.title COLLATE NOCASE ASC",
        "updated": "d.updated_at DESC, d.id DESC",
    }[sort]
    where_sql = " AND ".join(where)
    with db.tx() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM documents d WHERE {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT {LIST_COLUMNS} FROM documents d WHERE {where_sql} ORDER BY {order} LIMIT ? OFFSET ?",
            params + [min(limit, 500), offset],
        ).fetchall()
        ids = [r["id"] for r in rows]
        tags = db.document_tags(conn, ids)
        items = [_doc_summary(r, tags[r["id"]]) for r in rows]
        if match and ids:
            marks = ",".join("?" * len(ids))
            snips = conn.execute(
                f"SELECT rowid, snippet(documents_fts, 2, char(1), char(2), '…', 24) AS s FROM documents_fts "
                f"WHERE documents_fts MATCH ? AND rowid IN ({marks})",
                [match] + ids,
            ).fetchall()
            snip_map = {r["rowid"]: r["s"] for r in snips}
            for item in items:
                item["snippet"] = snip_map.get(item["id"])
    return {"items": items, "total": total}


@app.post("/api/documents/url", status_code=201)
def save_url(body: UrlIn):
    try:
        ex = extract.fetch_url(body.url.strip())
    except extract.ExtractError as exc:
        raise HTTPException(422, str(exc)) from exc
    with db.tx() as conn:
        if ex.url:
            existing = conn.execute("SELECT id FROM documents WHERE url = ?", (ex.url,)).fetchone()
            if existing:
                return {"id": existing["id"], "existing": True}
        file_name = _save_pdf(ex.pdf_bytes) if ex.pdf_bytes else None
        doc_id = _insert(conn, ex, body.tags, file_name)
    return {"id": doc_id, "existing": False}


@app.post("/api/documents/pdf", status_code=201)
async def upload_pdf(file: UploadFile = File(...), tags: str = Form("")):
    data = await file.read()
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(413, "PDF is too large (200 MB max).")
    if not data.startswith(b"%PDF-"):
        raise HTTPException(422, "This file is not a PDF.")
    try:
        ex = extract.extract_pdf(data, file.filename or "document.pdf")
    except extract.ExtractError as exc:
        raise HTTPException(422, str(exc)) from exc
    with db.tx() as conn:
        doc_id = _insert(conn, ex, [t for t in tags.split(",") if t.strip()], _save_pdf(data))
    return {"id": doc_id, "existing": False}


@app.post("/api/documents/note", status_code=201)
def create_note(body: NoteIn):
    ex = extract.Extracted(kind="note", title=body.title.strip() or "Untitled note", content_text=body.content)
    with db.tx() as conn:
        doc_id = _insert(conn, ex, body.tags)
    return {"id": doc_id, "existing": False}


@app.get("/api/documents/{doc_id}")
def get_document(doc_id: int):
    with db.tx() as conn:
        return _full_doc(conn, doc_id)


@app.patch("/api/documents/{doc_id}")
def update_document(doc_id: int, body: DocumentPatch):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
        sets, params = [], []
        for field in ("title", "author", "status", "progress"):
            value = getattr(body, field)
            if value is not None:
                sets.append(f"{field} = ?")
                params.append(value.strip() if isinstance(value, str) else value)
        if body.favorite is not None:
            sets.append("favorite = ?")
            params.append(int(body.favorite))
        if body.content is not None:
            if doc["kind"] != "note":
                raise HTTPException(400, "Only notes can have their content edited.")
            sets += ["content_text = ?", "word_count = ?"]
            params += [body.content, extract.word_count(body.content)]
        if sets:
            # Scrolling updates progress constantly; don't let that reorder "recently updated".
            if set(body.model_fields_set) - {"progress"}:
                sets.append("updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')")
            conn.execute(f"UPDATE documents SET {', '.join(sets)} WHERE id = ?", params + [doc_id])
        if body.tags is not None:
            db.set_document_tags(conn, doc_id, body.tags)
            db.prune_tags(conn)
        if body.title is not None or body.author is not None or body.tags is not None:
            _sync(conn, doc_id)
        return _full_doc(conn, doc_id)


@app.delete("/api/documents/{doc_id}", status_code=204)
def delete_document(doc_id: int):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
        conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
        db.prune_tags(conn)
    if doc["file_name"]:
        (db.FILES_DIR / doc["file_name"]).unlink(missing_ok=True)
    # The Obsidian file is intentionally kept: it lives in the user's vault.


@app.get("/api/documents/{doc_id}/file")
def document_file(doc_id: int):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
    if not doc["file_name"]:
        raise HTTPException(404, "This document has no file.")
    path = db.FILES_DIR / doc["file_name"]
    if not path.is_file():
        raise HTTPException(404, "File not found on disk.")
    return FileResponse(path, media_type="application/pdf")


@app.post("/api/documents/{doc_id}/transcript")
def refetch_transcript(doc_id: int):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
    if doc["kind"] != "video" or not doc["video_id"]:
        raise HTTPException(400, "This document is not a YouTube video.")
    try:
        transcript, error = extract.fetch_transcript(doc["video_id"]), None
    except Exception as exc:
        transcript, error = [], f"{type(exc).__name__}: {str(exc).strip()[:300]}"
    text = " ".join(s["text"] for s in transcript)
    with db.tx() as conn:
        if transcript:
            conn.execute(
                "UPDATE documents SET transcript = ?, transcript_error = NULL, content_text = ?, word_count = ? "
                "WHERE id = ?",
                (json.dumps(transcript, ensure_ascii=False), text, extract.word_count(text), doc_id),
            )
        else:
            conn.execute("UPDATE documents SET transcript_error = ? WHERE id = ?", (error, doc_id))
        return _full_doc(conn, doc_id)


# ---------- highlights ----------

@app.get("/api/highlights")
def list_highlights(
    q: str = "",
    tag: str | None = None,
    kind: Kind | None = None,
    color: Color | None = None,
    document_id: int | None = None,
    limit: int = 300,
    offset: int = 0,
):
    where, params = ["1=1"], []
    match = db.fts_query(q) if q.strip() else None
    if q.strip() and not match:
        return {"items": [], "total": 0}
    if match:
        where.append("h.id IN (SELECT rowid FROM highlights_fts WHERE highlights_fts MATCH ?)")
        params.append(match)
    if tag:
        where.append(
            "(h.id IN (SELECT ht.highlight_id FROM highlight_tags ht JOIN tags t ON t.id = ht.tag_id WHERE t.name = ?)"
            " OR h.document_id IN (SELECT dt.document_id FROM document_tags dt JOIN tags t ON t.id = dt.tag_id"
            " WHERE t.name = ?))"
        )
        params += [tag, tag]
    if kind:
        where.append("d.kind = ?")
        params.append(kind)
    if color:
        where.append("h.color = ?")
        params.append(color)
    if document_id is not None:
        where.append("h.document_id = ?")
        params.append(document_id)
    where_sql = " AND ".join(where)
    with db.tx() as conn:
        total = conn.execute(
            f"SELECT COUNT(*) FROM highlights h JOIN documents d ON d.id = h.document_id WHERE {where_sql}", params
        ).fetchone()[0]
        rows = conn.execute(
            f"""SELECT h.*, d.title AS doc_title, d.kind AS doc_kind, d.url AS doc_url, d.author AS doc_author,
                       d.video_id AS doc_video_id
                FROM highlights h JOIN documents d ON d.id = h.document_id
                WHERE {where_sql} ORDER BY h.created_at DESC, h.id DESC LIMIT ? OFFSET ?""",
            params + [min(limit, 1000), offset],
        ).fetchall()
        tags = db.highlight_tags(conn, [r["id"] for r in rows])
        return {"items": [_highlight_out(r, tags[r["id"]]) for r in rows], "total": total}


@app.post("/api/documents/{doc_id}/highlights", status_code=201)
def create_highlight(doc_id: int, body: HighlightIn):
    with db.tx() as conn:
        _get_doc(conn, doc_id)
        cur = conn.execute(
            "INSERT INTO highlights (document_id, text, note, color, position) VALUES (?, ?, ?, ?, ?)",
            (doc_id, body.text.strip(), body.note.strip(), body.color, json.dumps(body.position)),
        )
        hl_id = cur.lastrowid
        db.set_highlight_tags(conn, hl_id, body.tags)
        conn.execute(
            "UPDATE documents SET updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?", (doc_id,)
        )
        _sync(conn, doc_id)
        row = conn.execute("SELECT * FROM highlights WHERE id = ?", (hl_id,)).fetchone()
        return _highlight_out(row, db.highlight_tags(conn, [hl_id])[hl_id])


@app.patch("/api/highlights/{hl_id}")
def update_highlight(hl_id: int, body: HighlightPatch):
    with db.tx() as conn:
        row = conn.execute("SELECT * FROM highlights WHERE id = ?", (hl_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Highlight not found.")
        sets, params = [], []
        if body.note is not None:
            sets.append("note = ?")
            params.append(body.note.strip())
        if body.color is not None:
            sets.append("color = ?")
            params.append(body.color)
        if sets:
            sets.append("updated_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')")
            conn.execute(f"UPDATE highlights SET {', '.join(sets)} WHERE id = ?", params + [hl_id])
        if body.tags is not None:
            db.set_highlight_tags(conn, hl_id, body.tags)
            db.prune_tags(conn)
        _sync(conn, row["document_id"])
        row = conn.execute("SELECT * FROM highlights WHERE id = ?", (hl_id,)).fetchone()
        return _highlight_out(row, db.highlight_tags(conn, [hl_id])[hl_id])


@app.delete("/api/highlights/{hl_id}", status_code=204)
def delete_highlight(hl_id: int):
    with db.tx() as conn:
        row = conn.execute("SELECT document_id FROM highlights WHERE id = ?", (hl_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Highlight not found.")
        conn.execute("DELETE FROM highlights WHERE id = ?", (hl_id,))
        db.prune_tags(conn)
        _sync(conn, row["document_id"])


# ---------- tags ----------

@app.get("/api/tags")
def list_tags():
    with db.tx() as conn:
        rows = conn.execute(
            """SELECT t.id, t.name,
                      (SELECT COUNT(*) FROM document_tags dt WHERE dt.tag_id = t.id) AS document_count,
                      (SELECT COUNT(*) FROM highlight_tags ht WHERE ht.tag_id = t.id) AS highlight_count
               FROM tags t ORDER BY t.name COLLATE NOCASE"""
        ).fetchall()
        return [dict(r) for r in rows]


@app.patch("/api/tags/{tag_id}")
def rename_tag(tag_id: int, body: TagPatch):
    names = db.normalize_tags([body.name])
    if not names:
        raise HTTPException(422, "Invalid tag name.")
    with db.tx() as conn:
        if conn.execute("SELECT 1 FROM tags WHERE id = ?", (tag_id,)).fetchone() is None:
            raise HTTPException(404, "Tag not found.")
        other = conn.execute("SELECT id FROM tags WHERE name = ? AND id != ?", (names[0], tag_id)).fetchone()
        if other:  # merge into the existing tag
            conn.execute("INSERT OR IGNORE INTO document_tags SELECT document_id, ? FROM document_tags WHERE tag_id = ?",
                         (other["id"], tag_id))
            conn.execute("INSERT OR IGNORE INTO highlight_tags SELECT highlight_id, ? FROM highlight_tags WHERE tag_id = ?",
                         (other["id"], tag_id))
            conn.execute("DELETE FROM tags WHERE id = ?", (tag_id,))
            tag_id = other["id"]
        else:
            conn.execute("UPDATE tags SET name = ? WHERE id = ?", (names[0], tag_id))
        _sync_tag_docs(conn, tag_id)
        return dict(conn.execute("SELECT id, name FROM tags WHERE id = ?", (tag_id,)).fetchone())


@app.delete("/api/tags/{tag_id}", status_code=204)
def delete_tag(tag_id: int):
    with db.tx() as conn:
        doc_ids = _tag_doc_ids(conn, tag_id)
        conn.execute("DELETE FROM tags WHERE id = ?", (tag_id,))
        for doc_id in doc_ids:
            _sync(conn, doc_id)


def _tag_doc_ids(conn: sqlite3.Connection, tag_id: int) -> list[int]:
    rows = conn.execute(
        "SELECT document_id FROM document_tags WHERE tag_id = ? UNION "
        "SELECT h.document_id FROM highlight_tags ht JOIN highlights h ON h.id = ht.highlight_id WHERE ht.tag_id = ?",
        (tag_id, tag_id),
    ).fetchall()
    return [r[0] for r in rows]


def _sync_tag_docs(conn: sqlite3.Connection, tag_id: int) -> None:
    for doc_id in _tag_doc_ids(conn, tag_id):
        _sync(conn, doc_id)


# ---------- settings & Obsidian ----------

def _settings_out(conn: sqlite3.Connection) -> dict:
    s = db.get_settings(conn)
    return {
        "obsidian_folder": s["obsidian_folder"],
        "obsidian_auto_sync": s["obsidian_auto_sync"] == "1",
        "vault_available": obsidian.vault_available(),
        "vault_path": os.environ.get("OBSIDIAN_VAULT_HOST_PATH") or str(obsidian.VAULT_DIR),
    }


@app.get("/api/settings")
def get_settings():
    with db.tx() as conn:
        return _settings_out(conn)


@app.put("/api/settings")
def put_settings(body: SettingsIn):
    with db.tx() as conn:
        if body.obsidian_folder is not None:
            try:
                db.set_setting(conn, "obsidian_folder", obsidian.clean_folder(body.obsidian_folder))
            except obsidian.ObsidianError as exc:
                raise HTTPException(422, str(exc)) from exc
        if body.obsidian_auto_sync is not None:
            db.set_setting(conn, "obsidian_auto_sync", "1" if body.obsidian_auto_sync else "0")
        return _settings_out(conn)


@app.post("/api/obsidian/sync")
def obsidian_sync_all():
    with db.tx() as conn:
        try:
            written = obsidian.sync_all(conn)
        except (obsidian.ObsidianError, OSError) as exc:
            raise HTTPException(400, str(exc)) from exc
    return {"written": len(written), "files": written}


@app.get("/api/obsidian/preview/{doc_id}")
def obsidian_preview(doc_id: int):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
        hls = conn.execute("SELECT * FROM highlights WHERE document_id = ? ORDER BY id", (doc_id,)).fetchall()
        tags = db.document_tags(conn, [doc_id])[doc_id]
        hl_tags = db.highlight_tags(conn, [h["id"] for h in hls])
        return {"markdown": obsidian.render(doc, tags, hls, hl_tags), "path": doc["obsidian_path"]}


@app.get("/api/health")
def health():
    return {"ok": True}


# ---------- frontend ----------

if STATIC_DIR.is_dir():

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        candidate = (STATIC_DIR / path).resolve()
        if path and candidate.is_file() and STATIC_DIR.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(STATIC_DIR / "index.html")
