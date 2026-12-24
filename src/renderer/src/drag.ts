/** A place between two letters. */
export interface Caret {
  node: Text;
  offset: number;
}

/** How far a point is from a run of text. A line is wide and low, so going up or down counts for more: a point beside a line belongs to it, not to the longer one above. */
export function farFrom(r: { left: number; top: number; right: number; bottom: number }, x: number, y: number): number {
  return Math.hypot(Math.max(r.left - x, 0, x - r.right), 3 * Math.max(r.top - y, 0, y - r.bottom));
}

/**
 * The place between letters nearest to a point, wherever on the pages it is. The text of a page is made of pieces laid
 * one by one, and in the gaps between them a browser takes the last piece it drew, which may be in another column.
 */
export function caretNear(host: HTMLElement, x: number, y: number): Caret | null {
  const pages = [...host.querySelectorAll<HTMLElement>("[data-page]")].map((el) => ({ el, r: el.getBoundingClientRect() }));
  const page = pages.filter(({ el }) => el.querySelector(".textLayer span")).sort((a, b) => farFrom(a.r, x, y) - farFrom(b.r, x, y))[0]?.el;
  if (!page) return null;
  let best: { node: Text; r: DOMRect; far: number } | null = null;
  for (const span of page.querySelectorAll(".textLayer span")) {
    const node = span.firstChild;
    if (!(node instanceof Text) || !node.data.trim()) continue;
    const r = span.getBoundingClientRect();
    const far = farFrom(r, x, y);
    if (!best || far < best.far) best = { node, r, far };
    if (far === 0) break;
  }
  if (!best) return null;
  // Halving, on where the letters before a place end.
  const range = document.createRange();
  const upTo = (n: number) => (range.setStart(best.node, 0), range.setEnd(best.node, n), n ? range.getBoundingClientRect().right : best.r.left);
  let [low, high] = [0, best.node.length];
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (upTo(mid) <= x) low = mid;
    else high = mid;
  }
  return { node: best.node, offset: x - upTo(low) < upTo(high) - x ? low : high };
}

/** Letters that make words with spaces between them. In Chinese and Japanese any letter may begin one. */
const LETTER = /[\p{L}\p{N}\p{M}]/u;
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const inWord = (c: string | undefined) => c !== undefined && LETTER.test(c) && !NO_SPACES.test(c);

/** The bounds of a passage, moved out so that no word is cut in two. */
export function wholeWords(start: { text: string; offset: number }, end: { text: string; offset: number }): [number, number] {
  let [from, to] = [start.offset, end.offset];
  if (inWord(start.text[from])) while (inWord(start.text[from - 1])) from--;
  if (inWord(end.text[to - 1])) while (inWord(end.text[to])) to++;
  return [from, to];
}

/** Near the edge of the pane a passage goes on past what is shown. */
const EDGE = 28;

/** Selects from `from` to where the pointer is, and scrolls when that is at the pane's edge. */
export function dragTo(pane: HTMLElement, host: HTMLElement, from: Caret, x: number, y: number): void {
  const frame = pane.getBoundingClientRect();
  const past = Math.min(0, y - frame.top - EDGE) + Math.max(0, y - frame.bottom + EDGE);
  if (past) pane.scrollTop += Math.max(-24, Math.min(24, past / 2));
  const to = caretNear(host, x, Math.max(frame.top, Math.min(frame.bottom, y)));
  if (to) window.getSelection()?.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
}
