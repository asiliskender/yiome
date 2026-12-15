import { FileText, Newspaper, PlayCircle, StickyNote } from "lucide-react";
import { useState } from "react";
import type { DocSummary, Kind } from "../api";

export const KIND_ICON: Record<Kind, typeof Newspaper> = {
  article: Newspaper,
  pdf: FileText,
  video: PlayCircle,
  note: StickyNote,
};

function hue(seed: string): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

type CoverDoc = Pick<DocSummary, "kind" | "title" | "url" | "image_url" | "site_name" | "page_count">;

/** The document's image (a PDF's first page), or a generated cover: a soft color from the site name with its favicon. */
export default function Cover({ doc }: { doc: CoverDoc }) {
  const [imageOk, setImageOk] = useState(true);
  const [faviconOk, setFaviconOk] = useState(true);

  if (doc.image_url && imageOk && doc.kind === "pdf") {
    // The first page, shown whole like a small sheet of paper on a soft backdrop.
    return (
      <div className="cover-page" style={{ "--h": hue(doc.title || "pdf") } as React.CSSProperties}>
        <img src={doc.image_url} alt="" loading="lazy" onError={() => setImageOk(false)} />
      </div>
    );
  }
  if (doc.image_url && imageOk) {
    return <img className="cover-img" src={doc.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageOk(false)} />;
  }

  const Icon = KIND_ICON[doc.kind];
  let favicon: string | null = null;
  if (doc.kind === "article" && doc.url) {
    try {
      favicon = new URL("/favicon.ico", doc.url).href;
    } catch {
      favicon = null;
    }
  }
  const label =
    doc.kind === "pdf" ? `PDF${doc.page_count ? ` · ${doc.page_count} pages` : ""}` : doc.kind === "note" ? "Note" : doc.site_name ?? "";

  return (
    <div className={`cover-gen cover-${doc.kind}`} style={{ "--h": hue(doc.site_name || doc.title || doc.kind) } as React.CSSProperties}>
      <span className="cover-badge">
        {favicon && faviconOk ? (
          <img src={favicon} alt="" referrerPolicy="no-referrer" onError={() => setFaviconOk(false)} />
        ) : (
          <Icon size={18} strokeWidth={1.75} />
        )}
      </span>
      {label && <span className="cover-label">{label}</span>}
    </div>
  );
}
