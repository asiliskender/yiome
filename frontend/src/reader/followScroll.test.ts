import { describe, expect, it } from "vitest";
import { ease, resumeTime, segmentAt } from "./followScroll";

const segs = [
  { start: 2, dur: 3, text: "a" },
  { start: 6, dur: 3, text: "b" },
  { start: 10, dur: 4, text: "c" },
];

describe("segmentAt", () => {
  it("finds the segment and how far through it the video is", () => {
    expect(segmentAt(segs, 6)).toEqual({ index: 1, fraction: 0 });
    expect(segmentAt(segs, 9)).toEqual({ index: 1, fraction: 0.75 });
    expect(segmentAt(segs, 12)).toEqual({ index: 2, fraction: 0.5 });
  });

  it("stays in range before the first and after the last segment", () => {
    expect(segmentAt(segs, 0)).toEqual({ index: 0, fraction: 0 });
    expect(segmentAt(segs, 99)).toEqual({ index: 2, fraction: 1 });
  });
});

describe("ease", () => {
  it("moves the same distance in one long frame as in many short ones", () => {
    let pos = 0;
    for (let i = 0; i < 10; i++) pos = ease(pos, 100, 16, 400);
    expect(pos).toBeCloseTo(ease(0, 100, 160, 400), 6);
    expect(pos).toBeGreaterThan(0);
    expect(pos).toBeLessThan(100);
  });
});

describe("resumeTime", () => {
  it("continues where the video was left", () => {
    expect(resumeTime(0.4, 994)).toBe(397);
  });

  it("starts over when barely started, finished, or of unknown length", () => {
    expect(resumeTime(0.001, 994)).toBe(0);
    expect(resumeTime(0.99, 994)).toBe(0);
    expect(resumeTime(0.4, null)).toBe(0);
  });
});
