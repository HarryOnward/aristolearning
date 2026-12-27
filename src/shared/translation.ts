/**
 * A page of a document in another language, as an AI gives it and as it is kept. The AI answers in blocks: a line
 * that marks one, `@@ <kind> | <first words> | <last words>`, and under it the translation. The words are those its
 * passage begins and ends with on the page, which is how a block is found there again.
 */
import type { Language } from "./i18n";
import { plain } from "./plain";

export type BlockKind = "title" | "heading" | "text" | "caption" | "note";
/** One piece of a translated page. `opens` and `closes` are the first and the last words of the passage it translates, as the AI copied them; "" where it gave none. */
export interface TranslatedBlock {
  kind: BlockKind;
  opens: string;
  closes: string;
  text: string;
}
/** A page, translated. */
export interface TranslatedPage {
  blocks: TranslatedBlock[];
  /** The page is in that language already, and there is nothing to translate. */
  same?: true;
  /** The AI that made it, and when. */
  by: string;
  made: string;
}
/** What there is of a page so far, while it is being translated. */
export interface Translating {
  docId: string;
  language: Language;
  page: number;
  blocks: TranslatedBlock[];
}
/** How asking for a page ended: with the page; or with nothing, for a page that has no text to translate. */
export type Translated = { state: "done"; page: TranslatedPage } | { state: "none" };
/** How far the translating of a document into a language has got. Told whenever a page is begun or ends, and when the reader comes to a page. */
export interface TranslationProgress {
  docId: string;
  language: Language;
  /** The pages being translated now, by their numbers. */
  working: number[];
  /** How many of its pages are ready: translated, or with nothing on them to translate. */
  ready: number;
  /** How many pages it has. */
  pages: number;
  /** The page that has just been translated whole, when it is told for that. */
  made?: { page: number; translated: TranslatedPage };
}

/** Each language by its English name, as an AI is told it. */
export const NAMED: Readonly<Record<Language, string>> = { en: "English", zh: "Simplified Chinese", es: "Spanish", fr: "French", de: "German", pt: "Brazilian Portuguese", ja: "Japanese", ko: "Korean" };

const KINDS: Readonly<Record<string, BlockKind>> = { t: "title", h: "heading", p: "text", c: "caption", n: "note" };
/**
 * A line that marks a block: the first of it that is a letter or the marker's sign is the marker's sign. An AI given
 * to Markdown, to lists or to quoting what it was told puts a number, a bullet or a quotation mark before it, and
 * closes after it what it opened.
 */
const MARK = /^[^\p{L}@]*@@(.*?)[*_`\s"'“”‘’「」『』]*$/u;
/** A line that may turn out to mark one, as far as it has come: no letter yet, or the marker's sign begun. */
const MAY_MARK = /^[^\p{L}@]*(?:@|$)/u;
/** What parts a marker's fields: the bar, or the wide one of Chinese and Japanese print. */
const BAR = /[|｜]/;
const NO_LETTER = /[^\p{L}]/gu;
const FENCE = /^```\w*$/;

/**
 * Reads what an AI answered. It is told the form and mostly keeps it, and what does not keep it is shown all the
 * same: text with no line before it to mark it is a paragraph that belongs to no passage. While the answer is still
 * arriving (`whole` false) its last line may be cut anywhere, so one that may yet mark a block is left for later.
 */
export function parseTranslation(text: string, whole: boolean): { blocks: TranslatedBlock[]; same: boolean } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (!whole && MAY_MARK.test(lines.at(-1)!)) lines.pop();
  const read: { block: TranslatedBlock; loose: boolean }[] = [];
  /** Whether the last block read still takes lines: one that nothing marked ends at a blank line. */
  let open = false;
  let sames = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (FENCE.test(line)) continue;
    const mark = MARK.exec(line);
    if (mark) {
      const fields = mark[1]!.split(BAR).map((f) => f.trim());
      // The kind is its letters: a full stop or a colon after it is not of it.
      const kind = fields[0]!.replace(NO_LETTER, "").toLowerCase();
      open = kind !== "same" || fields.slice(1).some((f) => f !== "");
      if (open) read.push({ block: { kind: KINDS[kind] ?? "text", opens: fields[1] ?? "", closes: fields.length > 2 ? fields.at(-1)! : "", text: "" }, loose: false });
      else sames++;
      continue;
    }
    if (!line) {
      if (read.at(-1)?.loose) open = false;
      continue;
    }
    if (!open) read.push({ block: { kind: "text", opens: "", closes: "", text: "" }, loose: true });
    open = true;
    const { block } = read.at(-1)!;
    block.text += (block.text ? "\n" : "") + line;
  }
  const kept = read.filter((r) => r.block.text);
  // The page is in the language already: a remark the AI made about that is not a translation of it.
  const same = sames > 0 && kept.every((r) => r.loose);
  return { blocks: same ? [] : kept.map((r) => r.block), same };
}

const UNREAD = /[^\p{L}\p{N}]/gu;
/**
 * The letters and digits one character stands for, as they are compared: small, a mark over one dropped, and a
 * form that stands for several taken apart (ﬁ is f and i, ² is 2). An AI that copies words out of a page writes
 * them the plain way, whatever the page's own text has. Nothing, for anything else.
 */
export const lettersOf = (c: string): string => plain(c).normalize("NFKD").replace(UNREAD, "").toLowerCase();
/** A text as it is looked through: its letters and digits alone, laid end to end. Spaces and line ends are not those a PDF's text has, nor is its hyphen at a line's end one of the word's. */
export const bare = (text: string): string => {
  let out = "";
  for (const c of text) out += lettersOf(c);
  return out;
};

/** A stretch of a page's letters, from the `start`th up to the `end`th. */
export interface Span {
  start: number;
  end: number;
}
/** A stretch that no block covers. */
export interface Gap extends Span {
  /** The block it follows on the page, by its place among the blocks; -1 at the top of the page. */
  after: number;
}
/** Source text of more letters and digits than this in a row that no block covers is said to have no translation. */
export const UNTRANSLATED = 300;

/**
 * Where each block's passage lies among a page's `letters` (see `bare`), by the words the AI said it begins and
 * ends with; null for a block whose words are not found, or that came with none. First words are looked for
 * after the block before, as a page is read, and failing that from the top: an AI need not keep the page's
 * order. A block that came whole, in words the page has in more than one place (a heading of one word, which
 * a paragraph, a table or a footnote has too), is not found so: the first place after the block before may be
 * any of them. It is where its words stand right after the block before it or right before the block after it,
 * and nowhere if neither is so. And what of the page no block covers, where that is much.
 */
export function linkBlocks(letters: string, blocks: readonly Pick<TranslatedBlock, "opens" | "closes">[]): { spans: (Span | null)[]; gaps: Gap[] } {
  const words = blocks.map((b) => ({ opens: bare(b.opens), closes: bare(b.closes) }));
  /** The blocks left to be found by their neighbours. */
  const waits = new Set<number>();
  let after = 0;
  const spans = words.map(({ opens, closes }, i): Span | null => {
    // One letter is found anywhere.
    if (opens.length < 2) return null;
    const first = letters.indexOf(opens);
    if (!closes && first >= 0 && letters.indexOf(opens, first + 1) >= 0) {
      waits.add(i);
      return null;
    }
    const ahead = letters.indexOf(opens, after);
    const start = ahead < 0 ? letters.indexOf(opens) : ahead;
    if (start < 0) return null;
    let end = start + opens.length;
    if (closes) {
      let at = letters.indexOf(closes, start);
      while (at >= 0 && at + closes.length < end) at = letters.indexOf(closes, at + 1);
      if (at < 0) return null;
      end = at + closes.length;
    }
    after = end;
    return { start, end };
  });

  const found = spans.flatMap((s) => (s ? [s.start] : [])).sort((a, b) => a - b);
  /** Where a passage found above may end: where its last words stand first, or wherever they stand again before the next passage begins. */
  const endsOf = (i: number): number[] => {
    const span = spans[i]!;
    const { closes } = words[i]!;
    const ends = [span.end];
    if (!closes) return ends;
    const until = found.find((s) => s > span.start) ?? letters.length;
    for (let at = letters.indexOf(closes, span.end - closes.length + 1); at >= 0 && at + closes.length <= until; at = letters.indexOf(closes, at + 1)) ends.push(at + closes.length);
    return ends;
  };
  // Those that wait, a run of them at a time: one after another from where the block before the run ends, and one before another back from where the block after it begins.
  const beside = new Map<number, Set<number>>();
  const put = (i: number, start: number) => beside.set(i, (beside.get(i) ?? new Set<number>()).add(start));
  for (const first of waits) {
    if (waits.has(first - 1)) continue;
    let last = first;
    while (waits.has(last + 1)) last++;
    const from = spans[first - 1] ? endsOf(first - 1).filter((at) => letters.startsWith(words[first]!.opens, at)) : [];
    if (from.length === 1) for (let i = first, at = from[0]!; i <= last && letters.startsWith(words[i]!.opens, at); at += words[i]!.opens.length, i++) put(i, at);
    for (let i = last, end = spans[last + 1]?.start ?? -1; i >= first && end >= words[i]!.opens.length && letters.startsWith(words[i]!.opens, end - words[i]!.opens.length); end -= words[i]!.opens.length, i--) put(i, end - words[i]!.opens.length);
  }
  // Two places, one from each side, are no place: one of the two neighbours is beside other words of the page that read the same.
  for (const [i, places] of beside) if (places.size === 1) for (const start of places) spans[i] = { start, end: start + words[i]!.opens.length };

  // The last words may stand earlier in the passage too: it ends where they stand last before the next one begins.
  const starts = spans.flatMap((s) => (s ? [s.start] : [])).sort((a, b) => a - b);
  spans.forEach((span, i) => {
    const { closes } = words[i]!;
    if (!span || !closes) return;
    const next = starts.find((s) => s > span.start) ?? letters.length;
    const at = next < closes.length ? -1 : letters.lastIndexOf(closes, next - closes.length);
    if (at + closes.length > span.end) span.end = at + closes.length;
  });

  const gaps: Gap[] = [];
  const placed = spans.flatMap((s, i) => (s ? [{ ...s, i }] : [])).sort((a, b) => a.start - b.start);
  if (placed.length === 0) return { spans, gaps };
  const unplaced = spans.flatMap((s, i) => (s ? [] : [i]));
  // How far the passages before reach, and the one that reaches furthest: one may hold another.
  let reach = 0;
  let last = -1;
  for (const next of [...placed, { start: letters.length, end: letters.length, i: blocks.length }]) {
    const [low, high] = [Math.min(last, next.i), Math.max(last, next.i)];
    // A block without a place that stands between the two is taken to be what translates it.
    if (next.start - reach > UNTRANSLATED && !unplaced.some((i) => i > low && i < high)) gaps.push({ after: last, start: reach, end: next.start });
    if (next.end > reach) [reach, last] = [next.end, next.i];
  }
  return { spans, gaps };
}
