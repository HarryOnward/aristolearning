import type { Box } from "../../shared/types";
import { bare, linkBlocks, type TranslatedBlock } from "../../shared/translation";
import { rectsBetween } from "./beside";
import type { PageText } from "./seek";
import { boxesFrom } from "./selection";

/** A point on the pages, as where the pointer is: the page, and how far across and down it, as shares of its width and height. */
export interface Pointed {
  page: number;
  x: number;
  y: number;
}

/** A stretch of a page's print: the passage a block translates, or one that no block does. */
export interface Passage {
  /** Where it stands among the page's letters (see `lettersIn`). */
  start: number;
  end: number;
  /** Its lines on the page. */
  boxes: Box[];
  /** How far down the page it begins, as it is read: its first line need not be its highest, where the page is set in columns. */
  y: number;
}

/** What the blocks of a page translate, and what of the page none of them does. */
export interface Passages {
  /** For each block, in their order; null for one whose passage is not found on the page. */
  of: (Passage | null)[];
  /** Each with the block it follows on the page, by its place among the blocks; -1 at the top of the page. */
  gaps: (Passage & { after: number })[];
}

/** A page's print with its letters counted once: all of them, and where any stretch of them lies. Each stretch is then looked for only in the runs it stands in. */
function laidOut(page: number, { runs, width, height }: PageText) {
  const letters = runs.map((r) => bare(r.text));
  /** How many letters stand before each run. */
  const before: number[] = [];
  letters.reduce((sum, of) => (before.push(sum), sum + of.length), 0);
  const whole = [{ page, rect: { left: 0, top: 0, width, height } }];
  const lying = ({ start, end }: { start: number; end: number }): Passage | null => {
    const from = letters.findIndex((of, i) => before[i]! + of.length > start);
    const to = letters.findLastIndex((_, i) => before[i]! < end);
    if (from < 0 || to < from) return null;
    const rects = rectsBetween(runs.slice(from, to + 1), start - before[from]!, end - before[from]!);
    const boxes = boxesFrom(rects, whole);
    // A passage that lies nowhere a reader could be shown is as one that was not found.
    return boxes.length === 0 ? null : { start, end, boxes, y: (boxesFrom(rects.slice(0, 1), whole)[0] ?? boxes[0]!).y };
  };
  return { letters: letters.join(""), lying };
}

/**
 * Finds on a page's print the passage each block of its translation is of (see `linkBlocks`), and where its lines lie.
 * A page is linked anew for every block that arrives.
 */
export function passagesOn(page: number, text: PageText, blocks: readonly Pick<TranslatedBlock, "opens" | "closes">[]): Passages {
  const { letters, lying } = laidOut(page, text);
  const { spans, gaps } = linkBlocks(letters, blocks);
  return { of: spans.map((span) => span && lying(span)), gaps: gaps.flatMap((gap) => { const lies = lying(gap); return lies ? [{ ...lies, after: gap.after }] : []; }) };
}

/** The passage that reaches from the beginning of one to the end of another, as a selection begun in the one and ended in the other would: whichever of the two stands first among the page's letters. Null where it lies nowhere. */
export function passageOver(page: number, text: PageText, one: Pick<Passage, "start" | "end">, other: Pick<Passage, "start" | "end">): Passage | null {
  return laidOut(page, text).lying({ start: Math.min(one.start, other.start), end: Math.max(one.end, other.end) });
}

/** From where to where down its page a passage reaches. */
export const reachOf = ({ boxes }: Pick<Passage, "boxes">): { from: number; to: number } => ({ from: Math.min(...boxes.map((b) => b.y)), to: Math.max(...boxes.map((b) => b.y + b.h)) });

/** How far above or below a line of a passage the pointer may be and still be on the passage, as a share of the line's height: the white between two lines of a paragraph belongs to it. */
const REACH = 0.75;

/**
 * Which of some passages a point on the pages is on, by its place among them; -1 for none. On a line of one, or in the
 * white next above or below it. Where that holds for several, as when the caption of a figure stands inside the
 * paragraph it was set into, the one whose line is nearest, and of those the shortest passage.
 */
export function passageAt(passages: readonly (Pick<Passage, "start" | "end" | "boxes"> | null)[], at: Pointed): number {
  let found = { i: -1, off: Infinity, letters: Infinity };
  passages.forEach((passage, i) => {
    if (!passage) return;
    let off = Infinity;
    for (const b of passage.boxes) {
      if (b.page !== at.page || at.x < b.x || at.x > b.x + b.w) continue;
      const apart = Math.max(b.y - at.y, at.y - (b.y + b.h), 0);
      if (apart <= b.h * REACH) off = Math.min(off, apart);
    }
    const letters = passage.end - passage.start;
    if (off < found.off || (off === found.off && off < Infinity && letters < found.letters)) found = { i, off, letters };
  });
  return found.i;
}
