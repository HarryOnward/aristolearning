/** What a document's questions come to, written up as one text: which questions it is written from, and how what an AI wrote is read. */
import { unmarked } from "./answer";
import { askings, numbersOf, type Asking } from "./map";
import type { PointId, Question, Stated, WrapUp } from "./types";

/** A question that a wrap-up is written from, with the number the reader knows it by. */
export type Wrapped = Asking & { num: number };

/** The questions a wrap-up is written from: every one that was answered and has a number of its own, in the order they were asked. */
export function wrappable(questions: Question[]): Wrapped[] {
  const numbers = numbersOf(questions);
  return askings(questions).flatMap((a) => {
    const num = numbers.get(a.id);
    return num === undefined ? [] : [{ ...a, num }];
  });
}

/** How many questions were answered since it was written: those it was not written from. */
export const askedSince = (wrapUp: WrapUp, questions: Question[]): number => wrappable(questions).filter((a) => !wrapUp.from.includes(a.id)).length;

const WIDE_END = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}。，；：！？、」』）][”’"']*$/u;
/**
 * What stands between two statements of a paragraph: a space, and nothing where a language that is written without
 * spaces runs straight on. `numbered` says that the first is followed by the numbers of its questions, which a space sets off.
 */
export const between = (before: Stated, numbered = false): string => (numbered || !WIDE_END.test(before.says) ? " " : "");
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** A statement's words in two: all but their end, and the end, its last two letters, which what follows the statement is kept on a line with. */
export const ending = (says: string): [string, string] => {
  const from = [...letters.segment(says)].at(-2)?.index ?? 0;
  return [says.slice(0, from), says.slice(from)];
};
/** A paragraph as its words alone, for where the questions have no numbers to name them by. */
export const proseOf = (paragraph: readonly Stated[]): string => paragraph.map((s, i) => `${i > 0 ? between(paragraph[i - 1]!) : ""}${s.says}`).join("");

const CLOSING = ".,;:!?。，；：！？、";
/** A way to a page, as an answer carries it: "[p. 3]", "[pp. 4-5; p. 9]". The text has none: its statements lead to the questions, and those to the pages. */
const PAGES = /\s*\[\s*pp?\.[^[\]\n]*\]/g;
/** What an answer says, without the ways to its pages. */
export const unpaged = (answer: string): string => answer.replace(PAGES, "");
/** Numbers in square brackets, one pair after another or several in one, and what closes the sentence when that was written after them. */
const BRACKETS = new RegExp(`\\s*((?:\\[[\\d\\s,，、]*\\]\\s*)+)([${CLOSING}]*)`, "gu");

const alike = (a: readonly PointId[], b: readonly PointId[]): boolean => a.length === b.length && a.every((id) => b.includes(id));

/**
 * The statements of one paragraph. Brackets name questions only where every number in them is one that was given: anything else is the text's own.
 * Sentences in a row that rest on the same questions are one statement, so that those are named once, after the last of them.
 */
function statementsOf(paragraph: string, ids: ReadonlyMap<number, PointId>): Stated[] {
  const out: Stated[] = [];
  let from = 0;
  for (const named of paragraph.matchAll(BRACKETS)) {
    const numbers = [...named[1]!.matchAll(/\d+/g)].map((d) => Number(d[0]));
    if (numbers.length === 0 || numbers.some((n) => !ids.has(n))) continue;
    const words = paragraph.slice(from, named.index).trim();
    const on = numbers.map((n) => ids.get(n)!);
    from = named.index + named[0].length;
    const last = out.at(-1);
    // What closes a sentence goes back to it, unless it is closed already: then it only stood between two pairs of brackets.
    if (words) out.push({ says: CLOSING.includes(words.at(-1)!) ? words : `${words}${named[2]}`, on: [...new Set(on)] });
    // More numbers with no words of their own before them belong to the statement before.
    else if (last) last.on = [...new Set([...last.on, ...on])];
  }
  const rest = paragraph.slice(from).trim();
  if (rest) out.push({ says: rest, on: [] });
  return out.reduce<Stated[]>((runs, s) => {
    const last = runs.at(-1);
    if (last && alike(last.on, s.on)) last.says += `${between(last)}${s.says}`;
    else runs.push(s);
    return runs;
  }, []);
}

/**
 * What an AI wrote back when it was asked to write the questions up, as paragraphs of statements: `ids` are the
 * questions it was given, by the numbers it was told. A paragraph before the text or after it that rests on none is a
 * remark, or the AI's notes to itself, and is left out. Null when nothing in it rests on a question: an excuse, a text
 * that names none, or nothing. That is then not kept.
 */
export function readWrapUp(reply: string, ids: ReadonlyMap<number, PointId>): Stated[][] | null {
  const text = unmarked(reply.trim().replace(/^(```[a-z]*|""")\n([\s\S]*)\n(```|""")$/, "$2"));
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => statementsOf(unpaged(p).replace(/\s+/g, " ").trim(), ids))
    .filter((p) => p.length > 0);
  const rests = (p: Stated[]) => p.some((s) => s.on.length > 0);
  const first = paragraphs.findIndex(rests);
  return first < 0 ? null : paragraphs.slice(first, paragraphs.findLastIndex(rests) + 1);
}

/**
 * Of what an AI has written so far, the part that will not change any more: its finished paragraphs, those a blank line
 * follows. `readWrapUp` reads it as it will read the whole, so the mark set round a text that is not over yet is taken off.
 */
export const finished = (reply: string): string => reply.slice(0, [...reply.matchAll(/\n\s*\n/g)].at(-1)?.index ?? 0).replace(/^\s*(```[a-z]*|""")\n/, "");
