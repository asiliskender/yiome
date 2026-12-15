"""yiome HTTP API and static frontend."""

from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import sqlite3
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from . import db, extract, feeds, obsidian

STATIC_DIR = Path(os.environ.get("YIOME_STATIC_DIR", Path(__file__).resolve().parents[2] / "frontend" / "dist"))
MAX_PDF_BYTES = 200 * 1024 * 1024
# Set by the release build (see Dockerfile); "dev" for local builds.
VERSION = os.environ.get("YIOME_VERSION") or "dev"

Kind = Literal["article", "note", "pdf", "video"]
# What the list can filter on: the kinds, plus Books, which are PDFs on their own shelf.
KindFilter = Literal["article", "note", "pdf", "video", "book"]
Status = Literal["inbox", "archive"]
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


def backfill_durations() -> int:
    """Find the length of videos saved before durations were stored. Returns how many were filled."""
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT id, video_id, transcript FROM documents WHERE kind = 'video' AND duration IS NULL"
        ).fetchall()
    filled = 0
    for row in rows:
        seconds = extract.fetch_youtube_duration(row["video_id"]) if row["video_id"] else None
        if not seconds:
            seconds = extract.transcript_duration(json.loads(row["transcript"]) if row["transcript"] else None)
        if seconds:
            with db.tx() as conn:
                conn.execute("UPDATE documents SET duration = ? WHERE id = ?", (seconds, row["id"]))
            filled += 1
    return filled


def backfill_covers() -> int:
    """Give documents saved before 0.3.0 a picture. Returns how many got one.

    Articles without an og:image get the first real picture in their body, and PDFs
    get a thumbnail of their first page. content_html is only read, never changed.
    """
    filled = 0
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT id, content_html FROM documents WHERE kind = 'article' "
            "AND (image_url IS NULL OR image_url = '') AND content_html LIKE '%<img%'"
        ).fetchall()
        for row in rows:
            image = extract.first_content_image(row["content_html"])
            if image:
                conn.execute("UPDATE documents SET image_url = ? WHERE id = ?", (image, row["id"]))
                filled += 1
        pdfs = conn.execute("SELECT file_name FROM documents WHERE kind = 'pdf' AND file_name IS NOT NULL").fetchall()
    for row in pdfs:
        path = db.FILES_DIR / row["file_name"]
        if path.is_file() and not db.thumb_path(row["file_name"]).is_file():
            filled += db.save_thumb(row["file_name"], path.read_bytes())
    return filled


async def _backfill_durations() -> None:
    try:
        await asyncio.to_thread(backfill_durations)
    except Exception as exc:
        print(f"[yiome] Could not look up video lengths: {exc}")
    try:
        await asyncio.to_thread(backfill_covers)
    except Exception as exc:
        print(f"[yiome] Could not make document covers: {exc}")


async def _feed_loop() -> None:
    await asyncio.sleep(20)  # let the server finish starting
    while True:
        try:
            added = await asyncio.to_thread(feeds.refresh_all)
            if added:
                print(f"[yiome] Feeds: {added} new item(s)")
        except Exception as exc:
            print(f"[yiome] Feed refresh failed: {exc}")
        await asyncio.sleep(feeds.REFRESH_MINUTES * 60)


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init_db()
    with db.tx() as conn:
        # "Later" was removed: everything in it goes back to the inbox.
        conn.execute("UPDATE documents SET status = 'inbox' WHERE status = 'later'")
        obsidian.migrate_settings(conn)
        # Files used to sit side by side; move them into the per-type folders once.
        if db.get_settings(conn).get("obsidian_layout") != "by-type":
            if db.get_settings(conn).get("obsidian_enabled") == "1" and obsidian.vault_available():
                try:
                    obsidian.sync_all(conn)
                except (obsidian.ObsidianError, OSError) as exc:
                    print(f"[yiome] Could not reorganize Obsidian files: {exc}")
            db.set_setting(conn, "obsidian_layout", "by-type")
        # Secret that lets the bookmarklet save from other sites (see /api/bookmarklet).
        if not db.get_settings(conn).get("bookmarklet_token"):
            db.set_setting(conn, "bookmarklet_token", secrets.token_urlsafe(18))
    _migrate_content()
    task = asyncio.create_task(_feed_loop()) if feeds.REFRESH_MINUTES > 0 else None
    backfill = asyncio.create_task(_backfill_durations())
    yield
    backfill.cancel()
    if task:
        task.cancel()


app = FastAPI(title="yiome", lifespan=lifespan)


# ---------- models ----------

class UrlIn(BaseModel):
    url: str = Field(min_length=3)
    tags: list[str] = []


class DocumentPatch(BaseModel):
    title: str | None = None
    author: str | None = None
    status: Status | None = None
    favorite: bool | None = None
    progress: float | None = Field(default=None, ge=0, le=1)
    content: str | None = None  # notes only
    tags: list[str] | None = None
    in_library: Literal[True] | None = None  # save a feed item to the library
    is_book: bool | None = None  # PDFs only: move to Books, or back to PDFs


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
    obsidian_enabled: bool | None = None


class TagPatch(BaseModel):
    name: str = Field(min_length=1)


class FeedIn(BaseModel):
    url: str = Field(min_length=3)


class FeedPatch(BaseModel):
    title: str = Field(min_length=1)


# ---------- helpers ----------

LIST_COLUMNS = (
    "d.id, d.kind, d.title, d.url, d.author, d.site_name, d.description, d.image_url, d.status, "
    "d.favorite, d.progress, d.word_count, d.page_count, d.duration, d.is_book, d.file_name, d.created_at, d.updated_at, "
    "substr(d.content_text, 1, 280) AS excerpt, d.in_library, d.feed_id, d.published_at, "
    "(SELECT f.title FROM feeds f WHERE f.id = d.feed_id) AS feed_title, "
    "(SELECT COUNT(*) FROM highlights h WHERE h.document_id = d.id) AS highlight_count"
)


# Minutes it takes to read or watch a document, so articles, PDFs and videos sort on one scale.
# Words are read at 220 per minute, as in the frontend's readingMinutes.
LENGTH_MINUTES = (
    "(CASE WHEN d.kind = 'video' THEN coalesce(d.duration, 0) / 60.0 ELSE d.word_count / 220.0 END)"
)


def _kind_clause(kind: str) -> tuple[str, list]:
    """SQL filter and its parameters for a KindFilter on documents `d`."""
    if kind == "book":
        return "(d.kind = 'pdf' AND d.is_book = 1)", []
    if kind == "pdf":
        return "(d.kind = 'pdf' AND d.is_book = 0)", []
    return "d.kind = ?", [kind]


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
    out["in_library"] = bool(out["in_library"])
    out["is_book"] = bool(out["is_book"])
    # A PDF's cover is its first page, rendered when it was saved.
    if out["kind"] == "pdf" and out.get("file_name") and db.thumb_path(out["file_name"]).is_file():
        out["image_url"] = f"/api/documents/{out['id']}/thumb"
    out.pop("file_name", None)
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
    out["in_library"] = bool(out["in_library"])
    out["is_book"] = bool(out["is_book"])
    feed = conn.execute("SELECT title FROM feeds WHERE id = ?", (row["feed_id"],)).fetchone() if row["feed_id"] else None
    out["feed_title"] = feed["title"] if feed else None
    out["has_file"] = bool(row["file_name"])
    out.pop("file_name", None)
    return out


def _insert(conn: sqlite3.Connection, ex: extract.Extracted, tags: list[str], file_name: str | None = None) -> int:
    return db.insert_document(conn, ex, tags, file_name)


def _save_pdf(data: bytes) -> str:
    return db.save_file(data)


def _save_to_library(conn: sqlite3.Connection, doc_id: int) -> None:
    """Move a feed item into the library, as if it had just been saved."""
    conn.execute(
        "UPDATE documents SET in_library = 1, status = 'inbox', "
        "created_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ? AND in_library = 0",
        (doc_id,),
    )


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
    kind: KindFilter | None = None,
    status: Status | None = None,
    tag: str | None = None,
    favorite: bool = False,
    feed: bool = False,
    feed_id: int | None = None,
    sort: Literal["newest", "oldest", "title", "updated", "longest", "shortest"] = "newest",
    limit: int = 200,
    offset: int = 0,
):
    # The library and the feed are separate lists: feed items are not saved yet.
    in_feed = feed or feed_id is not None
    where, params = ["d.in_library = ?"], [0 if in_feed else 1]
    if feed_id is not None:
        where.append("d.feed_id = ?")
        params.append(feed_id)
    if kind:
        clause, args = _kind_clause(kind)
        where.append(clause)
        params += args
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
    # Feed items sort by when they were published; library items by when they were saved.
    when = "coalesce(d.published_at, d.created_at)" if in_feed else "d.created_at"
    order = {
        "newest": f"{when} DESC, d.id DESC",
        "oldest": f"{when} ASC, d.id ASC",
        "title": "d.title COLLATE NOCASE ASC",
        "updated": "d.updated_at DESC, d.id DESC",
        "longest": f"{LENGTH_MINUTES} DESC, d.id DESC",
        "shortest": f"{LENGTH_MINUTES} ASC, d.id DESC",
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
    with db.tx() as conn:  # already saved under this exact address: skip the download
        known = conn.execute("SELECT id FROM documents WHERE url = ? AND in_library = 1", (body.url.strip(),)).fetchone()
        if known:
            return {"id": known["id"], "existing": True}
    try:
        ex = extract.fetch_url(body.url.strip())
    except extract.ExtractError as exc:
        raise HTTPException(422, str(exc)) from exc
    with db.tx() as conn:
        if ex.url:
            existing = conn.execute("SELECT id, in_library FROM documents WHERE url = ?", (ex.url,)).fetchone()
            if existing:
                if not existing["in_library"]:  # it was waiting in the feed: save it now
                    _save_to_library(conn, existing["id"])
                    db.set_document_tags(conn, existing["id"], body.tags)
                    return {"id": existing["id"], "existing": False}
                return {"id": existing["id"], "existing": True}
        file_name = _save_pdf(ex.pdf_bytes) if ex.pdf_bytes else None
        doc_id = _insert(conn, ex, body.tags, file_name)
    return {"id": doc_id, "existing": False}


# The bookmarklet runs on other websites and saves in the background with fetch().
# Browsers only let it read the answer when CORS allows it, so this one endpoint
# allows any origin, and requires the secret token embedded in the bookmarklet
# instead. The body is sent as text/plain so no CORS preflight is needed.
BOOKMARKLET_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
}


@app.options("/api/bookmarklet")
def bookmarklet_preflight():
    return Response(status_code=204, headers=BOOKMARKLET_HEADERS)


@app.post("/api/bookmarklet")
async def bookmarklet_save(request: Request):
    def answer(status: int, body: dict) -> JSONResponse:
        return JSONResponse(body, status_code=status, headers=BOOKMARKLET_HEADERS)

    try:
        data = json.loads(await request.body())
        url, token = str(data["url"]), str(data["token"])
    except (ValueError, KeyError, TypeError):
        return answer(400, {"detail": "Bad request."})
    with db.tx() as conn:
        expected = db.get_settings(conn).get("bookmarklet_token", "")
    if not expected or not secrets.compare_digest(token, expected):
        return answer(403, {"detail": "This bookmark is out of date. Add it again from yiome's Settings."})
    try:
        result = await asyncio.to_thread(save_url, UrlIn(url=url))
    except HTTPException as exc:
        return answer(exc.status_code, {"detail": exc.detail})
    # Deliberately no title or content: the page that ran the bookmarklet can read this answer.
    return answer(201, {"ok": True, "existing": result["existing"]})


@app.post("/api/documents/pdf", status_code=201)
async def upload_pdf(file: UploadFile = File(...), tags: str = Form(""), book: bool = Form(False)):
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
        doc_id = db.insert_document(conn, ex, [t for t in tags.split(",") if t.strip()], _save_pdf(data), is_book=book)
    return {"id": doc_id, "existing": False}


@app.get("/api/documents/{doc_id}")
def get_document(doc_id: int):
    with db.tx() as conn:
        return _full_doc(conn, doc_id)


@app.patch("/api/documents/{doc_id}")
def update_document(doc_id: int, body: DocumentPatch):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
        # Saving a feed item, or tagging it, puts it in the library.
        if body.in_library or body.tags:
            _save_to_library(conn, doc_id)
        sets, params = [], []
        for field in ("title", "author", "status", "progress"):
            value = getattr(body, field)
            if value is not None:
                sets.append(f"{field} = ?")
                params.append(value.strip() if isinstance(value, str) else value)
        if body.favorite is not None:
            sets.append("favorite = ?")
            params.append(int(body.favorite))
        if body.is_book is not None:
            if doc["kind"] != "pdf":
                raise HTTPException(400, "Only PDFs can be moved to Books.")
            sets.append("is_book = ?")
            params.append(int(body.is_book))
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
        # Moving between PDFs and Books moves the vault file between their folders.
        if body.title is not None or body.author is not None or body.tags is not None or body.is_book is not None:
            _sync(conn, doc_id)
        return _full_doc(conn, doc_id)


@app.delete("/api/documents/{doc_id}", status_code=204)
def delete_document(doc_id: int):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
        conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
        db.prune_tags(conn)
    db.remove_files([doc["file_name"]])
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


@app.get("/api/documents/{doc_id}/thumb")
def document_thumb(doc_id: int):
    with db.tx() as conn:
        doc = _get_doc(conn, doc_id)
    path = db.thumb_path(doc["file_name"]) if doc["file_name"] else None
    if path is None or not path.is_file():
        raise HTTPException(404, "This document has no thumbnail.")
    # The name follows the stored file, which never changes, so browsers can keep it.
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=604800"})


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
                "UPDATE documents SET transcript = ?, transcript_error = NULL, content_text = ?, word_count = ?, "
                "duration = coalesce(duration, ?) WHERE id = ?",
                (json.dumps(transcript, ensure_ascii=False), text, extract.word_count(text),
                 extract.transcript_duration(transcript), doc_id),
            )
        else:
            conn.execute("UPDATE documents SET transcript_error = ? WHERE id = ?", (error, doc_id))
        return _full_doc(conn, doc_id)


# ---------- highlights ----------

@app.get("/api/highlights")
def list_highlights(
    q: str = "",
    tag: str | None = None,
    kind: KindFilter | None = None,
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
        clause, args = _kind_clause(kind)
        where.append(clause)
        params += args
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
        _save_to_library(conn, doc_id)  # highlighting a feed item keeps it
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


# ---------- feeds ----------

FEED_COLUMNS = (
    "f.id, f.url, f.title, f.site_url, f.last_fetched_at, f.last_error, f.created_at, "
    "(SELECT COUNT(*) FROM documents d WHERE d.feed_id = f.id AND d.in_library = 0 AND d.status = 'inbox') AS new_count, "
    "(SELECT COUNT(*) FROM documents d WHERE d.feed_id = f.id AND d.in_library = 0) AS item_count"
)


def _get_feed(conn: sqlite3.Connection, feed_id: int) -> dict:
    row = conn.execute(f"SELECT {FEED_COLUMNS} FROM feeds f WHERE f.id = ?", (feed_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Feed not found.")
    return dict(row)


@app.get("/api/feeds")
def list_feeds():
    with db.tx() as conn:
        rows = conn.execute(f"SELECT {FEED_COLUMNS} FROM feeds f ORDER BY f.title COLLATE NOCASE, f.id").fetchall()
        return [dict(r) for r in rows]


@app.get("/api/feeds/opml")
def export_opml():
    with db.tx() as conn:
        rows = conn.execute("SELECT url, title, site_url FROM feeds ORDER BY title COLLATE NOCASE").fetchall()
    return Response(
        feeds.export_opml(rows),
        media_type="text/x-opml",
        headers={"Content-Disposition": 'attachment; filename="yiome-feeds.opml"'},
    )


@app.post("/api/feeds/opml")
async def import_opml(background: BackgroundTasks, file: UploadFile = File(...)):
    data = await file.read()
    try:
        found = feeds.parse_opml(data)
    except feeds.FeedError as exc:
        raise HTTPException(422, str(exc)) from exc
    added = 0
    with db.tx() as conn:
        for url, title in found:
            cur = conn.execute("INSERT OR IGNORE INTO feeds(url, title) VALUES (?, ?)", (url, title))
            added += cur.rowcount
    background.add_task(feeds.refresh_all)  # fetching many feeds takes a while
    return {"added": added, "found": len(found)}


@app.post("/api/feeds/refresh", status_code=202)
def refresh_all_feeds(background: BackgroundTasks):
    background.add_task(feeds.refresh_all)
    return {"ok": True}


@app.post("/api/feeds", status_code=201)
def add_feed(body: FeedIn):
    try:
        url, parsed = feeds.discover(body.url)
    except feeds.FeedError as exc:
        raise HTTPException(422, str(exc)) from exc
    with db.tx() as conn:
        existing = conn.execute("SELECT id FROM feeds WHERE url = ?", (url,)).fetchone()
        if existing:
            return {**_get_feed(conn, existing["id"]), "existing": True}
        title = parsed.feed.get("title", "").strip() or httpx_host(url)
        feed_id = conn.execute(
            "INSERT INTO feeds(url, title, site_url) VALUES (?, ?, ?)", (url, title, parsed.feed.get("link"))
        ).lastrowid
    try:
        feeds.refresh(feed_id)
    except feeds.FeedError:
        pass  # the error is stored on the feed and shown in the UI
    with db.tx() as conn:
        return {**_get_feed(conn, feed_id), "existing": False}


def httpx_host(url: str) -> str:
    return re.sub(r"^www\.", "", re.sub(r"^https?://([^/]+).*$", r"\1", url))


@app.patch("/api/feeds/{feed_id}")
def rename_feed(feed_id: int, body: FeedPatch):
    with db.tx() as conn:
        _get_feed(conn, feed_id)
        conn.execute("UPDATE feeds SET title = ? WHERE id = ?", (body.title.strip(), feed_id))
        _sync_feed_docs(conn, feed_id)  # their Obsidian files live in a folder named after the feed
        return _get_feed(conn, feed_id)


def _sync_feed_docs(conn: sqlite3.Connection, feed_id: int) -> list[int]:
    ids = [r["id"] for r in conn.execute(
        "SELECT DISTINCT d.id FROM documents d JOIN highlights h ON h.document_id = d.id WHERE d.feed_id = ?", (feed_id,)
    )]
    for doc_id in ids:
        _sync(conn, doc_id)
    return ids


@app.delete("/api/feeds/{feed_id}", status_code=204)
def delete_feed(feed_id: int):
    with db.tx() as conn:
        _get_feed(conn, feed_id)
        # Unsaved items go with the feed; anything saved to the library stays.
        rows = conn.execute(
            "SELECT id, file_name FROM documents WHERE feed_id = ? AND in_library = 0", (feed_id,)
        ).fetchall()
        conn.executemany("DELETE FROM documents WHERE id = ?", [(r["id"],) for r in rows])
        kept = [r["id"] for r in conn.execute(
            "SELECT DISTINCT document_id AS id FROM highlights h JOIN documents d ON d.id = h.document_id WHERE d.feed_id = ?",
            (feed_id,),
        )]
        conn.execute("UPDATE documents SET feed_id = NULL WHERE feed_id = ?", (feed_id,))
        conn.execute("DELETE FROM feeds WHERE id = ?", (feed_id,))
        for doc_id in kept:  # their Obsidian files move from Feeds/<feed> to Articles etc.
            _sync(conn, doc_id)
    db.remove_files([r["file_name"] for r in rows])


@app.post("/api/feeds/{feed_id}/refresh")
def refresh_feed(feed_id: int):
    try:
        added = feeds.refresh(feed_id)
    except feeds.FeedError as exc:
        raise HTTPException(422, str(exc)) from exc
    with db.tx() as conn:
        return {**_get_feed(conn, feed_id), "added": added}


# ---------- settings & Obsidian ----------

def _settings_out(conn: sqlite3.Connection) -> dict:
    s = db.get_settings(conn)
    return {
        "obsidian_folder": s["obsidian_folder"],
        "obsidian_auto_sync": s["obsidian_auto_sync"] == "1",
        "obsidian_enabled": s["obsidian_enabled"] == "1",
        "bookmarklet_token": s.get("bookmarklet_token", ""),
        "version": VERSION,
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
        if body.obsidian_enabled is not None:
            turned_on = body.obsidian_enabled and db.get_settings(conn)["obsidian_enabled"] != "1"
            db.set_setting(conn, "obsidian_enabled", "1" if body.obsidian_enabled else "0")
            # Catch up on highlights made while sync was off.
            if turned_on and obsidian.vault_available():
                try:
                    obsidian.sync_all(conn)
                except (obsidian.ObsidianError, OSError) as exc:
                    print(f"[yiome] Obsidian sync failed: {exc}")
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
    return {"ok": True, "version": VERSION}


# ---------- frontend ----------

if STATIC_DIR.is_dir():

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        candidate = (STATIC_DIR / path).resolve()
        if path and candidate.is_file() and STATIC_DIR.resolve() in candidate.parents:
            # Built assets have a content hash in their name, so they never change.
            immutable = path.startswith("assets/")
            return FileResponse(candidate, headers={"Cache-Control": "public, max-age=31536000, immutable" if immutable else "no-cache"})
        # Always revalidate the page itself, so a new version shows up without a hard refresh.
        return FileResponse(STATIC_DIR / "index.html", headers={"Cache-Control": "no-cache"})
