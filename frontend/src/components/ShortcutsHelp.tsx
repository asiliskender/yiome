import Modal from "./Modal";

const GROUPS: [string, [string, string][]][] = [
  [
    "Everywhere",
    [
      ["A", "Add a link, PDF or feed"],
      ["[", "Hide / show sidebar"],
      ["?", "Show this help"],
    ],
  ],
  [
    "Library",
    [
      ["J / K", "Next / previous document"],
      ["Enter / O", "Open document"],
      ["E", "Archive"],
      ["I", "Move to inbox"],
      ["S", "Favorite"],
      ["D", "Delete"],
      ["/", "Search"],
    ],
  ],
  [
    "Feed",
    [
      ["B", "Save to library"],
      ["E", "Mark as seen / new"],
      ["D", "Remove from feed"],
    ],
  ],
  [
    "Reader",
    [
      ["H", "Highlight selection"],
      ["N", "Highlight selection and add a note"],
      ["E / S", "Archive / favorite"],
      ["D", "Delete document"],
      ["Space", "Play / pause video"],
      ["F", "Focus mode"],
      ["T", "Text settings"],
      ["O", "Open original"],
      ["U", "Back to library"],
    ],
  ],
];

export default function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <div className="shortcuts">
        {GROUPS.map(([group, keys]) => (
          <section key={group}>
            <h3>{group}</h3>
            <dl>
              {keys.map(([k, label]) => (
                <div key={k}>
                  <dt>
                    {k.split(" / ").map((part, i) => (
                      <span key={part}>
                        {i > 0 && " "}
                        <kbd>{part}</kbd>
                      </span>
                    ))}
                  </dt>
                  <dd>{label}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
