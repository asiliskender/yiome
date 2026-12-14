import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, notifyChanged } from "../api";
import Modal from "./Modal";
import TagInput from "./TagInput";

export type AddTab = "url" | "pdf" | "feed";
type Tab = AddTab;

export default function AddDialog({ onClose, initialTab = "url" }: { onClose: () => void; initialTab?: AddTab }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [asBook, setAsBook] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      let id: number;
      if (tab === "feed") {
        if (!url.trim()) throw new Error("Enter a feed or website address.");
        const feed = await api.addFeed(url.trim());
        notifyChanged();
        onClose();
        navigate(`/feed?feed=${feed.id}`);
        return;
      }
      if (tab === "url") {
        if (!url.trim()) throw new Error("Enter a link.");
        id = (await api.saveUrl(url.trim(), tags)).id;
      } else {
        if (!file) throw new Error("Choose a PDF file.");
        id = (await api.uploadPdf(file, tags, asBook)).id;
      }
      notifyChanged();
      onClose();
      navigate(`/doc/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const pickFile = (f: File | undefined | null) => {
    if (!f) return;
    if (f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) {
      setError("Only PDF files can be uploaded.");
      return;
    }
    setError("");
    setFile(f);
  };

  return (
    <Modal title="Add new" onClose={onClose}>
      <div className="tabs" role="tablist">
        {(
          [
            ["url", "Link"],
            ["pdf", "Upload PDF"],
            ["feed", "RSS feed"],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="stack">
        {tab === "url" && (
          <label className="field">
            <span>Article, YouTube video or PDF link</span>
            <input
              autoFocus
              type="text"
              inputMode="url"
              placeholder="https://…"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
        )}

        {tab === "feed" && (
          <label className="field">
            <span>Feed or website address</span>
            <input
              autoFocus
              type="text"
              inputMode="url"
              placeholder="https://example.com or https://example.com/feed.xml"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <small className="muted">A website works too: yiome finds its feed. New posts arrive in Feed, not in your library.</small>
          </label>
        )}

        {tab === "pdf" && (
          <label
            className={`dropzone${dragging ? " dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pickFile(e.dataTransfer.files[0]);
            }}
          >
            <input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
            {file ? <strong>{file.name}</strong> : <span>Drop a PDF here or click to choose one</span>}
          </label>
        )}

        {tab === "pdf" && (
          <label className="check">
            <input type="checkbox" checked={asBook} onChange={(e) => setAsBook(e.target.checked)} />
            It's a book: put it in Books
          </label>
        )}

        {tab !== "feed" && (
          <div className="field">
            <span>Tags</span>
            <TagInput value={tags} onChange={setTags} />
          </div>
        )}

        {error && <div className="error">{error}</div>}

        <div className="row end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? (tab === "feed" ? "Subscribing…" : "Saving…") : tab === "feed" ? "Subscribe" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
