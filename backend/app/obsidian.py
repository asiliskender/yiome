"""Write a Markdown file per document with its highlights into an Obsidian vault."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from pathlib import Path
from urllib.parse import quote

from . import db

VAULT_DIR = Path(os.environ.get("OBSIDIAN_VAULT_DIR", "/vault"))

KIND_LABELS = {"article": "article", "pdf": "pdf", "video": "video", "note": "note"}
# Files are sorted into a subfolder per type; items saved from RSS go under Feeds/<feed>.
KIND_FOLDERS = {"article": "Articles", "pdf": "PDFs", "video": "Videos", "note": "Notes"}


def category_folder(conn: sqlite3.Connection, doc: sqlite3.Row) -> str:
    if doc["feed_id"]:
        feed = conn.execute("SELECT title, url FROM feeds WHERE id = ?", (doc["feed_id"],)).fetchone()
        if feed:
            return f"Feeds/{safe_filename(feed['title'] or feed['url'], 'Feed')}"
    if doc["kind"] == "pdf" and doc["is_book"]:
        return "Books"
    return KIND_FOLDERS.get(doc["kind"], "Other")


class ObsidianError(Exception):
    pass


def vault_available() -> bool:
    """Obsidian is optional: it is on only when a vault is mounted at VAULT_DIR.

    An empty folder counts as no vault, since Docker Compose creates an empty
    ./vault when OBSIDIAN_VAULT_PATH isn't set.
    """
    try:
        return VAULT_DIR.is_dir() and os.access(VAULT_DIR, os.W_OK) and any(VAULT_DIR.iterdir())
    except OSError:
        return False


def clean_folder(folder: str) -> str:
    parts = [p.strip() for p in re.split(r"[\\/]+", folder or "") if p.strip()]
    if any(p in (".", "..") for p in parts):
        raise ObsidianError("Folder path cannot contain '.' or '..'.")
    return "/".join(parts)


def safe_filename(title: str, fallback: str) -> str:
    name = re.sub(r'[\\/:*?"<>|#^\[\]\x00-\x1f]', " ", title)
    name = re.sub(r"\s+", " ", name).strip().strip(".")
    return (name[:120].strip() or fallback)


def _yaml_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def _timestamp(seconds: float) -> str:
    s = int(seconds)
    h, m, sec = s // 3600, (s % 3600) // 60, s % 60
    return f"{h}:{m:02d}:{sec:02d}" if h else f"{m}:{sec:02d}"


def _text_fragment(url: str, text: str) -> str:
    """Link that scrolls to and highlights the quote in the browser."""
    words = text.split()
    if not words:
        return url

    def enc(s: str) -> str:
        return quote(s, safe="").replace("-", "%2D")

    if len(words) <= 8:
        frag = enc(" ".join(words))
    else:
        frag = f"{enc(' '.join(words[:4]))},{enc(' '.join(words[-4:]))}"
    return f"{url.split('#')[0]}#:~:text={frag}"


def reading_order(highlights: list[sqlite3.Row]) -> list[sqlite3.Row]:
    """Sort by page / time / character offset, i.e. the order they appear in the source."""
    def key(h: sqlite3.Row) -> tuple:
        p = json.loads(h["position"] or "{}")
        return (p.get("page", 0), p.get("time", 0), p.get("start", 0), h["id"])

    return sorted(highlights, key=key)


def render(doc: sqlite3.Row, tags: list[str], highlights: list[sqlite3.Row], hl_tags: dict[int, list[str]]) -> str:
    kind = doc["kind"]
    lines = ["---", f"title: {_yaml_str(doc['title'])}"]
    if doc["author"]:
        lines.append(f"author: {_yaml_str(doc['author'])}")
    if doc["url"]:
        lines.append(f"source: {_yaml_str(doc['url'])}")
    lines.append(f"type: {KIND_LABELS.get(kind, kind)}")
    all_tags = ["yiome"] + [t for t in tags if t.lower() != "yiome"]
    lines.append("tags: [" + ", ".join(_yaml_str(t) for t in all_tags) + "]")
    lines.append(f"saved: {doc['created_at'][:10]}")
    lines.append(f"yiome_id: {doc['id']}")
    lines += ["---", "", f"# {doc['title']}", ""]

    meta = []
    if doc["author"]:
        meta.append(f"**Author:** {doc['author']}")
    if doc["url"]:
        meta.append(f"**Source:** [{doc['site_name'] or doc['url']}]({doc['url']})")
    if meta:
        lines += ["  \n".join(meta), ""]

    lines += ["## Highlights", ""]
    blocks = []
    for h in reading_order(highlights):
        block: list[str] = []
        pos = json.loads(h["position"] or "{}")
        block += [f"> {line}" if line else ">" for line in h["text"].strip().splitlines()]

        loc = []
        if kind == "video" and "time" in pos and doc["video_id"]:
            t = float(pos["time"])
            loc.append(f"[▶ {_timestamp(t)}](https://www.youtube.com/watch?v={doc['video_id']}&t={int(t)}s)")
        elif kind == "pdf" and "page" in pos:
            loc.append(f"p. {pos['page']}")
        elif kind == "article" and doc["url"]:
            loc.append(f"[↗]({_text_fragment(doc['url'], h['text'])})")
        if loc:
            block += [">", "> — " + " · ".join(loc)]
        block += ["", f"^yiome-h{h['id']}"]
        if h["note"].strip():
            block += ["", f"**Note:** {h['note'].strip()}"]
        if hl_tags.get(h["id"]):
            block += ["", " ".join(f"#{t}" for t in hl_tags[h["id"]])]
        blocks.append("\n".join(block))
    return "\n".join(lines) + "\n" + "\n\n---\n\n".join(blocks) + "\n"


def _is_ours(path: Path, doc_id: int) -> bool:
    try:
        head = path.read_text(encoding="utf-8")[:2000]
    except OSError:
        return False
    return re.search(rf"^yiome_id: {doc_id}$", head, flags=re.M) is not None


def _remove(rel: str | None, doc_id: int) -> None:
    if not rel:
        return
    path = VAULT_DIR / rel
    if path.is_file() and _is_ours(path, doc_id):
        path.unlink()
        # Tidy up yiome's own type/feed folders once empty; never touch other folders.
        # (rmdir also refuses to remove a folder that still has anything in it.)
        parent = path.parent
        ours = set(KIND_FOLDERS.values()) | {"Feeds", "Other"}
        while VAULT_DIR in parent.parents and (parent.name in ours or parent.parent.name == "Feeds"):
            try:
                parent.rmdir()
            except OSError:
                break
            parent = parent.parent


def migrate_settings(conn: sqlite3.Connection) -> None:
    """Obsidian sync became a setting later. Keep it on where a vault was already in use."""
    if conn.execute("SELECT 1 FROM settings WHERE key = 'obsidian_enabled'").fetchone():
        return
    db.set_setting(conn, "obsidian_enabled", "1" if vault_available() else "0")


def sync_document(conn: sqlite3.Connection, doc_id: int, force: bool = False) -> str | None:
    """Write (or remove) the vault file for one document. Returns the relative path written."""
    settings = db.get_settings(conn)
    if settings.get("obsidian_enabled") != "1":
        if force:
            raise ObsidianError("Obsidian sync is turned off. Turn it on in Settings.")
        return None
    if not force and settings.get("obsidian_auto_sync") != "1":
        return None
    if not vault_available():
        if force:
            raise ObsidianError(f"Obsidian vault not found or not writable: {VAULT_DIR}")
        return None

    doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if doc is None:
        return None
    highlights = conn.execute(
        "SELECT * FROM highlights WHERE document_id = ? ORDER BY id", (doc_id,)
    ).fetchall()

    old_rel = doc["obsidian_path"]
    if not highlights:
        _remove(old_rel, doc_id)
        conn.execute("UPDATE documents SET obsidian_path = NULL WHERE id = ?", (doc_id,))
        return None

    folder = clean_folder(settings.get("obsidian_folder", "yiome"))
    base_dir = VAULT_DIR / folder if folder else VAULT_DIR
    target_dir = base_dir / category_folder(conn, doc)
    target_dir.mkdir(parents=True, exist_ok=True)

    base = safe_filename(doc["title"], f"yiome {doc_id}")
    path = target_dir / f"{base}.md"
    if path.exists() and not _is_ours(path, doc_id):
        path = target_dir / f"{base} ({doc_id}).md"
    rel = str(path.relative_to(VAULT_DIR))

    tags = db.document_tags(conn, [doc_id])[doc_id]
    hl_tags = db.highlight_tags(conn, [h["id"] for h in highlights])
    content = render(doc, tags, highlights, hl_tags)

    tmp = path.with_suffix(".md.tmp")
    tmp.write_text(content, encoding="utf-8")
    tmp.replace(path)

    if old_rel and old_rel != rel:
        _remove(old_rel, doc_id)
    conn.execute("UPDATE documents SET obsidian_path = ? WHERE id = ?", (rel, doc_id))
    return rel


def sync_all(conn: sqlite3.Connection) -> list[str]:
    ids = [r["id"] for r in conn.execute("SELECT DISTINCT document_id AS id FROM highlights").fetchall()]
    written = []
    for doc_id in ids:
        rel = sync_document(conn, doc_id, force=True)
        if rel:
            written.append(rel)
    return written
