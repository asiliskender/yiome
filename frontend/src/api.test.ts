import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatTime, hostOf, libraryStatus, quoteText, readingMinutes, relativeDate, type Highlight } from "./api";

describe("formatTime", () => {
  it("shows minutes and seconds, and hours when needed", () => {
    expect(formatTime(5)).toBe("0:05");
    expect(formatTime(125.9)).toBe("2:05");
    expect(formatTime(3725)).toBe("1:02:05");
  });
});

describe("readingMinutes", () => {
  it("is never less than a minute", () => {
    expect(readingMinutes(0)).toBe(1);
    expect(readingMinutes(2200)).toBe(10);
  });
});

describe("hostOf", () => {
  it("drops www and survives bad input", () => {
    expect(hostOf("https://www.example.com/a")).toBe("example.com");
    expect(hostOf("not a url")).toBeNull();
    expect(hostOf(null)).toBeNull();
  });
});

describe("libraryStatus", () => {
  it("opens on the inbox unless the archive is asked for", () => {
    expect(libraryStatus(null)).toBe("inbox");
    expect(libraryStatus("inbox")).toBe("inbox");
    expect(libraryStatus("archive")).toBe("archive");
    expect(libraryStatus("later")).toBe("inbox");
  });
});

describe("relativeDate", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("counts up from just now to days", () => {
    expect(relativeDate("2026-12-12T11:59:30Z")).toBe("just now");
    expect(relativeDate("2026-12-12T11:55:00Z")).toBe("5m ago");
    expect(relativeDate("2026-12-12T09:00:00Z")).toBe("3h ago");
    expect(relativeDate("2026-12-10T12:00:00Z")).toBe("2d ago");
  });

  it("falls back to a date after a week, with the year only when it differs", () => {
    expect(relativeDate("2026-11-01T12:00:00Z")).toBe("1 Nov");
    expect(relativeDate("2025-11-01T12:00:00Z")).toBe("1 Nov 2025");
  });
});

describe("quoteText", () => {
  const base = { id: 1, document_id: 1, note: "", color: "yellow", tags: [], created_at: "" } as unknown as Highlight;

  it("quotes an article with its author, title and link", () => {
    const h = { ...base, text: " A line. ", position: {} } as Highlight;
    const doc = { title: "Essay", author: "Ada", url: "https://example.com/e", kind: "article" as const };
    expect(quoteText(h, doc)).toBe("“A line.”\n— Ada, Essay (https://example.com/e)");
  });

  it("links videos to the moment of the highlight", () => {
    const h = { ...base, text: "Said this", position: { time: 75.4 } } as Highlight;
    const doc = { title: "Talk", author: null, url: "https://youtu.be/abc", kind: "video" as const, video_id: "abc" };
    expect(quoteText(h, doc)).toBe("“Said this”\n— Talk @ 1:15 (https://www.youtube.com/watch?v=abc&t=75s)");
  });

  it("adds the page number for PDFs", () => {
    const h = { ...base, text: "Result", position: { page: 4 } } as Highlight;
    const doc = { title: "Paper", author: null, url: null, kind: "pdf" as const };
    expect(quoteText(h, doc)).toBe("“Result”\n— Paper, p. 4");
  });
});
