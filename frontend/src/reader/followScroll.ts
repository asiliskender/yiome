import type { Segment } from "../api";

/** Which segment is being spoken at `time`, and how far through it we are (0 to 1). */
export function segmentAt(segs: Segment[], time: number): { index: number; fraction: number } {
  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].start <= time) lo = mid;
    else hi = mid - 1;
  }
  const start = segs[lo].start;
  const end = segs[lo + 1]?.start ?? start + segs[lo].dur;
  const fraction = end > start ? (time - start) / (end - start) : 0;
  return { index: lo, fraction: Math.min(1, Math.max(0, fraction)) };
}

/** Moves `from` toward `to`, covering most of the way in `tau` ms whatever the frame rate. */
export function ease(from: number, to: number, elapsed: number, tau: number): number {
  return to + (from - to) * Math.exp(-elapsed / tau);
}
