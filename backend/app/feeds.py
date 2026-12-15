"""RSS/Atom subscriptions: discovery, fetching, and turning items into documents.

New items land in the feed (documents with in_library = 0) rather than the
library. The user saves the ones worth keeping; the rest expire after
FEED_RETENTION_DAYS. Every item ever seen is remembered in feed_entries, so a
dismissed or expired item never comes back.
"""

from __future__ import annotations

import calendar
import html as html_lib
import os
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import urljoin
from xml.sax.saxutils import quoteattr

import feedparser
import httpx
import lxml.html
from lxml import etree

from . import db, extract

REFRESH_MINUTES = int(os.environ.get("FEED_REFRESH_MINUTES", "60"))
RETENTION_DAYS = int(os.environ.get("FEED_RETENTION_DAYS", "30"))
FIRST_FETCH_ITEMS = 10  # a new subscription starts with its latest items only
MAX_NEW_ITEMS = 30  # per refresh
FULL_TEXT_MIN_CHARS = 1200  # shorter item content is a teaser: fetch the page instead
FEED_TYPES = {"application/rss+xml", "application/atom+xml", "application/rdf+xml", "application/xml", "text/xml"}
COMMON_PATHS = ("/feed", "/rss.xml", "/atom.xml", "/feed.xml", "/index.xml", "/rss", "/feed/")

# One refresh at a time, so two refreshes never import the same item twice.
_lock = threading.RLock()


class FeedError(Exception):
    """A user-facing feed problem."""


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _get(client: httpx.Client, url: str, headers: dict | None = None) -> httpx.Response:
    try:
        resp = client.get(url, headers=headers or {})
        if resp.status_code != 304:
            resp.raise_for_status()
        return resp
    except httpx.HTTPStatusError as exc:
        raise FeedError(f"Could not download {url} (HTTP {exc.response.status_code}).") from exc
    except httpx.HTTPError as exc:
        raise FeedError(f"Could not download {url} ({type(exc).__name__}).") from exc


def _is_feed(parsed) -> bool:
    return bool(parsed.get("version"))


# ---------- discovery ----------

def discover(url: str):
    """Find the feed behind a URL, which may be the feed itself or a site that links to one."""
    url = url.strip()
    if not re.match(r"^https?://", url):
        url = "https://" + url
    with extract._client() as client:
        resp = _get(client, url)
        parsed = feedparser.parse(resp.content)
        if _is_feed(parsed):
            return str(resp.url), parsed

        base = str(resp.url)
        candidates: list[str] = []
        try:
            doc = lxml.html.fromstring(resp.text)
            for link in doc.iter("link"):
                rel = (link.get("rel") or "").lower().split()
                kind = (link.get("type") or "").lower().split(";")[0].strip()
                if "alternate" in rel and kind in FEED_TYPES and link.get("href"):
                    candidates.append(urljoin(base, link.get("href")))
        except Exception:  # not HTML either; fall through to the common paths
            pass
        advertised = set(candidates)
        candidates += [urljoin(base, path) for path in COMMON_PATHS]

        tried: set[str] = set()
        advertised_error: str | None = None
        for candidate in candidates:
            if candidate in tried:
                continue
            tried.add(candidate)
            try:
                found = _get(client, candidate)
            except FeedError as exc:
                # The page names this feed, so its failure is the real answer.
                if candidate in advertised and advertised_error is None:
                    advertised_error = f"Found the site's feed, but it could not be downloaded right now. {exc}"
                continue
            parsed = feedparser.parse(found.content)
            if _is_feed(parsed):
                return str(found.url), parsed
    raise FeedError(advertised_error or "No RSS or Atom feed found at this address.")


# ---------- items ----------

def entry_guid(entry) -> str:
    return entry.get("id") or entry.get("link") or f"{entry.get('title', '')}|{entry.get('published', '')}"


def entry_time(entry) -> str | None:
    t = entry.get("published_parsed") or entry.get("updated_parsed")
    if not t:
        return None
    return datetime.fromtimestamp(calendar.timegm(t), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _entry_html(entry) -> str:
    contents = [c.get("value", "") for c in entry.get("content", []) if c.get("value")]
    return max(contents, key=len) if contents else entry.get("summary", "")


def _entry_image(entry) -> str | None:
    for media in entry.get("media_thumbnail", []) or []:
        if media.get("url"):
            return media["url"]
    for media in entry.get("media_content", []) or []:
        if media.get("url") and (media.get("medium") == "image" or str(media.get("type", "")).startswith("image/")):
            return media["url"]
    for link in entry.get("links", []) or []:
        if link.get("rel") == "enclosure" and str(link.get("type", "")).startswith("image/"):
            return link.get("href")
    return None


def build_document(entry, site_url: str | None) -> extract.Extracted | None:
    """Turn a feed item into a document, fetching the full page when the feed only has a teaser."""
    link = entry.get("link")
    html, text = extract.clean_fragment(_entry_html(entry), link or site_url)
    ex: extract.Extracted | None = None
    if link and (extract.youtube_id(link) or len(text) < FULL_TEXT_MIN_CHARS):
        try:
            ex = extract.fetch_url(link)
        except extract.ExtractError:
            ex = None
    # Readability sometimes picks the wrong part of a page; never trade the feed's text for less.
    if ex is not None and ex.kind == "article" and len(ex.content_text) < len(text):
        ex.content_html, ex.content_text = html, text
    if ex is None:
        if not text and not link:
            return None
        if not text:
            html = f'<p>This item has no text in the feed. <a href={quoteattr(link)}>Open the original</a>.</p>'
            text = "This item has no text in the feed. Open the original."
        ex = extract.Extracted(kind="article", url=link, content_html=html, content_text=text)
        if link:
            ex.site_name = httpx.URL(link).host.removeprefix("www.")

    title = html_lib.unescape(entry.get("title", "")).strip()
    if title:
        ex.title = title
    elif not ex.title:
        ex.title = link or "Untitled"
    ex.author = entry.get("author") or ex.author
    ex.image_url = ex.image_url or _entry_image(entry) or extract.first_content_image(ex.content_html)
    if not ex.description and text:
        ex.description = text[:300]
    return ex


# ---------- refreshing ----------

def _record_error(feed_id: int, message: str) -> None:
    with db.tx() as conn:
        conn.execute("UPDATE feeds SET last_error = ? WHERE id = ?", (message[:500], feed_id))


def refresh(feed_id: int) -> int:
    """Fetch one feed and import its new items. Returns how many documents were added."""
    with _lock:
        with db.tx() as conn:
            feed = conn.execute("SELECT * FROM feeds WHERE id = ?", (feed_id,)).fetchone()
            if feed is None:
                raise FeedError("Feed not found.")
            known = {r["guid"] for r in conn.execute("SELECT guid FROM feed_entries WHERE feed_id = ?", (feed_id,))}
        first = feed["last_fetched_at"] is None

        headers = {}
        if feed["etag"] and not first:
            headers["If-None-Match"] = feed["etag"]
        if feed["modified"] and not first:
            headers["If-Modified-Since"] = feed["modified"]
        try:
            with extract._client() as client:
                resp = _get(client, feed["url"], headers)
        except FeedError as exc:
            _record_error(feed_id, str(exc))
            raise
        if resp.status_code == 304:
            with db.tx() as conn:
                conn.execute("UPDATE feeds SET last_fetched_at = ?, last_error = NULL WHERE id = ?", (_now(), feed_id))
            return 0

        parsed = feedparser.parse(resp.content)
        if not _is_feed(parsed):
            message = "This address no longer returns an RSS or Atom feed."
            _record_error(feed_id, message)
            raise FeedError(message)

        fresh = [e for e in parsed.entries if entry_guid(e) not in known]
        fresh.sort(key=lambda e: entry_time(e) or "", reverse=True)
        limit = FIRST_FETCH_ITEMS if first else MAX_NEW_ITEMS
        wanted, skipped = fresh[:limit], fresh[limit:]
        site_url = parsed.feed.get("link")

        with ThreadPoolExecutor(max_workers=4) as pool:
            built = list(pool.map(lambda e: build_document(e, site_url), wanted))

        added = 0
        with db.tx() as conn:
            # Oldest first, so newer items get higher ids.
            for entry, ex in reversed(list(zip(wanted, built))):
                guid = entry_guid(entry)
                doc_id = None
                if ex is not None:
                    existing = conn.execute("SELECT id FROM documents WHERE url = ?", (ex.url,)).fetchone() if ex.url else None
                    if existing:
                        doc_id = existing["id"]
                    else:
                        file_name = db.save_file(ex.pdf_bytes) if ex.pdf_bytes else None
                        doc_id = db.insert_document(
                            conn, ex, [], file_name, in_library=0, feed_id=feed_id, published_at=entry_time(entry)
                        )
                        added += 1
                conn.execute("INSERT OR IGNORE INTO feed_entries VALUES (?, ?, ?)", (feed_id, guid, doc_id))
            # Items past the limit are marked as seen so they don't trickle in later.
            for entry in skipped:
                conn.execute("INSERT OR IGNORE INTO feed_entries VALUES (?, ?, NULL)", (feed_id, entry_guid(entry)))
            conn.execute(
                """UPDATE feeds SET last_fetched_at = ?, last_error = NULL, etag = ?, modified = ?,
                     title = CASE WHEN title = '' THEN ? ELSE title END, site_url = coalesce(site_url, ?)
                   WHERE id = ?""",
                (_now(), resp.headers.get("etag"), resp.headers.get("last-modified"),
                 parsed.feed.get("title", "").strip(), site_url, feed_id),
            )
        return added


def prune() -> int:
    """Delete feed items nobody saved after RETENTION_DAYS."""
    if RETENTION_DAYS <= 0:
        return 0
    with db.tx() as conn:
        rows = conn.execute(
            "SELECT id, file_name FROM documents WHERE in_library = 0 AND created_at < "
            "strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)",
            (f"-{RETENTION_DAYS} days",),
        ).fetchall()
        conn.executemany("DELETE FROM documents WHERE id = ?", [(r["id"],) for r in rows])
    db.remove_files([r["file_name"] for r in rows])
    return len(rows)


def refresh_all() -> int:
    with _lock:
        with db.tx() as conn:
            ids = [r["id"] for r in conn.execute("SELECT id FROM feeds ORDER BY id")]
        added = 0
        for feed_id in ids:
            try:
                added += refresh(feed_id)
            except FeedError:
                pass  # recorded on the feed and shown in the UI
            except Exception as exc:  # a broken feed must not stop the others
                _record_error(feed_id, f"{type(exc).__name__}: {exc}")
        prune()
        return added


# ---------- OPML ----------

def parse_opml(data: bytes) -> list[tuple[str, str]]:
    parser = etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=False)
    try:
        root = etree.fromstring(data, parser=parser)
    except etree.XMLSyntaxError as exc:
        raise FeedError("This file is not a valid OPML file.") from exc
    out = []
    for outline in root.iter("outline"):
        url = (outline.get("xmlUrl") or "").strip()
        if re.match(r"^https?://", url):
            out.append((url, (outline.get("title") or outline.get("text") or "").strip()))
    if not out:
        raise FeedError("No feeds found in this OPML file.")
    return out


def export_opml(feeds: list) -> str:
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<opml version="2.0">',
        "  <head><title>yiome subscriptions</title></head>",
        "  <body>",
    ]
    for f in feeds:
        title = quoteattr(f["title"] or f["url"])
        site = f' htmlUrl={quoteattr(f["site_url"])}' if f["site_url"] else ""
        lines.append(f'    <outline type="rss" text={title} title={title} xmlUrl={quoteattr(f["url"])}{site}/>')
    lines += ["  </body>", "</opml>", ""]
    return "\n".join(lines)

