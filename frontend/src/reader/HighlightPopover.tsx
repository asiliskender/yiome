import { Check, Copy, Trash2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { COLORS, copyToClipboard, quoteText, type Color, type Doc, type Highlight } from "../api";
import TagInput from "../components/TagInput";

interface Props {
  highlight: Highlight;
  doc: Doc;
  anchor: DOMRect;
  focusNote?: boolean;
  onUpdate: (patch: Partial<{ note: string; color: Color; tags: string[] }>) => Promise<void>;
  onDelete: () => void;
  onClose: () => void;
}

export function placeNear(anchor: DOMRect, width: number, height: number) {
  const margin = 8;
  const left = Math.min(Math.max(margin, anchor.left), window.innerWidth - width - margin);
  const below = anchor.bottom + margin;
  const top = below + height < window.innerHeight ? below : Math.max(margin, anchor.top - height - margin);
  return { left, top };
}

export default function HighlightPopover({ highlight, doc, anchor, focusNote, onUpdate, onDelete, onClose }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState(highlight.note);
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + 8 });
  const [copied, setCopied] = useState(false);

  useLayoutEffect(() => {
    const r = el.current!.getBoundingClientRect();
    setPos(placeNear(anchor, r.width, r.height));
  }, [anchor]);

  useEffect(() => setNote(highlight.note), [highlight.id, highlight.note]);

  // Save a pending note edit when the popover goes away.
  const noteRef = useRef(note);
  noteRef.current = note;
  useEffect(
    () => () => {
      if (noteRef.current !== highlight.note) onUpdate({ note: noteRef.current });
    },
    [highlight.id],
  );

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (el.current && !el.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div ref={el} className="popover" style={{ left: pos.left, top: pos.top }} role="dialog" aria-label="Highlight">
      <div className="row between">
        <div className="color-row">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`swatch hl-${c}${highlight.color === c ? " selected" : ""}`}
              aria-label={c}
              onClick={() => onUpdate({ color: c })}
            />
          ))}
        </div>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <textarea
        className="note-input"
        autoFocus={focusNote}
        placeholder="Add a note…"
        value={note}
        rows={3}
        onChange={(e) => setNote(e.target.value)}
        onBlur={() => note !== highlight.note && onUpdate({ note })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            onUpdate({ note }).then(onClose);
          }
        }}
      />
      <TagInput value={highlight.tags} onChange={(tags) => onUpdate({ tags })} placeholder="Highlight tags…" />
      <div className="row between">
        <button
          className="btn small"
          onClick={async () => {
            await copyToClipboard(quoteText(highlight, doc));
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? (
            <>
              <Check size={14} /> Copied
            </>
          ) : (
            <>
              <Copy size={14} /> Copy quote
            </>
          )}
        </button>
        <button className="btn small danger" onClick={onDelete}>
          <Trash2 size={14} /> Delete
        </button>
      </div>
    </div>
  );
}
