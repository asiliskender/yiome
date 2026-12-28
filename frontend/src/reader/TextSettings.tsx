import { useEffect, useRef } from "react";

type Width = "narrow" | "medium" | "wide";

export interface TextPrefs {
  size: number;
  width: Width;
  /** Width of the video page. Kept apart from articles, where long lines are harder to read. */
  videoWidth: Width;
  font: "serif" | "sans";
}

const DEFAULTS: TextPrefs = { size: 19, width: "medium", videoWidth: "medium", font: "serif" };
const WIDTHS = { narrow: 600, medium: 700, wide: 840 };

/**
 * The video column is `base` px wide on small windows and grows with the reader: up to `share` of it,
 * `max` px, or the width at which the player is `cap` high. The cap leaves room for the transcript.
 */
const VIDEO_WIDTHS = {
  narrow: { base: 600, max: 800, share: "50cqi", cap: "60vh" },
  medium: { base: 700, max: 1120, share: "65cqi", cap: "60vh" },
  wide: { base: 840, max: 1500, share: "85cqi", cap: "70vh" },
};

export function loadTextPrefs(): TextPrefs {
  try {
    const saved: Partial<TextPrefs> = JSON.parse(localStorage.getItem("yiome:text") ?? "{}");
    // Videos used to follow the article width, so start from that.
    return { ...DEFAULTS, videoWidth: saved.width ?? DEFAULTS.videoWidth, ...saved };
  } catch {
    return DEFAULTS;
  }
}

export function textPrefStyle(p: TextPrefs): React.CSSProperties {
  const video = VIDEO_WIDTHS[p.videoWidth];
  return {
    "--reader-size": `${p.size}px`,
    "--reader-width": `${WIDTHS[p.width]}px`,
    "--video-base": `${video.base}px`,
    "--video-max": `${video.max}px`,
    "--video-share": video.share,
    "--video-cap": video.cap,
    "--reader-font": p.font === "serif" ? "var(--serif)" : "var(--sans)",
  } as React.CSSProperties;
}

interface Props {
  prefs: TextPrefs;
  /** On a video, the width setting is the video's own. */
  video: boolean;
  onChange: (p: TextPrefs) => void;
  onClose: () => void;
}

export default function TextSettings({ prefs, video, onChange, onClose }: Props) {
  const widthKey = video ? "videoWidth" : "width";
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (el.current && !el.current.contains(target) && !el.current.parentElement?.contains(target)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);

  return (
    <div ref={el} className="menu text-settings">
      <div className="setting">
        <span>Font</span>
        <div className="segmented">
          {(["serif", "sans"] as const).map((f) => (
            <button key={f} className={prefs.font === f ? "active" : ""} onClick={() => onChange({ ...prefs, font: f })} style={{ fontFamily: f === "serif" ? "var(--serif)" : "var(--sans)" }}>
              {f === "serif" ? "Serif" : "Sans"}
            </button>
          ))}
        </div>
      </div>
      <div className="setting">
        <span>Size</span>
        <div className="segmented">
          <button onClick={() => onChange({ ...prefs, size: Math.max(14, prefs.size - 1) })} aria-label="Smaller text">
            A−
          </button>
          <button className="value" disabled>
            {prefs.size}
          </button>
          <button onClick={() => onChange({ ...prefs, size: Math.min(26, prefs.size + 1) })} aria-label="Larger text">
            A+
          </button>
        </div>
      </div>
      <div className="setting">
        <span>{video ? "Video width" : "Width"}</span>
        <div className="segmented">
          {(["narrow", "medium", "wide"] as const).map((w) => (
            <button key={w} className={prefs[widthKey] === w ? "active" : ""} onClick={() => onChange({ ...prefs, [widthKey]: w })}>
              {w[0].toUpperCase() + w.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <button className="link-btn muted small" onClick={() => onChange(DEFAULTS)}>
        Reset
      </button>
    </div>
  );
}
