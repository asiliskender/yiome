import { useEffect, useId, useState } from "react";
import { api } from "../api";

interface Props {
  value: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  autoFocus?: boolean;
}

export default function TagInput({ value, onChange, placeholder = "Add tags…", autoFocus }: Props) {
  const [text, setText] = useState("");
  const [all, setAll] = useState<string[]>([]);
  const listId = useId();

  useEffect(() => {
    api.listTags().then((tags) => setAll(tags.map((t) => t.name))).catch(() => {});
  }, []);

  const add = (raw: string) => {
    const names = raw
      .split(",")
      .map((t) => t.trim().replace(/^#/, "").replace(/\s+/g, "-"))
      .filter(Boolean);
    const next = [...value];
    for (const n of names) if (!next.some((t) => t.toLowerCase() === n.toLowerCase())) next.push(n);
    if (next.length !== value.length) onChange(next);
    setText("");
  };

  return (
    <div className="tag-input">
      {value.map((t) => (
        <span key={t} className="chip">
          #{t}
          <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>
            ×
          </button>
        </span>
      ))}
      <input
        value={text}
        list={listId}
        autoFocus={autoFocus}
        placeholder={value.length ? "" : placeholder}
        onChange={(e) => {
          const v = e.target.value;
          if (v.endsWith(",")) add(v);
          else setText(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim()) {
            e.preventDefault();
            add(text);
          } else if (e.key === "Backspace" && !text && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => text.trim() && add(text)}
      />
      <datalist id={listId}>
        {all
          .filter((t) => !value.includes(t))
          .map((t) => (
            <option key={t} value={t} />
          ))}
      </datalist>
    </div>
  );
}
