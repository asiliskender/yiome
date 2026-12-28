export type Kind = "article" | "note" | "pdf" | "video";
/** What lists filter on: the kinds, plus Books, which are PDFs on their own shelf. */
export type KindFilter = Kind | "book";
export type Status = "inbox" | "archive";
export type Color = "yellow" | "green" | "blue" | "pink" | "purple";

export const COLORS: Color[] = ["yellow", "green", "blue", "pink", "purple"];

export const KIND_LABEL: Record<Kind, string> = {
  article: "Article",
  note: "Note",
  pdf: "PDF",
  video: "Video",
};

export const STATUS_LABEL: Record<Status, string> = {
  inbox: "Inbox",
  archive: "Archive",
};

/** The library tab from ?status=. Inbox is the default; there is no tab for both. */
export function libraryStatus(param: string | null): Status {
  return param === "archive" ? "archive" : "inbox";
}

export interface Position {
  start?: number;
  end?: number;
  page?: number;
  time?: number;
}

export interface Highlight {
  id: number;
  document_id: number;
  text: string;
  note: string;
  color: Color;
  position: Position;
  tags: string[];
  created_at: string;
  updated_at: string;
  doc_title?: string;
  doc_kind?: Kind;
  doc_url?: string | null;
  doc_author?: string | null;
  doc_video_id?: string | null;
}

export interface DocSummary {
  id: number;
  kind: Kind;
  title: string;
  url: string | null;
  author: string | null;
  site_name: string | null;
  description: string | null;
  image_url: string | null;
  status: Status;
  favorite: boolean;
  progress: number;
  word_count: number;
  page_count: number | null;
  /** Video length in seconds; null when unknown. */
  duration: number | null;
  /** A PDF filed under Books instead of PDFs. */
  is_book: boolean;
  created_at: string;
  updated_at: string;
  excerpt: string;
  highlight_count: number;
  tags: string[];
  snippet?: string | null;
  /** false for an RSS item still waiting in the feed. */
  in_library: boolean;
  feed_id: number | null;
  feed_title: string | null;
  published_at: string | null;
}

export interface Segment {
  start: number;
  dur: number;
  text: string;
}

export interface Doc extends Omit<DocSummary, "excerpt" | "highlight_count" | "snippet"> {
  content_html: string | null;
  content_text: string;
  video_id: string | null;
  transcript: Segment[] | null;
  transcript_error: string | null;
  has_file: boolean;
  obsidian_path: string | null;
  highlights: Highlight[];
}

export interface Tag {
  id: number;
  name: string;
  document_count: number;
  highlight_count: number;
}

export interface Feed {
  id: number;
  url: string;
  title: string;
  site_url: string | null;
  last_fetched_at: string | null;
  last_error: string | null;
  created_at: string;
  new_count: number;
  item_count: number;
}

export interface Settings {
  obsidian_folder: string;
  obsidian_auto_sync: boolean;
  /** Master switch: nothing is written to the vault while this is off. */
  obsidian_enabled: boolean;
  /** Secret embedded in the bookmarklet so it can save from other sites. */
  bookmarklet_token: string;
  version: string;
  vault_available: boolean;
  vault_path: string;
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined;
  const res = await fetch(path, { ...init, headers: { ...headers, ...init?.headers } });
  if (!res.ok) {
    let detail: unknown;
    try {
      detail = (await res.json()).detail;
    } catch {
      /* not JSON */
    }
    throw new Error(typeof detail === "string" ? detail : `Request failed (HTTP ${res.status})`);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "" && v !== false) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

const json = (body: unknown) => JSON.stringify(body);

export const api = {
  listDocuments: (p: {
    q?: string;
    kind?: KindFilter;
    status?: Status;
    tag?: string;
    favorite?: boolean;
    feed?: boolean;
    feed_id?: number;
    sort?: string;
    limit?: number;
  }) =>
    req<{ items: DocSummary[]; total: number }>(`/api/documents${qs(p)}`),
  getDocument: (id: number) => req<Doc>(`/api/documents/${id}`),
  saveUrl: (url: string, tags: string[]) =>
    req<{ id: number; existing: boolean }>("/api/documents/url", { method: "POST", body: json({ url, tags }) }),
  uploadPdf: (file: File, tags: string[], book = false) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("tags", tags.join(","));
    if (book) fd.append("book", "true");
    return req<{ id: number; existing: boolean }>("/api/documents/pdf", { method: "POST", body: fd });
  },
  updateDocument: (
    id: number,
    patch: Partial<{
      title: string;
      author: string;
      status: Status;
      favorite: boolean;
      progress: number;
      content: string;
      tags: string[];
      in_library: true;
      is_book: boolean;
    }>,
  ) => req<Doc>(`/api/documents/${id}`, { method: "PATCH", body: json(patch) }),
  deleteDocument: (id: number) => req<void>(`/api/documents/${id}`, { method: "DELETE" }),
  refetchTranscript: (id: number) => req<Doc>(`/api/documents/${id}/transcript`, { method: "POST" }),

  listHighlights: (p: { q?: string; tag?: string; kind?: KindFilter; color?: Color; document_id?: number }) =>
    req<{ items: Highlight[]; total: number }>(`/api/highlights${qs(p)}`),
  createHighlight: (docId: number, h: { text: string; note?: string; color: Color; position: Position; tags?: string[] }) =>
    req<Highlight>(`/api/documents/${docId}/highlights`, { method: "POST", body: json(h) }),
  updateHighlight: (id: number, patch: Partial<{ note: string; color: Color; tags: string[] }>) =>
    req<Highlight>(`/api/highlights/${id}`, { method: "PATCH", body: json(patch) }),
  deleteHighlight: (id: number) => req<void>(`/api/highlights/${id}`, { method: "DELETE" }),

  listTags: () => req<Tag[]>("/api/tags"),
  renameTag: (id: number, name: string) => req<Tag>(`/api/tags/${id}`, { method: "PATCH", body: json({ name }) }),
  deleteTag: (id: number) => req<void>(`/api/tags/${id}`, { method: "DELETE" }),

  listFeeds: () => req<Feed[]>("/api/feeds"),
  addFeed: (url: string) => req<Feed & { existing: boolean }>("/api/feeds", { method: "POST", body: json({ url }) }),
  renameFeed: (id: number, title: string) => req<Feed>(`/api/feeds/${id}`, { method: "PATCH", body: json({ title }) }),
  deleteFeed: (id: number) => req<void>(`/api/feeds/${id}`, { method: "DELETE" }),
  refreshFeed: (id: number) => req<Feed & { added: number }>(`/api/feeds/${id}/refresh`, { method: "POST" }),
  refreshAllFeeds: () => req<{ ok: boolean }>("/api/feeds/refresh", { method: "POST" }),
  importOpml: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<{ added: number; found: number }>("/api/feeds/opml", { method: "POST", body: fd });
  },

  getSettings: () => req<Settings>("/api/settings"),
  putSettings: (s: Partial<Pick<Settings, "obsidian_folder" | "obsidian_auto_sync" | "obsidian_enabled">>) =>
    req<Settings>("/api/settings", { method: "PUT", body: json(s) }),
  syncObsidian: () => req<{ written: number; files: string[] }>("/api/obsidian/sync", { method: "POST" }),
  obsidianPreview: (id: number) => req<{ markdown: string; path: string | null }>(`/api/obsidian/preview/${id}`),
};

/** Tell other parts of the UI (sidebar tag list, counts) that data changed. */
export function notifyChanged() {
  window.dispatchEvent(new Event("yiome:changed"));
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / 220));
}

/** Text to put on the clipboard for a highlight: the quote plus its source. */
export function quoteText(h: Highlight, doc?: { title: string; author: string | null; url: string | null; kind: Kind; video_id?: string | null }): string {
  const title = doc?.title ?? h.doc_title ?? "";
  const author = doc?.author ?? h.doc_author;
  const kind = doc?.kind ?? h.doc_kind;
  let url = doc?.url ?? h.doc_url ?? "";
  const videoId = doc?.video_id ?? h.doc_video_id;
  let loc = "";
  if (kind === "video" && h.position.time !== undefined && videoId) {
    loc = ` @ ${formatTime(h.position.time)}`;
    url = `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(h.position.time)}s`;
  } else if (kind === "pdf" && h.position.page) {
    loc = `, p. ${h.position.page}`;
  }
  const source = [author, title].filter(Boolean).join(", ");
  return `“${h.text.trim()}”\n— ${source}${loc}${url ? ` (${url})` : ""}`;
}

export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

/** "just now", "5m ago", "3h ago", "2d ago", then a short date. */
export function relativeDate(iso: string): string {
  const then = new Date(iso);
  const s = (Date.now() - then.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  const sameYear = then.getFullYear() === new Date().getFullYear();
  return then.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
