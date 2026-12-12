import { PanelLeft } from "lucide-react";
import { useState } from "react";
import { Route, Routes } from "react-router-dom";
import AddDialog, { type AddTab } from "./components/AddDialog";
import ShortcutsHelp from "./components/ShortcutsHelp";
import Sidebar from "./components/Sidebar";
import { useHotkeys } from "./hooks";
import Reader from "./reader/Reader";
import Feeds from "./views/Feeds";
import Highlights from "./views/Highlights";
import Library from "./views/Library";
import SaveUrl from "./views/SaveUrl";
import Settings from "./views/Settings";

export default function App() {
  const [adding, setAdding] = useState<AddTab | null>(null);
  const [help, setHelp] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("yiome:sidebar") === "collapsed");

  const toggleSidebar = () =>
    setCollapsed((c) => {
      localStorage.setItem("yiome:sidebar", c ? "open" : "collapsed");
      return !c;
    });

  useHotkeys((e) => {
    if (adding || help) return;
    if (e.key === "?") {
      e.preventDefault();
      setHelp(true);
    } else if (e.key === "a" || e.key === "A") {
      e.preventDefault();
      setAdding("url");
    } else if (e.key === "[") {
      e.preventDefault();
      toggleSidebar();
    }
  });

  return (
    <div className={`app${collapsed ? " sidebar-collapsed" : ""}`}>
      {collapsed ? (
        <button className="icon-btn sidebar-open" onClick={toggleSidebar} title="Show sidebar ([)" aria-label="Show sidebar">
          <PanelLeft size={18} strokeWidth={1.75} />
        </button>
      ) : (
        <Sidebar onAdd={() => setAdding("url")} onHelp={() => setHelp(true)} onCollapse={toggleSidebar} />
      )}
      <main className="main">
        <Routes>
          <Route path="/" element={<Library onAdd={setAdding} />} />
          <Route path="/feed" element={<Library onAdd={setAdding} feedMode />} />
          <Route path="/feeds" element={<Feeds onAdd={() => setAdding("feed")} />} />
          <Route path="/doc/:id" element={<Reader />} />
          <Route path="/highlights" element={<Highlights />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/save" element={<SaveUrl />} />
          <Route path="*" element={<div className="page">Page not found.</div>} />
        </Routes>
      </main>
      {adding && <AddDialog initialTab={adding} onClose={() => setAdding(null)} />}
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
    </div>
  );
}
