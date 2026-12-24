/** Which pages of a document that is too long to be sent whole a question seems to turn on. */

/** About how many tokens a text takes: four letters to one in an alphabet, one for each character of a script written without spaces. */
export function weigh(text: string): number {
  const others = text.replace(/[\u0000-\u024f]+/g, "").length;
  return Math.ceil((text.length - others) / 4) + others;
}

/** A document's text, page by page, each with the line that marks it. */
export const pagesOf = (text: string): string[] => text.split(/^(?==== Page \d+ ===$)/m).filter((p) => p.trim());

const HAN = /\p{Script=Han}/u;
const wordsOf = (text: string): string[] => [...text.normalize("NFKC").toLowerCase().matchAll(/\d{2,}(?:[.,]\d+)*|\p{Script=Han}+|\p{L}{4,}/gu)].flatMap(([w]) => (HAN.test(w) ? Array.from({ length: Math.max(1, w.length - 1) }, (_, i) => w.slice(i, i + 2)) : [/^\d/.test(w) ? w : w.slice(0, 7)]));

/** The parts of the text and the pages that a question names: "chapter 17", "the last chapter", "第三章", "page 12". */
function named(question: string, pages: readonly string[]): number[] {
  const out: number[] = [];
  for (const [, n] of question.matchAll(/\b(?:pages?|pp?\.)\s*(\d{1,5})\b|第\s*(\d{1,5})\s*页/giu)) if (n && Number(n) >= 1 && Number(n) <= pages.length) out.push(Number(n) - 1);
  const parts = [...question.matchAll(/\b(chapters?|sections?|parts?|appendix)\s+([0-9]{1,3}|[ivxlc]{1,7}|[a-h])\b|第\s*([0-9一二三四五六七八九十百]{1,4})\s*([章节部篇])/giu)];
  const range = (from: number, its: RegExp, any: RegExp) => {
    if (from < 0) return;
    const next = pages.findIndex((p, i) => i > from && any.test(p));
    // One with its name at the head of every page begins where that does.
    let start = from;
    while (start > 0 && its.test(pages[start - 1]!) && (pages[start - 1]!.match(new RegExp(any.source, "gimu")) ?? []).length < 3) start--;
    for (let i = start; i <= (next < 0 ? Math.min(pages.length - 1, start + LONG_PART) : next); i++) out.push(i);
  };
  const end = /\b(last|final|first|opening)\s+(chapter|section|part)\b|(最后|第)一\s*([章节部篇])/iu.exec(question);
  if (end) {
    const any = end[2] ? new RegExp(`^\\s*${end[2]}\\s+(?:[0-9]{1,3}|[ivxlc]{1,7})\\b`, "imu") : new RegExp(`^\\s*第\\s*[0-9一二三四五六七八九十百]{1,4}\\s*${end[4]}`, "mu");
    const last = /last|final|最后/i.test(end[1] ?? end[3]!);
    // The contents of a book name many: that page is not the first of them.
    const at = last ? pages.findLastIndex((p) => any.test(p)) : pages.findIndex((p) => (p.match(new RegExp(any.source, "gimu")) ?? []).length === 1);
    const name = at < 0 ? null : any.exec(pages[at]!)![0].trim();
    const its = new RegExp(`^\\s*${name}(?![0-9])`, "imu");
    if (name) range(pages.findLastIndex((p) => its.test(p)), its, any);
  }
  for (const m of parts) {
    const [kind, n] = m[1] ? [m[1].replace(/s$/i, ""), m[2]!] : [null, m[3]!];
    const head = (k: string) => (kind ? new RegExp(`^\\s*${kind}\\s+${k}\\b`, "imu") : new RegExp(`^\\s*第\\s*${k}\\s*${m[4]}`, "mu"));
    // A contents page has it too, among others: the last page that begins it so is the part itself.
    const from = pages.findLastIndex((p) => head(n).test(p));
    range(from, head(n), head(kind ? "[0-9ivxlc]{1,7}" : "[0-9一二三四五六七八九十百]{1,4}"));
  }
  return out;
}

/** How many pages a part is taken to have at most, where no other follows it. */
const LONG_PART = 60;

const TEXT = "(?:book|document|text|paper|thesis|report|article)";
/** The question is about all of the document, or whether something is anywhere in it. */
const OF_ALL = new RegExp(`\\b(?:any|every|no)where\\b|\\bthroughout\\b|\\b(?:whole|entire|full)\\s+${TEXT}\\b|\\b${TEXT}\\s+as a whole\\b|\\b(?:every|all|each)\\s+(?:of\\s+)?(?:(?:the|its)\\s+)?chapters?\\b|\\b(?:whole|all|rest|remainder) of (?:the|this) ${TEXT}\\b|\\b(?:the\\s+)?(?:other|remaining)\\s+chapters\\b|\\b(?:summari[sz]e|(?:summary|overview) of)\\s+(?:the|this)\\s+${TEXT}\\b|全书|全文|其他各?章|其它各?章|其余各?章|整本|整篇|整部|通篇|每一?章|各章|所有章|从头到尾`, "iu");

/** The most of a document that is ever sent, in tokens, and the most of the parts that a question names. */
const WHOLE = 150_000;
const PART = 60_000;

/** The room a question's pages are given: more than the usual where it is about the whole document, or about a part that is longer. */
export function roomFor(pages: readonly string[], question: string, usual: number): number {
  if (OF_ALL.test(question)) return Math.max(usual, WHOLE);
  const its = [...new Set(named(question, pages))].reduce((sum, i) => sum + weigh(pages[i]!), 0);
  return Math.max(usual, Math.min(PART, its));
}

/** The most pictures of pages that go with a question. */
const PICTURES = 2;

/** Of the pages there is a picture of, counted from 1, the ones a question about a figure is about: the page a figure it names is on, else the one the reader is at, else all of them when they are few. */
export function picturesFor(pages: readonly string[], question: string, at: number | null, pictured: readonly number[]): number[] {
  const names = [...question.matchAll(/(?:\bfig(?:ure)?s?\.?\s*|图\s*)(S?\d{1,3})/giu)].map((m) => m[1]!);
  // Its caption begins a line; what only speaks of it does so seldom, and mostly before it.
  const on = names.map((n) => pages.findLastIndex((p) => new RegExp(`^\\s*(?:fig(?:ure)?\\.?|图)\\s*${n}(?!\\d)`, "imu").test(p)) + 1);
  const found = [...new Set(on)].filter((p) => pictured.includes(p));
  if (found.length > 0) return found.slice(0, PICTURES);
  if (at !== null && pictured.includes(at)) return [at];
  return pictured.length <= PICTURES ? [...pictured] : [];
}

/**
 * The pages, counted from 0, in their order: those the question names, the one the reader is at, those that have most of
 * its rarer words, and then the ones about these, for as long as there is room, which is in tokens.
 */
export function pagesFor(pages: readonly string[], question: string, at: number | null, room: number): number[] {
  const taken = new Set<number>();
  let left = room;
  const take = (i: number) => {
    if (i < 0 || i >= pages.length || taken.has(i)) return;
    const its = weigh(pages[i]!);
    if (its > left) return;
    taken.add(i);
    left -= its;
  };
  named(question, pages).forEach(take);
  if (at !== null) take(at - 1);
  const words = pages.map((p) => new Set(wordsOf(p)));
  const wanted = [...new Set(wordsOf(question))].map((w) => ({ w, on: words.filter((s) => s.has(w)).length })).filter(({ on }) => on > 0);
  const score = words.map((s, i) => ({ i, score: wanted.reduce((sum, { w, on }) => sum + (s.has(w) ? Math.log(1 + pages.length / on) : 0), 0) }));
  const best = score.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  // Half of what is left goes to the pages with its words, so that what stands about them can come too.
  const half = left / 2;
  for (const { i } of best) if (left > half) take(i);
  if (taken.size === 0) take(0);
  for (let step = 1; step < pages.length && left > 0 && taken.size < pages.length; step++) {
    const before = taken.size;
    for (const i of [...taken].sort((a, b) => a - b)) (take(i + 1), take(i - 1));
    if (taken.size === before) break;
  }
  return [...taken].sort((a, b) => a - b);
}

/** Page numbers as they are said: "3, 81 to 85 and 140". */
export function saidPages(at: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const i of at) {
    const last = runs.at(-1);
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  }
  const said = runs.map(([a, b]) => (a === b ? `${a + 1}` : `${a + 1} to ${b + 1}`));
  return said.length < 2 ? (said[0] ?? "") : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}`;
}
