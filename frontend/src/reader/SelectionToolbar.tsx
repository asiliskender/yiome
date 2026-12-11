import { Copy, MessageSquarePlus } from "lucide-react";
import { COLORS, type Color } from "../api";
import { placeNear } from "./HighlightPopover";

interface Props {
  rect: DOMRect;
  onHighlight: (color: Color, withNote: boolean) => void;
  onCopy: () => void;
}

export default function SelectionToolbar({ rect, onHighlight, onCopy }: Props) {
  const { left, top } = placeNear(rect, 290, 44);
  return (
    <div
      className="sel-toolbar"
      style={{ left, top }}
      // Keep the text selection alive while clicking the toolbar.
      onMouseDown={(e) => e.preventDefault()}
    >
      {COLORS.map((c) => (
        <button key={c} className={`swatch hl-${c}`} title={`Highlight (${c})`} aria-label={`Highlight ${c}`} onClick={() => onHighlight(c, false)} />
      ))}
      <span className="sep" />
      <button className="btn small" title="Highlight + note (N)" onClick={() => onHighlight("yellow", true)}>
        <MessageSquarePlus size={14} /> Note
      </button>
      <button className="btn small" title="Copy as quote" aria-label="Copy as quote" onClick={onCopy}>
        <Copy size={14} />
      </button>
    </div>
  );
}
