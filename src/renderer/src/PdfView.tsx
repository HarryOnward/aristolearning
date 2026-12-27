import { said, t } from "../../shared/i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentProxy, type PDFPageProxy, type PageViewport } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { linkAt, linkWords, shownAddress, tintOf, webLinks, type Link, type Patch } from "../../shared/links";
import { INK } from "../../shared/sheet";
import { plain } from "../../shared/plain";
import { HIGHLIGHT_COLORS, type HighlightColor } from "../../shared/notes";
import type { Anchor, Box, Place } from "../../shared/types";
import type { Section } from "../../shared/sections";
import { dayOf } from "../../shared/readings";
import { dwell, neededToRead } from "./dwell";
import { pictureFigures } from "./looks";
import { sectionsOf } from "./outline";
import type { Sought } from "./Finder";
import { countOf, sentenceFor } from "../../shared/rests";
import { textIn, textOf } from "./seek";
import { arrange, findQuote, usualSlip, type Arrangement } from "./beside";
import { Divider } from "./Divider";
import { drawnAt, glide, roomIn, type Drawn, type Stood } from "./glide";
import { NoteCard, SelectionBar, isPassage, isTerm, type Spot } from "./PageTools";
import { caretNear, dragTo, wholeWords, type Caret } from "./drag";
import { anchorFromSelection, boxesFrom, noteAt, type Selected } from "./selection";
import { paintTwin, watchPointer, type Pointed } from "./twin";
import "./pdf.css";

GlobalWorkerOptions.workerSrc = workerUrl;

/** Where the build puts PDF.js's run-time data (see electron.vite.config.ts). */
const data = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href;

/** How far what floats over the pages stands off the text it is about and off the pane's edges, and the room the bar needs above a selection to stand there. */
const GAP = 8;
const BAR_ROOM = 56;
/** How far past a highlight's edge a click still opens it, in pixels: to the side, where the mark of its note is, and above and below. */
const REACH = { x: 18, y: 3 };
/** How long a second press may take to follow the first, in milliseconds. */
const TWICE = 250;
/** Scrolled this far, the document's own title is out of sight. */
const TITLE_GONE = 160;
/** How far down the pane a question with no passage is put when it is begun. */
const HERE = 48;
/** The page being read is the one this far down the pane, as a share of its height. */
const READ_AT = 0.4;

/** How long the pages' width must have been left alone before they are drawn anew for it, in milliseconds. */
const SETTLED = 180;

interface Slot {
  show(): void;
  hide(): void;
  /** Draws the page anew for the width it has now, if it was drawn for another. */
  redraw(): void;
  destroy(): void;
}

/**
 * One page: its canvas exists only while the page is near the viewport; its text layer, once built, stays. `scaleNow`
 * is how much larger than in the file it is shown. `linked` is told its links out to the web, once. `tint`, where
 * there is one, is laid over the words of those links on every drawing of the page, which gives them their colour.
 */
function makeSlot(page: PDFPageProxy, scaleNow: () => number, el: HTMLElement, linked: (links: Link[]) => void, tint: string | null = null): Slot {
  let canvas: HTMLCanvasElement | null = null;
  /** The drawing under way: it takes the place of `canvas` once it is whole. */
  let next: { canvas: HTMLCanvasElement; task: ReturnType<PDFPageProxy["render"]> } | null = null;
  let drawnAt = 0;
  let text: TextLayer | null = null;
  let lettered = false;
  /** Where the words of the page's links lie, once that is known. */
  let words: readonly Patch[] | null = null;
  /** The drawings that are whole, and those of them whose links have their colour. */
  const whole = new WeakSet<HTMLCanvasElement>();
  const coloured = new WeakSet<HTMLCanvasElement>();

  /**
   * Gives the words of the links on a drawing their colour, once the drawing is whole and it is known where they
   * lie. Until then the drawing is out of sight, so that the words are never seen in the ink they were printed in
   * and then in another. Laid over as a screen, the colour is taken by the ink and leaves the paper as it was. It
   * is laid once: a second time would make the colour paler.
   */
  const colour = (c: HTMLCanvasElement) => {
    if (!tint || !words || !whole.has(c) || coloured.has(c)) return;
    coloured.add(c);
    const ctx = words.length ? c.getContext("2d") : null;
    if (ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = tint;
      // One shape of all of them, filled once: where two runs of words meet, nothing is coloured twice.
      ctx.beginPath();
      for (const { x, y, w, h } of words) ctx.rect(x * c.width, y * c.height, w * c.width, h * c.height);
      ctx.fill();
      ctx.restore();
    }
    c.style.visibility = "";
  };

  const empty = (c: HTMLCanvasElement) => {
    c.width = 0; // gives its memory back at once
    c.remove();
  };
  const cancel = () => {
    next?.task.cancel();
    if (next && next.canvas !== canvas) empty(next.canvas);
    next = null;
  };
  const draw = (viewport: PageViewport) => {
    cancel();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const fresh = document.createElement("canvas");
    fresh.width = Math.floor(viewport.width * ratio);
    fresh.height = Math.floor(viewport.height * ratio);
    if (tint) fresh.style.visibility = "hidden"; // until its links have their colour
    drawnAt = viewport.scale;
    if (!canvas) el.prepend((canvas = fresh));
    const task = page.render({ canvas: fresh, viewport, ...(ratio !== 1 ? { transform: [ratio, 0, 0, ratio, 0, 0] } : {}) });
    const mine = (next = { canvas: fresh, task });
    task.promise.then(
      () => {
        if (next !== mine) return;
        next = null;
        whole.add(fresh);
        colour(fresh);
        // The old drawing, stretched to the page's new size, is what is seen until the new one is whole.
        if (canvas === fresh) return;
        canvas?.replaceWith(fresh);
        if (canvas) canvas.width = 0;
        canvas = fresh;
      },
      () => {}, // a cancelled render rejects; nothing to do
    );
  };
  const hide = () => {
    cancel();
    if (canvas) empty(canvas);
    canvas = null;
  };

  return {
    redraw() {
      const scale = scaleNow();
      if (!canvas || scale === drawnAt) return;
      const viewport = page.getViewport({ scale });
      draw(viewport);
      text?.update({ viewport });
    },
    show() {
      const viewport = page.getViewport({ scale: scaleNow() });
      if (!canvas) draw(viewport);
      if (!lettered) {
        lettered = true;
        const layer = document.createElement("div");
        layer.className = "textLayer";
        el.append(layer);
        const letters = page.getTextContent();
        const marked = page.getAnnotations().then((all) => webLinks(all, page.getViewport({ scale: 1 })));
        // The text that is selected has to be the text that was kept (see plain).
        void letters.then((content) => {
          for (const item of content.items) if ("str" in item) item.str = plain(item.str);
          if (!layer.isConnected) return;
          text = new TextLayer({ textContentSource: content, container: layer, viewport: page.getViewport({ scale: scaleNow() }) });
          text.render().catch(() => {});
        }, () => {});
        void marked.then(linked, () => {});
        // Whatever goes wrong in finding the words of the links, the page is shown: with them in the ink they were printed in.
        if (tint) {
          void Promise.all([letters, marked])
            .then(([content, links]) => linkWords(links, content.items, page.getViewport({ scale: 1 })))
            .catch((): Patch[] => [])
            .then((found) => {
              words = found;
              if (canvas) colour(canvas);
            });
        }
      }
    },
    hide,
    destroy() {
      hide();
      text?.cancel();
    },
  };
}

/** How much of a page has to be in the pane, or how much of the pane a page has to fill, for it to be before the reader. */
const BEFORE = 0.5;

/**
 * Lays out every page and draws those near the viewport. Returns the undo, and a way to draw them anew once
 * their width has changed. The pages are as wide as `--page` on `root` says, and everything on them follows.
 */
function layoutPages(doc: PDFDocumentProxy, host: HTMLElement, root: HTMLElement, pageWidth: () => number, laid: () => void, linked: (page: number, links: Link[]) => void, tint: string | null): { undo: () => void; redraw: () => void; before: () => number[] } {
  let cancelled = false;
  const slots = new Map<Element, Slot>();
  /** The pages in or near the pane. */
  const near = new Set<HTMLElement>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const slot = slots.get(entry.target);
        if (entry.isIntersecting) slot?.show();
        else slot?.hide();
        if (entry.isIntersecting) near.add(entry.target as HTMLElement);
        else near.delete(entry.target as HTMLElement);
      }
    },
    { root, rootMargin: "800px 0px" },
  );

  void (async () => {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      if (cancelled) return;
      const natural = page.getViewport({ scale: 1 });
      const el = document.createElement("div");
      el.className = "page";
      el.dataset["page"] = String(n);
      el.style.setProperty("--total-scale-factor", `calc(var(--page) / ${natural.width})`);
      el.style.height = `calc(var(--total-scale-factor) * ${natural.height}px)`;
      // The reader's highlights: over the page's picture (which is put first when drawn) and under its text (put last).
      const marks = document.createElement("div");
      marks.className = "marks";
      // Outside what can be selected or reached: a selection dragged past the edge of the page must not come to rest in here.
      marks.inert = true;
      el.append(marks);
      host.append(el);
      slots.set(el, makeSlot(page, () => pageWidth() / natural.width, el, (links) => !cancelled && linked(n, links), tint));
      observer.observe(el);
    }
    root.scrollTop = 0; // a document opens at its first page
    laid();
  })();

  const undo = () => {
    cancelled = true;
    observer.disconnect();
    for (const slot of slots.values()) slot.destroy();
    host.replaceChildren();
  };
  // The pages that are before the reader: those of which half is in the pane, and one that fills half of the pane.
  const before = () => {
    const pane = root.getBoundingClientRect();
    if (pane.height <= 0) return [];
    return [...near].flatMap((el) => {
      const page = el.getBoundingClientRect();
      const seen = Math.min(page.bottom, pane.bottom) - Math.max(page.top, pane.top);
      return seen >= BEFORE * page.height || seen >= BEFORE * pane.height ? [Number(el.dataset["page"])] : [];
    });
  };
  return { undo, redraw: () => slots.forEach((slot) => slot.redraw()), before };
}

/** A passage a question has been asked about, or is being asked about: marked on its page. */
export interface Asked {
  /** The question's number; 0 for the one being written. */
  n: number;
  boxes: readonly Box[];
  open: boolean;
}

/** Stands for a question's number on a passage that is only shown to the reader. */
const BROUGHT = -1;

/** A place on a page to bring into view: at the top, or with the passage there shown until the reader clicks on the pages. */
export type GoTo = Place & { top?: boolean; quote?: string; /** What an answer says of the page, where it quotes nothing from it. */ claim?: string; /** From where to where down the page the passage reaches that is wanted: one that is wholly in the pane already is left where it is. */ seen?: { from: number; to: number } };

/** What is drawn beside the pages is told where the pages are, and scrolls with them. */
export interface Margin {
  /** The pane everything scrolls in. */
  pane: HTMLElement;
  /** The page's right edge, from the pane's left, while nothing is open beside it. It moves over for what is opened (see pdf.css). */
  edge: number;
  /** How wide an open question is, and how wide a folded one may be. */
  slip: number;
  flags: number;
  /** Print beside the page is larger. */
  wide: boolean;
  /** There is no room beside the page for more than a flag's number. */
  narrow: boolean;
  /** Gives what is open the width the reader drags it to, null for the usual one. Absent where its width cannot be changed. */
  widen?: (width: number | null) => void;
  /** How far down the pane's contents a place on a page is. */
  down: (place: Place) => number;
  /** The place at the top of what is being read now. */
  here: () => Place;
  /** Where a passage lies on its page, found by its words; empty when it cannot be found. */
  find: (anchor: Anchor) => Promise<Box[]>;
}

/** The place on the pages that is `line` down the pane's contents. */
function placeAt(host: HTMLElement, line: number): Place {
  const all = [...host.querySelectorAll<HTMLElement>("[data-page]")];
  const at = all.findLast((p) => p.offsetTop <= line) ?? all[0];
  if (!at) return { page: 1, y: 0 };
  return { page: Number(at.dataset["page"]), y: Math.min(1, Math.max(0, (line - at.offsetTop) / at.offsetHeight)) };
}

/** Where a passage lies on its page, found by its words; empty when it cannot be found. */
async function find(doc: PDFDocumentProxy, anchor: Anchor): Promise<Box[]> {
  if (anchor.page > doc.numPages) return [];
  const { runs, width, height } = await textOf(doc, anchor.page);
  return boxesFrom(findQuote(runs, anchor.quote), [{ page: anchor.page, rect: { left: 0, top: 0, width, height } }]);
}

/** Where the sentence lies on a page that a statement seems to have been taken from; empty when none can be told. */
export async function findFor(doc: PDFDocumentProxy, { page, quote, claim }: { page: number; quote?: string | undefined; claim?: string | undefined }): Promise<Box[]> {
  if (quote) return find(doc, { page, quote });
  if (!claim || page > doc.numPages) return [];
  const sentence = sentenceFor(textIn(await textOf(doc, page)), claim);
  return sentence ? find(doc, { page, quote: sentence }) : [];
}

const sameLine = (a: Box, b: Box) => a.page === b.page && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) < 0.02;

/** Draws `marks`, and the passages asked about, on whichever of the pages exist. */
function paint(host: HTMLElement, marks: readonly Mark[], asked: readonly Asked[]): void {
  for (const layer of host.querySelectorAll<HTMLElement>(".page > .marks")) {
    const page = Number(layer.parentElement?.dataset["page"]);
    layer.replaceChildren(
      ...asked.flatMap((q) =>
        q.boxes
          .filter((b) => b.page === page)
          .map((b) => {
            const el = document.createElement("div");
            el.className = "asked";
            el.dataset["question"] = String(q.n);
            el.dataset["open"] = String(q.open);
            Object.assign(el.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
            return el;
          }),
      ),
      ...marks.flatMap((m) => {
        const drawn = m.boxes
          .filter((b) => b.page === page)
          .map((b) => {
            const el = document.createElement("div");
            el.className = "mark";
            el.dataset["note"] = String(m.id);
            el.dataset["color"] = m.color ?? HIGHLIGHT_COLORS[0];
            // The same passage, open as a question, is shown as that: the two colours together would be neither.
            if (asked.some((q) => q.open && q.boxes.some((o) => sameLine(o, b)))) el.dataset["under"] = "true";
            Object.assign(el.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
            return el;
          });
        // A highlight the reader has written on says so at its end.
        const end = lastBox(m);
        if (m.text && end?.page === page) {
          const flag = document.createElement("div");
          flag.className = "note-flag";
          Object.assign(flag.style, { left: `${(end.x + end.w) * 100}%`, top: `${end.y * 100}%` });
          drawn.push(flag);
        }
        return drawn;
      }),
    );
  }
}

/** Something to draw on the pages: a highlight of the reader's, and their note on it (empty when there is none). */
export interface Mark {
  id: number;
  boxes: Box[];
  text: string;
  /** Absent on a highlight made before there were colours: it is drawn in the first. */
  color?: HighlightColor;
}

/** Where a highlight ends: its last piece, on its last page. */
const lastBox = (m: { boxes: readonly Box[] }): Box | undefined => m.boxes.reduce<Box | undefined>((last, b) => (!last || b.page > last.page || (b.page === last.page && b.y >= last.y) ? b : last), undefined);

/**
 * Where the selected words themselves are. The rectangles of a range include those of every element wholly inside it,
 * and a selection that takes in the end of one page holds the whole of the next.
 */
function textRects(range: Range): DOMRect[] {
  const within = range.commonAncestorContainer;
  if (within.nodeType === Node.TEXT_NODE) return [...range.getClientRects()];
  const words = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
  const rects: DOMRect[] = [];
  for (let node = words.nextNode(); node; node = words.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const part = document.createRange();
    part.selectNodeContents(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    if (!part.collapsed) rects.push(...part.getClientRects());
  }
  return rects;
}

/**
 * The pages of a PDF, each with a selectable text layer. `onSelect` is called when the reader finishes
 * a selection on a page (with the passage and where it lies) or clicks a page without selecting (with null).
 * `marks` are drawn on the pages; a new `goTo` brings that place on a page into view, or, with `top`, to the top.
 * `onPlace` is told what is at the top once the reader has scrolled, and when the pages are taken away.
 * `onRead` is told the pages that have been before the reader for a few seconds: those count as read.
 *
 * What can be done with a passage is offered where it is: a bar at a selection (highlight it, write a note on
 * it, ask about it; H, N and A do the same), and, at a highlight that is clicked, the reader's note on it.
 *
 * `margin` draws what stands beside the pages and scrolls with them: the questions. `asked` are the passages
 * they are about; clicking one is `onOpenAsked`.
 */
export function PdfView({
  bytes,
  notice,
  onSelect,
  marks,
  asked = [],
  goTo,
  color,
  margin,
  beside = false,
  turned = 0,
  chosen = null,
  size = 1,
  print = 1,
  widest,
  linkInk,
  onFull,
  onChoose,
  onArranged,
  onOpenAsked,
  onElsewhere,
  onTitleGone,
  onPlace,
  onRead,
  onSections,
  looks,
  sought = null,
  onDocument,
  onHere,
  twin,
  onPoint,
  onPress,
  onFollow,
  onHighlight,
  onColorNote,
  onAsk,
  onMeaning,
  onAskAbout,
  onEditNote,
  onRemoveNote,
}: {
  bytes: Uint8Array;
  notice?: string | undefined;
  onSelect: (s: Selected | null) => void;
  marks: readonly Mark[];
  asked?: readonly Asked[];
  /** Given null until the pages are laid out, and nothing when they cannot be shown. */
  margin?: (m: Margin | null | undefined) => ReactNode;
  /** Something is open beside the pages: they move over for it. Otherwise they are in the middle. */
  beside?: boolean;
  /**
   * How many times the reader has given or taken the room beside the pages, as for a column that stands there. The pages
   * then go over to their new place as they do when something is opened over their margin; a window that is only
   * resized has them there at once.
   */
  turned?: number;
  /** The width the reader gave to what is opened beside the pages, null for the usual one. `onChoose` is told as they change it, and `onArranged` the width it then has. */
  chosen?: number | null;
  onChoose?: (width: number | null) => void;
  onArranged?: (slip: number) => void;
  /** How large the reader wants the pages, 1 being as usual. `onFull` is told whether they are as large as there is room for. */
  size?: number;
  /** How much larger than usual pages of small print are shown, where there is room. */
  print?: number;
  /** How wide pages of large print are shown at most while they are of the usual size. Not given, a page is as wide as any may be. */
  widest?: number | undefined;
  /** The colour the words of links out to the web are shown in, on pages printed in the ink of the app's own sheet. Not given, a link looks as it was printed. */
  linkInk?: string | undefined;
  onFull?: (full: boolean) => void;
  onOpenAsked?: (n: number) => void;
  /** A click on the pages that selected nothing: what lies over them may go, and what stands beside them too, unless the click opened a highlight. `onAsked` when it was on a passage that a question is about, which it opens. Told as the press comes; what it gives back is done once no second press has followed. */
  onElsewhere?: (onAsked: boolean) => (() => void) | undefined;
  /** Whether the document's first lines, and so its title, have been scrolled out of sight. */
  onTitleGone?: (gone: boolean) => void;
  onPlace?: (at: Place) => void;
  /** Given while the pages are what the reader has before them, and told which of them have been there long enough to count as read. */
  onRead?: ((pages: number[]) => void) | undefined;
  /** Given when the document's sections are wanted, and told them once: finding them means reading every page. */
  onSections?: ((sections: Section[]) => void) | undefined;
  /** Where pictures of the pages with figures are kept, for an AI to look at. */
  looks?: { kept: () => Promise<number[]>; keep: (page: number, picture: Uint8Array) => Promise<void> } | undefined;
  goTo: GoTo | null;
  /** The colour the reader highlighted in last: what Highlight, H and N use. */
  color: HighlightColor;
  /** Keeps a passage as a highlight in a colour. Resolves to the highlight's number, or to null when it could not be kept. */
  onHighlight: (s: Selected, color: HighlightColor) => Promise<number | null>;
  onColorNote: (id: number, color: HighlightColor) => void;
  /** The reader wants to ask about what is selected. */
  onAsk: () => void;
  /** The reader wants to know what a selected word means there. */
  onMeaning?: (s: Selected) => void;
  /** The reader wants to ask about a highlight's passage. */
  onAskAbout: (id: number) => void;
  /** Where the words the reader is looking for stand. */
  sought?: Sought | null;
  /** Tells of the document once its pages are laid out, and how to learn which page is being read, what is at the top of the pane, and which line is being read. */
  onDocument?: (doc: PDFDocumentProxy, here: () => number, at: () => Place, reading: () => Place) => void;
  /** Told the page being read, each time it is another. */
  onHere?: (page: number) => void;
  /** A passage that answers to what the reader points at beside the pages: tinted. */
  twin?: readonly Box[] | undefined;
  /** Told where on the pages the pointer is, at most once a frame and not while a selection is dragged out; null once it is on none of them. Given only while something wants to know. */
  onPoint?: ((at: Pointed | null) => void) | undefined;
  /** Told of a click on a page that selected nothing and opened neither a highlight nor a question. */
  onPress?: ((at: Pointed) => void) | undefined;
  /** Told of a click on a link out to the web: the page it is on, and its address. Given, such links show that they can be pressed. */
  onFollow?: ((link: { page: number; url: string }) => void) | undefined;
  onEditNote: (id: number, text: string) => Promise<void>;
  onRemoveNote: (id: number) => Promise<void>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The pane's size. */
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const report = useRef(onSelect);
  report.current = onSelect;
  const drawn = useRef(marks);
  drawn.current = marks;
  /** The passage the reader was brought to. */
  const [brought, setBrought] = useState<Box[]>([]);
  // One that is open as a question is marked already.
  const lit = sought ? [...asked, { n: BROUGHT, boxes: sought.now, open: true }, { n: BROUGHT, boxes: sought.rest, open: false }] : asked;
  const shown = brought.length > 0 && !asked.some((q) => q.open && q.boxes.some((b) => sameLine(b, brought[0]!))) ? [...lit, { n: BROUGHT, boxes: brought, open: true }] : lit;
  const drawnAsked = useRef(shown);
  drawnAsked.current = shown;
  const openAsked = useRef(onOpenAsked);
  openAsked.current = onOpenAsked;
  const elsewhere = useRef(onElsewhere);
  elsewhere.current = onElsewhere;
  const choose = useRef(onChoose);
  choose.current = onChoose;
  const chooses = onChoose !== undefined;
  const titleGone = useRef(onTitleGone);
  titleGone.current = onTitleGone;
  const placed = useRef(onPlace);
  placed.current = onPlace;
  /** Where the reader has scrolled to and nobody has been told of yet. */
  const moved = useRef<{ at: Place; timer: ReturnType<typeof setTimeout> } | null>(null);
  const tellPlace = () => {
    if (!moved.current) return;
    clearTimeout(moved.current.timer);
    placed.current?.(moved.current.at);
    moved.current = null;
  };
  const reading = (): Place => (scroller.current && pages.current ? placeAt(pages.current, scroller.current.scrollTop + scroller.current.clientHeight * READ_AT) : { page: 1, y: 0 });
  const here = () => reading().page;
  const hears = useRef(onHere);
  hears.current = onHere;
  const lastHere = useRef(0);
  const tellHere = () => {
    const page = here();
    if (page === lastHere.current) return;
    lastHere.current = page;
    hears.current?.(page);
  };
  /** The pages are whole, and where they were to be opened. Until then their scrolling is not the reader's. */
  const still = useRef(false);
  const scrolled = (pane: HTMLElement) => {
    titleGone.current?.(pane.scrollTop > TITLE_GONE);
    if (!still.current || !pages.current) return;
    tellHere();
    clearTimeout(moved.current?.timer);
    moved.current = { at: placeAt(pages.current, pane.scrollTop), timer: setTimeout(tellPlace, SETTLED) };
  };
  /** The document whose pages are laid out now; a new object each time they are, as their places are then new too. */
  const [laid, setLaid] = useState<{ doc: PDFDocumentProxy } | null>(null);
  const wanted = useRef(goTo);
  /** The bar at the selection, and the highlight that is open, if any. Both are placed in the pane the pages scroll in. */
  const [bar, setBar] = useState<{ at: Spot; above: boolean; selected: Selected } | null>(null);
  const [card, setCard] = useState<{ id: number; at: Spot; focus: boolean } | null>(null);

  /** Where an opened highlight's card goes: under the highlight's last line. */
  const under = (boxes: readonly Box[]): Spot | null => {
    const pane = scroller.current;
    const end = lastBox({ boxes });
    const el = end && pages.current?.querySelector<HTMLElement>(`[data-page="${end.page}"]`);
    if (!pane || !end || !el) return null;
    const [page, frame] = [el.getBoundingClientRect(), pane.getBoundingClientRect()];
    return { left: page.left - frame.left + pane.scrollLeft + end.x * page.width, top: page.top - frame.top + pane.scrollTop + (end.y + end.h) * page.height + 6 };
  };

  const highlight = async (thenNote: boolean, inColor: HighlightColor = color) => {
    if (!bar) return;
    const { selected } = bar;
    setBar(null);
    const id = await onHighlight(selected, inColor);
    // Not kept: the selection is still there, and so is what can be done with it.
    if (id === null) return setBar(bar);
    const at = thenNote ? under(selected.boxes) : null;
    if (at) setCard({ id, at, focus: true });
  };
  const ask = () => {
    setBar(null);
    onAsk();
  };
  const term = bar && onMeaning && (isTerm(bar.selected.anchor.quote) || isPassage(bar.selected.anchor.quote)) ? bar.selected : null;
  const mean = () => {
    if (!term) return;
    setBar(null);
    onMeaning!(term);
  };
  /** The keys act on the bar as it is when they are pressed. */
  const keys = useRef({ bar, highlight, ask, mean, term });
  keys.current = { bar, highlight, ask, mean, term };

  /** Brings a place on a page to a third of the way down the pane, or below what lies over it as far as `under`. */
  const show = (at: GoTo, under = 0) => {
    const pane = scroller.current;
    const el = pages.current?.querySelector<HTMLElement>(`[data-page="${at.page}"]`);
    if (!pane || !el) return false;
    const top = el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
    if (at.seen) {
      if (top + at.seen.from * el.offsetHeight >= pane.scrollTop && top + at.seen.to * el.offsetHeight <= pane.scrollTop + pane.clientHeight) return true;
      // To the line being read, and a little over it, so that its page stays the one being read: what asked for it shows that page.
      pane.scrollTop = top + at.y * el.offsetHeight - pane.clientHeight * READ_AT + 2;
      return true;
    }
    pane.scrollTop = top + at.y * el.offsetHeight - (at.top ? 0 : Math.max(pane.clientHeight / 3, Math.min(under - pane.getBoundingClientRect().top + 32, pane.clientHeight * 0.8)));
    return true;
  };

  useEffect(() => {
    if (pages.current) paint(pages.current, marks, shown);
  }, [marks, asked, brought, sought]);

  useEffect(() => {
    const first = sought?.now[0];
    if (first) show({ page: first.page, y: first.y }, sought?.under);
  }, [sought]);

  // Drawn anew when the pages are laid out again: they are new ones then.
  useEffect(() => {
    if (pages.current) paintTwin(pages.current, twin ?? []);
  }, [twin, laid]);
  const pointed = useRef(onPoint);
  pointed.current = onPoint;
  const pointerWanted = onPoint !== undefined;
  useEffect(() => (pointerWanted && pages.current ? watchPointer(pages.current, (at) => pointed.current?.(at)) : undefined), [pointerWanted]);
  const pressedOn = useRef(onPress);
  pressedOn.current = onPress;
  const follow = useRef(onFollow);
  follow.current = onFollow;
  /** The links out to the web on the pages that have been shown, by page. */
  const linked = useRef(new Map<number, readonly Link[]>());

  const told = useRef(onDocument);
  told.current = onDocument;
  useEffect(() => {
    if (!laid) return;
    told.current?.(laid.doc, here, () => (scroller.current && pages.current ? placeAt(pages.current, scroller.current.scrollTop) : { page: 1, y: 0 }), reading);
    tellHere();
  }, [laid]);

  useEffect(() => {
    let live = true;
    setDoc(null);
    setError(null);
    // PDF.js takes ownership of the bytes it is given, so it gets a copy.
    const task = getDocument({ data: bytes.slice(), cMapUrl: data("cmaps"), cMapPacked: true, standardFontDataUrl: data("standard_fonts"), wasmUrl: data("wasm"), iccUrl: data("iccs") });
    task.promise.then(
      (d) => {
        if (!live) return;
        setDoc(d);
      },
      (e: unknown) => live && setError(t("This PDF could not be shown: {0}", e instanceof Error ? e.message : String(e))),
    );
    return () => {
      live = false;
      void task.destroy();
    };
  }, [bytes]);

  // Once the reader has the pages before them.
  const album = useRef(looks);
  album.current = looks;
  useEffect(() => {
    if (!laid || !album.current) return;
    const { kept, keep } = album.current;
    let stop = () => {};
    const soon = setTimeout(() => (stop = pictureFigures(laid.doc, scroller.current && pages.current ? placeAt(pages.current, scroller.current.scrollTop).page : 1, kept, keep)), 1200);
    return () => {
      clearTimeout(soon);
      stop();
    };
  }, [laid?.doc]);

  const tellSections = useRef(onSections);
  tellSections.current = onSections;
  const askedForSections = onSections !== undefined;
  useEffect(() => {
    if (!doc || !askedForSections) return;
    let live = true;
    sectionsOf(doc).then(
      (found) => live && tellSections.current?.(found),
      // A document whose sections cannot be found is as one that has none.
      () => live && tellSections.current?.([]),
    );
    return () => {
      live = false;
    };
  }, [doc, askedForSections]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const [width, height] = [roomIn(el), el.clientHeight];
      setSize((now) => (now.width === width && now.height === height ? now : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { page: pageWidth, left, shift, slip, flags, wide, full, narrow }: Arrangement = width ? arrange(width, beside || chosen === null ? chosen : Math.min(chosen, usualSlip(width)), size, print, widest) : { page: 0, left: 0, shift: 0, slip: 0, flags: 0, wide: false, full: false, narrow: false };
  useEffect(() => {
    if (slip) onArranged?.(slip);
  }, [slip]);
  useEffect(() => onFull?.(full), [full]);

  /** The width the pages have on the screen now, and the way to draw them for it. */
  const shownWidth = useRef(0);
  const redraw = useRef<(() => void) | null>(null);
  /** Which pages are before the reader now. */
  const before = useRef<(() => number[]) | null>(null);
  const tellRead = useRef(onRead);
  tellRead.current = onRead;
  const watched = onRead !== undefined;
  // What has been before the reader for a few seconds is told as read. Looked at every little while and not as the
  // pages move: a page that stays is what counts, and that is known by nothing happening.
  useEffect(() => {
    if (!laid || !watched) return;
    const needed = neededToRead();
    const read = dwell(needed);
    const every = Math.min(1000, needed * 500);
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      // A computer that slept is not a reader who read: no more than two looks' worth is counted at once.
      const seconds = Math.min(now - last, 2 * every) / 1000;
      last = now;
      // A window that cannot be seen is not read in.
      if (document.visibilityState !== "visible") return;
      const pages = read(before.current?.() ?? [], seconds, dayOf(new Date()));
      if (pages.length > 0) tellRead.current?.(pages);
    }, every);
    return () => clearInterval(timer);
  }, [laid, watched]);
  // The pages take a new width at once, as they are drawn; they are drawn for it when it has stopped changing.
  // What the reader had at the top of the pane stays there.
  useLayoutEffect(() => {
    const pane = scroller.current;
    const host = pages.current;
    if (!pane || !host || !pageWidth || shownWidth.current === pageWidth) return;
    const top = [...host.querySelectorAll<HTMLElement>("[data-page]")].findLast((p) => p.offsetTop <= pane.scrollTop);
    const through = top ? (pane.scrollTop - top.offsetTop) / top.offsetHeight : 0;
    pane.style.setProperty("--page", String(pageWidth));
    shownWidth.current = pageWidth;
    // Between two pages, and above the first, nothing has grown.
    if (top) pane.scrollTop = through <= 1 ? top.offsetTop + through * top.offsetHeight : pane.scrollTop;
    setBar(null);
    setCard(null);
    const timer = setTimeout(() => redraw.current?.(), SETTLED);
    return () => clearTimeout(timer);
  }, [pageWidth]);
  // After the pages have their size, and before anything is told where they are.
  useLayoutEffect(() => {
    // Kept until it can be shown: the pages may not be laid out yet.
    wanted.current = goTo && !show(goTo) ? goTo : null;
  }, [goTo]);
  useEffect(() => {
    setBrought([]);
    if (!(goTo?.quote || goTo?.claim) || !laid) return;
    let live = true;
    findFor(laid.doc, goTo).then(
      (boxes) => {
        if (!live || !boxes[0]) return;
        setBrought(boxes);
        show({ page: boxes[0].page, y: boxes[0].y });
      },
      // The page is in view; only the passage is not marked on it.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [goTo, laid]);

  // What stands beside the pages asks where they are. It is told of a new arrangement only when they have taken it,
  // as just above: before that they would answer for the old one.
  const [taken, setTaken] = useState({ left, pageWidth, slip, flags, wide, narrow });
  useLayoutEffect(() => setTaken({ left, pageWidth, slip, flags, wide, narrow }), [left, pageWidth, slip, flags, wide, narrow]);

  // The reader has given or taken the room beside the pages. The pane has its new width in this very moment, so the
  // pages are arranged for it now and not a frame later, when part of them would have been drawn cut off; and where
  // the page at the top of the pane is drawn is kept, with where each thing beside the pages is, for them to go over
  // from there.
  const lastTurned = useRef(turned);
  const leaving = useRef<{ page: HTMLElement; was: Drawn; beside: Stood[] } | null>(null);
  /** Stops the pages where they are, while they are going over. */
  const going = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (lastTurned.current === turned) return;
    lastTurned.current = turned;
    const pane = scroller.current;
    const host = pages.current;
    if (!pane || !host) return;
    const now = { width: roomIn(pane), height: pane.clientHeight };
    if (now.width === width && now.height === height) return;
    const top = [...host.querySelectorAll<HTMLElement>("[data-page]")].findLast((p) => p.offsetTop <= pane.scrollTop) ?? host.querySelector<HTMLElement>("[data-page]");
    const beside = [...pane.querySelectorAll<HTMLElement>(":scope > .margin :is([data-flag], .invite)")].map((el) => ({ el, was: drawnAt(el) }));
    leaving.current = top ? { page: top, was: drawnAt(top), beside } : null;
    // Only for the arrangement that follows from this: it is taken before anything else can happen.
    queueMicrotask(() => (leaving.current = null));
    setSize(now);
  }, [turned]);
  // They have taken their new places, and what stands at their edge its own.
  useLayoutEffect(() => {
    const from = leaving.current;
    leaving.current = null;
    const pane = scroller.current;
    const host = pages.current;
    if (!from || !pane || !host || !from.page.isConnected) return;
    going.current?.();
    going.current = glide(pane, host, from.page, from.was, from.beside);
  }, [taken]);
  useEffect(() => () => going.current?.(), []);
  // What floats over a passage would be left behind when the pages move over.
  useEffect(() => {
    setBar(null);
    setCard(null);
  }, [beside]);

  const measured = pageWidth > 0;
  useEffect(() => {
    if (!doc || !measured || !pages.current || !scroller.current) return;
    const host = pages.current;
    // What was placed over the old layout is not where its passage is in the new one.
    setBar(null);
    setCard(null);
    setLaid(null);
    const links = (linked.current = new Map<number, readonly Link[]>());
    const pagesOf = layoutPages(
      doc,
      host,
      scroller.current,
      () => shownWidth.current,
      () => {
        paint(host, drawn.current, drawnAsked.current);
        setLaid({ doc });
        // The keys that turn pages work at once.
        if (document.activeElement === document.body) scroller.current?.focus({ preventScroll: true });
        if (wanted.current && show(wanted.current)) wanted.current = null;
        still.current = true;
      },
      (page, on) => void links.set(page, on),
      linkInk ? tintOf(linkInk, INK) : null,
    );
    redraw.current = pagesOf.redraw;
    before.current = pagesOf.before;
    return () => {
      redraw.current = null;
      before.current = null;
      tellPlace();
      still.current = false;
      pagesOf.undo();
    };
  }, [doc, measured]);

  useEffect(() => {
    const pane = scroller.current;
    const host = pages.current;
    if (!pane || !host) return;
    let dragging = false;
    /** Where a drag began, and where the pointer is now. */
    let from: Caret | null = null;
    let now = { x: 0, y: 0 };
    let frame = 0;
    let pressed = { x: 0, y: 0 };
    /** The press was with the button that follows a link. */
    let primary = false;
    let leaving = 0;
    /** Where the pointer was last seen over the pages, and the page that shows a link under it. */
    let seen: { x: number; y: number } | null = null;
    let looking = 0;
    let pointing: HTMLElement | null = null;

    /** The place on a page that is at a point of the window, and the link out to the web there. Nothing where something lies over the page. */
    const onPage = (x: number, y: number) => {
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-page]");
      const rect = el?.getBoundingClientRect();
      if (!el || !rect || !host.contains(el) || rect.width <= 0 || rect.height <= 0) return null;
      const at = { page: Number(el.dataset["page"]), x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height };
      return { el, at, link: follow.current ? linkAt(linked.current.get(at.page) ?? [], at) : null };
    };
    /** A link under the pointer shows that it can be pressed and says where it leads, as a link does anywhere. */
    const point = (el: HTMLElement | null, link: Link | null) => {
      if (pointing && pointing !== el) {
        delete pointing.dataset["link"];
        pointing.removeAttribute("title");
      }
      pointing = el;
      if (!el || !link) return;
      el.dataset["link"] = "";
      el.title = shownAddress(link.url);
    };
    const look = () => {
      looking = 0;
      const found = seen ? onPage(seen.x, seen.y) : null;
      point(found?.link ? found.el : null, found?.link ?? null);
    };
    // Looked at once a frame at most. The pages moving under a pointer that is still change what it is over as well.
    const lookSoon = () => {
      if (seen && !looking) looking = requestAnimationFrame(look);
    };
    const over = (e: MouseEvent) => {
      // While a button is held a selection is being dragged out, or about to be.
      if (e.buttons !== 0) return;
      seen = { x: e.clientX, y: e.clientY };
      lookSoon();
    };
    const gone = () => {
      seen = null;
      point(null, null);
    };

    /** Where the bar goes for a selection: hanging from its last line, clear of the heading or the words that lead up to it; standing on its first when there is no room below; at the top of the pane when both are out of sight. */
    const barSpot = (range: Range): { at: Spot; above: boolean } => {
      const [sel, frame] = [range.getBoundingClientRect(), pane.getBoundingClientRect()];
      const below = sel.bottom + BAR_ROOM <= frame.bottom && sel.bottom >= frame.top;
      const above = !below && sel.top - frame.top >= BAR_ROOM;
      const y = below ? sel.bottom + GAP : above ? sel.top - GAP : frame.top + GAP;
      return { at: { left: sel.left + sel.width / 2 - frame.left + pane.scrollLeft, top: y - frame.top + pane.scrollTop }, above };
    };

    /** A click on the pages that selected nothing: on a highlight it opens it, anywhere else it closes the one that is open. */
    const click = (x: number, y: number) => {
      // A link is followed once no second press has come, which takes a word of it. Nothing else is done: the
      // reader goes to their browser, and comes back to what was open as they left it.
      const on = primary ? onPage(x, y) : null;
      if (on?.link) {
        const { at, link } = on;
        leaving = window.setTimeout(() => follow.current?.({ page: at.page, url: link.url }), TWICE);
        return;
      }
      setBrought([]);
      const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-page]");
      const rect = el?.getBoundingClientRect();
      const id = el && rect ? noteAt(drawn.current, { page: Number(el.dataset["page"]), x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height }, { x: REACH.x / rect.width, y: REACH.y / rect.height }) : null;
      const mark = id === null ? undefined : drawn.current.find((m) => m.id === id);
      const at = mark && under(mark.boxes);
      setCard(mark && at ? { id: mark.id, at, focus: true } : null);
      const where = mark || !el || !rect ? null : { page: Number(el.dataset["page"]), x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height };
      const about = where ? noteAt(drawnAsked.current.filter((q) => q.n > 0).map((q) => ({ id: q.n, boxes: q.boxes })), where) : null;
      // What lies over the pages goes at once. What stands beside them goes when no second press follows, which takes a word: the pages move back as it does.
      const over = pane.dataset["narrow"] !== undefined;
      // It is told of the press now, while what the press is about is still what is open, and what it gives back is done then.
      const then = over || !mark ? elsewhere.current?.(about !== null) : undefined;
      if (then) leaving = window.setTimeout(then, over ? 0 : TWICE);
      if (about) openAsked.current?.(about);
      else if (where) pressedOn.current?.(where);
    };

    /** The selection, kept to the pages: a drag that ends outside them must not pull in the text of the rest of the window. */
    const read = (): Selected | null | undefined => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
      const range = selection.getRangeAt(0);
      if (!range.intersectsNode(host)) return undefined; // a selection somewhere else in the window is not ours
      if (!host.contains(range.startContainer) || !host.contains(range.endContainer)) {
        const kept = range.cloneRange();
        if (!host.contains(kept.startContainer)) kept.setStart(host, 0);
        if (!host.contains(kept.endContainer)) kept.setEnd(host, host.childNodes.length);
        selection.removeAllRanges();
        selection.addRange(kept);
      }
      const first = selection.getRangeAt(0);
      if (first.startContainer instanceof Text && first.endContainer instanceof Text) {
        const [start, end] = wholeWords({ text: first.startContainer.data, offset: first.startOffset }, { text: first.endContainer.data, offset: first.endOffset });
        if (start !== first.startOffset) first.setStart(first.startContainer, start);
        if (end !== first.endOffset) first.setEnd(first.endContainer, end);
      }
      const at = first.startContainer === host ? host.children[first.startOffset] : first.startContainer instanceof Element ? first.startContainer : first.startContainer.parentElement;
      const page = at?.closest<HTMLElement>("[data-page]")?.dataset["page"];
      const anchor = anchorFromSelection(selection.toString(), page ? Number(page) : null);
      if (!anchor) return null;
      const around = first.getBoundingClientRect();
      const near = [...host.querySelectorAll<HTMLElement>("[data-page]")].map((el) => ({ page: Number(el.dataset["page"]), rect: el.getBoundingClientRect() })).filter((p) => p.rect.bottom >= around.top && p.rect.top <= around.bottom);
      const before = document.createRange();
      const its = at?.closest("[data-page]");
      if (its && isTerm(anchor.quote)) (before.setStart(its, 0), before.setEnd(first.startContainer, first.startOffset));
      const nth = countOf(anchor.quote, before.toString());
      return { anchor, boxes: boxesFrom(textRects(first), near), ...(nth > 0 ? { nth } : {}) };
    };

    // After the event, so the browser has settled what is selected.
    const later = (clears: boolean, clicked?: { x: number; y: number }) =>
      setTimeout(() => {
        const selected = read();
        const range = selected ? window.getSelection()?.getRangeAt(0) : undefined;
        if (selected && range) {
          report.current(selected);
          setBar({ ...barSpot(range), selected });
          setCard(null);
          // They have seen what they were brought to, and two marks on the same words are one muddy one.
          setBrought([]);
        } else if (clears && selected === null) {
          report.current(null);
          setBar(null);
          if (clicked) click(clicked.x, clicked.y);
        }
      }, 0);

    // While a selection is being dragged out, the rest of the window cannot be selected (see reader.css),
    // so the pointer leaving the page does not extend the selection into it.
    const down = (e: MouseEvent) => {
      // A press on what floats over the pages, or stands beside them, is not a press on the pages.
      if (e.target instanceof Element && e.target.closest(".page-tool, .margin, .divider")) return;
      dragging = true;
      clearTimeout(leaving);
      pressed = { x: e.clientX, y: e.clientY };
      primary = e.button === 0;
      document.body.classList.add("selecting-pages");
      setBar(null);
      // A second press takes a word, and Shift goes on from what is selected: the browser does those.
      from = e.button === 0 && e.detail === 1 && !e.shiftKey ? caretNear(host, e.clientX, e.clientY) : null;
      if (!from) return;
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      pane.focus({ preventScroll: true });
    };
    const drag = () => {
      frame = 0;
      if (!dragging || !from) return;
      dragTo(pane, host, from, now.x, now.y);
      // Held at the edge, it goes on scrolling.
      const { top, bottom } = pane.getBoundingClientRect();
      if (now.y < top + 28 || now.y > bottom - 28) frame = requestAnimationFrame(drag);
    };
    const move = (e: MouseEvent) => {
      if (!dragging || !from) return;
      now = { x: e.clientX, y: e.clientY };
      if (Math.hypot(now.x - pressed.x, now.y - pressed.y) < 4) return;
      // What is dragged out from a link is a selection like any other.
      gone();
      if (!frame) frame = requestAnimationFrame(drag);
    };
    // The button can be let go anywhere, so this listens on the whole window; only a press that began on the pages counts.
    const up = (e: MouseEvent) => {
      if (!dragging) return;
      const moved = Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) >= 4;
      if (from && moved) dragTo(pane, host, from, e.clientX, e.clientY);
      dragging = false;
      document.body.classList.remove("selecting-pages");
      const still = Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 4;
      later(true, still ? { x: e.clientX, y: e.clientY } : undefined);
    };
    // Shift with the arrow keys changes a selection; a key never takes one away.
    const key = (e: KeyboardEvent) => {
      if (e.shiftKey || e.key === "Shift") later(false);
    };
    // The bar is about what is selected on the pages: when that is let go, by whatever means, the bar goes.
    const changed = () => {
      const selection = window.getSelection();
      if (!dragging && (!selection || selection.isCollapsed || selection.rangeCount === 0 || !selection.getRangeAt(0).intersectsNode(host))) setBar(null);
    };
    const press = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setBar(null);
        // In a note it ends the writing, and the card goes once that is kept.
        if (!(e.target instanceof Element && e.target.closest(".note-card textarea"))) setCard(null);
        return;
      }
      // H, N, A and M are letters wherever something is being typed.
      if (!keys.current.bar || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
      const letter = e.key.toLowerCase();
      if (letter !== "h" && letter !== "n" && letter !== "a" && !(letter === "m" && keys.current.term)) return;
      e.preventDefault();
      if (letter === "a") keys.current.ask();
      else if (letter === "m") keys.current.mean();
      else void keys.current.highlight(letter === "n");
    };
    pane.addEventListener("mousedown", down);
    pane.addEventListener("scroll", lookSoon, { passive: true });
    host.addEventListener("mousemove", over);
    host.addEventListener("mouseleave", gone);
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
    document.addEventListener("keyup", key);
    document.addEventListener("keydown", press);
    document.addEventListener("selectionchange", changed);
    return () => {
      document.body.classList.remove("selecting-pages");
      pane.removeEventListener("mousedown", down);
      pane.removeEventListener("scroll", lookSoon);
      host.removeEventListener("mousemove", over);
      host.removeEventListener("mouseleave", gone);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(looking);
      gone();
      clearTimeout(leaving);
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      document.removeEventListener("keyup", key);
      document.removeEventListener("keydown", press);
      document.removeEventListener("selectionchange", changed);
    };
  }, []);

  const opened = card && marks.find((m) => m.id === card.id);
  const pane = scroller.current;
  const within = pane ? { left: pane.scrollLeft + GAP, right: pane.scrollLeft + roomIn(pane) - GAP } : undefined;

  const edge = useMemo((): Margin | null => {
    const el = scroller.current;
    const host = pages.current;
    if (!laid || !el || !host) return null;
    const sheet = (n: number) => host.querySelector<HTMLElement>(`[data-page="${n}"]`);
    return {
      pane: el,
      edge: taken.left + taken.pageWidth,
      slip: taken.slip,
      flags: taken.flags,
      wide: taken.wide,
      narrow: taken.narrow,
      ...(chooses ? { widen: (width: number | null) => choose.current?.(width) } : {}),
      down: ({ page, y }) => {
        const at = sheet(page);
        return at ? at.offsetTop + y * at.offsetHeight : 0;
      },
      here: () => placeAt(host, el.scrollTop + HERE),
      find: (anchor) => find(laid.doc, anchor),
    };
  }, [laid, taken, chooses]);

  return (
    <div className="pdf" ref={scroller} role="region" aria-label={t("Pages")} tabIndex={0} data-narrow={narrow || undefined} data-beside={beside || undefined} style={{ "--shift": `${shift}px` } as CSSProperties} onScroll={(e) => scrolled(e.currentTarget)}>
      {error && (
        <p className="notice alert" role="alert">
          {said(error)}
        </p>
      )}
      {notice && !error && <p className="notice">{notice}</p>}
      {beside && !narrow && measured && onChoose && <Divider at={left + shift + pageWidth} height={height} width={slip} onWidth={onChoose} />}
      <div className="pages" ref={pages} style={{ marginLeft: `${left}px` }} />
      {margin?.(error ? undefined : edge)}
      {bar && <SelectionBar at={bar.at} above={bar.above} {...(within ? { within } : {})} color={color} onHighlight={(c) => void highlight(false, c)} onNote={() => void highlight(true)} onAsk={ask} {...(term ? { onMeaning: mean, term: isTerm(term.anchor.quote) } : {})} />}
      {card && opened && (
        <NoteCard
          at={card.at}
          {...(within ? { within } : {})}
          note={opened}
          focus={card.focus}
          onSave={(text) => onEditNote(card.id, text)}
          onColor={(c) => onColorNote(card.id, c)}
          onClose={() => setCard(null)}
          onRemove={() => {
            setCard(null);
            void onRemoveNote(card.id);
          }}
          onAsk={() => {
            setCard(null);
            onAskAbout(card.id);
          }}
        />
      )}
    </div>
  );
}
