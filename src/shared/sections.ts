/** The sections of a document, found from how its lines are set, for a file that does not list them itself. */
import type { Box, Place } from "./types";

/** A section, by its heading and where that stands: `page` counts from 1, `y` is a fraction of the page's height. */
export interface Section extends Place {
  title: string;
  /** Where it begins from the left, as a fraction of the page's width. */
  x?: number;
}

/** A line of print. `size` is the height of the type, `tall` the same as a fraction of the page's height, and `font` is told only from other fonts. */
export interface Line extends Place {
  text: string;
  size: number;
  tall: number;
  font: string;
  x?: number;
}

/** Larger than the text by this much, a line may be a heading. */
const LARGER = 1.12;
/** A heading has no more letters than this, and what has fewer is a label. */
const LONGEST = 140;
const SHORTEST = 3;
/** Two are a heading where each character is a syllable or a word, as in Chinese, Japanese and Korean: 摘要, 結び, 서론. */
const SHORTEST_WHOLE = 2;
const WHOLE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
/** Fewer headings than this do not divide a text; the next kind down is then taken with them. */
const FEW = 3;
/** More than this are not its main sections. */
const MANY = 60;
/** The same words on this many pages belong to the page, not to the text. */
const RUNNING = 3;
/** A heading's second line begins no further below its first than this many heights of its type. */
const NEXT_LINE = 1.7;
/** A place this little above a heading is at it: a passage's box begins above its letters. */
const HAIR = 0.01;

const NAMED = /^(?:(?:\d{1,2}|[IVX]{1,4})\.?\s+)?(?:abstract|summary|introduction|background|related work|results|results and discussion|discussion|methods?|materials and methods|methodology|experiments?|evaluation|conclusions?|references|bibliography|acknowledge?ments?|摘要|引言|介绍|背景|方法|结果|讨论|结论|参考文献)[.:]?$/iu;

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;
const worded = (s: string) => letters(s) >= SHORTEST || (s.match(WHOLE) ?? []).length >= SHORTEST_WHOLE;
const kind = (l: Line) => `${Math.round(l.size * 2)}/${l.font}`;

/** What most of the letters are set in. */
function commonest(lines: readonly Line[], of: (l: Line) => string): string {
  const count = new Map<string, number>();
  for (const l of lines) count.set(of(l), (count.get(of(l)) ?? 0) + l.text.length);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** The main headings among a document's lines, which are in the order they are read. */
export function headings(lines: readonly Line[]): Section[] {
  const size = Number(commonest(lines, (l) => String(Math.round(l.size * 2) / 2)));
  const text = commonest(lines, kind);
  if (!size) return [];

  // The lines of one heading are joined, as long as they are set alike and close together. A file may give one font
  // several names, so what is larger than the text is known by its size.
  const alike = (a: Line, b: Line) => kind(a) === kind(b) || (Math.round(a.size * 2) === Math.round(b.size * 2) && a.size >= size * LARGER);
  const set: Line[] = [];
  let last: Line | null = null;
  for (const l of lines) {
    const into = set.at(-1);
    if (into && last && alike(l, into) && kind(l) !== text && l.page === last.page && l.y > last.y && l.y - last.y < NEXT_LINE * l.tall && into.text.length + l.text.length <= LONGEST) into.text = tidy(`${into.text} ${l.text}`);
    else set.push({ ...l, text: tidy(l.text) });
    last = l;
  }
  const pages = new Map<string, Set<number>>();
  for (const l of set) pages.set(l.text, (pages.get(l.text) ?? new Set()).add(l.page));
  const may = set.filter((l) => kind(l) !== text && worded(l.text) && l.text.length <= LONGEST && !/[,;]$/.test(l.text) && pages.get(l.text)!.size < RUNNING);
  const section = ({ text: title, page, y, x }: Line): Section => ({ title, page, y, ...(x === undefined ? {} : { x }) });

  // The names that papers give their sections say how the rest of its headings are set.
  const named = may.filter((l) => NAMED.test(l.text));
  const as = commonest(named, kind);
  if (named.filter((l) => kind(l) === as).length >= 2) {
    const all = may.filter((l) => kind(l) === as);
    if (all.length <= MANY) return all.map(section);
    return named.map(section);
  }

  const large = may.filter((l) => l.size >= size * LARGER);
  const sizes = [...new Set(large.map((l) => Math.round(l.size * 2)))].sort((a, b) => b - a);
  let found: Line[] = [];
  for (const [i, s] of sizes.entries()) {
    const these = large.filter((l) => Math.round(l.size * 2) === s);
    // One line larger than any other, where the text begins, is its title.
    if (i === 0 && these.length === 1 && these[0]!.page <= 2 && sizes.length > 1) continue;
    if (found.length + these.length > MANY) break;
    found = [...found, ...these];
    if (found.length >= FEW) break;
  }
  return found.length < 2 ? [] : found.sort((a, b) => a.page - b.page || lines.findIndex((l) => l.page === a.page && l.y === a.y) - lines.findIndex((l) => l.page === b.page && l.y === b.y)).map(section);
}

/** What begins this far across the page is in its second column, when there are two. */
const HALFWAY = 0.48;

/**
 * Where a passage begins, from where it lies; null when that is not known. One that begins far along a line and runs on
 * over both columns is in neither: that is seen by a line of it that crosses them, or by its going back to the left
 * further down the page, which text in columns never does.
 */
export function startOf(boxes: readonly Box[]): (Place & { x: number }) | null {
  const first = boxes[0];
  if (!first) return null;
  const across = boxes.find((b) => b.page === first.page && b.x < HALFWAY - 0.1 && (b.x + b.w > HALFWAY + 0.1 || (first.x >= HALFWAY && b.y > first.y)));
  return { page: first.page, y: first.y, x: across ? across.x : first.x };
}

/** Tells which column a place is in, 0 or 1; always 0 where the sections do not show that the text is set in two. */
export function columnsOf(sections: readonly Section[]): (at: { x?: number }) => number {
  const two = sections.filter((s) => (s.x ?? 0) >= HALFWAY).length >= 2;
  return (at) => (two && (at.x ?? 0) >= HALFWAY ? 1 : 0);
}

/** Which of the sections a place lies in, or -1 when it comes before the first. Where the text is set in two columns, one is read to its end before the other. */
export function sectionAt(sections: readonly Section[], at: Place & { x?: number }): number {
  const column = columnsOf(sections);
  return sections.findLastIndex((s) => s.page < at.page || (s.page === at.page && (column(s) < column(at) || (column(s) === column(at) && s.y <= at.y + HAIR))));
}
