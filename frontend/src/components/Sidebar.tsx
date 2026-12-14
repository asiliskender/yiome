import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  CirclePlus,
  FileText,
  Hash,
  Highlighter,
  Keyboard,
  Library,
  Newspaper,
  PanelLeft,
  PlayCircle,
  Rss,
  Settings,
  Star,
  Tag as TagIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, type Feed, type Tag } from "../api";
import PixelLogo from "./PixelLogo";

interface Props {
  onAdd: () => void;
  onHelp: () => void;
  onCollapse: () => void;
}

const FILTER_KEYS = ["kind", "tag", "favorite", "feed"];

/** A link is active when its path matches and every filter it sets matches the URL. */
function isActive(to: string, pathname: string, search: string): boolean {
  const [path, query = ""] = to.split("?");
  if (path !== pathname) return false;
  if (path !== "/" && path !== "/feed") return true;
  const want = new URLSearchParams(query);
  const have = new URLSearchParams(search);
  return FILTER_KEYS.every((k) => (want.get(k) ?? null) === (have.get(k) ?? null));
}

type Group = "library" | "tags" | "feed" | "pinned";

function loadOpen(): Record<Group, boolean> {
  const defaults = { library: true, tags: false, feed: true, pinned: true };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem("yiome:nav") ?? "{}") };
  } catch {
    return defaults;
  }
}

/** The site's favicon, or an RSS icon when it has none. */
function FeedIcon({ feed }: { feed: Feed }) {
  const [failed, setFailed] = useState(false);
  let src: string | null = null;
  try {
    src = new URL("/favicon.ico", feed.site_url || feed.url).href;
  } catch {
    src = null;
  }
  if (!src || failed) return <Rss className="nav-icon" size={15} strokeWidth={2} aria-hidden />;
  return <img className="nav-icon nav-favicon" src={src} alt="" width={15} height={15} onError={() => setFailed(true)} />;
}

export default function Sidebar({ onAdd, onHelp, onCollapse }: Props) {
  const location = useLocation();
  const [tags, setTags] = useState<Tag[]>([]);
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [open, setOpen] = useState(loadOpen);

  useEffect(() => {
    const load = () => {
      api.listTags().then(setTags).catch(() => {});
      api.listFeeds().then(setFeeds).catch(() => {});
    };
    load();
    window.addEventListener("yiome:changed", load);
    return () => window.removeEventListener("yiome:changed", load);
  }, []);

  const toggle = (g: Group) =>
    setOpen((o) => {
      const next = { ...o, [g]: !o[g] };
      localStorage.setItem("yiome:nav", JSON.stringify(next));
      return next;
    });

  const active = (to: string) => isActive(to, location.pathname, location.search);

  const top = (to: string, label: string, icon: ReactNode, group?: Group, count?: number) => (
    <div className="nav-row">
      {group && (
        <button
          className={`nav-chevron${open[group] ? " open" : ""}`}
          onClick={() => toggle(group)}
          aria-label={open[group] ? `Collapse ${label}` : `Expand ${label}`}
          aria-expanded={open[group]}
        >
          <ChevronRight size={13} />
        </button>
      )}
      <Link to={to} className={`nav-item top${active(to) ? " active" : ""}`}>
        {icon}
        <span className="nav-label">{label}</span>
        {!!count && <span className="nav-count">{count}</span>}
      </Link>
    </div>
  );

  const child = (to: string, label: string, icon: ReactNode, count?: number, level = 1) => (
    <Link key={to} to={to} className={`nav-item child level-${level}${active(to) ? " active" : ""}`}>
      {icon}
      <span className="nav-label">{label}</span>
      {!!count && <span className="nav-count">{count}</span>}
    </Link>
  );

  const small = (Icon: typeof Library) => <Icon className="nav-icon" size={15} strokeWidth={2} aria-hidden />;
  const big = (Icon: typeof Library) => <Icon className="nav-icon" size={19} strokeWidth={1.5} aria-hidden />;
  const newItems = feeds.reduce((n, f) => n + f.new_count, 0);

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <Link to="/" className="brand" aria-label="yiome home">
          <PixelLogo size={4} />
        </Link>
        <div className="sidebar-top-actions">
          <button className="icon-btn ghost" onClick={onCollapse} title="Hide sidebar ([)" aria-label="Hide sidebar">
            <PanelLeft size={18} strokeWidth={1.75} />
          </button>
          <button className="icon-btn ghost" onClick={onAdd} title="Add a link, PDF or feed (A)" aria-label="Add">
            <CirclePlus size={19} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <nav className="nav-tree">
        {top("/", "Library", big(Library), "library")}
        {open.library && (
          <div className="nav-children">
            {child("/?kind=article", "Articles", small(Newspaper))}
            {child("/?kind=pdf", "PDFs", small(FileText))}
            {child("/?kind=book", "Books", small(BookOpen))}
            {child("/?kind=video", "Videos", small(PlayCircle))}
            <button className="nav-item child level-1 as-button" onClick={() => toggle("tags")} aria-expanded={open.tags}>
              {small(TagIcon)}
              <span className="nav-label">Tags</span>
              <ChevronRight className={`nav-inline-chevron${open.tags ? " open" : ""}`} size={13} aria-hidden />
            </button>
            {open.tags && (
              <>
                {tags.length === 0 && <div className="nav-empty level-2">Tags you add show up here</div>}
                {tags.map((t) =>
                  child(`/?tag=${encodeURIComponent(t.name)}`, t.name, small(Hash), t.document_count + t.highlight_count, 2),
                )}
              </>
            )}
          </div>
        )}

        {top("/feed", "Feed", big(Rss), "feed", newItems)}
        {open.feed && (
          <div className="nav-children">
            {feeds.map((f) => child(`/feed?feed=${f.id}`, f.title || f.url, <FeedIcon feed={f} />, f.new_count))}
            <Link to="/feeds" className={`nav-item child level-1 nav-manage${active("/feeds") ? " active" : ""}`}>
              <ArrowRight className="nav-icon" size={13} aria-hidden />
              <span className="nav-label">{feeds.length ? "Manage feeds" : "Add a feed"}</span>
            </Link>
          </div>
        )}

        {top("/highlights", "Highlights", big(Highlighter))}

        <button className="nav-group-title" onClick={() => toggle("pinned")} aria-expanded={open.pinned}>
          Pinned
          <ChevronRight className={`nav-inline-chevron${open.pinned ? " open" : ""}`} size={12} aria-hidden />
        </button>
        {open.pinned && (
          <Link to="/?favorite=1" className={`nav-item top${active("/?favorite=1") ? " active" : ""}`}>
            {big(Star)}
            <span className="nav-label">Favorites</span>
          </Link>
        )}
      </nav>

      <div className="sidebar-footer">
        <Link to="/settings" className={`nav-item top${active("/settings") ? " active" : ""}`}>
          {big(Settings)}
          <span className="nav-label">Settings</span>
        </Link>
        <button className="nav-item top as-button" onClick={onHelp}>
          {big(Keyboard)}
          <span className="nav-label">Shortcuts</span>
          <kbd>?</kbd>
        </button>
      </div>
    </aside>
  );
}
