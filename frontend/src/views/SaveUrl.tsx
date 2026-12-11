import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, notifyChanged } from "../api";

/** Target of the bookmarklet: /save?url=… saves the page and opens it. */
export default function SaveUrl() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const started = useRef(false);
  const url = params.get("url") ?? "";

  useEffect(() => {
    if (started.current || !url) return;
    started.current = true;
    api
      .saveUrl(url, [])
      .then((r) => {
        notifyChanged();
        navigate(`/doc/${r.id}`, { replace: true });
      })
      .catch((e) => setError(e.message));
  }, [url, navigate]);

  return (
    <div className="page narrow">
      {!url && <div className="error">No link to save.</div>}
      {url && !error && <p className="muted">Saving: {url}</p>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
