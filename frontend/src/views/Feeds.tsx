import { AlertTriangle, Download, Pencil, Plus, RefreshCw, Rss, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, notifyChanged, relativeDate, type Feed } from "../api";

export default function Feeds({ onAdd }: { onAdd: () => void }) {
  const [feeds, setFeeds] = useState<Feed[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<number | "all" | "import" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () =>
    api
      .listFeeds()
      .then(setFeeds)
      .catch((e) => setError(e.message));

  useEffect(() => {
    load();
    window.addEventListener("yiome:changed", load);
    return () => window.removeEventListener("yiome:changed", load);
  }, []);

  const run = async (key: number | "all" | "import", fn: () => Promise<string | void>) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const message = await fn();
      if (message) setNotice(message);
      notifyChanged();
    } catch (e) {
      setError((e as Error).message);
      load();
    } finally {
      setBusy(null);
    }
  };

  const refresh = (f: Feed) =>
    run(f.id, async () => {
      const r = await api.refreshFeed(f.id);
      return r.added ? `${r.title}: ${r.added} new ${r.added === 1 ? "item" : "items"}.` : `${r.title}: no new items.`;
    });

  const refreshAll = () =>
    run("all", async () => {
      await api.refreshAllFeeds();
      // The refresh runs in the background; pick up results shortly after.
      setTimeout(() => notifyChanged(), 5000);
      setTimeout(() => notifyChanged(), 20000);
      return "Refreshing all feeds in the background. New items will appear in Feed.";
    });

  const rename = (f: Feed) => {
    const title = prompt("Feed name", f.title)?.trim();
    if (!title || title === f.title) return;
    run(f.id, async () => {
      await api.renameFeed(f.id, title);
    });
  };

  const remove = (f: Feed) => {
    if (!confirm(`Unsubscribe from "${f.title}"? Its unsaved items are removed; anything you saved stays in your library.`)) return;
    run(f.id, async () => {
      await api.deleteFeed(f.id);
    });
  };

  const importOpml = (file: File | undefined) => {
    if (!file) return;
    run("import", async () => {
      const r = await api.importOpml(file);
      setTimeout(() => notifyChanged(), 5000);
      setTimeout(() => notifyChanged(), 20000);
      return `Found ${r.found} feeds, added ${r.added} new. They are being fetched in the background.`;
    });
  };

  return (
    <div className="page narrow">
      <header className="page-head">
        <div className="row between">
          <h1>Feeds</h1>
          <div className="row gap">
            <button className="btn" onClick={refreshAll} disabled={busy !== null || !feeds?.length}>
              <RefreshCw size={15} className={busy === "all" ? "spin" : ""} /> Refresh all
            </button>
            <button className="btn primary" onClick={onAdd}>
              <Plus size={15} /> Add feed
            </button>
          </div>
        </div>
        <p className="muted">
          New posts from these feeds arrive in <Link to="/feed">Feed</Link>, not in your library. Save the ones you want to keep;
          unsaved items are removed after a while.
        </p>
      </header>

      {error && <div className="error">{error}</div>}
      {notice && <div className="notice">{notice}</div>}

      {feeds === null ? null : feeds.length === 0 ? (
        <div className="empty-state">
          <Rss size={36} strokeWidth={1.25} />
          <h2>No feeds yet</h2>
          <p>Add a blog, newsletter or YouTube channel, or import an OPML file from another reader.</p>
          <button className="btn primary" onClick={onAdd}>
            <Plus size={15} /> Add a feed
          </button>
        </div>
      ) : (
        <ul className="feed-list">
          {feeds.map((f) => (
            <li key={f.id} className="feed-row">
              <div className="feed-main">
                <Link to={`/feed?feed=${f.id}`} className="feed-title">
                  {f.title || f.url}
                </Link>
                <div className="feed-meta">
                  <span className="feed-url" title={f.url}>
                    {f.url}
                  </span>
                  <span>{f.new_count} new</span>
                  <span>{f.last_fetched_at ? `Updated ${relativeDate(f.last_fetched_at)}` : "Not fetched yet"}</span>
                </div>
                {f.last_error && (
                  <div className="feed-error">
                    <AlertTriangle size={13} /> {f.last_error}
                  </div>
                )}
              </div>
              <div className="feed-actions">
                <button className="icon-btn" title="Refresh" onClick={() => refresh(f)} disabled={busy !== null}>
                  <RefreshCw size={15} className={busy === f.id ? "spin" : ""} />
                </button>
                <button className="icon-btn" title="Rename" onClick={() => rename(f)} disabled={busy !== null}>
                  <Pencil size={15} />
                </button>
                <button className="icon-btn danger" title="Unsubscribe" onClick={() => remove(f)} disabled={busy !== null}>
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="feed-opml">
        <h2>Import and export</h2>
        <p className="muted">Move your subscriptions between yiome and other readers with an OPML file.</p>
        <div className="row gap">
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
            <Upload size={15} /> Import OPML
          </button>
          <a className={`btn${feeds?.length ? "" : " disabled"}`} href="/api/feeds/opml" download>
            <Download size={15} /> Export OPML
          </a>
          <input
            ref={fileRef}
            type="file"
            accept=".opml,.xml,text/xml,text/x-opml"
            hidden
            onChange={(e) => {
              importOpml(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </section>
    </div>
  );
}
