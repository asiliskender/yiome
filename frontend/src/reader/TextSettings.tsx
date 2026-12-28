import { useEffect, useRef } from "react";

/** Column widths in px, for articles and videos. */
const WIDTHS = { narrow: 600, medium: 700, wide: 840, xwide: 1100, xxwide: 1400 };
type Width = keyof typeof WIDTHS;
/** Label and full name. The keys are saved in the browser, so they stay as they are. */
const WIDTH_LABELS: [Width, string, string][] = [
  ["narrow", "S", "Small"],
  ["medium", "M", "Medium"],
  ["wide", "L", "Large"],
  ["xwide", "XL", "Extra large"],
  ["xxwide", "XXL", "Extra extra large"],
];

export interface TextPrefs {
  size: number;
  width: Width;
  font: "serif" | "sans";
}

const DEFAULTS: TextPrefs = { size: 19, width: "medium", font: "serif" };

export function loadTextPrefs(): TextPrefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("yiome:text") ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

export function textPrefStyle(p: TextPrefs): React.CSSProperties {
  return {
    "--reader-size": `${p.size}px`,
    "--reader-width": `${WIDTHS[p.width]}px`,
    // The widest columns need a taller player, or the video would stop growing.
    "--player-max-h": WIDTHS[p.width] > WIDTHS.wide ? "70vh" : "60vh",
    "--reader-font": p.font === "serif" ? "var(--serif)" : "var(--sans)",
  } as React.CSSProperties;
}

export default function TextSettings({ prefs, onChange, onClose }: { prefs: TextPrefs; onChange: (p: TextPrefs) => void; onClose: () => void }) {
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
        <span>Width</span>
        <div className="segmented">
          {WIDTH_LABELS.map(([w, label, name]) => (
            <button key={w} title={name} aria-label={name} className={prefs.width === w ? "active" : ""} onClick={() => onChange({ ...prefs, width: w })}>
              {label}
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
