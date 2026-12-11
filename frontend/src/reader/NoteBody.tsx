import DOMPurify from "dompurify";
import { marked } from "marked";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, notifyChanged, type Doc } from "../api";

export default function NoteBody({ doc }: { doc: Doc }) {
  const [content, setContent] = useState(doc.content_text);
  const [mode, setMode] = useState<"edit" | "split" | "preview">(doc.content_text ? "preview" : "edit");
  const [saved, setSaved] = useState<"saved" | "saving" | "dirty" | "error">("saved");
  const lastSaved = useRef(doc.content_text);

  useEffect(() => {
    if (content === lastSaved.current) return;
    setSaved("dirty");
    const t = setTimeout(async () => {
      setSaved("saving");
      try {
        await api.updateDocument(doc.id, { content });
        lastSaved.current = content;
        setSaved("saved");
        notifyChanged();
      } catch {
        setSaved("error");
      }
    }, 700);
    return () => clearTimeout(t);
  }, [content, doc.id]);

  const html = useMemo(() => DOMPurify.sanitize(marked.parse(content, { async: false }) as string), [content]);

  return (
    <div className="note-body">
      <div className="row between">
        <div className="segmented">
          {(
            [
              ["edit", "Write"],
              ["split", "Split"],
              ["preview", "Preview"],
            ] as const
          ).map(([m, label]) => (
            <button key={m} className={mode === m ? "active" : ""} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </div>
        <span className="muted small">
          {{ saved: "Saved", saving: "Saving…", dirty: "Unsaved changes", error: "Could not save" }[saved]}
        </span>
      </div>
      <div className={`note-panes ${mode}`}>
        {mode !== "preview" && (
          <textarea
            className="note-editor"
            value={content}
            autoFocus={!doc.content_text}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write in Markdown…"
          />
        )}
        {mode !== "edit" && (
          <div className="prose note-preview" dangerouslySetInnerHTML={{ __html: html || "<p class='muted'>Empty note</p>" }} />
        )}
      </div>
    </div>
  );
}
