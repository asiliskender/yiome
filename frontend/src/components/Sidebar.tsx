import { FileText, Hash, Highlighter, Keyboard, Library, Newspaper, PlayCircle, Plus, Settings, Star, StickyNote } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, type Tag } from "../api";
import PixelLogo from "./PixelLogo";

interface Props {
  onAdd: () => void;
  onHelp: () => void;
}

const FILTER_KEYS = ["kind", "tag", "favorite"];

/** A link is active when every filter it sets matches the URL; "/" only when no filter is set. */
function isActive(to: string, pathname: string, search: string): boolean {
  const [path, query = ""] = to.split("?");
  if (path !== pathname) return false;
  if (path !== "/") return true;
  const want = new URLSearchParams(query);
  const have = new URLSearchParams(search);
  return FILTER_KEYS.every((k) => (want.get(k) ?? null) === (have.get(k) ?? null));
}

export default function Sidebar({ onAdd, onHelp }: Props) {
  const location = useLocation();
  const [tags, setTags] = useState<Tag[]>([]);

  useEffect(() => {
    const load = () => api.listTags().then(setTags).catch(() => {});
    load();
    window.addEventListener("yiome:changed", load);
    return () => window.removeEventListener("yiome:changed", load);
  }, []);

  const item = (to: string, label: string, Icon: typeof Library, count?: number) => (
    <Link key={to} to={to} className={`nav-item${isActive(to, location.pathname, location.search) ? " active" : ""}`}>
      <Icon className="nav-icon" size={16} strokeWidth={1.75} aria-hidden />
      <span className="nav-label">{label}</span>
      {count !== undefined && <span className="nav-count">{count}</span>}
    </Link>
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <Link to="/" className="brand" aria-label="yiome home">
          <PixelLogo size={5} />
        </Link>
        <button className="icon-btn add-icon" onClick={onAdd} title="Add a link, PDF or note (A)" aria-label="Add">
          <Plus size={18} />
        </button>
      </div>

      <nav>
        <div className="nav-section">Browse</div>
        {item("/", "Library", Library)}
        {item("/?favorite=1", "Favorites", Star)}
        {item("/highlights", "Highlights", Highlighter)}

        <div className="nav-section">Types</div>
        {item("/?kind=article", "Articles", Newspaper)}
        {item("/?kind=pdf", "PDFs", FileText)}
        {item("/?kind=video", "Videos", PlayCircle)}
        {item("/?kind=note", "Notes", StickyNote)}

        <div className="nav-section">Tags</div>
        {tags.length === 0 && <div className="nav-empty">Tags you add show up here</div>}
        {tags.map((t) => item(`/?tag=${encodeURIComponent(t.name)}`, t.name, Hash, t.document_count + t.highlight_count))}
      </nav>

      <div className="sidebar-footer">
        {item("/settings", "Settings", Settings)}
        <button className="nav-item as-button" onClick={onHelp}>
          <Keyboard className="nav-icon" size={16} strokeWidth={1.75} aria-hidden />
          <span className="nav-label">Shortcuts</span>
          <kbd>?</kbd>
        </button>
      </div>
    </aside>
  );
}
