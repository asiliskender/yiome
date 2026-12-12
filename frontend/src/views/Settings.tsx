import { useCallback, useEffect, useState } from "react";
import { api, copyToClipboard, notifyChanged, type Settings as SettingsT, type Tag } from "../api";

/**
 * The bookmarklet saves the current page in the background and shows a small
 * notice on the page. Chrome asks once per site before a page may reach
 * localhost. If that is refused, or a site forbids requests to other addresses
 * (its Content-Security-Policy), it falls back to a small window that saves the
 * page and closes itself; when the browser blocks that pop-up, the notice
 * becomes a button that opens it.
 */
function bookmarkletCode(origin: string, token: string): string {
  const js = `(()=>{const Y=${JSON.stringify(origin)},T=${JSON.stringify(token)},u=location.href;\
const n=document.createElement('div');n.textContent='Saving to yiome…';\
n.style.cssText='position:fixed;z-index:2147483647;top:16px;right:16px;padding:10px 14px;background:rgb(24,24,27);color:white;font:14px/1.4 system-ui,sans-serif;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.3)';\
document.documentElement.appendChild(n);const done=m=>{n.textContent=m;setTimeout(()=>n.remove(),2500)};\
const open=()=>window.open(Y+'/save?close=1&url='+encodeURIComponent(u),'yiome','width=420,height=200');\
const pop=()=>{if(open()){n.remove();return}n.textContent='Click here to save to yiome';n.style.cursor='pointer';n.onclick=()=>{n.remove();open()};setTimeout(()=>n.remove(),10000)};\
fetch(Y+'/api/bookmarklet',{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({url:u,token:T})})\
.then(r=>r.json().then(j=>r.ok?done(j.existing?'Already in yiome ✓':'Saved to yiome ✓'):done('yiome: '+(j.detail||r.status))),pop)})()`;
  return `javascript:${js}`;
}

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

  const code = settings ? bookmarkletCode(window.location.origin, settings.bookmarklet_token) : "";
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
          Add this button to your browser's bookmarks bar. Then, on any page you want to keep, click the bookmark: the page is saved to
          yiome in the background and a small “Saved to yiome” notice appears (YouTube videos and PDF links work too). If you added
          the button before, add it again: older versions opened a new window.
        </p>
        <p className="muted small">
          The first time you use it on a site, Chrome asks whether the site may access devices on your local network: choose{" "}
          <strong>Allow</strong>, because that's how the page reaches yiome on your computer. Where saving in the background isn't
          possible, a small window saves the page and closes itself.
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
      <p className="muted version">yiome {settings.version === "dev" ? "development build" : `v${settings.version}`}</p>
    </div>
  );
}
