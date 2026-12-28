import {
  Archive,
  ArrowLeft,
  BookmarkPlus,
  BookOpen,
  ExternalLink,
  FileDown,
  FileText,
  Inbox,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Star,
  Trash2,
  Type,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  api,
  copyToClipboard,
  hostOf,
  KIND_LABEL,
  notifyChanged,
  quoteText,
  readingMinutes,
  relativeDate,
  type Color,
  type Doc,
  type Highlight,
  type Status,
} from "../api";
import Modal from "../components/Modal";
import TagInput from "../components/TagInput";
import { useHotkeys } from "../hooks";
import ArticleBody from "./ArticleBody";
import HighlightPanel from "./HighlightPanel";
import HighlightPopover from "./HighlightPopover";
import NoteBody from "./NoteBody";
import PdfBody from "./PdfBody";
import SelectionToolbar from "./SelectionToolbar";
import TextSettings, { loadTextPrefs, textPrefStyle, type TextPrefs } from "./TextSettings";
import type { BodyHandle, PendingSelection } from "./types";
import VideoBody from "./VideoBody";

interface OpenPopover {
  id: number;
  rect: DOMRect;
  focusNote?: boolean;
}

const STATUS_ACTIONS: { status: Status; label: string; key: string; Icon: typeof Inbox }[] = [
  { status: "inbox", label: "Inbox", key: "I", Icon: Inbox },
  { status: "archive", label: "Archive", key: "E", Icon: Archive },
];

export default function Reader() {
  const { id } = useParams();
  const docId = Number(id);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<Doc | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [popover, setPopover] = useState<OpenPopover | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [preview, setPreview] = useState<{ markdown: string; path: string | null } | null>(null);
  const [textPrefs, setTextPrefs] = useState<TextPrefs>(loadTextPrefs);
  const [showText, setShowText] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [focus, setFocus] = useState(false);
  const [progress, setProgress] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const body = useRef<BodyHandle>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const restored = useRef(false);

  useEffect(() => {
    setDoc(null);
    setError("");
    setProgress(0);
    restored.current = false;
    api
      .getDocument(docId)
      .then((d) => {
        setDoc(d);
        setHighlights(d.highlights);
        if (d.kind === "video") setProgress(d.progress);
        // Opening a feed item marks it as seen.
        if (!d.in_library && d.status === "inbox") {
          api
            .updateDocument(d.id, { status: "archive" })
            .then(() => notifyChanged())
            .catch(() => {});
        }
      })
      .catch((e) => setError(e.message));
  }, [docId]);

  // Focus mode hides the sidebar and highlight panel.
  useEffect(() => {
    document.body.classList.toggle("focus-mode", focus);
    return () => document.body.classList.remove("focus-mode");
  }, [focus]);

  // Jump to a highlight linked from elsewhere (?hl=ID).
  useEffect(() => {
    const hl = Number(searchParams.get("hl"));
    if (!doc || !hl) return;
    const h = highlights.find((x) => x.id === hl);
    if (h) setTimeout(() => body.current?.scrollTo(h), 300);
  }, [doc?.id, searchParams]);

  // Restore reading position once the body is laid out.
  const onLayout = useCallback(() => {
    const el = scroller.current;
    if (!el || restored.current || !doc || searchParams.get("hl")) return;
    restored.current = true;
    if (doc.progress > 0.02 && doc.progress < 0.98) {
      requestAnimationFrame(() => (el.scrollTop = doc.progress * (el.scrollHeight - el.clientHeight)));
    }
  }, [doc, searchParams]);

  // Track and save reading progress.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !doc || doc.kind === "note") return;
    let timer: ReturnType<typeof setTimeout>;
    let last = doc.progress;
    const onScroll = () => {
      setPending(null);
      setScrolled(el.scrollTop > 8);
      if (doc.kind === "video") return; // For videos progress is the time watched, see VideoBody.
      const max = el.scrollHeight - el.clientHeight;
      const p = max > 0 ? Math.min(1, el.scrollTop / max) : 0;
      setProgress(p);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (Math.abs(p - last) > 0.01) {
          last = p;
          api.updateDocument(doc.id, { progress: Number(p.toFixed(3)) }).catch(() => {});
        }
      }, 1200);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      el.removeEventListener("scroll", onScroll);
    };
  }, [doc]);

  const patchDoc = async (patch: Parameters<typeof api.updateDocument>[1]) => {
    if (!doc) return;
    try {
      const d = await api.updateDocument(doc.id, patch);
      setDoc(d);
      notifyChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const createHighlight = async (color: Color, withNote: boolean) => {
    if (!doc || !pending) return;
    const sel = pending;
    setPending(null);
    window.getSelection()?.removeAllRanges();
    try {
      const h = await api.createHighlight(doc.id, { text: sel.text, color, position: sel.position });
      setHighlights((hs) => [...hs, h]);
      // Highlighting a feed item saves it to the library (the server does the same).
      setDoc((d) => (d && !d.in_library ? { ...d, in_library: true, status: "inbox" } : d));
      if (withNote) setPopover({ id: h.id, rect: sel.rect, focusNote: true });
      notifyChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const updateHighlight = async (hid: number, patch: Partial<{ note: string; color: Color; tags: string[] }>) => {
    try {
      const h = await api.updateHighlight(hid, patch);
      setHighlights((hs) => hs.map((x) => (x.id === hid ? h : x)));
      if (patch.tags) notifyChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const deleteHighlight = async (hid: number) => {
    setPopover(null);
    await api.deleteHighlight(hid);
    setHighlights((hs) => hs.filter((x) => x.id !== hid));
    notifyChanged();
  };

  const deleteDoc = async () => {
    if (!doc || !confirm(`Delete "${doc.title}"? Its highlights will be deleted too.`)) return;
    try {
      await api.deleteDocument(doc.id);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    notifyChanged();
    navigate("/");
  };

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate("/"));

  const updatePrefs = (p: TextPrefs) => {
    setTextPrefs(p);
    localStorage.setItem("yiome:text", JSON.stringify(p));
  };

  useHotkeys((e) => {
    if (!doc) return;
    const key = e.key.toLowerCase();
    if (pending && key === "h") {
      e.preventDefault();
      createHighlight("yellow", false);
    } else if (pending && key === "n") {
      e.preventDefault();
      createHighlight("yellow", true);
    } else if (e.key === "Escape") {
      if (pending) setPending(null);
      else if (showText || showMore) {
        setShowText(false);
        setShowMore(false);
      } else if (focus) setFocus(false);
    } else if (!doc.in_library && key === "b") {
      patchDoc({ in_library: true });
    } else if (key === "e" && doc.in_library) {
      patchDoc({ status: doc.status === "archive" ? "inbox" : "archive" });
    } else if (!doc.in_library && (key === "i" || key === "s")) {
      return;
    } else if (key === "i") {
      patchDoc({ status: "inbox" });
    } else if (key === "s") {
      patchDoc({ favorite: !doc.favorite });
    } else if (key === "d") {
      if (!e.repeat) deleteDoc();
    } else if (key === "f") {
      setFocus((f) => !f);
    } else if (key === "t" && doc.kind !== "pdf" && doc.kind !== "note") {
      setShowText((v) => !v);
    } else if (key === "o" && doc.url) {
      window.open(doc.url, "_blank", "noopener,noreferrer");
    } else if (key === "u") {
      goBack();
    }
  });

  const closePopover = useCallback(() => setPopover(null), []);

  if (error && !doc)
    return (
      <div className="page">
        <div className="error">{error}</div>
      </div>
    );
  if (!doc)
    return (
      <div className="reader-loading">
        <div className="shimmer line" style={{ width: "50%", height: 28 }} />
        <div className="shimmer line" style={{ width: "30%" }} />
        <div className="shimmer block" />
      </div>
    );

  const bodyProps = {
    doc,
    highlights,
    onSelection: (s: PendingSelection | null) => {
      setPending(s);
      if (s) setPopover(null);
    },
    onMarkClick: (hid: number, rect: DOMRect) => setPopover({ id: hid, rect }),
    onLayout,
  };
  const popHl = popover ? highlights.find((h) => h.id === popover.id) : undefined;
  const source = doc.site_name ?? hostOf(doc.url);
  const canStyleText = doc.kind === "article" || doc.kind === "video";

  return (
    <div className={`reader${focus ? " focus" : ""}`} style={textPrefStyle(textPrefs)}>
      <div className="reader-scroll" ref={scroller}>
        <div className={`reader-bar${scrolled ? " scrolled" : ""}`}>
          <button className="icon-btn" onClick={goBack} title="Back (U)" aria-label="Back">
            <ArrowLeft size={17} />
          </button>
          <div className="reader-bar-title">{scrolled ? doc.title : ""}</div>
          <div className="reader-bar-actions">
            {!doc.in_library ? (
              <button className="btn primary small" onClick={() => patchDoc({ in_library: true })} title="Save to library (B)">
                <BookmarkPlus size={15} /> Save to Library
              </button>
            ) : (
            <>
            <div className="status-group" role="group" aria-label="Status">
              {STATUS_ACTIONS.map(({ status, label, key, Icon }) => (
                <button
                  key={status}
                  className={doc.status === status ? "active" : ""}
                  title={`${label} (${key})`}
                  aria-pressed={doc.status === status}
                  onClick={() => patchDoc({ status })}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <button className={`icon-btn${doc.favorite ? " on" : ""}`} title="Favorite (S)" aria-label="Favorite" onClick={() => patchDoc({ favorite: !doc.favorite })}>
              <Star size={17} fill={doc.favorite ? "currentColor" : "none"} />
            </button>
            </>
            )}
            {canStyleText && (
              <div className="anchor">
                <button className={`icon-btn${showText ? " pressed" : ""}`} title="Text settings (T)" aria-label="Text settings" onClick={() => setShowText((v) => !v)}>
                  <Type size={17} />
                </button>
                {showText && <TextSettings prefs={textPrefs} video={doc.kind === "video"} onChange={updatePrefs} onClose={() => setShowText(false)} />}
              </div>
            )}
            <button className="icon-btn" title={focus ? "Exit focus mode (F)" : "Focus mode (F)"} aria-label="Focus mode" onClick={() => setFocus((f) => !f)}>
              {focus ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
            <div className="anchor">
              <button className={`icon-btn${showMore ? " pressed" : ""}`} title="More" aria-label="More actions" onClick={() => setShowMore((v) => !v)}>
                <MoreHorizontal size={17} />
              </button>
              {showMore && (
                <div className="menu" onMouseLeave={() => setShowMore(false)}>
                  {doc.url && (
                    <a href={doc.url} target="_blank" rel="noopener noreferrer" onClick={() => setShowMore(false)}>
                      <ExternalLink size={15} /> Open original <kbd>O</kbd>
                    </a>
                  )}
                  {doc.has_file && (
                    <a href={`/api/documents/${doc.id}/file`} target="_blank" rel="noopener" onClick={() => setShowMore(false)}>
                      <FileDown size={15} /> Open PDF file
                    </a>
                  )}
                  {doc.kind === "pdf" && (
                    <button
                      onClick={() => {
                        setShowMore(false);
                        patchDoc({ is_book: !doc.is_book });
                      }}
                    >
                      {doc.is_book ? <FileText size={15} /> : <BookOpen size={15} />} {doc.is_book ? "Move to PDFs" : "Move to Books"}
                    </button>
                  )}
                  {doc.kind !== "note" && (
                    <button
                      onClick={() => {
                        setShowMore(false);
                        api.obsidianPreview(doc.id).then(setPreview);
                      }}
                    >
                      <FileDown size={15} /> Obsidian export preview
                    </button>
                  )}
                  <hr />
                  <button className="danger" onClick={deleteDoc}>
                    <Trash2 size={15} /> Delete document <kbd>D</kbd>
                  </button>
                </div>
              )}
            </div>
          </div>
          {doc.kind !== "note" && (
            <div className="reading-progress" aria-hidden>
              <div style={{ width: `${progress * 100}%` }} />
            </div>
          )}
        </div>

        <header className={`reader-head kind-${doc.kind}`}>
          <div className="reader-source">
            {doc.feed_title && !doc.in_library && <span>{doc.feed_title}</span>}
            {source && source !== doc.feed_title && <span>{source}</span>}
            {doc.kind !== "article" && <span>{doc.is_book ? "Book" : KIND_LABEL[doc.kind]}</span>}
          </div>
          {editingTitle ? (
            <input
              className="title-input"
              autoFocus
              defaultValue={doc.title}
              onBlur={(e) => {
                setEditingTitle(false);
                if (e.target.value.trim() && e.target.value !== doc.title) patchDoc({ title: e.target.value });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setEditingTitle(false);
              }}
            />
          ) : (
            <h1 className="reader-title" title="Click to rename" onClick={() => setEditingTitle(true)}>
              {doc.title || "Untitled"}
            </h1>
          )}
          <div className="reader-meta">
            {doc.author && <span>{doc.author}</span>}
            {doc.kind === "pdf" && doc.page_count ? <span>{doc.page_count} pages</span> : null}
            {doc.kind !== "video" && doc.word_count > 0 && <span>{readingMinutes(doc.word_count)} min read</span>}
            <span>
              {doc.in_library ? `Saved ${relativeDate(doc.created_at)}` : `Published ${relativeDate(doc.published_at ?? doc.created_at)}`}
            </span>
          </div>
          <TagInput value={doc.tags} onChange={(tags) => patchDoc({ tags })} />
          {error && <div className="error">{error}</div>}
        </header>

        <div className={`reader-content kind-${doc.kind}`}>
          {doc.kind === "article" && <ArticleBody ref={body} {...bodyProps} />}
          {doc.kind === "pdf" && <PdfBody ref={body} {...bodyProps} />}
          {doc.kind === "video" && (
            <VideoBody
              ref={body}
              {...bodyProps}
              onDocChange={setDoc}
              onProgress={setProgress}
              onTimeNote={async (text, time) => {
                const h = await api.createHighlight(doc.id, { text, color: "blue", position: { time } });
                setHighlights((hs) => [...hs, h]);
                notifyChanged();
              }}
            />
          )}
          {doc.kind === "note" && <NoteBody doc={doc} />}
        </div>
      </div>

      {doc.kind !== "note" && (
        <HighlightPanel
          doc={doc}
          highlights={highlights}
          onSelect={(h) => body.current?.scrollTo(h)}
          onEdit={(h, rect) => setPopover({ id: h.id, rect })}
        />
      )}

      {pending && (
        <SelectionToolbar
          rect={pending.rect}
          onHighlight={createHighlight}
          onCopy={async () => {
            await copyToClipboard(quoteText({ text: pending.text, position: pending.position } as Highlight, doc));
            setPending(null);
          }}
        />
      )}

      {popover && popHl && (
        <HighlightPopover
          key={popHl.id}
          highlight={popHl}
          doc={doc}
          anchor={popover.rect}
          focusNote={popover.focusNote}
          onUpdate={(patch) => updateHighlight(popHl.id, patch)}
          onDelete={() => deleteHighlight(popHl.id)}
          onClose={closePopover}
        />
      )}

      {preview && (
        <Modal title="Obsidian export" onClose={() => setPreview(null)} wide>
          <p className="muted small">
            {preview.path ? `File in vault: ${preview.path}` : "Not written to the vault yet (no highlights, or no vault mounted)."}
          </p>
          <pre className="md-preview">{preview.markdown}</pre>
          <div className="row end">
            <button className="btn" onClick={() => copyToClipboard(preview.markdown)}>
              Copy Markdown
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
