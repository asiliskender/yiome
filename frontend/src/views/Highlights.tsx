import { Check, Copy, Highlighter, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, COLORS, copyToClipboard, formatTime, relativeDate, KIND_LABEL, notifyChanged, quoteText, type Color, type Highlight, type KindFilter, type Tag } from "../api";
import { useDebounced } from "../hooks";

export default function Highlights() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const debouncedQ = useDebounced(q, 250);
  const [items, setItems] = useState<Highlight[]>([]);
  const [total, setTotal] = useState(0);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [colCount, setColCount] = useState(3);

  const tag = params.get("tag") ?? undefined;
  const color = (params.get("color") as Color | null) ?? undefined;
  const kind = (params.get("kind") as KindFilter | null) ?? undefined;

  useEffect(() => {
    api.listTags().then(setTags).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listHighlights({ q: debouncedQ, tag, color, kind })
      .then((r) => {
        if (cancelled) return;
        setItems(r.items);
        setTotal(r.total);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [debouncedQ, tag, color, kind]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      setColCount(w >= 900 ? 3 : w >= 560 ? 2 : 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const columns = useMemo(() => toColumns(items, colCount), [items, colCount]);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const remove = async (h: Highlight) => {
    if (!confirm("Delete this highlight?")) return;
    await api.deleteHighlight(h.id);
    setItems((list) => list.filter((x) => x.id !== h.id));
    notifyChanged();
  };

  const filtered = Boolean(q || tag || color || kind);
  const kinds: (KindFilter | undefined)[] = [undefined, "article", "pdf", "book", "video"];

  return (
    <div className="page">
      <header className="page-head">
        <h1>Highlights</h1>
        <div className="toolbar">
          <input className="search hl-search" type="search" placeholder="Search highlights and notes…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="pill-row" role="group" aria-label="Source type">
            {kinds.map((k) => (
              <button key={k ?? "all"} className={`pill${kind === k ? " on" : ""}`} aria-pressed={kind === k} onClick={() => setParam("kind", k ?? null)}>
                {k === "book" ? "Books" : k ? `${KIND_LABEL[k]}s` : "All"}
              </button>
            ))}
          </div>
          <span className="toolbar-spacer" />
          {tags.length > 0 && (
            <select aria-label="Tag" value={tag ?? ""} onChange={(e) => setParam("tag", e.target.value || null)}>
              <option value="">All tags</option>
              {tags.map((t) => (
                <option key={t.id} value={t.name}>
                  #{t.name}
                </option>
              ))}
            </select>
          )}
          <div className="color-row small" role="group" aria-label="Color">
            {COLORS.map((c) => (
              <button
                key={c}
                className={`swatch hl-${c}${color === c ? " selected" : ""}`}
                aria-label={c}
                title={`Only ${c}`}
                aria-pressed={color === c}
                onClick={() => setParam("color", color === c ? null : c)}
              />
            ))}
          </div>
        </div>
      </header>

      <div className="muted small">{loading ? "Loading…" : `${total} ${total === 1 ? "highlight" : "highlights"}`}</div>

      <div className="quote-grid" ref={gridRef}>
        {columns.map((col, i) => (
          <div key={i} className="quote-col">
            {col.map((h) => (
              <article key={h.id} className="quote-card">
                <span className={`quote-mark qm-${h.color}`} aria-hidden="true">
                  “
                </span>
                <blockquote>{h.text}</blockquote>
                {h.note && <p className="quote-note">{h.note}</p>}
                {h.tags.length > 0 && (
                  <div className="chips">
                    {h.tags.map((t) => (
                      <span key={t} className="chip small">
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
                <footer className="quote-foot">
                  <Link className="quote-src" to={`/doc/${h.document_id}?hl=${h.id}`} title={h.doc_title}>
                    {h.doc_title}
                  </Link>
                  <span className="quote-meta">
                    {h.doc_kind === "video" && h.position.time !== undefined && <>· {formatTime(h.position.time)} </>}
                    {h.doc_kind === "pdf" && h.position.page && <>· p. {h.position.page} </>}· {relativeDate(h.created_at)}
                  </span>
                  <span className="quote-actions">
                    <button
                      className="icon-btn"
                      title={copied === h.id ? "Copied" : "Copy"}
                      aria-label="Copy"
                      onClick={async () => {
                        await copyToClipboard(quoteText(h));
                        setCopied(h.id);
                        setTimeout(() => setCopied(null), 1500);
                      }}
                    >
                      {copied === h.id ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                    <button className="icon-btn danger" title="Delete" aria-label="Delete" onClick={() => remove(h)}>
                      <Trash2 size={14} />
                    </button>
                  </span>
                </footer>
              </article>
            ))}
          </div>
        ))}
      </div>
      {!loading && items.length === 0 && (
        <div className="empty-state">
          <Highlighter size={36} strokeWidth={1.25} />
          <h2>{filtered ? "No matching highlights" : "No highlights yet"}</h2>
          <p>{filtered ? "Try a different search or filter." : "Open a document and select some text to start."}</p>
        </div>
      )}
    </div>
  );
}

/** Splits highlights into columns, newest first, always adding to the shortest column so cards read left to right. */
function toColumns(items: Highlight[], count: number): Highlight[][] {
  const cols: Highlight[][] = Array.from({ length: count }, () => []);
  const heights = new Array(count).fill(0);
  for (const h of items) {
    let i = 0;
    for (let j = 1; j < count; j++) if (heights[j] < heights[i]) i = j;
    cols[i].push(h);
    heights[i] += 120 + h.text.length + h.note.length * 0.8 + (h.tags.length ? 24 : 0);
  }
  return cols;
}
