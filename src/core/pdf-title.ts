/**
 * What a new document is called. A PDF may store a title, and nearly always prints one on its first page;
 * neither can be trusted alone (stored titles are often a file name or a template's; the largest print on a
 * page is sometimes a label), so each is checked against the other. Nothing here is specific to papers.
 */

/** One run of text on a page, as PDF.js reports it. `y` grows up the page; `size` is the height of the type. */
export interface TextRun {
  text: string;
  size: number;
  x: number;
  y: number;
  /** Set when known; lets pieces of one word be told from separate words. */
  width?: number;
  /** False for text printed sideways or at an angle. */
  upright: boolean;
}

const count = (text: string, what: RegExp) => (text.match(what) ?? []).length;
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

/** Two words or more, or a few characters of a script written without spaces: not a lone label, a date or a drop capital. */
function titleLike(text: string): boolean {
  return count(text, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) >= 4 || (count(text, /\p{L}/gu) >= 8 && count(text, /\p{L}{2,}/gu) >= 2);
}

/** Longer than this and the "largest text" is the body of a page set in one size. */
const LONGEST = 250;

/** The lines of one size of type, top to bottom, down to the first gap wider than a line break. */
function topBlock(runs: TextRun[], size: number): string {
  const lines: TextRun[][] = [];
  for (const r of [...runs].sort((a, b) => b.y - a.y)) {
    const line = lines.at(-1);
    if (line && Math.abs(line[0]!.y - r.y) <= 0.4 * size) line.push(r);
    else lines.push([r]);
  }
  const kept: string[] = [];
  let lastY: number | null = null;
  for (const line of lines) {
    if (lastY !== null && lastY - line[0]!.y > 2.2 * size) break;
    lastY = line[0]!.y;
    let text = "";
    let end: number | null = null;
    // Sorting keeps the given order of pieces at the same place, which is how PDF.js reports a space: as a
    // piece of its own, placed where the word before it starts.
    for (const r of line.sort((a, b) => a.x - b.x)) {
      if (r.text.trim() === "") {
        text += " ";
        end = null;
        continue;
      }
      // Pieces that touch are one word; anything further apart, or of unknown width, is a new word.
      text += end !== null && r.x - end <= 0.15 * size ? r.text : ` ${r.text}`;
      end = r.width === undefined ? null : r.x + r.width;
    }
    kept.push(tidy(text));
  }
  // A line that ends in a hyphen is one word broken in two.
  return kept.reduce((all, line) => (/\p{L}-$/u.test(all) && /^\p{L}/u.test(line) ? all + line : tidy(`${all} ${line}`)), "");
}

/** The title printed on a page: its largest upright text that reads like one. Null when the page shows none. */
export function pageTitle(runs: readonly TextRun[]): string | null {
  let rest = runs.filter((r) => r.upright && r.size > 0);
  while (rest.some((r) => r.text.trim() !== "")) {
    const size = rest.reduce((max, r) => (r.text.trim() === "" ? max : Math.max(max, r.size)), 0);
    const same = rest.filter((r) => r.size >= size * 0.96);
    rest = rest.filter((r) => r.size < size * 0.96);
    const text = topBlock(same, size);
    if (text.length > LONGEST) return null;
    // A title stands out from something smaller; a line alone on its page may as well be a note.
    if (titleLike(text)) return rest.some((r) => r.text.trim() !== "") ? text : null;
  }
  return null;
}

const EXTENSION = /\.(pdf|docx?|pptx?|xlsx?|tex|dvi|ps|rtf|txt|indd|qxd|pages|odt)$/i;
const PLACEHOLDER = /^(untitled([-_ ]?\d+)?|document\s?\d*|slide \d+|layout \d+|title|(powerpoint )?presentation\s?\d*|r graphics output|no job name|full page (photo|fax print))$/i;

/** The title stored in a PDF's properties, or null when it is absent or is not a title (a file name, a placeholder, an identifier). */
export function usableMetaTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = tidy(raw).replace(/^Microsoft (Word|PowerPoint|Excel) - /i, "");
  if (title.length > 300 || count(title, /\p{L}/gu) < 2) return null;
  if (EXTENSION.test(title) || PLACEHOLDER.test(title)) return null;
  if (/^(doi|pii|arxiv)\s*:/i.test(title) || /\d\.\.\d/.test(title)) return null;
  return title;
}

const bare = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/**
 * The stored title when the first page bears it out (it is the cleaner of the two), else the printed one,
 * else the stored one unconfirmed, else the file's name.
 */
export function chooseTitle(found: { meta: string | null; page: string | null; pageText: string; fileName: string }): string {
  const { meta, page, pageText, fileName } = found;
  if (meta && bare(meta).length >= 4 && bare(pageText).includes(bare(meta))) return meta;
  return page ?? meta ?? fileName;
}
