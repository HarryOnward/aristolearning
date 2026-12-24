import type { Anchor, Box } from "../../shared/types";

/**
 * The anchor for a text selection. `page` is the page the selection starts on, or null when it
 * is not on a page. A PDF text layer separates lines and runs with white space of its own, so
 * runs of white space become one space. A selection begun a little early has the stop of the sentence before: that is no part of it.
 */
export function anchorFromSelection(text: string, page: number | null): Anchor | null {
  const quote = text.replace(/\s+/g, " ").trim().replace(/^(?:[.,;:!?)\]]\s|[。，、；：！？])\s*(?=\S)/u, "");
  return page === null || !quote ? null : { page, quote };
}

/** What the reader has selected on the pages: the passage, and where it lies on them. */
export interface Selected {
  anchor: Anchor;
  boxes: Box[];
  /** For a word or an expression: which of the places on its page where it stands this is, from 0. */
  nth?: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const round = (v: number) => Math.round(v * 10_000) / 10_000;

/**
 * Where a selection lies on the pages, from the rectangles the browser gives for it and those of the pages,
 * all in the same coordinates. A text layer yields a rectangle per run of text, some of them twice, so the
 * pieces of one line are joined; pieces a line's height or more apart are not, as the columns of a page are.
 */
export function boxesFrom(rects: readonly Rect[], pages: readonly { page: number; rect: Rect }[]): Box[] {
  type Piece = { page: number; left: number; top: number; right: number; bottom: number };
  const pieces: Piece[] = [];
  const within = [...rects]
    .filter((r) => r.width > 0 && r.height > 0)
    .flatMap((r) => {
      const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
      const on = pages.find((p) => cx >= p.rect.left && cx <= p.rect.left + p.rect.width && cy >= p.rect.top && cy <= p.rect.top + p.rect.height);
      return on ? [{ page: on.page, left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height }] : [];
    })
    .sort((a, b) => a.page - b.page || a.top - b.top || a.left - b.left);
  for (const r of within) {
    const line = pieces.find((p) => {
      if (p.page !== r.page) return false;
      const shared = Math.min(p.bottom, r.bottom) - Math.max(p.top, r.top);
      const height = Math.min(p.bottom - p.top, r.bottom - r.top);
      const apart = Math.max(p.left, r.left) - Math.min(p.right, r.right);
      return shared >= height / 2 && apart < height;
    });
    if (!line) pieces.push({ ...r });
    else Object.assign(line, { left: Math.min(line.left, r.left), top: Math.min(line.top, r.top), right: Math.max(line.right, r.right), bottom: Math.max(line.bottom, r.bottom) });
  }
  return pieces.map((p) => {
    const page = pages.find((q) => q.page === p.page)!.rect;
    const x = Math.max(0, round((p.left - page.left) / page.width));
    const y = Math.max(0, round((p.top - page.top) / page.height));
    return { page: p.page, x, y, w: round(Math.min(1 - x, (p.right - page.left) / page.width - x)), h: round(Math.min(1 - y, (p.bottom - page.top) / page.height - y)) };
  });
}


/**
 * The highlight a point on a page lies on, by its number, or null. Where two lie over each other it is the one
 * made later. With `reach`, a point that is on no highlight is given to one whose edge is that near, in the
 * same fractions of the page.
 */
export function noteAt(marks: readonly { id: number; boxes: readonly Box[] }[], at: { page: number; x: number; y: number }, reach: { x: number; y: number } = { x: 0, y: 0 }): number | null {
  const on = (r: { x: number; y: number }) =>
    marks.findLast((m) => m.boxes.some((b) => b.page === at.page && at.x >= b.x - r.x && at.x <= b.x + b.w + r.x && at.y >= b.y - r.y && at.y <= b.y + b.h + r.y))?.id ?? null;
  return on({ x: 0, y: 0 }) ?? on(reach);
}
