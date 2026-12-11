import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { api, formatTime, type Doc, type Segment } from "../api";
import { nodeAt, paintHighlights, scrollToHighlight, selectionOffsets } from "../highlighter";
import { handleMarkClick, paintable, selectionRect, type BodyHandle, type BodyProps } from "./types";

/* Minimal typing for the YouTube IFrame Player API. */
interface YTPlayer {
  getCurrentTime(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  destroy(): void;
}
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: object) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytReady: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  ytReady ??= new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
  return ytReady;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Segments grouped into ~30 second paragraphs. Timestamps are CSS-only so they never count as text. */
function transcriptHtml(segs: Segment[]): string {
  let html = "";
  let paraStart = -Infinity;
  segs.forEach((s, i) => {
    if (s.start - paraStart >= 30) {
      if (html) html += "</p>";
      html += `<p class="tp" data-ts="${formatTime(s.start)}" data-t="${s.start}">`;
      paraStart = s.start;
    } else {
      html += " ";
    }
    html += `<span class="seg" data-i="${i}" data-start="${s.start}">${esc(s.text)}</span>`;
  });
  return html ? html + "</p>" : "";
}

interface Props extends BodyProps {
  ref?: Ref<BodyHandle>;
  onDocChange: (d: Doc) => void;
  onTimeNote: (text: string, time: number) => Promise<void>;
}

export default function VideoBody({ doc, highlights, onSelection, onMarkClick, onDocChange, onTimeNote, ref }: Props) {
  const playerEl = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [noteText, setNoteText] = useState("");
  const segs = useMemo(() => doc.transcript ?? [], [doc.transcript]);
  const html = useMemo(() => transcriptHtml(segs), [segs]);

  useEffect(() => {
    let cancelled = false;
    loadYouTubeApi().then(() => {
      if (cancelled || !playerEl.current || !window.YT) return;
      player.current = new window.YT.Player(playerEl.current, {
        videoId: doc.video_id,
        playerVars: { rel: 0, modestbranding: 1 },
      });
    });
    return () => {
      cancelled = true;
      player.current?.destroy();
      player.current = null;
    };
  }, [doc.video_id]);

  useLayoutEffect(() => {
    root.current!.innerHTML = html;
  }, [html]);

  useLayoutEffect(() => {
    paintHighlights(root.current!, paintable(highlights));
  }, [highlights, html]);

  // Mark the segment being played and keep it in view.
  useEffect(() => {
    if (!segs.length) return;
    let last = -1;
    const timer = setInterval(() => {
      const p = player.current;
      if (!p?.getCurrentTime) return;
      const t = p.getCurrentTime();
      let lo = 0;
      let hi = segs.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (segs[mid].start <= t) lo = mid;
        else hi = mid - 1;
      }
      if (lo === last) return;
      root.current?.querySelector(`.seg[data-i="${last}"]`)?.classList.remove("active");
      const el = root.current?.querySelector<HTMLElement>(`.seg[data-i="${lo}"]`);
      el?.classList.add("active");
      last = lo;
      const sel = window.getSelection();
      if (follow && el && (!sel || sel.isCollapsed)) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 500);
    return () => clearInterval(timer);
  }, [segs, follow]);

  const seek = (t: number) => {
    player.current?.seekTo(t, true);
    player.current?.playVideo();
  };

  useImperativeHandle(
    ref,
    () => ({
      scrollTo: (h) => {
        scrollToHighlight(root.current!, h.id);
        if (h.position.time !== undefined) seek(h.position.time);
      },
    }),
    [],
  );

  const timeAt = (offset: number): number => {
    const node = nodeAt(root.current!, offset);
    const el = node?.parentElement;
    const seg = el?.closest<HTMLElement>(".seg") ?? el?.querySelector<HTMLElement>(".seg");
    return seg ? Number(seg.dataset.start) : 0;
  };

  const onMouseUp = () => {
    setTimeout(() => {
      const range = selectionOffsets(root.current!);
      const rect = selectionRect();
      onSelection(
        range && rect ? { text: range.text, position: { start: range.start, end: range.end, time: timeAt(range.start) }, rect } : null,
      );
    }, 0);
  };

  const onClick = (e: React.MouseEvent) => {
    if (handleMarkClick(e, onMarkClick)) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const seg = (e.target as HTMLElement).closest<HTMLElement>(".seg");
    if (seg) seek(Number(seg.dataset.start));
  };

  const retry = async () => {
    setRetrying(true);
    try {
      onDocChange(await api.refetchTranscript(doc.id));
    } finally {
      setRetrying(false);
    }
  };

  const addTimeNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    await onTimeNote(noteText.trim(), player.current?.getCurrentTime?.() ?? 0);
    setNoteText("");
  };

  return (
    <div className="video-body">
      <div className="video-frame">
        <div ref={playerEl} />
      </div>

      <form className="time-note" onSubmit={addTimeNote}>
        <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add a note at the current moment…" />
        <button className="btn" type="submit" disabled={!noteText.trim()}>
          Add
        </button>
      </form>

      <div className="transcript-head">
        <h3>Transcript</h3>
        {segs.length > 0 && (
          <label className="muted small">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow video
          </label>
        )}
      </div>
      {segs.length === 0 && (
        <div className="notice">
          No transcript could be fetched for this video.
          {doc.transcript_error && <div className="muted small">{doc.transcript_error}</div>}
          <button className="btn" onClick={retry} disabled={retrying}>
            {retrying ? "Retrying…" : "Try again"}
          </button>
        </div>
      )}
      <div ref={root} className="transcript prose reading" onMouseUp={onMouseUp} onClick={onClick} />
    </div>
  );
}
