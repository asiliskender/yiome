import { Highlighter, Pencil, Play } from "lucide-react";
import { formatTime, type Doc, type Highlight } from "../api";

interface Props {
  doc: Doc;
  highlights: Highlight[];
  onSelect: (h: Highlight) => void;
  onEdit: (h: Highlight, rect: DOMRect) => void;
}

export function readingOrder(hs: Highlight[]): Highlight[] {
  const key = (h: Highlight) => [h.position.page ?? 0, h.position.time ?? 0, h.position.start ?? 0, h.id];
  return [...hs].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
}

export default function HighlightPanel({ doc, highlights, onSelect, onEdit }: Props) {
  const sorted = readingOrder(highlights);
  return (
    <aside className="hl-panel">
      <div className="hl-panel-head">
        <h3>Highlights</h3>
        <span className="muted small">{highlights.length}</span>
      </div>
      {sorted.length === 0 && (
        <div className="panel-empty">
          <Highlighter size={28} strokeWidth={1.25} />
          <p>Select any passage and pick a color to highlight it.</p>
          <p className="small">
            <kbd>H</kbd> highlight · <kbd>N</kbd> highlight with a note
          </p>
        </div>
      )}
      <ul>
        {sorted.map((h) => (
          <li key={h.id} className="quote-card compact" onClick={() => onSelect(h)}>
            <div className="quote-head">
              <span className={`quote-mark qm-${h.color}`} aria-hidden="true">
                “
              </span>
              {doc.kind === "pdf" && h.position.page && <span className="quote-meta">p. {h.position.page}</span>}
              {doc.kind === "video" && h.position.time !== undefined && (
                <span className="quote-meta quote-time">
                  <Play size={10} /> {formatTime(h.position.time)}
                </span>
              )}
              <span className="quote-actions">
                <button
                  className="icon-btn"
                  title="Edit"
                  aria-label="Edit"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(h, (e.currentTarget as HTMLElement).getBoundingClientRect());
                  }}
                >
                  <Pencil size={14} />
                </button>
              </span>
            </div>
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
          </li>
        ))}
      </ul>
    </aside>
  );
}
