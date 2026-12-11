import type { Doc, Highlight, Position } from "../api";
import type { Paintable } from "../highlighter";

export interface PendingSelection {
  text: string;
  position: Position;
  rect: DOMRect;
}

export interface BodyProps {
  doc: Doc;
  highlights: Highlight[];
  onSelection: (s: PendingSelection | null) => void;
  onMarkClick: (id: number, rect: DOMRect) => void;
  /** Called once the body has its full height, so the reader can restore scroll progress. */
  onLayout?: () => void;
}

export interface BodyHandle {
  scrollTo: (h: Highlight) => void;
}

export function paintable(highlights: Highlight[], page?: number): Paintable[] {
  return highlights
    .filter((h) => h.position.start !== undefined && h.position.end !== undefined)
    .filter((h) => page === undefined || h.position.page === page)
    .map((h) => ({ id: h.id, start: h.position.start!, end: h.position.end!, color: h.color }));
}

/** Click on a <mark> with nothing selected → open that highlight. Returns true if handled. */
export function handleMarkClick(e: React.MouseEvent, onMarkClick: BodyProps["onMarkClick"]): boolean {
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return false;
  const mark = (e.target as HTMLElement).closest<HTMLElement>("mark[data-hl]");
  if (!mark) return false;
  onMarkClick(Number(mark.dataset.hl), mark.getBoundingClientRect());
  return true;
}

export function selectionRect(): DOMRect | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const rects = sel.getRangeAt(0).getClientRects();
  return rects.length ? rects[0] : sel.getRangeAt(0).getBoundingClientRect();
}
