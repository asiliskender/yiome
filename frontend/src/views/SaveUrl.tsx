import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, notifyChanged } from "../api";

/**
 * /save?url=… saves a page and opens it. With &close=1 (the bookmarklet's fallback
 * window) it only confirms and closes itself.
 */
export default function SaveUrl() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const started = useRef(false);
  const url = params.get("url") ?? "";
  const closeAfter = params.get("close") === "1";
  const [saved, setSaved] = useState<null | boolean>(null);

  useEffect(() => {
    if (started.current || !url) return;
    started.current = true;
    api
      .saveUrl(url, [])
      .then((r) => {
        notifyChanged();
        if (closeAfter) {
          setSaved(r.existing);
          setTimeout(() => window.close(), 1200);
        } else navigate(`/doc/${r.id}`, { replace: true });
      })
      .catch((e) => setError(e.message));
  }, [url, navigate, closeAfter]);

  if (closeAfter)
    return (
      <div className="save-popup">
        {error ? <div className="error">{error}</div> : saved === null ? <p>Saving to yiome…</p> : <p>{saved ? "Already in yiome ✓" : "Saved to yiome ✓"}</p>}
      </div>
    );

  return (
    <div className="page narrow">
      {!url && <div className="error">No link to save.</div>}
      {url && !error && <p className="muted">Saving: {url}</p>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
