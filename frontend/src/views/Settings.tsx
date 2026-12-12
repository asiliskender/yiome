import { useEffect, useRef, useState } from "react";
import { api, notifyChanged, type Settings as SettingsT, type Tag, type Vault } from "../api";

const OTHER = "__other__";

/** Shown when Obsidian is on but no folder is shared with the container. */
function ShareHelp() {
  return (
    <div className="share-help stack">
      <p>
        yiome runs in Docker, so it can only reach folders you share with it. Share the folder that contains your vault (or a parent
        folder, such as <code>Documents</code>) at <code>/vaults</code>, restart yiome, then pick the vault here.
      </p>
      <div>
        <strong>docker run</strong>: add
        <pre>-v ~/Documents:/vaults</pre>
      </div>
      <div>
        <strong>docker compose</strong>: set <code>OBSIDIAN_DIR</code> in <code>.env</code>
        <pre>OBSIDIAN_DIR=/Users/you/Documents</pre>
      </div>
    </div>
  );
}

export default function Settings() {
  const [settings, setSettings] = useState<SettingsT | null>(null);
  const [folder, setFolder] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [tags, setTags] = useState<Tag[]>([]);
  const [vaults, setVaults] = useState<Vault[] | null>(null);
  const [vaultChoice, setVaultChoice] = useState("");
  const [otherPath, setOtherPath] = useState("");
  const bookmarklet = useRef<HTMLAnchorElement>(null);

  const loadTags = () => api.listTags().then(setTags);

  useEffect(() => {
    api.getSettings().then((s) => {
      setSettings(s);
      setFolder(s.obsidian_folder);
      setVaultChoice(s.obsidian_vault);
    });
    loadTags();
  }, []);

  const code = `javascript:(()=>{window.open('${window.location.origin}/save?url='+encodeURIComponent(location.href),'_blank')})()`;
  // React refuses javascript: URLs in JSX, so set it directly.
  useEffect(() => {
    bookmarklet.current?.setAttribute("href", code);
  }, [code]);

  const save = async (patch: Parameters<typeof api.putSettings>[0]) => {
    setErr("");
    setMsg("");
    try {
      const s = await api.putSettings(patch);
      setSettings(s);
      setFolder(s.obsidian_folder);
      setVaultChoice(s.obsidian_vault);
      setMsg("Saved.");
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const loadVaults = () =>
    api
      .findVaults()
      .then((r) => setVaults(r.vaults))
      .catch((e) => setErr(e.message));

  // Look for vaults once Obsidian is turned on and a folder is shared.
  useEffect(() => {
    if (settings?.obsidian_enabled && settings.folder_shared && vaults === null) loadVaults();
  }, [settings?.obsidian_enabled, settings?.folder_shared]);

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
          <h2>Obsidian</h2>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.obsidian_enabled}
              onChange={(e) => save({ obsidian_enabled: e.target.checked })}
              aria-label="Export highlights to Obsidian"
            />
            <span />
          </label>
        </div>
        <p className="muted">
          Optional. Writes every document's highlights as a Markdown file into a folder of your Obsidian vault and keeps it up to date.
        </p>

        {settings.obsidian_enabled && !settings.folder_shared && <ShareHelp />}

        {settings.obsidian_enabled && settings.folder_shared && (
          <>
            <label className="field">
              <span>Vault</span>
              <div className="row gap">
                <select
                  style={{ flex: 1 }}
                  value={vaultChoice}
                  onChange={(e) => {
                    const v = e.target.value;
                    setVaultChoice(v);
                    if (v !== OTHER) save({ obsidian_vault: v });
                  }}
                >
                  {!settings.obsidian_vault && <option value="">Choose a vault…</option>}
                  {vaults?.map((v) => (
                    <option key={v.path} value={v.path}>
                      {v.label}
                    </option>
                  ))}
                  {settings.obsidian_vault && !vaults?.some((v) => v.path === settings.obsidian_vault) && (
                    <option value={settings.obsidian_vault}>{settings.obsidian_vault_label}</option>
                  )}
                  <option value={OTHER}>Another folder…</option>
                </select>
                <button className="btn" onClick={loadVaults} title="Look for vaults again">
                  Rescan
                </button>
              </div>
              {vaults !== null && vaults.length === 0 && (
                <small className="muted">No Obsidian vault found in the shared folder. Choose “Another folder…” to type a path.</small>
              )}
            </label>
            {vaultChoice === OTHER && (
              <label className="field">
                <span>Folder path, relative to the shared folder</span>
                <div className="row gap">
                  <input value={otherPath} onChange={(e) => setOtherPath(e.target.value)} placeholder="e.g. Obsidian/My Vault" />
                  <button className="btn" onClick={() => save({ obsidian_vault: otherPath })} disabled={!otherPath.trim()}>
                    Use
                  </button>
                </div>
              </label>
            )}
            {settings.obsidian_vault && (
              <p className={settings.vault_available ? "ok" : "error"}>
                {settings.vault_available
                  ? `Writing to ${settings.obsidian_vault_label}${settings.obsidian_folder ? `/${settings.obsidian_folder}` : ""}`
                  : `${settings.obsidian_vault_label} is not available. Is the folder still shared with yiome?`}
              </p>
            )}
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
              Each document gets a <code>Title.md</code> file that yiome manages. Edits you make in those files are overwritten on the next sync; keep
              your own notes in a separate file and link with <code>![[Title]]</code> or <code>[[Title#^yiome-h12]]</code>.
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
          Drag this link to your bookmarks bar. Click it on any page to save that page to yiome (YouTube videos and PDF links work
          too).
        </p>
        <p>
          <a ref={bookmarklet} className="btn bookmarklet" onClick={(e) => e.preventDefault()}>
            + Save to yiome
          </a>
        </p>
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
