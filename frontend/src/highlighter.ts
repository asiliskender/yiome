/**
 * Highlights are stored as character offsets into the text content of a container
 * (an article body, a transcript, or one PDF page's text layer). Rendering wraps
 * those ranges in <mark data-hl="id"> elements; clearing unwraps them again, which
 * leaves the text content (and so all offsets) unchanged.
 */
import type { Color } from "./api";

export interface OffsetRange {
  start: number;
  end: number;
  text: string;
}

export interface Paintable {
  id: number;
  start: number;
  end: number;
  color: Color;
}

function textNodes(root: Node): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/** The current selection as offsets within `root`, clipped to it. Null if nothing usable is selected. */
export function selectionOffsets(root: HTMLElement): OffsetRange | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0).cloneRange();
  if (!root.contains(range.startContainer)) return null;
  if (!root.contains(range.endContainer)) range.setEnd(root, root.childNodes.length);

  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  let start = before.toString().length;
  let text = range.toString();

  const lead = text.length - text.trimStart().length;
  text = text.trim();
  if (!text) return null;
  start += lead;
  return { start, end: start + text.length, text };
}

/** Text node + offset at a character position, for finding what element a highlight starts in. */
export function nodeAt(root: HTMLElement, offset: number): Text | null {
  let pos = 0;
  for (const node of textNodes(root)) {
    const len = node.data.length;
    if (offset < pos + len) return node;
    pos += len;
  }
  return null;
}

function wrap(root: HTMLElement, hl: Paintable) {
  let pos = 0;
  for (const node of textNodes(root)) {
    const len = node.data.length;
    const nodeStart = pos;
    pos += len;
    if (pos <= hl.start) continue;
    if (nodeStart >= hl.end) break;

    const s = Math.max(hl.start, nodeStart) - nodeStart;
    const e = Math.min(hl.end, pos) - nodeStart;
    // Whitespace between block elements (e.g. between <li>s) can't hold an inline mark.
    if (!node.data.slice(s, e).trim()) continue;

    let target = node;
    if (s > 0) target = target.splitText(s);
    if (e - s < target.data.length) target.splitText(e - s);
    const mark = document.createElement("mark");
    mark.dataset.hl = String(hl.id);
    mark.className = `hl hl-${hl.color}`;
    target.parentNode!.insertBefore(mark, target);
    mark.appendChild(target);
  }
}

export function clearHighlights(root: HTMLElement) {
  root.querySelectorAll("mark[data-hl]").forEach((m) => m.replaceWith(...Array.from(m.childNodes)));
  root.normalize();
}

export function paintHighlights(root: HTMLElement, highlights: Paintable[]) {
  clearHighlights(root);
  for (const hl of highlights) {
    if (hl.end > hl.start) wrap(root, hl);
  }
}

export function scrollToHighlight(root: ParentNode, id: number): boolean {
  const mark = root.querySelector<HTMLElement>(`mark[data-hl="${id}"]`);
  if (!mark) return false;
  mark.scrollIntoView({ behavior: "smooth", block: "center" });
  root.querySelectorAll(`mark[data-hl="${id}"]`).forEach((m) => {
    m.classList.remove("flash");
    void (m as HTMLElement).offsetWidth;
    m.classList.add("flash");
  });
  return true;
}
