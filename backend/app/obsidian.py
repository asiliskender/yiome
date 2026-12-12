"""Write a Markdown file per document with its highlights into an Obsidian vault."""

from __future__ import annotations

import json
import os
import re
import sqlite3
from pathlib import Path
from urllib.parse import quote

from . import db

# Obsidian is optional. To use it, the user shares a folder that contains their
# vault(s) with the container at VAULTS_DIR, then picks the vault in Settings.
VAULTS_DIR = Path(os.environ.get("YIOME_VAULTS_DIR", "/vaults"))
# Older setups mounted one vault directly at /vault; keep that working.
LEGACY_VAULT_DIR = Path(os.environ.get("OBSIDIAN_VAULT_DIR", "/vault"))
MAX_SCAN_DIRS = 5000  # the shared folder may be large (e.g. a home folder)
MAX_SCAN_DEPTH = 5
SKIP_DIRS = {"node_modules", "Library", "AppData", "__pycache__", "venv", ".venv"}

KIND_LABELS = {"article": "article", "pdf": "pdf", "video": "video", "note": "note"}


class ObsidianError(Exception):
    pass


def _has_content(path: Path) -> bool:
    try:
        return path.is_dir() and any(path.iterdir())
    except OSError:
        return False


def shared_roots() -> list[Path]:
    """Folders shared with the container. An empty mount point counts as not shared."""
    return [p for p in (VAULTS_DIR, LEGACY_VAULT_DIR) if _has_content(p)]


def _root_of(path: Path) -> Path | None:
    for root in shared_roots():
        root = root.resolve()
        if path == root or root in path.parents:
            return root
    return None


def label(path: str) -> str:
    """A vault path as the user knows it: relative to the shared folder."""
    p = Path(path).resolve()
    root = _root_of(p)
    if root is None:
        return path
    rel = p.relative_to(root).as_posix()
    return rel if rel != "." else (root.name or "/")


def check_vault(path: str) -> Path:
    """Validate a vault chosen in Settings: inside a shared folder, a directory, writable."""
    if not shared_roots():
        raise ObsidianError("No folder is shared with yiome yet. See the instructions in Settings.")
    raw = Path(path)
    if not raw.is_absolute():  # typed relative to the shared folder
        raw = (shared_roots()[0] / path)
    p = raw.resolve()
    if _root_of(p) is None:
        raise ObsidianError("The vault must be inside the folder shared with yiome.")
    if not p.is_dir():
        raise ObsidianError(f"Folder not found: {label(str(p))}")
    if not os.access(p, os.W_OK):
        raise ObsidianError(f"yiome cannot write to {label(str(p))}. Check the folder's permissions.")
    return p


def find_vaults() -> list[dict]:
    """Obsidian vaults (folders with a .obsidian directory) inside the shared folders."""
    found: list[dict] = []
    scanned = 0
    for root in shared_roots():
        stack = [(root, 0)]
        while stack and scanned < MAX_SCAN_DIRS:
            folder, depth = stack.pop()
            scanned += 1
            try:
                entries = [e for e in folder.iterdir() if e.is_dir()]
            except OSError:
                continue
            if any(e.name == ".obsidian" for e in entries):
                found.append({"path": str(folder.resolve()), "label": label(str(folder))})
                continue  # vaults don't nest
            if depth < MAX_SCAN_DEPTH:
                stack += [(e, depth + 1) for e in entries if not e.name.startswith(".") and e.name not in SKIP_DIRS]
    return sorted(found, key=lambda v: v["label"].lower())


def vault_dir(settings: dict[str, str]) -> Path | None:
    """The vault to write to, or None when Obsidian is off or the vault is unavailable."""
    if settings.get("obsidian_enabled") != "1" or not settings.get("obsidian_vault"):
        return None
    try:
        return check_vault(settings["obsidian_vault"])
    except ObsidianError:
        return None


def migrate_settings(conn: sqlite3.Connection) -> None:
    """Before Obsidian became optional, a vault mounted at /vault was always used."""
    if conn.execute("SELECT 1 FROM settings WHERE key = 'obsidian_enabled'").fetchone():
        return
    legacy = _has_content(LEGACY_VAULT_DIR)
    db.set_setting(conn, "obsidian_enabled", "1" if legacy else "0")
    if legacy:
        db.set_setting(conn, "obsidian_vault", str(LEGACY_VAULT_DIR.resolve()))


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


def _remove(vault: Path, rel: str | None, doc_id: int) -> None:
    if not rel:
        return
    path = vault / rel
    if path.is_file() and _is_ours(path, doc_id):
        path.unlink()


def sync_document(conn: sqlite3.Connection, doc_id: int, force: bool = False) -> str | None:
    """Write (or remove) the vault file for one document. Returns the relative path written."""
    settings = db.get_settings(conn)
    if settings.get("obsidian_enabled") != "1":
        if force:
            raise ObsidianError("Obsidian export is turned off. Turn it on in Settings.")
        return None
    if not force and settings.get("obsidian_auto_sync") != "1":
        return None
    vault = vault_dir(settings)
    if vault is None:
        if force:
            raise ObsidianError("The Obsidian vault is not available. Choose a vault in Settings.")
        return None

    doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if doc is None:
        return None
    highlights = conn.execute(
        "SELECT * FROM highlights WHERE document_id = ? ORDER BY id", (doc_id,)
    ).fetchall()

    old_rel = doc["obsidian_path"]
    if not highlights:
        _remove(vault, old_rel, doc_id)
        conn.execute("UPDATE documents SET obsidian_path = NULL WHERE id = ?", (doc_id,))
        return None

    folder = clean_folder(settings.get("obsidian_folder", "yiome"))
    target_dir = vault / folder if folder else vault
    target_dir.mkdir(parents=True, exist_ok=True)

    base = safe_filename(doc["title"], f"yiome {doc_id}")
    path = target_dir / f"{base}.md"
    if path.exists() and not _is_ours(path, doc_id):
        path = target_dir / f"{base} ({doc_id}).md"
    rel = str(path.relative_to(vault))

    tags = db.document_tags(conn, [doc_id])[doc_id]
    hl_tags = db.highlight_tags(conn, [h["id"] for h in highlights])
    content = render(doc, tags, highlights, hl_tags)

    tmp = path.with_suffix(".md.tmp")
    tmp.write_text(content, encoding="utf-8")
    tmp.replace(path)

    if old_rel and old_rel != rel:
        _remove(vault, old_rel, doc_id)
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
