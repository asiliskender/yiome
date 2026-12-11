import { useState } from "react";
import { Route, Routes } from "react-router-dom";
import AddDialog from "./components/AddDialog";
import ShortcutsHelp from "./components/ShortcutsHelp";
import Sidebar from "./components/Sidebar";
import { useHotkeys } from "./hooks";
import Reader from "./reader/Reader";
import Highlights from "./views/Highlights";
import Library from "./views/Library";
import SaveUrl from "./views/SaveUrl";
import Settings from "./views/Settings";

export default function App() {
  const [adding, setAdding] = useState(false);
  const [help, setHelp] = useState(false);

  useHotkeys((e) => {
    if (adding || help) return;
    if (e.key === "?") {
      e.preventDefault();
      setHelp(true);
    } else if (e.key === "a" || e.key === "A") {
      e.preventDefault();
      setAdding(true);
    }
  });

  return (
    <div className="app">
      <Sidebar onAdd={() => setAdding(true)} onHelp={() => setHelp(true)} />
      <main className="main">
        <Routes>
          <Route path="/" element={<Library onAdd={() => setAdding(true)} />} />
          <Route path="/doc/:id" element={<Reader />} />
          <Route path="/highlights" element={<Highlights />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/save" element={<SaveUrl />} />
          <Route path="*" element={<div className="page">Page not found.</div>} />
        </Routes>
      </main>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </div>
  );
}
