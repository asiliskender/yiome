import { Check, Copy, Highlighter, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, COLORS, copyToClipboard, formatTime, relativeDate, KIND_LABEL, notifyChanged, quoteText, type Color, type Highlight, type Kind, type Tag } from "../api";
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

  const tag = params.get("tag") ?? undefined;
  const color = (params.get("color") as Color | null) ?? undefined;
  const kind = (params.get("kind") as Kind | null) ?? undefined;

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

  return (
    <div className="page">
      <header className="page-head">
        <h1>Highlights &amp; quotes</h1>
        <div className="toolbar">
          <input className="search" type="search" placeholder="Search highlights and notes…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="Tag" value={tag ?? ""} onChange={(e) => setParam("tag", e.target.value || null)}>
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.name}>
                #{t.name}
              </option>
            ))}
          </select>
          <select aria-label="Type" value={kind ?? ""} onChange={(e) => setParam("kind", e.target.value || null)}>
            <option value="">All sources</option>
            {(["article", "pdf", "video"] as Kind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <div className="color-row" role="group" aria-label="Color">
            {COLORS.map((c) => (
              <button
                key={c}
                className={`swatch hl-${c}${color === c ? " selected" : ""}`}
                aria-label={c}
                aria-pressed={color === c}
                onClick={() => setParam("color", color === c ? null : c)}
              />
            ))}
          </div>
        </div>
      </header>

      <div className="muted small">{loading ? "Loading…" : `${total} highlights`}</div>

      <ul className="quote-list">
        {items.map((h) => (
          <li key={h.id} className={`quote-card hl-border-${h.color}`}>
            <blockquote>{h.text}</blockquote>
            {h.note && <p className="hl-note">{h.note}</p>}
            <div className="row between wrap">
              <div className="quote-source">
                <Link to={`/doc/${h.document_id}?hl=${h.id}`}>{h.doc_title}</Link>
                {h.doc_author && <span className="muted"> · {h.doc_author}</span>}
                {h.doc_kind === "video" && h.position.time !== undefined && <span className="muted"> · {formatTime(h.position.time)}</span>}
                {h.doc_kind === "pdf" && h.position.page && <span className="muted"> · p. {h.position.page}</span>}
                <span className="muted"> · {relativeDate(h.created_at)}</span>
              </div>
              <div className="row gap">
                {h.tags.map((t) => (
                  <span key={t} className="chip small">
                    #{t}
                  </span>
                ))}
                <button
                  className="btn small"
                  onClick={async () => {
                    await copyToClipboard(quoteText(h));
                    setCopied(h.id);
                    setTimeout(() => setCopied(null), 1500);
                  }}
                >
                  {copied === h.id ? (
                    <>
                      <Check size={13} /> Copied
                    </>
                  ) : (
                    <>
                      <Copy size={13} /> Copy
                    </>
                  )}
                </button>
                <button className="icon-btn danger" title="Delete" onClick={() => remove(h)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {!loading && items.length === 0 && (
        <div className="empty-state">
          <Highlighter size={36} strokeWidth={1.25} />
          <h2>{q ? "No matching highlights" : "No highlights yet"}</h2>
          <p>{q ? "Try different words." : "Open a document and select some text to start."}</p>
        </div>
      )}
    </div>
  );
}
