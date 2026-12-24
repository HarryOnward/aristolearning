import { t } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { Close } from "./icons";
import "./keys.css";

/** For so long after a letter was typed, in milliseconds, the next one belongs to the same words. */
export const TYPING = 1000;

const mac = () => "mac" in document.documentElement.dataset;
/** A key pressed with the one that gives commands, as it is written on this system. */
export const withCommand = (key: string) => (mac() ? `⌘${key}` : `Ctrl+${key}`);

/** Every key there is, by where it does something. What is written in one entry is pressed in any of the ways given. */
const groups = (): { name: string; keys: [does: string, ...pressed: string[]][] }[] => [
  {
    name: t("Library"),
    keys: [
      [t("Find a document"), "/", withCommand("K")],
      [t("Go along the list"), "↑", "↓"],
      [t("Open the first one found"), mac() ? t("Return") : t("Enter")],
      [t("Show the whole app larger or smaller"), withCommand("+"), withCommand("−")],
    ],
  },
  {
    name: t("Reading"),
    keys: [
      [t("Ask, about the selection if there is one"), "A"],
      [t("Highlight the selection"), "H"],
      [t("Highlight it and add a note"), "N"],
      [t("Ask what the selected word means"), "M"],
      [t("Find in the text"), withCommand("F")],
      [t("Close what is open"), "Esc"],
    ],
  },
  {
    name: t("Anywhere in a document"),
    keys: [
      [t("Read, Question map, Explain"), withCommand("1"), withCommand("2"), withCommand("3")],
      [t("Larger or smaller text"), withCommand("+"), withCommand("−")],
      [t("Back to the library"), withCommand("[")],
      [t("Undo a highlight, or its removal"), withCommand("Z")],
    ],
  },
  { name: t("On the question map"), keys: [[t("Go along the lines"), "←", "↑", "↓", "→"]] },
];

/** The keys, on one sheet: brought up by "?" or from the menu, and gone at any press outside it. */
export function Keys() {
  const [shown, setShown] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => window.app.keys.onShow(() => setShown(true)), []);
  /** When a letter was last typed. */
  const typed = useRef(-Infinity);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const command = e.metaKey || e.ctrlKey;
      // The mark at the end of a question that is typed into nothing asks for no keys.
      const typing = !command && performance.now() - typed.current < TYPING;
      const inField = e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]");
      const asked = command ? e.key === "/" : e.key === "?" && !inField;
      if (!command && !inField && !asked && e.key.length === 1) typed.current = performance.now();
      if (!asked || typing || e.altKey || e.isComposing) return;
      e.preventDefault();
      // Not also a letter for the search field.
      e.stopPropagation();
      setShown((s) => !s);
    };
    document.addEventListener("keydown", press, true);
    return () => document.removeEventListener("keydown", press, true);
  }, []);
  useEffect(() => {
    if (shown) sheet.current?.showModal?.();
  }, [shown]);
  if (!shown) return null;
  const close = () => setShown(false);
  return (
    <dialog
      ref={sheet}
      className="keys-sheet"
      aria-labelledby="keys-name"
      onClose={close}
      onClick={(e) => e.target === e.currentTarget && close()}
      // What is under it has its own use for Escape.
      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), e.nativeEvent.stopPropagation(), close())}
    >
      {/* It holds the keyboard as it opens, so that nothing in it looks chosen. */}
      <div tabIndex={-1} autoFocus>
        <header>
          <h1 id="keys-name">{t("Keyboard shortcuts")}</h1>
          <button className="fold" aria-label={t("Close")} title={t("Close (Esc)")} onClick={close}>
            <Close />
          </button>
        </header>
        {groups().map((g) => (
          <section key={g.name}>
            <h2>{g.name}</h2>
            <dl>
              {g.keys.map(([does, ...pressed]) => (
                <div key={does}>
                  <dt>{does}</dt>
                  <dd>
                    {pressed.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
