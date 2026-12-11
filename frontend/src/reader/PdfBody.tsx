import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { paintHighlights, scrollToHighlight, selectionOffsets } from "../highlighter";
import { handleMarkClick, paintable, selectionRect, type BodyHandle, type BodyProps } from "./types";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_WIDTH = 900;

interface PageState {
  el: HTMLDivElement;
  textLayer: HTMLDivElement | null;
  rendered: boolean;
}

export default function PdfBody({ doc, highlights, onSelection, onMarkClick, onLayout, ref }: BodyProps & { ref?: Ref<BodyHandle> }) {
  const container = useRef<HTMLDivElement>(null);
  const pages = useRef<Map<number, PageState>>(new Map());
  const highlightsRef = useRef(highlights);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  highlightsRef.current = highlights;

  const paintPage = (n: number) => {
    const p = pages.current.get(n);
    if (p?.textLayer) paintHighlights(p.textLayer, paintable(highlightsRef.current, n));
  };

  // Load the document and lay out page placeholders; render pages as they scroll into view.
  useEffect(() => {
    const el = container.current!;
    let cancelled = false;
    let observer: IntersectionObserver | null = null;
    const task = pdfjs.getDocument({ url: `/api/documents/${doc.id}/file` });
    pages.current = new Map();

    (async () => {
      try {
        const pdf = await task.promise;
        if (cancelled) return;
        const width = Math.min(el.clientWidth || MAX_WIDTH, MAX_WIDTH);
        const first = await pdf.getPage(1);
        const base = first.getViewport({ scale: 1 });
        const scale = width / base.width;

        el.replaceChildren();
        for (let n = 1; n <= pdf.numPages; n++) {
          const pageEl = document.createElement("div");
          pageEl.className = "pdf-page";
          pageEl.dataset.page = String(n);
          pageEl.style.setProperty("--scale-factor", String(scale));
          // Assume the first page's size until the real page renders.
          pageEl.style.width = `${base.width * scale}px`;
          pageEl.style.height = `${base.height * scale}px`;
          const label = document.createElement("div");
          label.className = "pdf-page-label";
          label.textContent = String(n);
          pageEl.appendChild(label);
          el.appendChild(pageEl);
          pages.current.set(n, { el: pageEl, textLayer: null, rendered: false });
        }
        setLoading(false);
        onLayout?.();

        const render = async (n: number) => {
          const state = pages.current.get(n)!;
          if (state.rendered) return;
          state.rendered = true;
          const page = await pdf.getPage(n);
          if (cancelled) return;
          const viewport = page.getViewport({ scale });
          const dpr = window.devicePixelRatio || 1;
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;
          state.el.style.width = `${viewport.width}px`;
          state.el.style.height = `${viewport.height}px`;
          state.el.prepend(canvas);
          await page.render({
            canvasContext: canvas.getContext("2d")!,
            viewport,
            transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
          }).promise;

          const textDiv = document.createElement("div");
          textDiv.className = "textLayer";
          state.el.appendChild(textDiv);
          const layer = new pdfjs.TextLayer({ textContentSource: await page.getTextContent(), container: textDiv, viewport });
          await layer.render();
          if (cancelled) return;
          state.textLayer = textDiv;
          paintPage(n);
        };

        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) render(Number((entry.target as HTMLElement).dataset.page)).catch(console.error);
            }
          },
          { rootMargin: "600px 0px" },
        );
        pages.current.forEach((p) => observer!.observe(p.el));
      } catch (e) {
        if (!cancelled) {
          setError(`Could not open the PDF: ${(e as Error).message}`);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      task.destroy();
    };
  }, [doc.id]);

  useEffect(() => {
    pages.current.forEach((_, n) => paintPage(n));
  }, [highlights]);

  useImperativeHandle(
    ref,
    () => ({
      scrollTo: (h) => {
        const page = h.position.page;
        const state = page ? pages.current.get(page) : undefined;
        if (state && !scrollToHighlight(state.el, h.id)) {
          state.el.scrollIntoView({ behavior: "smooth", block: "start" });
          // The page may not be rendered yet; try again once it is.
          setTimeout(() => scrollToHighlight(state.el, h.id), 900);
        }
      },
    }),
    [],
  );

  const onMouseUp = () => {
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return onSelection(null);
      const startEl = sel.getRangeAt(0).startContainer.parentElement;
      const pageEl = startEl?.closest<HTMLElement>(".pdf-page");
      const n = Number(pageEl?.dataset.page);
      const textLayer = pages.current.get(n)?.textLayer;
      const range = textLayer ? selectionOffsets(textLayer) : null;
      const rect = selectionRect();
      onSelection(range && rect ? { text: range.text, position: { page: n, start: range.start, end: range.end }, rect } : null);
    }, 0);
  };

  return (
    <div className="pdf-wrap">
      {loading && <div className="pdf-placeholder shimmer" aria-label="Loading PDF" />}
      {error && <div className="error">{error}</div>}
      <div
        ref={container}
        className="pdf-pages"
        onMouseUp={onMouseUp}
        onClick={(e) => {
          handleMarkClick(e, onMarkClick);
        }}
      />
    </div>
  );
}
