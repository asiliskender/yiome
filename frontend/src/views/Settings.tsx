import { useCallback, useEffect, useState } from "react";
import { api, copyToClipboard, notifyChanged, type Settings as SettingsT, type Tag } from "../api";

export default function Settings() {
  const [settings, setSettings] = useState<SettingsT | null>(null);
  const [folder, setFolder] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [tags, setTags] = useState<Tag[]>([]);
  const [copied, setCopied] = useState(false);

  const loadTags = () => api.listTags().then(setTags);

  useEffect(() => {
    api.getSettings().then((s) => {
      setSettings(s);
      setFolder(s.obsidian_folder);
    });
    loadTags();
  }, []);

  const code = `javascript:(()=>{window.open('${window.location.origin}/save?url='+encodeURIComponent(location.href),'_blank')})()`;
  // React refuses javascript: URLs in JSX, so set it on the element directly. A callback ref
  // runs when the link actually mounts, which is after settings have loaded.
  const bookmarklet = useCallback((el: HTMLAnchorElement | null) => el?.setAttribute("href", code), [code]);

  const save = async (patch: Parameters<typeof api.putSettings>[0]) => {
    setErr("");
    setMsg("");
    try {
      const s = await api.putSettings(patch);
      setSettings(s);
      setFolder(s.obsidian_folder);
      setMsg("Saved.");
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const syncAll = async () => {
    setSyncing(true);
    setErr("");
    setMsg("");
    try {
      const r = await api.syncObsidian();
      setMsg(`Wrote ${r.written} file(s) to the Obsidian vault.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  if (!settings) return <div className="page muted">Loading…</div>;

  return (
    <div className="page narrow">
      <h1>Settings</h1>

      <section className="card stack">
        <div className="row between">
          <h2>Obsidian sync</h2>
          <label className="switch" title={settings.obsidian_enabled ? "Turn Obsidian sync off" : "Turn Obsidian sync on"}>
            <input
              type="checkbox"
              checked={settings.obsidian_enabled}
              onChange={(e) => save({ obsidian_enabled: e.target.checked })}
              aria-label="Obsidian sync"
            />
            <span />
          </label>
        </div>
        {!settings.obsidian_enabled ? (
          <p className="muted">
            Off. Turn it on to write every document's highlights as Markdown files into your Obsidian vault. yiome works the same either way.
          </p>
        ) : !settings.vault_available ? (
          <div className="share-help stack">
            <p>
              Optional. yiome can write every document's highlights as Markdown files into your Obsidian vault. To turn this on, mount your
              vault into the container at <code>/vault</code> and restart yiome:
            </p>
            <div>
              <strong>docker compose</strong>: set <code>OBSIDIAN_VAULT_PATH</code> in <code>.env</code>
              <pre>OBSIDIAN_VAULT_PATH=/Users/you/Documents/MyVault</pre>
            </div>
            <div>
              <strong>docker run</strong>: add
              <pre>-v /Users/you/Documents/MyVault:/vault</pre>
            </div>
          </div>
        ) : (
          <>
        <p className="ok">Vault connected: {settings.vault_path}</p>
        <label className="field">
          <span>Folder for highlight files (inside the vault)</span>
          <div className="row gap">
            <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="e.g. Sources/yiome" />
            <button className="btn" onClick={() => save({ obsidian_folder: folder })} disabled={folder === settings.obsidian_folder}>
              Save
            </button>
          </div>
        </label>
        <label className="check">
          <input type="checkbox" checked={settings.obsidian_auto_sync} onChange={(e) => save({ obsidian_auto_sync: e.target.checked })} />
          Write automatically when a highlight is added, changed or deleted
        </label>
        <p className="muted small">
          Each document gets a <code>Title.md</code> file that yiome manages. Edits you make in those files are overwritten on the next sync; keep your own
          notes in a separate file and link with <code>![[Title]]</code> or <code>[[Title#^yiome-h12]]</code>.
        </p>
        <div>
          <button className="btn primary" onClick={syncAll} disabled={syncing || !settings.vault_available}>
            {syncing ? "Writing…" : "Sync everything now"}
          </button>
        </div>
          </>
        )}
        {msg && <p className="ok">{msg}</p>}
        {err && <p className="error">{err}</p>}
      </section>

      <section className="card stack">
        <h2>Save from the browser</h2>
        <p>
          Add this button to your browser's bookmarks bar. Then, on any page you want to keep, click the bookmark and the page is saved
          to yiome (YouTube videos and PDF links work too).
        </p>
        <ol className="steps">
          <li>
            Show the bookmarks bar if it's hidden: press <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>B</kbd> (Windows: <kbd>Ctrl</kbd> <kbd>Shift</kbd>{" "}
            <kbd>B</kbd>).
          </li>
          <li>
            Drag this button onto the bookmarks bar:{" "}
            <a
              ref={bookmarklet}
              className="btn bookmarklet"
              title="Drag me to your bookmarks bar"
              onClick={(e) => {
                e.preventDefault();
                alert("Drag this button to your bookmarks bar instead of clicking it.");
              }}
            >
              + Save to yiome
            </a>
          </li>
        </ol>
        <p className="muted small">
          Dragging doesn't work (for example in Safari)? Bookmark any page, edit the bookmark, and paste this as its address:
        </p>
        <div className="row gap">
          <input style={{ flex: 1 }} readOnly value={code} onFocus={(e) => e.target.select()} aria-label="Bookmarklet code" />
          <button
            className="btn"
            onClick={async () => {
              await copyToClipboard(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </section>

      <section className="card stack">
        <h2>Tags</h2>
        {tags.length === 0 && <p className="muted">No tags yet.</p>}
        <ul className="tag-admin">
          {tags.map((t) => (
            <li key={t.id} className="row between">
              <span>
                #{t.name} <span className="muted small">({t.document_count} documents, {t.highlight_count} highlights)</span>
              </span>
              <span className="row gap">
                <button
                  className="btn small"
                  onClick={async () => {
                    const name = prompt("New tag name (using an existing tag's name merges the two):", t.name);
                    if (!name || name === t.name) return;
                    await api.renameTag(t.id, name);
                    await loadTags();
                    notifyChanged();
                  }}
                >
                  Rename
                </button>
                <button
                  className="btn small danger"
                  onClick={async () => {
                    if (!confirm(`Remove #${t.name} from everything?`)) return;
                    await api.deleteTag(t.id);
                    await loadTags();
                    notifyChanged();
                  }}
                >
                  Delete
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
