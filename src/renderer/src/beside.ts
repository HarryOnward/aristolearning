import { plain } from "../../shared/plain";
import type { Rect } from "./selection";

/** The room kept clear at the edges of the pane. In pixels, as everything here. */
export const GUTTER = 24;
/** The width of an open question with its answer: a share of the pane's, and never a line too long to read. */
const SLIP = { least: 440, share: 0.3, most: 560 };
/** How narrow and how wide the reader may make it. */
const CHOSEN = { least: 340, most: 720 };
const MAX_PAGE = 920;
/** Below this a page can no longer be read comfortably, and the margin is given up for it. The reader may make it a little smaller than that. */
const MIN_PAGE = 620;
const CHOSEN_PAGE = 560;
/** An open question this wide of itself is set in larger type. */
const WIDE = 500;
/** In a narrow window: the widest page, and the room beside it, enough for a flag's number. */
const NARROW_PAGE = 760;
const TAB = 48;

/** The space between two flags, and the highest place one may stand. */
const GAP = 6;
const TOP = 8;
/** Between an open question and the passage it must not cover; between it and the edge of what is seen; and the least it can be read in. */
const CLEAR = 8;
export const EDGE = 16;
const LEAST = 200;

export interface Arrangement {
  /** The page's width, the same whatever is open, so that opening something never draws the pages anew, unless the reader made what is opened so wide that the page must give way. */
  page: number;
  /** Where the page begins while nothing is open beside it: it is in the middle then. */
  left: number;
  /** How far it moves over (to the left, so never above 0) to make room for what is opened. */
  shift: number;
  /** The width of an open question, or of the notebook. */
  slip: number;
  /** The room a folded question has at the edge of the page. */
  flags: number;
  /** Print beside the page is larger. */
  wide: boolean;
  /** The page is as wide as there is room for: it cannot be made larger. */
  full: boolean;
  /** There is no room beside the page for more than a flag's number, in a small window or because the page was made large: what is open lies over the page's edge. */
  narrow: boolean;
}

/** How wide what is opened beside the pages is unless the reader has made it otherwise. */
export const usualSlip = (width: number): number => Math.round(Math.min(SLIP.most, Math.max(SLIP.least, width * SLIP.share)));

/** Where the pages stand in a pane `width` wide, and what is beside them; `chosen` is the width the reader gave to what is opened there, `size` how large they want the page, 1 being as usual, and `print` how much more a page of small print is given. */
export function arrange(width: number, chosen: number | null = null, size = 1, print = 1): Arrangement {
  const usual = usualSlip(width);
  const plainly = Math.min(MAX_PAGE, Math.max(MIN_PAGE, width * 0.6));
  // Small print is given more, as long as what is opened beside it keeps its usual width.
  const wanted = Math.max(plainly, Math.min(plainly * print, width - usual - 2 * GUTTER)) * size;
  const small = width - usual - 2 * GUTTER < MIN_PAGE;
  // A page the reader has made larger comes before the question beside it: that gets narrower, and in the end lies over the page.
  if (small || (size > 1 && width - wanted - 2 * GUTTER < CHOSEN.least)) {
    const room = width - GUTTER - TAB;
    const page = Math.max(240, Math.floor(Math.min(small ? Math.min(NARROW_PAGE, room) * size : wanted, room)));
    return { page, left: Math.max(GUTTER, Math.floor((width - TAB - page) / 2)), shift: 0, slip: Math.min(Math.max(page, Math.min(NARROW_PAGE, room)), SLIP.most), flags: 0, wide: false, full: page >= room, narrow: true };
  }
  const most = width - 2 * GUTTER - (size > 1 ? Math.ceil(wanted) : CHOSEN_PAGE);
  const slip = Math.min(most, chosen === null ? usual : Math.round(Math.max(CHOSEN.least, Math.min(chosen, CHOSEN.most))));
  const room = width - slip - 2 * GUTTER;
  const page = Math.floor(Math.min(room, wanted));
  const left = Math.floor((width - page) / 2);
  return { page, left, shift: Math.min(0, width - GUTTER - slip - page - left), slip, flags: width - left - page - GUTTER, wide: usual >= WIDE, full: false, narrow: false };
}

/**
 * Where an open question that lies over the page stands so that the passage it is about can still be read: below
 * it, or above it when there is more room there. Null when there is not enough on either side. `before` are the
 * heights of the flags that stand before it: they can make way no further than the top of the pages (see `settle`). `least` is the height it needs to be read in.
 */
export function clear(seen: { from: number; to: number }, passage: { top: number; bottom: number }, before: readonly number[] = [], least = LEAST): { top: number; room: number } | null {
  const below = seen.to - EDGE - (passage.bottom + CLEAR);
  const highest = Math.max(seen.from + EDGE, under(before));
  const above = passage.top - CLEAR - highest;
  if (Math.max(below, above) < least) return null;
  return below >= above ? { top: passage.bottom + CLEAR, room: below } : { top: highest, room: above };
}

/** How high something can stand with flags of these heights before it, the first of them at the very top. */
export const under = (heights: readonly number[]): number => heights.reduce((top, height) => top + height + GAP, TOP);

/**
 * Where each flag stands, from where it would like to (level with its passage) and how tall it is, both in
 * reading order. One that is `pinned` stands exactly where it is told: those before it make room upwards, those
 * after it downwards.
 */
export function settle(wanted: readonly number[], heights: readonly number[], pinned?: { index: number; top: number }): number[] {
  const tops = [...wanted];
  if (pinned) {
    tops[pinned.index] = pinned.top;
    for (let i = pinned.index - 1; i >= 0; i--) tops[i] = Math.min(tops[i]!, tops[i + 1]! - GAP - heights[i]!);
  }
  let free = TOP;
  for (let i = 0; i < tops.length; i++) {
    tops[i] = Math.max(tops[i]!, free);
    free = tops[i]! + heights[i]! + GAP;
  }
  return tops;
}

/**
 * The places of a passage on its page, found by its words: for questions asked before the app kept where their
 * passages lie. Runs of text are laid end to end with no white space, as is the passage, since a PDF's own
 * spaces and line ends are not the ones that were selected. The first match is taken. One that was copied out by an AI
 * may have other quotation marks, hyphens or capitals, or a piece left out: then its letters and digits are looked for.
 */
export function findQuote(runs: readonly Run[], quote: string): Rect[] {
  const exact = match(runs, quote, /\s/, plain);
  if (exact.length > 0) return exact;
  const part = quote.split(/…|\.{3}/).find((p) => /\p{L}/u.test(p)) ?? "";
  // A character whose capital is written with two letters keeps its place by staying as it is.
  return match(runs, part, /[^\p{L}\p{N}]/u, (c) => (plain(c).toLowerCase().length === 1 ? plain(c).toLowerCase() : c));
}

/** Every place where words stand, laid end to end as a passage is, capitals or not. */
export const findAll = (runs: readonly Run[], words: string): Rect[][] => {
  const found: Rect[][] = [];
  for (let from = 0; ; ) {
    const [rects, end] = matchFrom(runs, words, /\s/, (c) => (plain(c).toLowerCase().length === 1 ? plain(c).toLowerCase() : c), from);
    if (rects.length === 0) return found;
    found.push(rects);
    from = end;
  }
};

const match = (...of: [runs: readonly Run[], quote: string, skip: RegExp, as: (c: string) => string]): Rect[] => matchFrom(...of, 0)[0];

/** A run of text and where it lies. A PDF tells only how wide the whole of it is; `letters`, how wide each is by itself, as a share of `em`, where the page says so. */
export interface Run {
  text: string;
  rect: Rect;
  letters?: { em: number; wide: (c: string) => number | undefined } | undefined;
}

/** How wide letters are in common book and screen faces, against one another. */
const WIDTHS: readonly (readonly [RegExp, number])[] = [
  [/\p{Script=Han}|\p{Script=Hangul}|[\u3000-\u30ff\uff01-\uff60]/u, 1],
  [/[ijl'’‘.,:;|!]/, 0.26],
  [/[ftrI()[\]\-\s]/, 0.34],
  [/[sJ]/, 0.42],
  [/[acezkvxy]/, 0.47],
  [/m/, 0.8],
  [/w/, 0.72],
  [/[MW—]/, 0.92],
  [/\p{Lu}/u, 0.68],
];
/** How wide a space can be in a line of print, as a share of its size. */
const SPACE = { least: 0.1, most: 1.2 };
/** Where each letter of a run begins, and where the last one ends, as shares of its width. */
function begins({ text, rect, letters }: Run): number[] {
  const wide = (c: string) => letters?.wide(c) ?? WIDTHS.find(([these]) => these.test(c))?.[1] ?? 0.52;
  const all = [...text];
  const spaces = all.filter((c) => c === " ").length;
  // A justified line is stretched, or drawn together, at its spaces alone.
  const left = letters && spaces > 0 ? (rect.width / letters.em - all.reduce((sum, c) => sum + (c === " " ? 0 : wide(c)), 0)) / spaces : 0;
  const space = left > SPACE.least && left < SPACE.most ? left : null;
  const ends = [0];
  for (const c of all) for (let k = 0; k < c.length; k++) ends.push(ends.at(-1)! + (c === " " && space !== null ? space : wide(c)) / c.length);
  return ends.map((e) => e / (ends.at(-1)! || 1));
}

/** Finds a passage character by character, each as `as` gives it, with those that `skip` matches left out of account, from the `from`th of those that count. Gives where the next may begin too. */
function matchFrom(runs: readonly Run[], quote: string, skip: RegExp, as: (c: string) => string, from: number): [Rect[], end: number] {
  const bare = (t: string) => t.split("").flatMap((c) => (skip.test(c) ? [] : [as(c)])).join("");
  const wanted = bare(quote);
  const start = wanted ? runs.map((r) => bare(r.text)).join("").indexOf(wanted, from) : -1;
  if (start < 0) return [[], 0];
  const end = start + wanted.length;
  const found: Rect[] = [];
  let at = 0;
  for (const run of runs) {
    const { text, rect } = run;
    // Each character that counts, by its place in the run, spaces included.
    const places = text.split("").flatMap((c, i) => (skip.test(c) ? [] : [i]));
    const [from, to] = [Math.max(start - at, 0), Math.min(end - at, places.length)];
    at += places.length;
    if (from >= to) continue;
    const stops = begins(run);
    const left = stops[places[from]!]! * rect.width;
    found.push({ ...rect, left: rect.left + left, width: stops[places[to - 1]! + 1]! * rect.width - left });
  }
  return [found, end];
}
