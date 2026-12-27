/** A link on a page that leads out to the web: its address, and where it lies, in shares of the page's width and height from its top left. */
export interface Link {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A page as PDF.js gives it at its own size: how wide and how high, and where on it a place in the file lies. */
export interface PageView {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): number[];
}

/**
 * The links out to the web among what PDF.js says is marked on a page. A link to a place in the document itself, a
 * letter to be written, a file or a script is none of them: the app opens nothing for those. The page that shows the
 * links and the app that opens them both ask this, so that neither takes for a link what the other does not.
 */
export function webLinks(annotations: readonly unknown[], view: PageView): Link[] {
  const links: Link[] = [];
  for (const a of annotations) {
    if (!a || typeof a !== "object" || !("subtype" in a) || a.subtype !== "Link") continue;
    if (!("url" in a) || typeof a.url !== "string" || !/^https?:\/\//i.test(a.url)) continue;
    if (!("rect" in a) || !Array.isArray(a.rect) || a.rect.length !== 4 || !a.rect.every((n) => Number.isFinite(n))) continue;
    const [left, low, right, high] = a.rect as [number, number, number, number];
    const [[x1, y1], [x2, y2]] = [view.convertToViewportPoint(left, low), view.convertToViewportPoint(right, high)] as [[number, number], [number, number]];
    const [w, h] = [Math.abs(x2 - x1) / view.width, Math.abs(y2 - y1) / view.height];
    if (w > 0 && h > 0) links.push({ url: a.url, x: Math.min(x1, x2) / view.width, y: Math.min(y1, y2) / view.height, w, h });
  }
  return links;
}

/** The link at a place on a page; of several that hold it, the smallest, which is the one meant. */
export function linkAt(links: readonly Link[], at: { x: number; y: number }): Link | null {
  let found: Link | null = null;
  for (const l of links) if (at.x >= l.x && at.x <= l.x + l.w && at.y >= l.y && at.y <= l.y + l.h && (!found || l.w * l.h < found.w * found.h)) found = l;
  return found;
}

/** A part of a page, in shares of its width and height from its top left. */
export interface Patch {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where the words of a page's links lie: each link's box from top to bottom, and across it only as far as the runs
 * of text go that stand in it. `runs` is the page's text as PDF.js gives it. A picture that is a link has no words,
 * and so no box here, and neither has a picture that shares a link with words: what is done to a link's words (they
 * are given a colour) must not be done to a picture.
 */
export function linkWords(links: readonly Link[], runs: readonly unknown[], view: PageView): Patch[] {
  /** Each run across the page: from where to where, and how far down its letters stand. */
  const lines: { from: number; to: number; at: number }[] = [];
  for (const r of runs) {
    if (!r || typeof r !== "object" || !("transform" in r) || !("width" in r) || !("height" in r)) continue;
    const { transform, width, height } = r;
    if (!Array.isArray(transform) || transform.length !== 6 || !transform.every((n) => Number.isFinite(n)) || typeof width !== "number" || typeof height !== "number") continue;
    const [along, up, , , x, y] = transform as [number, number, number, number, number, number];
    // Only what runs straight across the page, as everything on a page of the app's own does (slanted letters too).
    if (!(width > 0) || !(height > 0) || !(along > 0) || up !== 0) continue;
    // A third of the way up its letters: about the middle of a small letter, which the box of the link it stands in always holds.
    const [[x1, at], [x2]] = [view.convertToViewportPoint(x, y + height / 3), view.convertToViewportPoint(x + width, y + height / 3)] as [[number, number], [number]];
    lines.push({ from: Math.min(x1, x2) / view.width, to: Math.max(x1, x2) / view.width, at: at / view.height });
  }
  const boxes: Patch[] = [];
  for (const l of links) {
    for (const { from, to, at } of lines) {
      const [left, right] = [Math.max(l.x, from), Math.min(l.x + l.w, to)];
      if (at >= l.y && at <= l.y + l.h && right > left) boxes.push({ x: left, y: l.y, w: right - left, h: l.h });
    }
  }
  return boxes;
}

/**
 * The colour to lay over words printed in one colour so that they are seen in another, where it is laid so that the
 * lighter of the two always shows through (what a canvas calls a screen). The paper, being white, stays white, and
 * the edge of a letter, where its ink is thinned by the paper, is the new colour thinned as much. Both colours, and
 * the one returned, are written as #rrggbb.
 */
export function tintOf(shown: string, printed: string): string {
  const levels = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255);
  const [to, from] = [levels(shown), levels(printed)];
  const over = to.map((t, i) => (from[i]! < 1 ? Math.min(1, Math.max(0, (t - from[i]!) / (1 - from[i]!))) : 0));
  return `#${over.map((n) => Math.round(n * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** No more of an address than this is told at once. */
const MOST = 120;

/** An address as the reader is told it before they follow it: as it is written, so that its site is what they see first, and cut short where it runs on. */
export const shownAddress = (url: string): string => (url.length > MOST ? `${url.slice(0, MOST - 1)}…` : url);
