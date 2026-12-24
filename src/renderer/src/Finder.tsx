import { t } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Box } from "../../shared/types";
import { Chevron, Close, Lens } from "./icons";
import { excerptsOn, hitsOn, textOf, type PageText } from "./seek";
import "./finder.css";

/** What is shown on the pages: the place the reader is at, and the others. */
export interface Sought {
  now: Box[];
  rest: Box[];
  /** How far down the window something lies over the pages. */
  under?: number | undefined;
}

/** One letter stands nearly everywhere; one Chinese character is a word, as one Korean one may be. */
const enough = (words: string) => words.length > 1 || /[\p{Script=Han}\p{Script=Hangul}]/u.test(words);

/** Finding words in the document that is open: how many places there are, and the way from one to the next. */
export function Finder({ doc, from, raised, onShow, onClose }: {
  doc: PDFDocumentProxy;
  /** The page being read: the first place shown is there or after it. */
  from: () => number;
  /** Raised each time the reader asks for the field. */
  raised: number;
  onShow: (sought: Sought | null) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [hits, setHits] = useState<Box[][]>([]);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(true);
  /** All the places are listed, each with the words around it. */
  const [listed, setListed] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const read = useRef(new Map<number, PageText>());
  const words = typed.trim();

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [raised]);

  useEffect(() => {
    setHits([]);
    setAt(0);
    if (!enough(words)) return setDone(true);
    setDone(false);
    let live = true;
    const start = from();
    const timer = setTimeout(async () => {
      const found: Box[][] = [];
      let first = -1;
      let told = performance.now();
      for (let n = 1; live && n <= doc.numPages; n++) {
        const text = read.current.get(n) ?? (await textOf(doc, n).catch(() => null));
        if (!live) return;
        if (!text) continue;
        read.current.set(n, text);
        const here = hitsOn(n, text, words);
        if (first < 0 && n >= start && here.length > 0) {
          first = found.length;
          setAt(first);
        }
        found.push(...here);
        if (performance.now() - told > 200) {
          told = performance.now();
          setHits([...found]);
        }
      }
      if (!live) return;
      setHits(found);
      setDone(true);
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [words, doc]);

  // Until the first place at or after this page is known, the pages stay where they are.
  const now = hits[at];

  const tally = !enough(words) ? "" : hits.length > 0 ? `${t("{0} of {1}", at + 1, `${hits.length}${done ? "" : "+"}`)}${doc.numPages > 1 ? t(", p. {0}", hits[at]?.[0]?.page ?? "") : ""}` : done ? t("Not found") : t("Looking…");
  const listing = listed && hits.length > 1;
  // The list of places lies over the pages: when it comes, what is shown there is brought out from under it.
  useEffect(() => onShow(now ? { now, rest: hits.flatMap((h, i) => (i === at ? [] : h)), under: listing ? list.current?.getBoundingClientRect().bottom : undefined } : null), [hits, at, listing]);
  useEffect(() => () => onShow(null), []);
  useEffect(() => {
    if (listing) list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }, [listing, at]);
  /** The words around each place, a page at a time. */
  const around = () => {
    const by = new Map<number, ReturnType<typeof excerptsOn>>();
    const passed = new Map<number, number>();
    return hits.map((h) => {
      const page = h[0]!.page;
      if (!by.has(page)) by.set(page, excerptsOn(read.current.get(page)!, words));
      const i = passed.get(page) ?? 0;
      passed.set(page, i + 1);
      return { page, ...(by.get(page)![i] ?? { before: "", words, after: "" }) };
    });
  };

  const step = (by: 1 | -1) => hits.length > 0 && setAt((i) => (i + by + hits.length) % hits.length);
  return (
    <form
      className="finder"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        step(1);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        } else if (e.key === "Enter" && e.shiftKey) {
          e.preventDefault();
          step(-1);
        }
      }}
    >
      <Lens />
      <input ref={field} aria-label={t("Find in this document")} placeholder={t("Find in this document")} spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
      <span className="tally" role="status">
        {tally}
      </span>
      {hits.length > 1 && (
        <button type="button" className="quiet all" aria-expanded={listing} onClick={() => setListed((on) => !on)}>
          {listing ? t("Hide list") : t("List all")}
        </button>
      )}
      <button type="button" className="btn icon" aria-label={t("Previous")} title={t("Previous (Shift+Enter)")} disabled={hits.length < 2} onClick={() => step(-1)}>
        <Chevron back />
      </button>
      <button type="button" className="btn icon" aria-label={t("Next")} title={t("Next (Enter)")} disabled={hits.length < 2} onClick={() => step(1)}>
        <Chevron />
      </button>
      <button type="button" className="btn icon" aria-label={t("Close")} title={t("Close (Esc)")} onClick={onClose}>
        <Close />
      </button>
      {listing && (
        <ol ref={list} aria-label={t("Every place found")}>
          {around().map((e, i) => (
            <li key={i}>
              <button type="button" aria-current={i === at || undefined} onClick={() => setAt(i)}>
                <span>
                  {e.before}
                  <mark>{e.words}</mark>
                  {e.after}
                </span>
                <span className="page">{e.page}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </form>
  );
}
