/**
 * Pixel-art wordmark. Each character of a bitmap row is one pixel:
 * "." is transparent, "k" is ink and "y" is the highlighter yellow (the dot of the i).
 */

type Bitmap = string[];

// Lowercase glyphs on a 9-row grid: rows 2–6 are x-height, 7–8 the descender.
export const GLYPHS: Record<string, Bitmap> = {
  y: [".....", ".....", "k...k", "k...k", "k...k", "k..kk", ".kk.k", "....k", ".kkk."],
  i: ["y..", "...", "kk.", ".k.", ".k.", ".k.", "kkk", "...", "..."],
  o: [".....", ".....", ".kkk.", "k...k", "k...k", "k...k", ".kkk.", ".....", "....."],
  m: [".....", ".....", "kkkk.", "k.k.k", "k.k.k", "k.k.k", "k.k.k", ".....", "....."],
  e: [".....", ".....", ".kkk.", "k...k", "kkkkk", "k....", ".kkk.", ".....", "....."],
};

export function wordBitmap(word: string): Bitmap {
  const rows = Array.from({ length: 9 }, () => "");
  [...word].forEach((ch, i) => {
    const g = GLYPHS[ch];
    rows.forEach((_, r) => (rows[r] += (i ? "." : "") + g[r]));
  });
  return rows;
}

const PALETTE: Record<string, string> = { k: "var(--text)", y: "#fab005" };

export default function PixelLogo({ size = 4 }: { size?: number }) {
  const bitmap = wordBitmap("yiome");
  const w = bitmap[0].length;
  const h = bitmap.length;
  const paths: Record<string, string> = {};
  bitmap.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (PALETTE[c]) paths[c] = (paths[c] ?? "") + `M${x} ${y}h1v1h-1z`;
    }),
  );
  return (
    <svg className="pixel-logo" width={w * size} height={h * size} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" role="img" aria-label="yiome">
      {Object.entries(paths).map(([c, d]) => (
        <path key={c} d={d} fill={PALETTE[c]} />
      ))}
    </svg>
  );
}
