/** Finding which sentence of a page a statement in an answer was taken from, where the answer names only the page. */

/** Words that are in every sentence tell nothing of this one. */
const PLAIN = new Set("that this with from they their there these those which when where what have been were will would than then into over only also such more most some other about because between after before each both does while could should".split(" "));
/** How much of what the statement says must stand in the sentence, by weight, and in how many words at least. */
const SHARE = 0.34;
const FEWEST = 3;
/** A figure says more of where a statement comes from than a word does. */
const FIGURE = 2;

/** The words and figures that tell one sentence from another. A word is cut short, so that "cooled" is found by "cooling". */
function marksOf(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const [word] of text.normalize("NFKC").toLowerCase().matchAll(/\d+(?:[.,]\d+)*|\p{Script=Han}{2}|[\p{L}]{4,}/gu)) {
    if (PLAIN.has(word)) continue;
    const figure = /^\d/.test(word);
    // One figure alone, like the 1 of "Table 1", is on every page.
    if (figure && word.length < 2) continue;
    out.set(figure || /\p{Script=Han}/u.test(word) ? word : word.slice(0, 6), figure ? FIGURE : 1);
  }
  return out;
}

/** The sentences of a page's text, each as it stands there. A numbered heading begins a new one: a table before it ends in no full stop. So do the words under a figure, after what is written along its axes, and "Figure 2." is no sentence of its own. */
const sentencesOf = (text: string): string[] => text.split(/(?<!(?<!\b(?:in|see|and|of|to|from|with|by|at|on|or|the|both)\s)(?:Table|Figure|Fig\.)\s\d{1,2}\.)(?<=[.!?]["”’)]?)\s+(?=["“(]?[\p{Lu}\d])|(?<!\b(?:in|see|and|of|to|from|with|by|at|on|or|the|both))\s+(?=(?:Table|Figure|Fig\.)\s\d{1,2}[.:]\s+\p{Lu})|(?<=[。！？])|(?<!\b(?:Table|Figure|Fig\.|Section|Chapter|Eq\.))\s+(?=\d{1,2}(?:\.\d{1,2})+\s+\p{Lu}\p{Ll})/u).filter((s) => s.trim().length > 20);

const spaceless = (text: string) => text.replace(/\s+/g, "");

/** How many times `word` stands in a text before the place that has `before` in front of it. Spaces and the ends of lines do not count: a page as drawn has others than its text. */
export const countOf = (word: string, before: string): number => spaceless(before).split(spaceless(word)).length - 1;

/** The sentence that a marked word stands in: the word's `nth` place on the page, from 0. Null when it is not there, or when that says no more than the word. */
export function sentenceAround(page: string, word: string, nth: number): string | null {
  const wanted = spaceless(word);
  if (!wanted) return null;
  let left = nth;
  for (const text of sentencesOf(page.replace(/\s+/g, " "))) {
    const times = spaceless(text).split(wanted).length - 1;
    if (left < times) return text.length <= LONGEST && spaceless(text) !== wanted ? text.trim() : null;
    left -= times;
  }
  return null;
}

/** No sentence is longer than this, in letters. */
const LONGEST = 420;
/** What it quotes from the page, the last first. */
const QUOTED = /[“"「『]([^“”"「」『』]{5,400})[”"」』]/gu;
const plainly = (text: string) => spaceless(text.normalize("NFKC")).replace(/[“”‘’"'\-‐‑–—]/g, "").toLowerCase();

/**
 * The sentence a statement was most likely taken from, or null when none has enough of it to be sure. Of 610 page marks without
 * a quotation in the answers kept from a night's trials, 2026-12-23, the first rule alone found a sentence for 52%, with the two
 * others 76%. Where a quotation told which sentence was the right one, and was taken out of the statement, 27 of 50 were right before and 57 of 96 after.
 */
export function sentenceFor(page: string, statement: string): string | null {
  return quotedIn(page, statement) ?? likest(page, statement) ?? rarest(page, statement);
}

/** The one sentence that has the words a statement quotes, if there is only one. */
function quotedIn(page: string, statement: string): string | null {
  const all = sentencesOf(page);
  for (const [, quote] of [...statement.matchAll(QUOTED)].reverse()) {
    const words = plainly(quote!).replace(/[.…,]+$/, "");
    const has = words.length < 5 ? [] : all.filter((s) => s.length <= LONGEST && plainly(s).includes(words));
    if (has.length === 1) return has[0]!.trim();
  }
  return null;
}

/** The one that shares the words that few others on the page have, where it is clearly ahead of the next: a long statement has much besides. */
function rarest(page: string, statement: string): string | null {
  const wanted = marksOf(statement);
  const crossed = /\p{Script=Han}/u.test(statement) && !/\p{Script=Han}/u.test(page);
  if (crossed) for (const word of wanted.keys()) if (/\p{Script=Han}/u.test(word)) wanted.delete(word);
  const all = sentencesOf(page).map((text) => ({ text, its: marksOf(text) }));
  const worth = [...wanted].flatMap(([word, w]) => {
    const times = all.filter((s) => s.its.has(word)).length;
    return times > 0 ? [[word, w / Math.sqrt(times)] as const] : [];
  });
  const there = worth.reduce((sum, [, w]) => sum + w, 0);
  const [best, next] = all
    .filter((s) => s.text.length <= LONGEST)
    .map((s) => {
      const shared = worth.filter(([word]) => s.its.has(word));
      return { text: s.text, words: shared.length, score: shared.reduce((sum, [, w]) => sum + w, 0) };
    })
    .sort((a, b) => b.score - a.score || a.text.length - b.text.length);
  if (!best || best.score < ENOUGH || (best.words < 2 && !crossed) || best.score < SHARE_THERE * there || best.score < AHEAD * (next?.score ?? 0)) return null;
  return best.text.trim();
}
const ENOUGH = 1.5;
const SHARE_THERE = 0.35;
const AHEAD = 1.2;

function likest(page: string, statement: string): string | null {
  const wanted = marksOf(statement);
  // In another script than the page's, only its figures and names can be found there.
  const crossed = /\p{Script=Han}/u.test(statement) && !/\p{Script=Han}/u.test(page);
  if (crossed) for (const word of wanted.keys()) if (/\p{Script=Han}/u.test(word)) wanted.delete(word);
  const all = [...wanted.values()].reduce((sum, w) => sum + w, 0);
  if (all === 0) return null;
  let best: { text: string; score: number; weight: number; alone: boolean } | null = null;
  for (const text of sentencesOf(page)) {
    const its = marksOf(text);
    const shared = [...wanted].filter(([word]) => its.has(word));
    const weight = shared.reduce((sum, [, w]) => sum + w, 0);
    if ((crossed ? weight < FIGURE : weight < FEWEST || shared.length < 2) || weight / all < SHARE) continue;
    // So few marks tell only when no other sentence has as many.
    if (crossed && best && weight === best.weight) best.alone = false;
    if (crossed && best && weight <= best.weight) continue;
    // Between two that have as much of it, the shorter one says less besides.
    const score: number = weight - its.size / 100;
    if (!best || score > best.score) best = { text, score, weight, alone: true };
  }
  // What is this long is a table, or a list, run together: to mark all of it would tell nothing.
  return best && best.alone && best.text.length <= LONGEST ? best.text.trim() : null;
}
