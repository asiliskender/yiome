import { useEffect, useRef } from "react";

export interface TextPrefs {
  size: number;
  width: "narrow" | "medium" | "wide";
  font: "serif" | "sans";
}

const DEFAULTS: TextPrefs = { size: 19, width: "medium", font: "serif" };
const WIDTHS = { narrow: 600, medium: 700, wide: 840 };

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
          {(["narrow", "medium", "wide"] as const).map((w) => (
            <button key={w} className={prefs.width === w ? "active" : ""} onClick={() => onChange({ ...prefs, width: w })}>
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
