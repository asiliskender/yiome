import { afterEach, describe, expect, it, vi } from "vitest";
import { loadTextPrefs, textPrefStyle } from "./TextSettings";

const saved = (value: string | null) => vi.stubGlobal("localStorage", { getItem: () => value });

afterEach(() => vi.unstubAllGlobals());

describe("loadTextPrefs", () => {
  it("uses the defaults when nothing is saved", () => {
    saved(null);
    expect(loadTextPrefs()).toEqual({ size: 19, width: "medium", videoWidth: "medium", font: "serif" });
  });

  it("starts the video width from a width saved before videos had their own", () => {
    saved('{"size":20,"width":"wide","font":"sans"}');
    expect(loadTextPrefs()).toEqual({ size: 20, width: "wide", videoWidth: "wide", font: "sans" });
  });

  it("keeps the two widths apart once both are saved", () => {
    saved('{"width":"narrow","videoWidth":"wide"}');
    const prefs = loadTextPrefs();
    expect(prefs).toMatchObject({ width: "narrow", videoWidth: "wide" });
    expect(textPrefStyle(prefs)).toMatchObject({ "--reader-width": "600px", "--video-base": "840px" });
  });
});
