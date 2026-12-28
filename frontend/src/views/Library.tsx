import { Archive, BookmarkPlus, BookOpen, Check, FileText, Highlighter, Inbox, LayoutGrid, LayoutList, Library as LibraryIcon, Plus, RotateCcw, Rss, Star, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, formatTime, hostOf, KIND_LABEL, libraryStatus, notifyChanged, readingMinutes, relativeDate, STATUS_LABEL, type DocSummary, type Feed, type KindFilter, type Status } from "../api";
import type { AddTab } from "../components/AddDialog";
import Cover from "../components/Cover";
import { useDebounced, useHotkeys } from "../hooks";

/** Render FTS snippet markers (\x01 … \x02) as <b> without using innerHTML. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\x01[^\x02]*\x02)/);
  return (
    <>
      {parts.map((p, i) => (p.startsWith("\x01") ? <b key={i}>{p.slice(1, -1)}</b> : <span key={i}>{p}</span>))}
    </>
  );
}

function pageTitle(params: URLSearchParams): string {
  const kind = params.get("kind") as KindFilter | null;
  const tag = params.get("tag");
  if (tag) return `#${tag}`;
  if (params.get("favorite")) return "Favorites";
  if (kind) return { article: "Articles", pdf: "PDFs", book: "Books", video: "Videos", note: "Notes" }[kind];
  return "Library";
}

function Meta({ d }: { d: DocSummary }) {
  const source = d.kind === "note" ? "Note" : d.kind === "pdf" ? (d.author ?? (d.is_book ? "Book" : "PDF")) : (d.site_name ?? hostOf(d.url));
  const parts: React.ReactNode[] = [];
  const fromFeed = !d.in_library && !!d.feed_title;
  // Feed items: the feed's name replaces the site name, which usually repeats it.
  const lead = fromFeed ? d.feed_title : source;
  if (lead) parts.push(<span key="src" className="meta-source">{lead}</span>);
  if (d.kind === "article" && d.author && d.author !== lead && !(lead ?? "").includes(d.author)) parts.push(<span key="author">{d.author}</span>);
  if (d.kind === "pdf" && d.page_count) parts.push(<span key="pages">{d.page_count} pages</span>);
  if (d.kind === "video" && d.duration) parts.push(<span key="time">{formatTime(d.duration)}</span>);
  if (d.kind !== "video" && d.word_count > 0) parts.push(<span key="time">{readingMinutes(d.word_count)} min</span>);
  parts.push(<span key="date">{relativeDate(d.in_library ? d.created_at : (d.published_at ?? d.created_at))}</span>);
  if (d.highlight_count > 0)
    parts.push(
      <span key="hl" className="meta-hl" title={`${d.highlight_count} highlights`}>
        <Highlighter size={12} /> {d.highlight_count}
      </span>,
    );
  return <div className="doc-meta">{parts}</div>;
}

function Skeleton({ grid }: { grid: boolean }) {
  return (
    <ul className={grid ? "doc-grid" : "doc-list"} aria-hidden>
      {Array.from({ length: grid ? 8 : 6 }, (_, i) => (
        <li key={i} className="doc-item skeleton">
          <div className="doc-link">
            <div className="doc-thumb shimmer" />
            <div className="doc-body">
              <div className="shimmer line" style={{ width: "55%" }} />
              <div className="shimmer line short" style={{ width: "30%" }} />
              <div className="shimmer line" style={{ width: "90%" }} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Feed tabs reuse the status column: "inbox" is new, "archive" is seen. */
const FEED_TABS: [string, string][] = [
  ["new", "New"],
  ["seen", "Seen"],
  ["all", "All"],
];
const FEED_STATUS: Record<string, Status | undefined> = { new: "inbox", seen: "archive", all: undefined };

export default function Library({ onAdd, feedMode = false }: { onAdd: (tab: AddTab) => void; feedMode?: boolean }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [q, setQ] = useState(params.get("q") ?? "");
  const debouncedQ = useDebounced(q, 250);
  const [items, setItems] = useState<DocSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  /** Matching documents under the other tab, so a search, tag or favorite there isn't missed. */
  const [elsewhere, setElsewhere] = useState(0);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(0);
  const [view, setView] = useState<"list" | "grid">(() => (localStorage.getItem("yiome:view") === "grid" ? "grid" : "list"));
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const feedTab = params.get("show") ?? "new";
  const feedId = feedMode && params.get("feed") ? Number(params.get("feed")) : undefined;
  const status = feedMode ? FEED_STATUS[feedTab] : libraryStatus(params.get("status"));
  const [feeds, setFeeds] = useState<Feed[] | null>(null);
  const kind = (params.get("kind") as KindFilter | null) ?? undefined;
  const tag = params.get("tag") ?? undefined;
  const favorite = params.get("favorite") === "1";
  const sort = params.get("sort") ?? "newest";

  // Navigating from the sidebar drops ?q=; clear the box with it.
  const urlQ = params.get("q") ?? "";
  useEffect(() => {
    if (urlQ === "") setQ("");
  }, [urlQ]);

  useEffect(() => {
    if (feedMode) api.listFeeds().then(setFeeds).catch(() => setFeeds([]));
  }, [feedMode, reload]);

  useEffect(() => {
    const onChange = () => setReload((n) => n + 1);
    window.addEventListener("yiome:changed", onChange);
    return () => window.removeEventListener("yiome:changed", onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (feedMode) return { ...(await api.listDocuments({ q: debouncedQ, status, kind, feed: true, feed_id: feedId, sort })), other: 0 };
      const filters = { q: debouncedQ, kind, tag, favorite };
      const [r, other] = await Promise.all([
        api.listDocuments({ ...filters, status, sort }),
        api.listDocuments({ ...filters, status: status === "archive" ? "inbox" : "archive", limit: 1 }),
      ]);
      return { ...r, other: other.total };
    };
    load()
      .then((r) => {
        if (cancelled) return;
        setItems(r.items);
        setTotal(r.total);
        setElsewhere(r.other);
        setError("");
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [debouncedQ, status, kind, tag, favorite, sort, reload, feedMode, feedId]);

  useEffect(() => setSelected(0), [debouncedQ, status, kind, tag, favorite, sort, feedMode, feedId]);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const update = async (doc: DocSummary, patch: { status?: Status; favorite?: boolean; is_book?: boolean }) => {
    setItems((list) => list && list.map((d) => (d.id === doc.id ? { ...d, ...patch } : d)));
    try {
      await api.updateDocument(doc.id, patch);
      if (feedMode) notifyChanged(); // new-item counts in the sidebar
      const leavesTab = !!patch.status && !!status && patch.status !== status;
      // On the PDFs or Books page, a document moved to the other shelf leaves the list.
      const leavesShelf = patch.is_book !== undefined && (kind === "pdf" || kind === "book");
      if (leavesTab || leavesShelf) {
        setItems((list) => list && list.filter((d) => d.id !== doc.id));
        setTotal((n) => n - 1);
        if (leavesTab) setElsewhere((n) => n + 1);
        // When the last row leaves, select the one above it.
        setSelected((i) => Math.max(0, Math.min(i, (items?.length ?? 0) - 2)));
      }
    } catch (e) {
      setError((e as Error).message);
      setReload((n) => n + 1);
    }
  };

  const saveToLibrary = async (doc: DocSummary) => {
    setItems((list) => list && list.filter((d) => d.id !== doc.id));
    try {
      await api.updateDocument(doc.id, { in_library: true });
      notifyChanged();
    } catch (e) {
      setError((e as Error).message);
      setReload((n) => n + 1);
    }
  };

  const remove = async (doc: DocSummary) => {
    if (doc.in_library && !confirm(`Delete "${doc.title}"? Its highlights will be deleted too.`)) return;
    try {
      await api.deleteDocument(doc.id);
    } catch (e) {
      setError((e as Error).message);
      setReload((n) => n + 1);
      return;
    }
    setItems((list) => list && list.filter((d) => d.id !== doc.id));
    // Deleting the last row selects the one above it.
    setSelected((i) => Math.max(0, Math.min(i, (items?.length ?? 0) - 2)));
    notifyChanged();
  };

  // Keep the keyboard selection visible.
  useEffect(() => {
    listRef.current?.querySelector(".doc-item.selected")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useHotkeys((e) => {
    const list = items ?? [];
    const doc = list[selected];
    const key = e.key.toLowerCase();
    if (e.key === "/") {
      e.preventDefault();
      searchRef.current?.focus();
    } else if (key === "j" || e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((i) => Math.min(i + 1, list.length - 1));
    } else if (key === "k" || e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((i) => Math.max(i - 1, 0));
    } else if (!doc) {
      return;
    } else if (e.key === "Enter" || key === "o") {
      navigate(`/doc/${doc.id}`);
    } else if (key === "e") {
      // The document leaves the tab, so holding the key must not archive the next ones too.
      if (!e.repeat) update(doc, { status: doc.status === "archive" ? "inbox" : "archive" });
    } else if (key === "d") {
      // Holding the key must not delete one item after another.
      if (!e.repeat) remove(doc);
    } else if (feedMode) {
      if (key === "b") saveToLibrary(doc);
    } else if (key === "i") {
      update(doc, { status: "inbox" });
    } else if (key === "s") {
      update(doc, { favorite: !doc.favorite });
    }
  });

  const grid = view === "grid";
  const otherTab: Status = status === "archive" ? "inbox" : "archive";
  const openOtherTab = () => setParam("status", otherTab === "inbox" ? null : otherTab);

  return (
    <div className="page">
      <header className="page-head">
        <div className="row between">
          <h1>{feedMode ? (feedId ? (feeds?.find((f) => f.id === feedId)?.title ?? "Feed") : "Feed") : pageTitle(params)}</h1>
          <div className="view-toggle" role="group" aria-label="View">
            {(["list", "grid"] as const).map((v) => (
              <button
                key={v}
                className={view === v ? "active" : ""}
                aria-pressed={view === v}
                title={v === "list" ? "List view" : "Grid view"}
                onClick={() => {
                  setView(v);
                  localStorage.setItem("yiome:view", v);
                }}
              >
                {v === "list" ? <LayoutList size={15} /> : <LayoutGrid size={15} />}
              </button>
            ))}
          </div>
        </div>
        <nav className="status-tabs">
          {feedMode
            ? FEED_TABS.map(([value, label]) => (
                <button key={value} className={feedTab === value ? "active" : ""} onClick={() => setParam("show", value === "new" ? null : value)}>
                  {label}
                </button>
              ))
            : (["inbox", "archive"] as Status[]).map((s) => (
                <button key={s} className={status === s ? "active" : ""} onClick={() => setParam("status", s === "inbox" ? null : s)}>
                  {STATUS_LABEL[s]}
                </button>
              ))}
        </nav>
        <div className="toolbar">
          <input
            ref={searchRef}
            className="search"
            type="search"
            placeholder={feedMode ? "Search feed items" : "Search titles, content, authors and highlights"}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setParam("q", e.target.value || null);
            }}
            onKeyDown={(e) => e.key === "Escape" && (e.target as HTMLInputElement).blur()}
          />
          {!params.get("kind") && (
            <select aria-label="Type" value={kind ?? ""} onChange={(e) => setParam("kind", e.target.value || null)}>
              <option value="">All types</option>
              {(["article", "pdf", "book", "video"] as KindFilter[]).map((k) => (
                <option key={k} value={k}>
                  {k === "book" ? "Book" : KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
          <select aria-label="Sort" value={sort} onChange={(e) => setParam("sort", e.target.value === "newest" ? null : e.target.value)}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            {!feedMode && <option value="updated">Recently updated</option>}
            <option value="title">Title (A–Z)</option>
            <option value="longest">Longest</option>
            <option value="shortest">Shortest</option>
          </select>
        </div>
      </header>

      {error && <div className="error">{error}</div>}

      {items === null ? (
        <Skeleton grid={grid} />
      ) : items.length === 0 && feedMode && !debouncedQ ? (
        <div className="empty-state">
          <Rss size={36} strokeWidth={1.25} />
          {feeds !== null && feeds.length === 0 ? (
            <>
              <h2>No feeds yet</h2>
              <p>Subscribe to blogs, newsletters or YouTube channels. New posts show up here; save the ones you want to keep.</p>
              <button className="btn primary" onClick={() => onAdd("feed")}>
                <Plus size={15} /> Add a feed
              </button>
            </>
          ) : (
            <>
              <h2>{feedTab === "new" ? "You're all caught up" : "Nothing here"}</h2>
              <p>New posts arrive automatically. You can also refresh feeds from Manage feeds.</p>
              <Link className="btn" to="/feeds">
                Manage feeds
              </Link>
            </>
          )}
        </div>
      ) : items.length === 0 ? (
        <div className="empty-state">
          <LibraryIcon size={36} strokeWidth={1.25} />
          {elsewhere > 0 ? (
            <>
              <h2>{debouncedQ ? `No results in ${STATUS_LABEL[status ?? "inbox"]}` : `Nothing in ${STATUS_LABEL[status ?? "inbox"]}`}</h2>
              <button className="btn" onClick={openOtherTab}>
                Show {elsewhere} in {STATUS_LABEL[otherTab]}
              </button>
            </>
          ) : debouncedQ ? (
            <>
              <h2>No results</h2>
              <p>Nothing matches “{debouncedQ}”. Try fewer or different words.</p>
            </>
          ) : kind === "book" ? (
            <>
              <h2>No books yet</h2>
              <p>Upload a PDF as a book, or move one here from PDFs with the book button on it.</p>
              <button className="btn primary" onClick={() => onAdd("pdf")}>
                <Plus size={15} /> Upload a book
              </button>
            </>
          ) : (
            <>
              <h2>Nothing here yet</h2>
              <p>Save an article, YouTube video or PDF to start reading and highlighting.</p>
              <button className="btn primary" onClick={() => onAdd("url")}>
                <Plus size={15} /> Add something
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="list-count">
            {total} {feedMode ? (total === 1 ? "item" : "items") : total === 1 ? "document" : "documents"}
            {elsewhere > 0 && (debouncedQ || tag || favorite) && (
              <>
                {" · "}
                <button className="link-btn" onClick={openOtherTab}>
                  {elsewhere} more in {STATUS_LABEL[otherTab]}
                </button>
              </>
            )}
          </div>
          <ul ref={listRef} className={grid ? "doc-grid" : "doc-list"}>
            {items.map((d, i) => (
              <li key={d.id} className={`doc-item${i === selected ? " selected" : ""}`} onMouseEnter={() => setSelected(i)}>
                <Link to={`/doc/${d.id}`} className="doc-link">
                  <div className="doc-thumb">
                    <Cover doc={d} />
                  </div>
                  <div className="doc-body">
                    <div className="doc-title">{d.title || "Untitled"}</div>
                    <Meta d={d} />
                    <p className="doc-excerpt">{d.snippet ? <Snippet text={d.snippet} /> : d.description || d.excerpt}</p>
                    {d.tags.length > 0 && (
                      <div className="chips">
                        {d.tags.map((t) => (
                          <span key={t} className="chip small">
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                    {d.progress > 0.01 && (
                      <div className="progress" aria-label={`${Math.round(d.progress * 100)}% ${d.kind === "video" ? "watched" : "read"}`}>
                        <div style={{ width: `${Math.round(d.progress * 100)}%` }} />
                      </div>
                    )}
                  </div>
                </Link>
                {feedMode ? (
                  <div className="doc-actions">
                    <button className="icon-btn" title="Save to library (B)" onClick={() => saveToLibrary(d)}>
                      <BookmarkPlus size={15} />
                    </button>
                    {d.status === "archive" ? (
                      <button className="icon-btn" title="Mark as new (E)" onClick={() => update(d, { status: "inbox" })}>
                        <RotateCcw size={15} />
                      </button>
                    ) : (
                      <button className="icon-btn" title="Mark as seen (E)" onClick={() => update(d, { status: "archive" })}>
                        <Check size={15} />
                      </button>
                    )}
                    <button className="icon-btn danger" title="Remove from feed (D)" onClick={() => remove(d)}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                ) : (
                <div className="doc-actions">
                  <button className={`icon-btn${d.favorite ? " on" : ""}`} title="Favorite (S)" onClick={() => update(d, { favorite: !d.favorite })}>
                    <Star size={15} fill={d.favorite ? "currentColor" : "none"} />
                  </button>
                  {d.kind === "pdf" && (
                    <button
                      className="icon-btn"
                      title={d.is_book ? "Move to PDFs" : "Move to Books"}
                      onClick={() => update(d, { is_book: !d.is_book })}
                    >
                      {d.is_book ? <FileText size={15} /> : <BookOpen size={15} />}
                    </button>
                  )}
                  {d.status !== "archive" ? (
                    <button className="icon-btn" title="Archive (E)" onClick={() => update(d, { status: "archive" })}>
                      <Archive size={15} />
                    </button>
                  ) : (
                    <button className="icon-btn" title="Move to inbox (I)" onClick={() => update(d, { status: "inbox" })}>
                      <Inbox size={15} />
                    </button>
                  )}
                  <button className="icon-btn danger" title="Delete (D)" onClick={() => remove(d)}>
                    <Trash2 size={15} />
                  </button>
                </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
