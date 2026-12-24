import type { Note } from "./types";

/** The colours offered for a highlight. The first is the one a highlight has when none is recorded for it. */
export const HIGHLIGHT_COLORS = ["rust", "green", "teal", "blue", "purple"] as const;
/** Yellow was offered once, and highlights made in it keep it. On a page it now means a passage asked about. */
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number] | "yellow";
export const isOffered = (v: unknown): v is HighlightColor => (HIGHLIGHT_COLORS as readonly unknown[]).includes(v);
export const isHighlightColor = (v: unknown): v is HighlightColor => v === "yellow" || isOffered(v);

/**
 * The order of notes on their own: those on the whole document first, as they were made, then the marked passages,
 * and what was written of a section, as they lie in the document, by page and then down the page. Two columns side by side are not told apart.
 */
export function inReadingOrder(notes: readonly Note[]): Note[] {
  const place = (n: Note) => ({ page: n.boxes[0]?.page ?? n.at?.page ?? n.anchor?.page ?? 0, y: n.boxes[0]?.y ?? n.at?.y ?? 0, x: n.boxes[0]?.x ?? 0 });
  const whole = (n: Note) => !n.anchor && !n.at;
  return [...notes].sort((a, b) => {
    if (whole(a) || whole(b)) return !whole(a) ? 1 : !whole(b) ? -1 : a.made < b.made ? -1 : a.made > b.made ? 1 : a.id - b.id;
    const [p, q] = [place(a), place(b)];
    return p.page - q.page || p.y - q.y || p.x - q.x || a.id - b.id;
  });
}

/** Whether what is selected is a word or an expression, whose meaning can be asked for as it stands. */
export function isTerm(quote: string): boolean {
  const text = quote.trim();
  if (!/\p{L}/u.test(text) || /[.!?。！？]\s|[\n]/u.test(text)) return false;
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? text.length <= 8 : text.length <= 40 && text.split(/\s+/).length <= 3;
}
