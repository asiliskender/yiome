import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { api, formatTime, type Doc, type Segment } from "../api";
import { useHotkeys } from "../hooks";
import { nodeAt, paintHighlights, scrollToHighlight, selectionOffsets } from "../highlighter";
import { ease, resumeTime, segmentAt } from "./followScroll";
import { handleMarkClick, paintable, selectionRect, type BodyHandle, type BodyProps } from "./types";

/* Minimal typing for the YouTube IFrame Player API. */
interface YTPlayer {
  getCurrentTime(): number;
  getDuration(): number;
  /** -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued */
  getPlayerState(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void;
  pauseVideo(): void;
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

/** How long following waits after the reader scrolls by hand. */
const HOLD_MS = 3000;

/** How often the position in the video is saved while it plays. */
const SAVE_MS = 5000;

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
  /** How much of the video has been watched, 0 to 1. */
  onProgress: (p: number) => void;
}

export default function VideoBody({ doc, highlights, onSelection, onMarkClick, onDocChange, onTimeNote, onProgress, ref }: Props) {
  const playerEl = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const root = useRef<HTMLDivElement>(null);
  /** Following is paused until this time (performance.now()), so it never fights the reader. */
  const holdUntil = useRef(0);
  const [follow, setFollow] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [noteText, setNoteText] = useState("");
  const segs = useMemo(() => doc.transcript ?? [], [doc.transcript]);
  const html = useMemo(() => transcriptHtml(segs), [segs]);

  const resumeAt = useRef(0);

  /** The current time, or where playback will start if it hasn't yet. */
  const currentTime = (): number | undefined => {
    const p = player.current;
    if (!p?.getCurrentTime || !p.getPlayerState) return undefined;
    const state = p.getPlayerState();
    return state === -1 || state === 5 ? resumeAt.current : p.getCurrentTime();
  };

  // Load the player where the video was left, and keep saving the position while it plays.
  useEffect(() => {
    let cancelled = false;
    const last = segs[segs.length - 1];
    const start = resumeTime(doc.progress, doc.duration ?? (last && last.start + last.dur));
    resumeAt.current = start;
    loadYouTubeApi().then(() => {
      if (cancelled || !playerEl.current || !window.YT) return;
      player.current = new window.YT.Player(playerEl.current, {
        videoId: doc.video_id,
        playerVars: { rel: 0, modestbranding: 1, start },
      });
    });

    let watched = doc.progress;
    let saved = doc.progress;
    let savedAt = 0;
    const save = () => {
      if (watched === saved) return;
      saved = watched;
      savedAt = Date.now();
      api.updateDocument(doc.id, { progress: Number(watched.toFixed(5)) }).catch(() => {});
    };
    // A timer rather than animation frames, so it also runs while the tab is in the background.
    const timer = setInterval(() => {
      const p = player.current;
      const state = p?.getPlayerState?.();
      if (!p || (state !== 0 && state !== 1 && state !== 2)) return;
      const duration = p.getDuration();
      if (!duration) return;
      watched = state === 0 ? 1 : Math.min(1, p.getCurrentTime() / duration);
      onProgress(watched);
      if (state !== 1 || Date.now() - savedAt >= SAVE_MS) save();
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      save();
      player.current?.destroy();
      player.current = null;
    };
  }, [doc.id, doc.video_id]);

  useLayoutEffect(() => {
    root.current!.innerHTML = html;
  }, [html]);

  useLayoutEffect(() => {
    paintHighlights(root.current!, paintable(highlights));
  }, [highlights, html]);

  // Mark the segment being played and scroll the transcript along with the video.
  useEffect(() => {
    const scroller = root.current?.closest<HTMLElement>(".reader-scroll");
    if (!segs.length || !scroller) return;
    const els = [...root.current!.querySelectorAll<HTMLElement>(".seg")];
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let active = -1;
    let time = -1;
    let timeChangedAt = -Infinity;
    let lastFrame = performance.now();
    let pos = scroller.scrollTop;
    let raf = 0;

    // Where to scroll so that a segment sits in the middle of the space below the player.
    const targetFor = (i: number) => {
      const el = els[i];
      const covered = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
      const r = el.getBoundingClientRect();
      const middle = r.top + r.height / 2 - scroller.getBoundingClientRect().top;
      return scroller.scrollTop + middle - (covered + scroller.clientHeight) / 2;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const elapsed = Math.min(100, now - lastFrame);
      lastFrame = now;
      const t = currentTime();
      if (t === undefined) return;
      if (t !== time) {
        // The first reading is only where the player starts, not playback.
        if (time >= 0) timeChangedAt = now;
        time = t;
      }
      const { index, fraction } = segmentAt(segs, t);
      const changed = index !== active;
      if (changed) {
        els[active]?.classList.remove("active");
        els[index]?.classList.add("active");
        active = index;
      }

      // Scrolled by something else (scrollbar, keyboard): leave the page alone for a while.
      if (Math.abs(scroller.scrollTop - pos) > 2) holdUntil.current = Math.max(holdUntil.current, now + HOLD_MS);
      const sel = window.getSelection();
      const playing = now - timeChangedAt < 2000;
      if (!follow || !playing || now < holdUntil.current || (sel && !sel.isCollapsed)) {
        pos = scroller.scrollTop;
        return;
      }

      let target = targetFor(index);
      if (reduceMotion.matches) {
        if (!changed) return;
        pos = target;
      } else {
        if (index + 1 < els.length) target += (targetFor(index + 1) - target) * fraction;
        target = Math.min(Math.max(0, target), scroller.scrollHeight - scroller.clientHeight);
        pos = ease(pos, target, elapsed, 400);
      }
      scroller.scrollTop = pos;
      if (Math.abs(scroller.scrollTop - pos) > 1) pos = scroller.scrollTop;
    };
    raf = requestAnimationFrame(frame);

    const hold = () => {
      holdUntil.current = performance.now() + HOLD_MS;
    };
    scroller.addEventListener("wheel", hold, { passive: true });
    scroller.addEventListener("touchmove", hold, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      els[active]?.classList.remove("active");
      scroller.removeEventListener("wheel", hold);
      scroller.removeEventListener("touchmove", hold);
    };
  }, [segs, follow]);

  const seek = (t: number) => {
    player.current?.seekTo(t, true);
    player.current?.playVideo();
  };

  // The button last clicked with the mouse. It keeps the focus, but Space is not meant for it.
  const clicked = useRef<Element | null>(null);
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      clicked.current = (e.target as HTMLElement).closest("button, a, summary");
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Tab") clicked.current = null;
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Space plays and pauses, as on YouTube. While the player itself has focus, YouTube handles the key.
  useHotkeys((e) => {
    if (e.key !== " ") return;
    const control = (e.target as HTMLElement).closest<HTMLElement>("button, a, summary");
    if (control && control !== clicked.current) return; // Reached with the keyboard: Space presses it.
    const p = player.current;
    if (!p?.getPlayerState) return;
    e.preventDefault();
    control?.blur();
    if (e.repeat) return;
    const state = p.getPlayerState();
    if (state === 1 || state === 3) p.pauseVideo();
    else p.playVideo();
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollTo: (h) => {
        holdUntil.current = performance.now() + 1000;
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
    await onTimeNote(noteText.trim(), currentTime() ?? 0);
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
