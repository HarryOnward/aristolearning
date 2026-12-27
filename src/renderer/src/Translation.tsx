import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type RefObject } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { LANGUAGES, language, t, tagOf, type Language } from "../../shared/i18n";
import type { TranslatedBlock, TranslatedPage } from "../../shared/translation";
import type { Box } from "../../shared/types";
import { NO_AI, Problem, signedOut, whenChosen } from "./ChooseHere";
import { Divider } from "./Divider";
import { Check, Chevron, Close } from "./icons";
import { SelectionBar, isTerm, type Spot } from "./PageTools";
import { passageAt, passageOver, passagesOn, reachOf, type Passage } from "./passages";
import type { GoTo } from "./PdfView";
import { textOf, wordsBetween, type PageText } from "./seek";
import type { Selected } from "./selection";
import type { Pointed } from "./twin";
import "./translation.css";

/** How long the page being read has to stay the same before the sheet turns to it: a page that was only passed is not translated. */
const SETTLED = 400;
/** What the app says of a page whose translating was stopped: for another language, or to make room for the page the reader came to, which is nothing to tell them of. */
const STOPPED = "Stopped.";
/** How long the pointer has to rest on a block, or on a passage of the page, before the two are tinted: what it only passes over is not. */
const RESTED = 120;
const NO_BLOCKS: readonly TranslatedBlock[] = [];
/** How far the bar at a selection is from it and from the sheet's edges, and the room it needs under the selection: its own height, the gap, and the foot of the sheet, where the words fade out. */
const GAP = 8;
const BAR_ROOM = 64;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Whether what is known of a page is that very page, as it was made. */
const sameAs = (has: Outcome | undefined, page: TranslatedPage): boolean => has?.state === "done" && has.page.made === page.made && has.page.by === page.by;
const nameOf = (of: Language): string => LANGUAGES.find((l) => l.value === of)!.label;

/** What there is of a page in the reader's language: `arriving` is one the reader has come to that is being translated; `stopped` is one that was being translated before their eyes and no longer is. */
type Outcome = { state: "done"; page: TranslatedPage } | { state: "none" } | { state: "arriving" } | { state: "failed"; text: string } | { state: "stopped" };

/** The language, and what there is of each page in it. `turn` counts how often that was looked up: what was asked for before the last time is no longer waited for. */
interface Known {
  to: Language;
  turn: number;
  pages: Readonly<Record<number, Outcome>>;
}

/** What the pages tell the sheet of: where on them the pointer is, null once it is on none of them; and a click there that selected nothing and opened nothing. */
export interface FromPages {
  point(at: Pointed | null): void;
  press(at: Pointed): void;
}

/** Words of the translation the reader has selected, as what can be asked about them. */
interface Chosen {
  /** The passage of the page they translate, as a selection of it there would be; null where that is not known. */
  about: Selected | null;
  /** Where that passage is, for bringing it before the reader. */
  place: GoTo | null;
  /** The words themselves in quotation marks, to begin a question with; null when they are the whole of what translates the passage. */
  quoted: string | null;
  /** The words, when they are a word or an expression whose meaning can be asked for. */
  term: string | null;
}

/** Keeps what is selected to an element: a selection dragged out of it must not pull in the words of the rest of the window. */
function keepTo(host: HTMLElement | null) {
  const selection = window.getSelection();
  if (!host || !selection || selection.isCollapsed || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(host) || (host.contains(range.startContainer) && host.contains(range.endContainer))) return;
  const kept = range.cloneRange();
  if (!host.contains(kept.startContainer)) kept.setStart(host, 0);
  if (!host.contains(kept.endContainer)) kept.setEnd(host, host.childNodes.length);
  selection.removeAllRanges();
  selection.addRange(kept);
}

/** What stands in the sheet for a page, one under the other: a block, or with none the line that says a stretch of the page has no translation. */
interface Entry {
  key: string;
  block?: TranslatedBlock;
  /** What it is of on the page; null where that is not found. */
  passage: Passage | null;
}

/** The lines of a page that has not come yet, as paragraphs: how much of the sheet's width each takes. */
const TO_COME: readonly (readonly number[])[] = [
  [100, 100, 96, 62],
  [100, 98, 100, 100, 40],
  [100, 94, 71],
];

/** The language the translation is in, by its own name; behind it, the others. */
function Into({ to, onChoose }: { to: Language; onChoose: (to: Language) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const press = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.stopPropagation();
      setOpen(false);
      opener.current?.focus();
    };
    const away = (e: Event) => !(e.target instanceof Node && root.current?.contains(e.target)) && setOpen(false);
    document.addEventListener("keydown", press, true);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", press, true);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  /** The arrow keys go from one language to the next, and round. */
  const move = (e: ReactKeyboardEvent) => {
    // Gone on with Tab, the menu is not left open behind the reader.
    if (e.key === "Tab") return setOpen(false);
    const items = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const at = items.findIndex((item) => item === document.activeElement);
    const next = e.key === "ArrowDown" ? (at + 1) % items.length : e.key === "ArrowUp" ? (at - 1 + items.length) % items.length : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    items[next]?.focus();
  };

  return (
    <span className="into" ref={root}>
      <button className="quiet" id={id} ref={opener} aria-haspopup="menu" aria-expanded={open} aria-label={t("Translate into {0}, change", nameOf(to))} onClick={() => setOpen((on) => !on)}>
        {nameOf(to)}
        <Chevron />
      </button>
      {open && (
        <div className="languages" role="menu" aria-labelledby={id} ref={list} onKeyDown={move}>
          {LANGUAGES.map((l) => (
            <button
              key={l.value}
              role="menuitemradio"
              aria-checked={l.value === to}
              lang={l.tag}
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                opener.current?.focus();
                onChoose(l.value);
              }}
            >
              {l.label}
              {l.value === to && <Check />}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/** One block of a page, as what it is on the page. */
function Block({ block, ...its }: { block: TranslatedBlock } & HTMLAttributes<HTMLElement>) {
  if (block.kind === "title") return <h2 {...its}>{block.text}</h2>;
  if (block.kind === "heading") return <h3 {...its}>{block.text}</h3>;
  return (
    <p className={block.kind === "text" ? undefined : block.kind} {...its}>
      {block.text}
    </p>
  );
}

/**
 * The page being read, in the reader's language: a sheet in a column of its own at the right of the window, the pages beside
 * it as they are. It shows one page, the one the reader is at once they have been there for a moment, and has it translated
 * if it is not kept; when that page is whole, the next one is translated before the reader is there.
 *
 * A block and the passage of the page it translates show each other: the pointer resting on either tints both, a
 * click on the block brings the passage before the reader, and one on the passage the block. Words selected in a
 * block can be asked about as the passage itself can: the question is about that passage, and nothing is marked here.
 */
export function Translation({
  docId,
  page,
  pages,
  width,
  onWidth,
  onClose,
  onTurn,
  doc = null,
  fromPages,
  onTwin,
  onShow,
  onAsk,
  onMeaning,
}: {
  docId: string;
  /** The page being read; null until that is known. */
  page: number | null;
  /** How many pages the document has. */
  pages: number;
  /** The column's width, which the line at the sheet's edge gives it anew. */
  width: number;
  onWidth: (width: number | null) => void;
  /** The reader puts the sheet away from its own corner. */
  onClose: () => void;
  /** Brings the top of a page before the reader, who has asked here to read on. */
  onTurn: (page: number) => void;
  /** The pages, once they are laid out: in their print each block's passage is looked for. */
  doc?: PDFDocumentProxy | null;
  /** Where the sheet puts what it wants to be told of the pages. */
  fromPages?: RefObject<FromPages | null>;
  /** Told the passage to tint on the pages, where it lies; null when there is none any more. */
  onTwin?: (boxes: Box[] | null) => void;
  /** The reader wants a passage of the pages before them: it is brought there unless it is already. */
  onShow?: (at: GoTo) => void;
  /** The reader asks about what they selected in the translation: the passage it translates, if that is known, and the words selected when they are not the whole of it. */
  onAsk?: (about: Selected | null, quoted: string | null) => void;
  /** The reader asks what a selected word means: the passage it is from, if known, and the word. */
  onMeaning?: (about: Selected | null, term: string) => void;
}) {
  const sheet = useRef<HTMLElement>(null);
  const words = useRef<HTMLDivElement>(null);
  /** The line is as tall as the sheet. */
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** Null until it is known which language, and what is kept in it. */
  const [known, setKnown] = useState<Known | null>(null);
  /** The blocks there are so far of the pages being translated: of the one before the reader, and of those made before they come to them. */
  const [told, setTold] = useState<Readonly<Record<number, readonly TranslatedBlock[]>>>({});
  /** How many pages are ready of how many, while any is being translated. */
  const [far, setFar] = useState<{ ready: number; pages: number } | null>(null);
  /** The page the sheet shows. */
  const [shown, setShown] = useState(page);
  /** Why the language could not be changed. */
  const [problem, setProblem] = useState<string | null>(null);
  const turns = useRef(0);
  /** Which asking each page is waited for from. */
  const asks = useRef(new Map<number, number>());
  const asked = useRef(0);
  /** How far down each page the reader was. */
  const places = useRef<Record<number, number>>({});
  /** For what comes back later than it was asked for. */
  const now = useRef({ shown, to: known?.to ?? null });
  now.current = { shown, to: known?.to ?? null };

  const take = (to: Language, turn: number, kept: Readonly<Record<number, TranslatedPage>>) => {
    asks.current.clear();
    places.current = {};
    setTold({});
    setFar(null);
    setKnown({ to, turn, pages: Object.fromEntries(Object.entries(kept).map(([n, made]) => [n, { state: "done", page: made }])) });
  };
  /** What is kept is only what need not be asked for: where it cannot be read, each page says why when it is asked for. */
  const keptIn = (to: Language) => window.app.translate.kept(docId, to).catch((): Record<number, TranslatedPage> => ({}));

  useEffect(() => {
    const turn = ++turns.current;
    void (async () => {
      const to = await window.app.translate.language().catch(() => language());
      const kept = await keptIn(to);
      if (turns.current === turn) take(to, turn, kept);
    })();
    // Whatever comes back after the sheet is gone is not waited for.
    return () => void turns.current++;
  }, [docId]);

  useEffect(
    () =>
      window.app.translate.onTranslating((made) => {
        if (made.docId !== docId || made.language !== now.current.to) return;
        setTold((was) => ({ ...was, [made.page]: made.blocks }));
      }),
    [docId],
  );
  // Pages are translated before the reader comes to them, and while they are elsewhere: each is taken as it comes whole.
  useEffect(
    () =>
      window.app.translate.onProgress(({ docId: of, language: to, working, ready, pages: all, made }) => {
        if (of !== docId || to !== now.current.to) return;
        setFar(working.length > 0 ? { ready, pages: all } : null);
        // What had come of a page that is no longer being translated is nothing to show.
        setTold((was) => (Object.keys(was).every((n) => working.includes(Number(n))) ? was : Object.fromEntries(Object.entries(was).filter(([n]) => working.includes(Number(n))))));
        if (made) setKnown((was) => (was && was.to === to && !sameAs(was.pages[made.page], made.translated) ? { ...was, pages: { ...was.pages, [made.page]: { state: "done", page: made.translated } } } : was));
      }),
    [docId],
  );

  /** What has come of a page, or with null that nothing is known of it any more. */
  const settle = (turn: number, n: number, out: Outcome | null) => {
    setTold((was) => {
      if (!(n in was)) return was;
      const { [n]: _, ...rest } = was;
      return rest;
    });
    setKnown((was) => {
      if (!was || was.turn !== turn) return was;
      // A page that is before the reader as it was made stays the one it is.
      if (out?.state === "done" && sameAs(was.pages[n], out.page)) return was;
      const { [n]: _, ...rest } = was.pages;
      return { ...was, pages: out ? { ...rest, [n]: out } : rest };
    });
  };

  /**
   * Tells the app that the reader has come to a page: it is translated unless it is kept, and the pages after it are from
   * then on. A page that is whole stays before the reader meanwhile. `again`: though it is kept.
   */
  const ask = (n: number, how: { again?: boolean } = {}) => {
    if (!known) return;
    const { to, turn } = known;
    const mine = ++asked.current;
    asks.current.set(n, mine);
    const has = known.pages[n]?.state;
    if (how.again) setTold(({ [n]: _, ...rest }) => rest);
    if (how.again || !(has === "done" || has === "none" || has === "arriving")) setKnown((was) => (was && was.turn === turn ? { ...was, pages: { ...was.pages, [n]: { state: "arriving" } } } : was));
    /** Still the asking the page is waited for from: what went wrong with an earlier one is told by the later. */
    const waited = () => asks.current.get(n) === mine;
    window.app.translate.page(docId, n, to, how).then(
      (out) => {
        if (turns.current !== turn) return;
        if (waited()) asks.current.delete(n);
        // A page that came whole is whole, whoever asked for it.
        settle(turn, n, out.state === "done" ? { state: "done", page: out.page } : { state: "none" });
      },
      (e: unknown) => {
        if (turns.current !== turn || !waited()) return;
        asks.current.delete(n);
        const text = message(e);
        // What went wrong is the reader's to hear while they are at the page, and nothing to tell them of when they are elsewhere.
        settle(turn, n, now.current.shown !== n ? null : text !== STOPPED ? { state: "failed", text } : { state: "stopped" });
      },
    );
  };

  // It follows the page being read once that has been the same for a moment; the first is taken at once.
  useEffect(() => {
    if (page === null || page === now.current.shown) return;
    if (now.current.shown === null) return setShown(page);
    const timer = setTimeout(() => setShown(page), SETTLED);
    return () => clearTimeout(timer);
  }, [page]);

  const at = known && shown !== null ? known.pages[shown] : undefined;
  // The app is told of each page the reader comes to, kept or not: the pages after it are translated from there. One that went wrong or was stopped is asked for anew then, and not by itself while the reader stays at it.
  useEffect(() => {
    if (known && shown !== null) ask(shown);
  }, [docId, known?.turn, shown]);
  // What went wrong with a page is said while the reader is at it. It is forgotten once they have left: back at it, it is asked for anew, with nothing of before said first.
  useEffect(() => {
    if (shown === null) return;
    return () =>
      setKnown((was) => {
        const has = was?.pages[shown]?.state;
        if (!was || (has !== "failed" && has !== "stopped")) return was;
        const { [shown]: _, ...rest } = was.pages;
        return { ...was, pages: rest };
      });
  }, [shown]);

  // Where the reader left a page, or the top of one they have not seen.
  useLayoutEffect(() => {
    if (words.current) words.current.scrollTop = shown === null ? 0 : (places.current[shown] ?? 0);
  }, [shown, known?.turn]);

  // An AI chosen where one was missed is asked at once for what was wanted of it.
  const failed = at?.state === "failed" ? at.text : null;
  const retry = useRef(() => {});
  retry.current = () => {
    if (shown !== null && failed !== null) ask(shown);
  };
  useEffect(() => whenChosen(() => retry.current()), []);

  const choose = async (to: Language) => {
    if (!known || to === known.to) return;
    setProblem(null);
    try {
      await window.app.translate.choose(to);
    } catch (e) {
      return setProblem(message(e));
    }
    // From here on nothing of the language before is taken: its pages are stopped, and a document is translated into one language at a time.
    const turn = ++turns.current;
    await window.app.translate.stop(docId).catch(() => {});
    const kept = await keptIn(to);
    if (turns.current === turn) take(to, turn, kept);
  };

  const arriving = at?.state === "arriving";
  const blocks = at?.state === "done" ? at.page.blocks : arriving && shown !== null ? (told[shown] ?? NO_BLOCKS) : NO_BLOCKS;
  const same = at?.state === "done" && at.page.same === true;
  const whole = at?.state === "done" || at?.state === "none";

  /** The print of a page, once it is read. */
  const [print, setPrint] = useState<{ doc: PDFDocumentProxy; page: number; text: PageText } | null>(null);
  useEffect(() => {
    if (!doc || shown === null) return;
    let live = true;
    textOf(doc, shown).then(
      (text) => live && setPrint({ doc, page: shown, text }),
      // A page whose print cannot be read is shown all the same: its blocks only have no passages.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [doc, shown]);
  const printed = print && print.doc === doc && print.page === shown ? print.text : null;
  const found = useMemo(() => (printed && shown !== null ? passagesOn(shown, printed, blocks) : null), [printed, shown, blocks]);
  // What of the page has no block is said once the page is whole: until then it may only not have come yet.
  const finished = at?.state === "done";
  const entries = useMemo((): Entry[] => {
    const none = (after: number): Entry[] => (finished ? (found?.gaps ?? []) : []).filter((gap) => gap.after === after).map((gap) => ({ key: `g${gap.start}`, passage: gap }));
    return [...none(-1), ...blocks.flatMap((block, i): Entry[] => [{ key: `b${i}`, block, passage: found?.of[i] ?? null }, ...none(i)])];
  }, [blocks, found, finished]);

  const list = useRef<HTMLDivElement>(null);
  const uid = useId();
  const elOf = (key: string) => list.current?.querySelector<HTMLElement>(`[data-entry="${key}"]`);
  /** The entry that is tinted, with its passage: the one the pointer rests on, here or on the pages, or the one come to with the keys. */
  const [marked, setMarked] = useState<string | null>(null);
  /** What the pointer is on, and the wait until it has rested there. */
  const resting = useRef<{ on: string | null; timer?: ReturnType<typeof setTimeout> | undefined }>({ on: null });
  const point = (on: string | null) => {
    if (on !== null && on === resting.current.on) return;
    clearTimeout(resting.current.timer);
    resting.current = { on, timer: on === null ? undefined : setTimeout(() => setMarked(on), RESTED) };
    // What it has left is let go at once.
    setMarked(null);
  };
  // What was pointed at is of the page, and of the language, that was shown.
  useEffect(() => {
    clearTimeout(resting.current.timer);
    resting.current = { on: null };
    setMarked(null);
  }, [shown, known?.turn]);
  useEffect(() => () => clearTimeout(resting.current.timer), []);

  const twin = marked === null ? null : (entries.find((entry) => entry.key === marked)?.passage?.boxes ?? null);
  const tellTwin = useRef(onTwin);
  tellTwin.current = onTwin;
  const toldTwin = useRef<Box[] | null>(null);
  useEffect(() => {
    if (twin === toldTwin.current) return;
    toldTwin.current = twin;
    tellTwin.current?.(twin);
  }, [twin]);
  useEffect(
    () => () => {
      if (toldTwin.current) tellTwin.current?.(null);
    },
    [],
  );

  /** The entry a point of the pages belongs to. */
  const keyAt = (where: Pointed): string | null => entries[passageAt(entries.map((entry) => entry.passage), where)]?.key ?? null;
  if (fromPages)
    fromPages.current = {
      point: (where) => point(where && keyAt(where)),
      press: (where) => {
        const key = keyAt(where);
        if (key !== null) elOf(key)?.scrollIntoView({ block: "nearest" });
      },
    };
  useEffect(
    () => () => {
      if (fromPages) fromPages.current = null;
    },
    [],
  );

  const entryOf = (target: EventTarget) => {
    const key = target instanceof Element ? target.closest<HTMLElement>("[data-entry]")?.dataset["entry"] : undefined;
    return entries.find((entry) => entry.key === key);
  };
  const bring = (entry: Entry) => {
    if (shown !== null && entry.passage) onShow?.({ page: shown, y: entry.passage.y, seen: reachOf(entry.passage) });
  };
  /** Up and Down go from one to the next, each as if the pointer rested on it; Enter is a click on it. */
  const keyed = (e: ReactKeyboardEvent) => {
    // Held with Shift they go on with a selection.
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    const i = entries.findIndex((entry) => entry.key === marked);
    if (e.key === "Enter" && i >= 0) {
      e.preventDefault();
      return bring(entries[i]!);
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const next = entries[e.key === "ArrowDown" ? Math.min(i + 1, entries.length - 1) : Math.max(i - 1, 0)];
    if (!next) return;
    e.preventDefault();
    clearTimeout(resting.current.timer);
    resting.current = { on: null };
    setMarked(next.key);
    elOf(next.key)?.scrollIntoView({ block: "nearest" });
  };
  const marks = (entry: Entry) => ({ id: `${uid}-${entry.key}`, "data-entry": entry.key, "data-twin": marked === entry.key || undefined });

  /** The bar at the words selected here, placed in what the words scroll in, and what it asks about. */
  const [bar, setBar] = useState<(Chosen & { at: Spot; above: boolean }) | null>(null);
  /** What of the translation is selected; null when nothing of it is. */
  const chosen = (): (Chosen & { range: Range }) | null => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0 || shown === null) return null;
    const range = selection.getRangeAt(0);
    // One that reaches out of the sheet is not of the translation: the whole window selected, or the pages and what is beside them.
    if (!sheet.current?.contains(range.commonAncestorContainer)) return null;
    /** The words it holds of each block, for those it holds any of: one that only ends at the head of a block holds none of it. */
    const held = entries.flatMap((entry) => {
      const el = entry.block && elOf(entry.key);
      if (!el || !range.intersectsNode(el)) return [];
      const [part, all] = [range.cloneRange(), document.createRange()];
      all.selectNodeContents(el);
      if (part.compareBoundaryPoints(Range.START_TO_START, all) < 0) part.setStart(all.startContainer, all.startOffset);
      if (part.compareBoundaryPoints(Range.END_TO_END, all) > 0) part.setEnd(all.endContainer, all.endOffset);
      const text = part.toString().replace(/\s+/g, " ").trim();
      return text ? [{ passage: entry.passage, text, whole: text === entry.block!.text.replace(/\s+/g, " ").trim() }] : [];
    });
    if (held.length === 0) return null;
    // As if the passage had been selected on the page: of several blocks, from where the first one's begins to where the last one's ends.
    const [first, last] = [held[0]!.passage, held.at(-1)!.passage];
    const passage = !printed || !first || !last ? null : held.length === 1 ? first : passageOver(shown, printed, first, last);
    const quote = passage && printed ? wordsBetween(printed, passage.start, passage.end) : "";
    const about = passage && quote ? { anchor: { page: shown, quote }, boxes: passage.boxes } : null;
    const place = passage && about ? { page: shown, y: passage.y, seen: reachOf(passage) } : null;
    const said = held.map((of) => of.text).join(" ");
    // Words that are all there is of the passage need not be said again; with no passage the words are all the question has.
    return { about, place, quoted: about && held.every((of) => of.whole) ? null : `“${said}” `, term: held.length === 1 && isTerm(said) ? said : null, range };
  };
  /** Where the bar goes for a selection, in what the words scroll in: hanging from its last line; standing on its first where there is no room below; at the top where both are out of sight. */
  const spot = (range: Range): { at: Spot; above: boolean } => {
    const pane = words.current!;
    const [sel, frame] = [range.getBoundingClientRect(), pane.getBoundingClientRect()];
    const below = sel.bottom + BAR_ROOM <= frame.bottom && sel.bottom >= frame.top;
    const above = !below && sel.top - frame.top >= BAR_ROOM;
    const y = below ? sel.bottom + GAP : above ? sel.top - GAP : frame.top + GAP;
    return { at: { left: sel.left + sel.width / 2 - frame.left + pane.scrollLeft, top: y - frame.top + pane.scrollTop }, above };
  };
  /** The bar is about what is selected in the translation: it is there once that is, and goes when it is let go, by whatever means. */
  const look = useRef(() => {});
  look.current = () => {
    const now = words.current ? chosen() : null;
    if (!now) return setBar(null);
    const { range, ...of } = now;
    setBar({ ...of, ...spot(range) });
  };
  /** Either is done with what was selected, which is let go. The passage is wanted before the reader first: the question will stand beside it. */
  const askAbout = () => {
    if (!bar) return;
    setBar(null);
    window.getSelection()?.removeAllRanges();
    if (bar.place) onShow?.(bar.place);
    onAsk?.(bar.about, bar.quoted);
  };
  const askMeaning = () => {
    if (!bar || bar.term === null) return;
    setBar(null);
    window.getSelection()?.removeAllRanges();
    if (bar.place) onShow?.(bar.place);
    onMeaning?.(bar.about, bar.term);
  };
  /** The keys act on the bar as it is when they are pressed. */
  const keys = useRef({ bar, askAbout, askMeaning });
  keys.current = { bar, askAbout, askMeaning };
  /** A button is held that was pressed in the sheet, and with `here` on its blocks: a selection is being dragged out. */
  const button = useRef({ down: false, here: false });
  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | undefined;
    // A press elsewhere in the window is not waited for: what it lets go of here is no longer offered anything.
    const down = (e: MouseEvent) => {
      // What the last press left selected is not looked at once another has begun.
      clearTimeout(later);
      button.current.down = e.target instanceof Node && Boolean(sheet.current?.contains(e.target));
    };
    const up = () => {
      if (button.current.here) {
        keepTo(list.current);
        document.body.classList.remove("selecting-translation");
      }
      button.current = { down: false, here: false };
      // After the event, so the browser has settled what is selected.
      clearTimeout(later);
      later = setTimeout(() => look.current(), 0);
    };
    const changed = () => {
      // While it is being dragged out nothing is offered for it yet.
      if (!button.current.down) look.current();
    };
    const press = (e: KeyboardEvent) => {
      const now = keys.current;
      if (!now.bar) return;
      if (e.key === "Escape") return setBar(null);
      // A and M are letters wherever something is being typed.
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
      const letter = e.key.toLowerCase();
      if (letter !== "a" && !(letter === "m" && now.bar.term !== null)) return;
      e.preventDefault();
      if (letter === "a") now.askAbout();
      else now.askMeaning();
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("mouseup", up);
    document.addEventListener("selectionchange", changed);
    document.addEventListener("keydown", press);
    return () => {
      clearTimeout(later);
      document.body.classList.remove("selecting-translation");
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("mouseup", up);
      document.removeEventListener("selectionchange", changed);
      document.removeEventListener("keydown", press);
    };
  }, []);
  // What was selected was of the page, and of the language, that was shown.
  useEffect(() => setBar(null), [shown, known?.turn]);
  const pane = words.current;
  const within = pane ? { left: pane.scrollLeft + GAP, right: pane.scrollLeft + pane.clientWidth - GAP } : undefined;
  return (
    <aside className="translation" ref={sheet} aria-label={t("Translation")}>
      <Divider label={t("Width of the translation")} at={0} height={height} width={width} onWidth={onWidth} />
      <header>
        <span className="page">{shown === null ? "" : t("Page {0}", shown)}</span>
        {/* Always there, and empty when nothing is being translated: nothing in the head moves when it comes and goes. */}
        <span className="far">{far ? t("{0} of {1} translated", far.ready, far.pages) : ""}</span>
        {known && <Into to={known.to} onChoose={(to) => void choose(to)} />}
        <button className="btn icon close" aria-label={t("Close")} title={t("Close")} onClick={onClose}>
          <Close />
        </button>
      </header>
      <div
        className="words"
        ref={words}
        onScroll={(e) => {
          if (shown !== null) places.current[shown] = e.currentTarget.scrollTop;
        }}
      >
        {problem !== null && <Problem text={problem} />}
        {same && <p className="says">{t("This page is already in {0}.", nameOf(known!.to))}</p>}
        {at?.state === "none" && <p className="says">{t("This page has no text to translate.")}</p>}
        <div
          className="blocks"
          ref={list}
          lang={known ? tagOf(known.to) : undefined}
          role="group"
          aria-label={shown === null ? undefined : t("Page {0}", shown)}
          tabIndex={entries.length > 0 ? 0 : undefined}
          aria-activedescendant={marked === null ? undefined : `${uid}-${marked}`}
          onMouseMove={(e) => {
            // While a button is held a selection is being dragged out.
            if (e.buttons === 0) point(entryOf(e.target)?.passage ? entryOf(e.target)!.key : null);
          }}
          onMouseLeave={() => point(null)}
          onMouseDown={(e: ReactMouseEvent) => {
            point(null);
            setBar(null);
            if (e.button !== 0) return;
            // Until the button is let go nothing else in the window shows as selected (see reader.css), and what was dragged out here is then kept to the translation.
            button.current = { down: true, here: true };
            document.body.classList.add("selecting-translation");
          }}
          onClick={(e: ReactMouseEvent) => {
            const entry = entryOf(e.target);
            // A click that ended a selection of words is not one on the block.
            if (entry && window.getSelection()?.isCollapsed !== false) bring(entry);
          }}
          onKeyDown={keyed}
          onBlur={() => {
            // What was come to with the keys is let go when the reader goes elsewhere.
            if (resting.current.on === null) setMarked(null);
          }}
        >
          {entries.map((entry) =>
            entry.block ? (
              <Block key={entry.key} block={entry.block} {...marks(entry)} />
            ) : (
              // The interface says this, in its own language.
              <p key={entry.key} className="untranslated" lang={tagOf(language())} {...marks(entry)}>
                {t("This passage has no translation.")}
              </p>
            ),
          )}
        </div>
        {bar && <SelectionBar at={bar.at} above={bar.above} {...(within ? { within } : {})} onAsk={askAbout} {...(bar.term !== null ? { onMeaning: askMeaning } : {})} />}
        {arriving && (
          // In the language to come, so that its lines are as far apart as the words' will be.
          <div className="arriving" aria-hidden="true" lang={known ? tagOf(known.to) : undefined}>
            {TO_COME.map((lines, i) => (
              <div key={i}>
                {lines.map((share, j) => (
                  <i key={j} style={{ width: `${share}%` }} />
                ))}
              </div>
            ))}
          </div>
        )}
        {failed !== null && (
          <div className="wrong">
            <Problem text={failed} />
            {/* Where the way out is to choose an AI or to sign in, that is offered with the words, and the page is asked for again once it is done. */}
            {failed !== NO_AI && !signedOut(failed) && (
              <button className="btn" onClick={() => shown !== null && ask(shown)}>
                {t("Try again")}
              </button>
            )}
          </div>
        )}
        {shown !== null && (whole || at?.state === "stopped") && (
          <footer>
            {whole && shown < pages && (
              <button
                className="btn"
                onClick={() => {
                  setShown(shown + 1);
                  onTurn(shown + 1);
                }}
              >
                {t("Next page")}
              </button>
            )}
            {at?.state !== "none" && (
              <button className="quiet" onClick={() => ask(shown, { again: true })}>
                {t("Translate this page again")}
              </button>
            )}
          </footer>
        )}
      </div>
      <p className="unseen" role="status">
        {arriving ? t("Translating…") : ""}
      </p>
    </aside>
  );
}
