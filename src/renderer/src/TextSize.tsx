import { t } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { LINK_INK, PRINT, SHEET_POINTS } from "../../shared/sheet";
import type { DocRecord } from "../../shared/types";
import { Minus, Plus } from "./icons";
import { keptLook, LOOK, wear, type Look } from "./look";
import { usePutAway } from "./put-away";
import { Views } from "./Views";
import { keptWhole, setWhole } from "./whole";
import "./text-size.css";

/** At its largest, a page still fits in any window that has room for a question beside the usual one (see `arrange`). */
const [LEAST, MOST] = [0.6, 1.5];

/**
 * Pages the app has set itself, from a web page or a book, are all in the same type, so one size does for them all.
 * A PDF comes in its own, and what suits one kind is not what suits the other.
 */
const keyOf = (record: DocRecord): string => (isPdf(record) ? "reading-app.text-size.pdf" : "reading-app.text-size.set");

const kept = (key: string): number => {
  const n = Number(localStorage.getItem(key));
  return n >= LEAST ? Math.min(n, MOST) : 1;
};

const isPdf = ({ file, url }: DocRecord): boolean => !((file ? !/\.pdf$/i.test(file) : url));

/** How much larger than a page the app has set a PDF's is shown, where there is room: its print is smaller. */
export const printOf = (record: DocRecord): number => (isPdf(record) ? 1.1 : 1);

/** The size the print of a page the app has set is shown in where there is room, in pixels: the size an article is set in to be read on a screen. */
const READ = 18;

/**
 * How wide a page the app has set is shown at most while the reader has it at its usual size. Its print is large
 * for its sheet, a book's page, so that a sheet as wide as any page may be would show it far larger than anything
 * is read in: it is as wide as shows the print in the size above. A PDF's print is of whatever size, and its pages
 * are as wide as any may be.
 */
export const widestOf = (record: DocRecord): number | undefined => (isPdf(record) ? undefined : Math.round((READ * SHEET_POINTS) / PRINT.usual));

/**
 * The colour the words of a link are shown in on a page the app has set, where every link is printed as the words
 * around it are. A PDF's links are left as its makers printed them: there a link may as well be a picture, or a
 * whole line of a list.
 */
export const linkInkOf = (record: DocRecord): string | undefined => (isPdf(record) ? undefined : LINK_INK);

/** How large the reader has the pages of a document, and the way to change it: a tenth at a time, or back to 1 with 0. */
export function useTextSize(record: DocRecord | null): [number, (by: -1 | 0 | 1) => void] {
  const key = record && keyOf(record);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const size = key ? (sizes[key] ?? kept(key)) : 1;
  const step = (by: -1 | 0 | 1) => {
    if (!key) return;
    const next = by === 0 ? 1 : Math.min(MOST, Math.max(LEAST, Math.round(size * 10 + by) / 10));
    localStorage.setItem(key, String(next));
    setSizes((all) => ({ ...all, [key]: next }));
  };
  return [size, step];
}

const PAPERS = [
  { value: "white", label: t("White") },
  { value: "warm", label: t("Warm") },
] as const;
const LETTERS = [
  { value: "sans", label: t("Sans") },
  { value: "serif", label: t("Serif") },
] as const;

const WHOLES = [
  { value: "1", label: t("Usual") },
  { value: "1.15", label: t("Large") },
  { value: "1.3", label: t("Largest") },
] as const;

/** One button in the bar; the steps are behind it. The keys that do this everywhere do it here too. */
export function TextSize({ size, full, onStep }: { size: number; full: boolean; onStep: (by: -1 | 0 | 1) => void }) {
  const [open, setOpen] = useState(false);
  const here = usePutAway<HTMLSpanElement>(open, setOpen);
  const [look, setLook] = useState(keptLook);
  const [whole, setAll] = useState(() => String(keptWhole()) as (typeof WHOLES)[number]["value"]);
  const choose = (change: Partial<Look>) => {
    const next = { ...look, ...change };
    localStorage.setItem(LOOK, JSON.stringify(next));
    setLook(next);
    wear(next);
  };
  const now = useRef({ full, onStep });
  now.current = { full, onStep };
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const by = e.key === "-" || e.key === "_" ? -1 : e.key === "=" || e.key === "+" ? 1 : e.key === "0" ? 0 : null;
      if (by === null) return;
      e.preventDefault();
      if (by !== 1 || !now.current.full) now.current.onStep(by);
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);

  const percent = `${Math.round(size * 100)}%`;
  return (
    <span className="text-size" ref={here}>
      <button className="quiet" aria-label={t("Text size")} title={t("Text size")} aria-expanded={open} onClick={() => setOpen((on) => !on)}>
        <span aria-hidden="true">
          <small>A</small>A
        </span>
      </button>
      {open && (
        <div className="settings">
          <span className="steps" role="group" aria-label={t("Text size")}>
            <button aria-label={t("Smaller")} disabled={size <= LEAST} onClick={() => onStep(-1)}>
              <Minus />
            </button>
            <button className="now" aria-label={size === 1 ? percent : t("{0}, back to 100%", percent)} disabled={size === 1} onClick={() => onStep(0)}>
              {percent}
            </button>
            <button aria-label={t("Larger")} disabled={full || size >= MOST} onClick={() => onStep(1)}>
              <Plus />
            </button>
          </span>
          <span className="choice">
            <span>{t("Paper")}</span>
            <Views label={t("Paper")} value={look.paper} options={PAPERS} onChange={(paper) => choose({ paper })} />
          </span>
          <span className="choice">
            <span>{t("Answers")}</span>
            <Views label={t("Answers")} value={look.answers} options={LETTERS} onChange={(answers) => choose({ answers })} />
          </span>
          <span className="choice">
            <span>{t("Whole app")}</span>
            <Views label={t("Whole app")} value={whole} options={WHOLES} onChange={(to) => (setAll(to), setWhole(Number(to)))} />
          </span>
        </div>
      )}
    </span>
  );
}
