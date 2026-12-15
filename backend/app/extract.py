"""Turn URLs, PDFs and YouTube links into storable documents."""

from __future__ import annotations

import io
import os
import re
from dataclasses import dataclass, field

import httpx
import lxml.html
import nh3
from pypdf import PdfReader
from readability import Document as Readability

USER_AGENT = "Mozilla/5.0 (compatible; yiome/0.1; self-hosted read-later app)"

YOUTUBE_RE = re.compile(
    r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/|v/)|youtu\.be/)([A-Za-z0-9_-]{11})"
)

ALLOWED_TAGS = {
    "a", "abbr", "b", "blockquote", "br", "caption", "cite", "code", "dd", "del", "div", "dl", "dt",
    "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd",
    "li", "ol", "p", "pre", "q", "s", "small", "span", "strong", "sub", "sup", "table", "tbody", "td",
    "tfoot", "th", "thead", "tr", "u", "ul",
}
ALLOWED_ATTRS = {
    "a": {"href", "title"},
    "img": {"src", "alt", "title"},
    "td": {"colspan", "rowspan"},
    "th": {"colspan", "rowspan"},
}


class ExtractError(Exception):
    pass


@dataclass
class Extracted:
    kind: str
    title: str = ""
    url: str | None = None
    author: str | None = None
    site_name: str | None = None
    description: str | None = None
    image_url: str | None = None
    content_html: str | None = None
    content_text: str = ""
    page_count: int | None = None
    video_id: str | None = None
    transcript: list[dict] | None = None
    transcript_error: str | None = None
    duration: int | None = None  # seconds, videos only
    pdf_bytes: bytes | None = field(default=None, repr=False)


def youtube_id(url: str) -> str | None:
    m = YOUTUBE_RE.search(url)
    return m.group(1) if m else None


def word_count(text: str) -> int:
    return len(re.findall(r"\w+", text, flags=re.UNICODE))


def _client() -> httpx.Client:
    return httpx.Client(
        follow_redirects=True,
        timeout=30,
        headers={"User-Agent": USER_AGENT, "Accept-Language": "en,tr;q=0.8"},
    )


# ---------- articles ----------

def fetch_url(url: str) -> Extracted:
    if not re.match(r"^https?://", url):
        url = "https://" + url
    vid = youtube_id(url)
    if vid:
        return fetch_youtube(vid)
    try:
        with _client() as client:
            resp = client.get(url)
            resp.raise_for_status()
    except httpx.HTTPStatusError as exc:
        raise ExtractError(f"Could not download the page (HTTP {exc.response.status_code}).") from exc
    except httpx.HTTPError as exc:
        raise ExtractError(f"Could not download the page ({type(exc).__name__}).") from exc

    ctype = resp.headers.get("content-type", "")
    final_url = str(resp.url)
    if "application/pdf" in ctype or resp.content[:5] == b"%PDF-":
        name = final_url.rstrip("/").rsplit("/", 1)[-1] or "document.pdf"
        out = extract_pdf(resp.content, name)
        out.url = final_url
        return out
    return extract_html(resp.text, final_url)


# Images in an article that are never a good cover: icons, avatars, badges, tracking pixels.
SKIP_IMAGE_RE = re.compile(
    r"(?:^data:|\.(?:svg|ico)(?:$|\?)|blank\.gif|1x1|gravatar|feeds\.feedburner|doubleclick|/ads?/|"
    r"(?<![a-z])(?:pixel|tracking|spacer|avatar|emoji|icon|logo|badge|spinner|loading|share[-_]?button)s?(?![a-z]))",
    re.I,
)
MIN_COVER_SIDE = 120  # px; smaller declared sizes are icons or decorations


def _is_small(img) -> bool:
    sizes = [img.get("width"), img.get("height")]
    return any(v and v.strip().isdigit() and int(v) < MIN_COVER_SIDE for v in sizes)


def small_images(doc: lxml.html.HtmlElement) -> set[str]:
    """Sources of images whose declared size marks them as icons, spacers or decorations."""
    return {img.get("src") for img in doc.iter("img") if img.get("src") and _is_small(img)}


def first_content_image(html: str | None, skip: set[str] | None = None) -> str | None:
    """The first image in an article body that looks like a real picture, to use as its cover."""
    if not html or "<img" not in html:
        return None
    try:
        root = lxml.html.fromstring(f"<div>{html}</div>")
    except Exception:
        return None
    for img in root.iter("img"):
        src = (img.get("src") or "").strip()
        if not src.startswith(("http://", "https://")) or SKIP_IMAGE_RE.search(src):
            continue
        if _is_small(img) or (skip and src in skip):
            continue
        return src
    return None


def _meta(doc: lxml.html.HtmlElement, *names: str) -> str | None:
    for name in names:
        for attr in ("property", "name"):
            vals = doc.xpath(f'//meta[@{attr}="{name}"]/@content')
            if vals and vals[0].strip():
                return vals[0].strip()
    return None


BLOCK_TAGS = {
    "p", "div", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "tr", "table",
    "figure", "figcaption", "dt", "dd", "dl", "hr", "section", "article",
}
TITLE_SEPARATORS = (" - ", " | ", " — ", " – ", " · ", " :: ")


def html_to_text(html: str) -> str:
    """Plain text of an HTML fragment, keeping word breaks at <br> and block boundaries."""
    if not html.strip():
        return ""
    root = lxml.html.fromstring(f"<div>{html}</div>")
    for el in root.iter():
        if not isinstance(el.tag, str):
            continue
        if el.tag == "br":
            el.tail = "\n" + (el.tail or "")
        elif el.tag in BLOCK_TAGS:
            el.text = "\n" + (el.text or "")
            el.tail = "\n" + (el.tail or "")
    return re.sub(r"\s+", " ", root.text_content()).strip()


def clean_title(title: str, site_name: str | None, url: str | None) -> str:
    """Drop a trailing " - Site Name" that many pages append to their titles."""
    title = re.sub(r"\s+", " ", title or "").strip()
    host = (httpx.URL(url).host if url else "").lower().removeprefix("www.")
    for sep in TITLE_SEPARATORS:
        if sep not in title:
            continue
        head, tail = title.rsplit(sep, 1)
        t = tail.strip().lower()
        if not head.strip() or len(tail) > 40:
            continue
        if (site_name and t == site_name.strip().lower()) or (t and t.replace(" ", "") in host.replace("-", "")):
            return head.strip()
    return title


def _drop_site_chrome(doc: lxml.html.HtmlElement, url: str, title: str) -> None:
    """Remove navigation graphics that old hand-made sites put next to the text."""
    home_paths = {"", "/", "/index.html", "/index.htm", "/index.php"}
    host = httpx.URL(url).host
    for img in list(doc.iter("img")):
        alt = (img.get("alt") or "").strip().lower()
        if img.get("usemap") or (alt and alt == title.strip().lower()):
            img.drop_tree()
    for a in list(doc.iter("a")):
        href = a.get("href") or ""
        try:
            target = httpx.URL(href)
        except Exception:
            continue
        only_image = not (a.text_content() or "").strip() and a.find(".//img") is not None
        if only_image and target.host == host and target.path in home_paths:
            a.drop_tree()


def _flatten_layout(html: str) -> str:
    """Unwrap single-cell layout tables and drop 1px spacer images that old sites use for layout."""
    root = lxml.html.fromstring(f"<div>{html}</div>")
    for img in root.iter("img"):
        if img.get("width") in ("0", "1") or img.get("height") in ("0", "1") or "1x1" in (img.get("src") or ""):
            img.drop_tree()
    for table in list(root.iter("table")):
        cells = table.xpath(".//td|.//th")
        if len(cells) == 1 and not table.xpath(".//table"):
            cell = cells[0]
            cell.tag = "div"
            table.getparent().replace(table, cell)
    return lxml.html.tostring(root, encoding="unicode")


def extract_html(html: str, url: str) -> Extracted:
    try:
        doc = lxml.html.fromstring(html)
    except Exception as exc:  # lxml raises several error types on junk input
        raise ExtractError("The page could not be parsed as HTML.") from exc

    # Lazy-loaded images keep the real URL in data-* attributes.
    for img in doc.iter("img"):
        for attr in ("data-src", "data-lazy-src", "data-original", "data-url"):
            if img.get(attr):
                img.set("src", img.get(attr))
                break
        img.attrib.pop("srcset", None)
    doc.make_links_absolute(url, resolve_base_href=True)

    title = _meta(doc, "og:title", "twitter:title")
    small = small_images(doc)  # readability drops width/height, so note the small ones now
    _drop_site_chrome(doc, url, title or doc.findtext(".//title") or "")
    author = _meta(doc, "author", "article:author", "parsely-author", "twitter:creator")
    site_name = _meta(doc, "og:site_name", "application-name")
    description = _meta(doc, "og:description", "description", "twitter:description")
    image_url = _meta(doc, "og:image", "twitter:image")
    if author and author.startswith("http"):
        author = None

    readable = Readability(lxml.html.tostring(doc, encoding="unicode"))
    summary = readable.summary(html_partial=True)
    title = title or readable.short_title() or url
    site_name = site_name or httpx.URL(url).host.removeprefix("www.")
    title = clean_title(title, site_name, url)

    content_html = nh3.clean(
        _flatten_layout(summary),
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRS,
        url_schemes={"http", "https", "mailto"},
        link_rel="noopener noreferrer",
    )
    text = html_to_text(content_html)
    if not text:
        raise ExtractError("No readable content found on the page.")
    # Many pages have no og:image; use a picture from the article itself instead.
    image_url = image_url or first_content_image(content_html, small)

    return Extracted(
        kind="article",
        title=title,
        url=url,
        author=author,
        site_name=site_name,
        description=description,
        image_url=image_url,
        content_html=content_html,
        content_text=text,
    )


def clean_fragment(html: str, base_url: str | None) -> tuple[str, str]:
    """Sanitize an HTML fragment (e.g. an RSS item's content). Returns (html, text)."""
    if not html or not html.strip():
        return "", ""
    try:
        doc = lxml.html.fragment_fromstring(html, create_parent="div")
        if base_url:
            doc.make_links_absolute(base_url)
        html = lxml.html.tostring(doc, encoding="unicode")
    except Exception:  # keep the raw markup; nh3 below still makes it safe
        pass
    content_html = nh3.clean(
        html,
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRS,
        url_schemes={"http", "https", "mailto"},
        link_rel="noopener noreferrer",
    )
    return content_html, html_to_text(content_html)


# ---------- PDF ----------

JUNK_PDF_TITLES = re.compile(r"^(untitled|microsoft (word|powerpoint)|document\d*$|slide \d+|\S+\.(docx?|tex|dvi|pdf)$)", re.I)


def _pdf_title_from_layout(page) -> str | None:
    """The largest horizontal text on the first page is almost always the title."""
    parts: list[tuple[float, str]] = []

    def visit(text, cm, tm, _font, font_size):
        if not text.strip() or abs(tm[1]) > 1e-3 or abs(tm[2]) > 1e-3:
            return  # skip rotated text such as arXiv's margin stamp
        size = (font_size or 1) * abs(tm[3] or 1) * abs(cm[3] or 1)
        parts.append((round(size, 1), text))

    try:
        page.extract_text(visitor_text=visit)
    except Exception:
        return None
    if not parts:
        return None
    biggest = max(size for size, _ in parts)
    title = " ".join(t.strip() for size, t in parts if size >= biggest - 0.5)
    title = re.sub(r"\s+", " ", title).strip()
    return title if 3 <= len(title) <= 200 else None


def _pdf_abstract(text: str) -> str | None:
    m = re.search(r"\babstract\b[\s.:—-]*", text[:8000], flags=re.I)
    if not m:
        return None
    rest = text[m.end():m.end() + 600].strip()
    return rest or None


def extract_pdf(data: bytes, file_name: str) -> Extracted:
    try:
        reader = PdfReader(io.BytesIO(data))
        pages = [(p.extract_text() or "") for p in reader.pages]
        meta = reader.metadata or {}
    except Exception as exc:
        raise ExtractError(f"Could not read the PDF: {exc}") from exc
    title = (getattr(meta, "title", None) or "").strip()
    if not title or JUNK_PDF_TITLES.match(title):
        title = (reader.pages and _pdf_title_from_layout(reader.pages[0])) or ""
    if not title:
        title = re.sub(r"\.pdf$", "", file_name, flags=re.I).replace("_", " ").strip() or "PDF"
    author = (getattr(meta, "author", None) or "").strip() or None
    text = re.sub(r"\s+", " ", " ".join(pages)).strip()
    return Extracted(
        kind="pdf",
        title=title,
        author=author,
        description=_pdf_abstract(text),
        content_text=text,
        page_count=len(pages),
        pdf_bytes=data,
    )


THUMB_WIDTH = 320  # px; enough for the grid view on a high-density screen


def pdf_thumbnail(data: bytes) -> bytes | None:
    """A small JPEG of the first page, or None when the PDF can't be rendered."""
    try:
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(data)
        try:
            if len(pdf) == 0:
                return None
            page = pdf[0]
            width = page.get_width() or THUMB_WIDTH
            image = page.render(scale=THUMB_WIDTH / width).to_pil().convert("RGB")
            page.close()
        finally:
            pdf.close()
        out = io.BytesIO()
        image.save(out, format="JPEG", quality=82, optimize=True)
        return out.getvalue()
    except Exception:
        return None


# ---------- YouTube ----------

def fetch_transcript(video_id: str) -> list[dict]:
    from youtube_transcript_api import YouTubeTranscriptApi

    langs = [l.strip() for l in os.environ.get("TRANSCRIPT_LANGUAGES", "en").split(",") if l.strip()]
    api = YouTubeTranscriptApi()
    try:
        fetched = api.fetch(video_id, languages=langs)
    except Exception:
        # Fall back to whatever transcript exists, in any language.
        transcripts = list(api.list(video_id))
        if not transcripts:
            raise
        fetched = transcripts[0].fetch()
    return [
        {"start": round(s.start, 2), "dur": round(s.duration, 2), "text": s.text.replace("\n", " ").strip()}
        for s in fetched
        if s.text.strip()
    ]


ISO_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")


def parse_iso_duration(value: str) -> int | None:
    """Seconds in an ISO 8601 duration such as PT1H2M3S."""
    m = ISO_DURATION_RE.match(value.strip())
    if not m or not any(m.groups()):
        return None
    h, mi, s = (int(g or 0) for g in m.groups())
    return h * 3600 + mi * 60 + s


def youtube_duration_from_html(html: str) -> int | None:
    m = re.search(r'itemprop="duration"\s+content="([^"]+)"', html)
    if m and (seconds := parse_iso_duration(m.group(1))):
        return seconds
    m = re.search(r'"lengthSeconds":"(\d+)"', html)
    return (int(m.group(1)) or None) if m else None


def fetch_youtube_duration(video_id: str) -> int | None:
    """Length of a YouTube video in seconds, read from its watch page."""
    try:
        with _client() as client:
            # SOCS skips the cookie consent page that EU visitors get instead of the video.
            resp = client.get("https://www.youtube.com/watch", params={"v": video_id}, cookies={"SOCS": "CAI"})
            resp.raise_for_status()
    except httpx.HTTPError:
        return None
    return youtube_duration_from_html(resp.text)


def transcript_duration(transcript: list[dict] | None) -> int | None:
    """Rough video length from where the transcript ends: a fallback when YouTube can't be asked."""
    if not transcript:
        return None
    last = transcript[-1]
    return round(last.get("start", 0) + last.get("dur", 0)) or None


def fetch_youtube(video_id: str) -> Extracted:
    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    title, author, thumb = watch_url, None, f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    try:
        with _client() as client:
            resp = client.get("https://www.youtube.com/oembed", params={"url": watch_url, "format": "json"})
            resp.raise_for_status()
            data = resp.json()
            title = data.get("title") or title
            author = data.get("author_name")
            thumb = data.get("thumbnail_url") or thumb
    except (httpx.HTTPError, ValueError):
        pass

    out = Extracted(
        kind="video",
        title=title,
        url=watch_url,
        author=author,
        site_name="YouTube",
        image_url=thumb,
        video_id=video_id,
    )
    try:
        out.transcript = fetch_transcript(video_id)
        out.content_text = " ".join(s["text"] for s in out.transcript)
    except Exception as exc:
        out.transcript = []
        out.transcript_error = f"{type(exc).__name__}: {str(exc).strip().splitlines()[0] if str(exc).strip() else ''}"
    out.duration = fetch_youtube_duration(video_id) or transcript_duration(out.transcript)
    return out
