import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { paintHighlights, scrollToHighlight, selectionOffsets } from "../highlighter";
import { handleMarkClick, paintable, selectionRect, type BodyHandle, type BodyProps } from "./types";

export default function ArticleBody({ doc, highlights, onSelection, onMarkClick, onLayout, ref }: BodyProps & { ref?: Ref<BodyHandle> }) {
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    root.current!.innerHTML = doc.content_html ?? "";
    onLayout?.();
  }, [doc.content_html]);

  useLayoutEffect(() => {
    paintHighlights(root.current!, paintable(highlights));
  }, [highlights, doc.content_html]);

  useImperativeHandle(ref, () => ({ scrollTo: (h) => scrollToHighlight(root.current!, h.id) }), []);

  const onMouseUp = () => {
    // Let the browser finish updating the selection first.
    setTimeout(() => {
      const range = selectionOffsets(root.current!);
      const rect = selectionRect();
      onSelection(range && rect ? { text: range.text, position: { start: range.start, end: range.end }, rect } : null);
    }, 0);
  };

  const onClick = (e: React.MouseEvent) => {
    if (handleMarkClick(e, onMarkClick)) return;
    const link = (e.target as HTMLElement).closest("a");
    if (link?.href) {
      e.preventDefault();
      window.open(link.href, "_blank", "noopener,noreferrer");
    }
  };

  return <div ref={root} className="article-body prose reading" onMouseUp={onMouseUp} onClick={onClick} />;
}
