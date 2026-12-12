import { Archive, Clock, Highlighter, Inbox, LayoutGrid, LayoutList, Library as LibraryIcon, Plus, Star, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, hostOf, KIND_LABEL, notifyChanged, readingMinutes, relativeDate, STATUS_LABEL, type DocSummary, type Kind, type Status } from "../api";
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
  const kind = params.get("kind") as Kind | null;
  const tag = params.get("tag");
  if (tag) return `#${tag}`;
  if (params.get("favorite")) return "Favorites";
  if (kind) return { article: "Articles", pdf: "PDFs", video: "Videos", note: "Notes" }[kind];
  return "Library";
}

function Meta({ d }: { d: DocSummary }) {
  const source = d.kind === "note" ? "Note" : d.kind === "pdf" ? (d.author ?? "PDF") : (d.site_name ?? hostOf(d.url));
  const parts: React.ReactNode[] = [];
  if (source) parts.push(<span key="src" className="meta-source">{source}</span>);
  if (d.kind === "article" && d.author && d.author !== source) parts.push(<span key="author">{d.author}</span>);
  if (d.kind === "pdf" && d.page_count) parts.push(<span key="pages">{d.page_count} pages</span>);
  if (d.kind !== "video" && d.word_count > 0) parts.push(<span key="time">{readingMinutes(d.word_count)} min</span>);
  parts.push(<span key="date">{relativeDate(d.created_at)}</span>);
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

export default function Library({ onAdd }: { onAdd: () => void }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [q, setQ] = useState(params.get("q") ?? "");
  const debouncedQ = useDebounced(q, 250);
  const [items, setItems] = useState<DocSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(0);
  const [view, setView] = useState<"list" | "grid">(() => (localStorage.getItem("yiome:view") === "grid" ? "grid" : "list"));
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const status = (params.get("status") as Status | null) ?? undefined;
  const kind = (params.get("kind") as Kind | null) ?? undefined;
  const tag = params.get("tag") ?? undefined;
  const favorite = params.get("favorite") === "1";
  const sort = params.get("sort") ?? "newest";

  // Navigating from the sidebar drops ?q=; clear the box with it.
  const urlQ = params.get("q") ?? "";
  useEffect(() => {
    if (urlQ === "") setQ("");
  }, [urlQ]);

  useEffect(() => {
    const onChange = () => setReload((n) => n + 1);
    window.addEventListener("yiome:changed", onChange);
    return () => window.removeEventListener("yiome:changed", onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .listDocuments({ q: debouncedQ, status, kind, tag, favorite, sort })
      .then((r) => {
        if (cancelled) return;
        setItems(r.items);
        setTotal(r.total);
        setError("");
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [debouncedQ, status, kind, tag, favorite, sort, reload]);

  useEffect(() => setSelected(0), [debouncedQ, status, kind, tag, favorite, sort]);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const update = async (doc: DocSummary, patch: { status?: Status; favorite?: boolean }) => {
    setItems((list) => list && list.map((d) => (d.id === doc.id ? { ...d, ...patch } : d)));
    try {
      await api.updateDocument(doc.id, patch);
      if (patch.status && status && patch.status !== status) setItems((list) => list && list.filter((d) => d.id !== doc.id));
    } catch (e) {
      setError((e as Error).message);
      setReload((n) => n + 1);
    }
  };

  const remove = async (doc: DocSummary) => {
    if (!confirm(`Delete "${doc.title}"? Its highlights will be deleted too.`)) return;
    await api.deleteDocument(doc.id);
    setItems((list) => list && list.filter((d) => d.id !== doc.id));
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
      update(doc, { status: doc.status === "archive" ? "inbox" : "archive" });
    } else if (key === "l") {
      update(doc, { status: "later" });
    } else if (key === "i") {
      update(doc, { status: "inbox" });
    } else if (key === "s") {
      update(doc, { favorite: !doc.favorite });
    }
  });

  const grid = view === "grid";

  return (
    <div className="page">
      <header className="page-head">
        <div className="row between">
          <h1>{pageTitle(params)}</h1>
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
          {([undefined, "inbox", "later", "archive"] as (Status | undefined)[]).map((s) => (
            <button key={s ?? "all"} className={status === s ? "active" : ""} onClick={() => setParam("status", s ?? null)}>
              {s ? STATUS_LABEL[s] : "All"}
            </button>
          ))}
        </nav>
        <div className="toolbar">
          <input
            ref={searchRef}
            className="search"
            type="search"
            placeholder="Search titles, content, authors and highlights"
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
              {(["article", "pdf", "video"] as Kind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
          <select aria-label="Sort" value={sort} onChange={(e) => setParam("sort", e.target.value === "newest" ? null : e.target.value)}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="updated">Recently updated</option>
            <option value="title">Title (A–Z)</option>
          </select>
        </div>
      </header>

      {error && <div className="error">{error}</div>}

      {items === null ? (
        <Skeleton grid={grid} />
      ) : items.length === 0 ? (
        <div className="empty-state">
          <LibraryIcon size={36} strokeWidth={1.25} />
          {debouncedQ ? (
            <>
              <h2>No results</h2>
              <p>Nothing matches “{debouncedQ}”. Try fewer or different words.</p>
            </>
          ) : (
            <>
              <h2>Nothing here yet</h2>
              <p>Save an article, YouTube video, PDF or note to start reading and highlighting.</p>
              <button className="btn primary" onClick={onAdd}>
                <Plus size={15} /> Add something
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="list-count">
            {total} {total === 1 ? "document" : "documents"}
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
                      <div className="progress" aria-label={`${Math.round(d.progress * 100)}% read`}>
                        <div style={{ width: `${Math.round(d.progress * 100)}%` }} />
                      </div>
                    )}
                  </div>
                </Link>
                <div className="doc-actions">
                  <button className={`icon-btn${d.favorite ? " on" : ""}`} title="Favorite (S)" onClick={() => update(d, { favorite: !d.favorite })}>
                    <Star size={15} fill={d.favorite ? "currentColor" : "none"} />
                  </button>
                  {d.status !== "later" && (
                    <button className="icon-btn" title="Read later (L)" onClick={() => update(d, { status: "later" })}>
                      <Clock size={15} />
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
                  <button className="icon-btn danger" title="Delete" onClick={() => remove(d)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
