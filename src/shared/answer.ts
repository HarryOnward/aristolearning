import { type Piece as Cited, splitCites } from "./cites";

/** A stretch of an answer as it is shown. */
export type Piece = { text: string; strong?: true; stress?: true } | { page: number; text: string; /** The words quoted just before it, which stand on that page. */ quote?: string; /** With no quotation, the sentence it follows, as far as it had come. */ claim?: string } | (Extract<Cited, { source: number }> & { quote?: string; claim?: string });

/** A figure stays on one line with its unit, a range with both its ends, and a bracket in a formula whole: none can be read in halves. */
export const kept = (text: string): string =>
  text
    .replace(/(?<=\d) (?=(?:[°%µ℃]|(?:W|kW|m|km|cm|mm|kg|g|s|min|h|J|kJ|K|Hz|V|Pa|kPa|mol|L|ml)(?![\p{L}\d])))/gu, "\u00a0")
    .replace(/(?<=[\p{L}\d]) (?=\p{L}{1,3}[⁻²³])/gu, "\u00a0")
    .replace(/(?<=\d)([-–])(?=\d)/g, "\u2060$1\u2060")
    .replace(/\([^()\n]{3,20}\)/g, (all) => (/ [−–+×=·/-] /.test(all) ? all.replace(/ /g, "\u00a0") : all));

/** A short answer ends as a sentence does: left open, it reads as if it were cut off. */
export const closed = (text: string): string => (!text || /[.!?…。！？][”’"')）」』]*$/u.test(text) ? text : `${text}${/\p{Script=Han}[”’)）」』]*$/u.test(text) ? "。" : "."}`);

/** Quotation marks and apostrophes as a printer sets them, and commas between Chinese words. Each mark takes the place of one, so the text stays as long as it was. */
export function curly(text: string): string {
  // After a Chinese character there is no space to tell which end it is: it opens unless one is open.
  let open = false;
  return text
    .replace(/(?<=\p{Script=Han}[”"]?),(?=[“"]?\p{Script=Han})/gu, "，")
    .replace(/(^|[\s([{—–\-“‘=])"/g, "$1“")
    .replace(/[“”"]|\n\n/g, (mark, at: number, all: string) => {
      const opens = mark === "“" || (mark === '"' && !open && /[\p{Script=Han}，。：；、！？（《]/u.test(all[at - 1] ?? ""));
      open = opens;
      return mark === "\n\n" ? mark : opens ? "“" : "”";
    })
    .replace(/'(?=\d0s\b)/g, "’")
    .replace(/(^|[\s([{—–“])'(?=\S)/g, "$1‘")
    .replace(/'/g, "’");
}

const pairs = (plain: string, set: string): ReadonlyMap<string, string> => new Map([...plain].map((c, i) => [c, [...set][i]!]));
const RAISED = pairs("0123456789-−+=()abcdefghijklmnoprstuvwxyz", "⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁻⁺⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ");
const LOWERED = pairs("0123456789-−+=()aehijklmnoprstuvx", "₀₁₂₃₄₅₆₇₈₉₋₋₊₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ");
/** As it is printed, when there is a small letter for each of it; else as it was written. */
const small = (of: ReadonlyMap<string, string>, all: string, inner: string): string => {
  const set = [...inner.replace(/\s+/g, "")].map((c) => of.get(c));
  return set.length > 0 && set.every((c) => c !== undefined) ? set.join("") : all;
};
/** A power written with a caret, or an index with a low line, as it is printed. */
const raised = (text: string): string =>
  text
    .replace(/(?<=[\p{L}\p{N})\]])\^(?:\{([^{}\n]{1,12})\}|\(([^()\n]{1,12})\)|([-−]?\d+|\p{L}(?![\p{L}\p{N}])))/gu, (all, a?: string, b?: string, c?: string) => small(RAISED, all, (a ?? b ?? c)!))
    .replace(/(?<=(?<![\p{L}\p{N}_])\p{L})_(?:\{([^{}\n]{1,12})\}|(\d+|\p{L})(?![\p{L}\p{N}_]))/gu, (all, a?: string, b?: string) => small(LOWERED, all, (a ?? b)!));

/** A page of the one document that is read: "[p. 3]", "[pp. 3-4]", "[p. 3; p. 5]", "[p. 1, 3]". What an AI adds in the bracket, after a dash, a colon or a comma, is left out. */
const PAGES = /\[(\s*pp?\.\s*\d{1,5}(?:\s*[-–]\s*\d{1,5})?(?:\s*[;,]\s*(?:pp?\.\s*)?\d{1,5}(?:\s*[-–]\s*\d{1,5})?)*)\s*[;,]?\s*(?:[—–:(;,-]\s*[^\d\s[\]][^[\]\n]{0,200})?\]/g;
const STRONG = /\*\*(?=\S)([^*]+?)(?<=\S)\*\*|(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])|(?<![\w])__(?=\S)([^_]+?)(?<=\S)__(?![\w])/g;
/** The last words in quotation marks, with nothing after them but a mark or two, and what they say in the reader's language in brackets. */
const QUOTED = /[“"「『]([^“”"「」『』]{12,400})[”"」』]\s*(?:（[^（）\n]{1,300}）|\([^()\n]{1,300}\))?[\s.,;:)。，；：）]*$/u;

/** The sentence that is being said at the end of a stretch of text. */
const saying = (text: string): string => text.split(/(?<=[.!?]\s*)(?=[\p{Lu}“"])|(?<=[。！？])|\n+/u).at(-1)!.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();

/** What an answer stresses, each stretch of it set by `set`: `strong` for what it turns on, otherwise for a word said with weight. */
export const marks = (text: string, set: (words: string, strong: boolean) => string): string => text.replace(STRONG, (_, strong?: string, stress?: string, under?: string) => set((strong ?? under ?? stress)!, stress === undefined));

/** An answer's words alone, for where they are searched, quoted or put in short: what it stresses is a matter of how it is shown. */
export const unmarked = (text: string): string => marks(text, (words) => words);

/** Half of a way to a page is not shown while the rest is on its way. */
const HALF = /\s*\[[^\]]{0,24}$/;
/** What a line began to stress and has not yet finished: the mark, the words so far, and perhaps half of the mark that ends them. */
const BEGUN = /(\*\*|(?<![\w*])\*)(?=[^\s*])[^*]*(\*?)$/;

/** An answer that is still being written, as far as it can be shown: what is being stressed is shown stressed from its first word, and half of a mark is not shown at all. Only the line being written can be half done. */
export function soFar(answer: string): string {
  const text = answer.replace(HALF, "");
  const at = text.lastIndexOf("\n") + 1;
  const line = text.slice(at);
  // What is stressed and finished is no longer a mark to look for, nor is the mark that ends it half of another.
  const rest = line.replace(STRONG, (all) => " ".repeat(all.length));
  const open = BEGUN.exec(rest);
  if (open) return `${text.slice(0, at)}${line.slice(0, line.length - open[2]!.length).trimEnd()}${open[1]}`;
  // A mark that nothing has followed yet. After a word an asterisk is a sign of its own.
  const half = /(?<![\w*])\*{1,2}$/.exec(rest);
  return text.slice(0, at) + (half ? line.slice(0, half.index) : line);
}

/** A line of an answer: with the mark it begins with, where it is an item of a list or a step. */
export interface Line {
  mark?: string;
  text: string;
}
/** The mark of an item or of a step, which `headed` may have set off as a name. A figure that begins a sentence is neither: "2.6 °C", "1990." */
const ITEM = /^\s*(?:(–)|(\*\*)?(\d{1,2}[.)])(\*\*)?)\s+(?=\S)/;

/** The lines of a paragraph, each item of a list and each step apart from its mark. What is set in under an item is more of it. */
export function lines(paragraph: string): Line[] {
  const out: Line[] = [];
  for (const line of paragraph.split("\n")) {
    const m = ITEM.exec(line);
    const last = out.at(-1);
    // A number that was stressed together with the step's name is taken out of that: the name stays stressed.
    if (m) out.push({ mark: m[1] ?? m[3]!, text: `${m[2] && !m[4] ? "**" : ""}${line.slice(m[0].length)}` });
    else if (last?.mark && /^\s{2,}\S/.test(line)) last.text += ` ${line.trim()}`;
    else out.push({ text: line });
  }
  return out;
}

/** A stretch of an answer in pieces: what it stresses, and the words around it. */
function stressed(text: string): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const m of text.matchAll(STRONG)) {
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    const strong = m[1] ?? m[3];
    out.push(strong !== undefined ? { text: strong, strong: true } : { text: m[2]!, stress: true });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}

/** What is stressed stops before a way to a page that was stressed with it, and goes on after it: split by one, its marks would be shown as they were written. */
const apart = (text: string, sources: boolean): string =>
  text.replace(STRONG, (all, strong?: string) => {
    if (strong === undefined || !strong.includes("[")) return all;
    const set = (s: string) => s.replace(/^(\s*)(\S[\s\S]*?)?(\s*)$/, (_, a: string, words: string | undefined, b: string) => (words ? `${a}**${words}**${b}` : a + b));
    if (sources) return splitCites(strong).map((p) => ("source" in p ? p.text : set(p.text))).join("");
    let [out, from] = ["", 0];
    for (const m of strong.matchAll(PAGES)) {
      out += set(strong.slice(from, m.index)) + m[0];
      from = m.index + m[0].length;
    }
    return out + set(strong.slice(from));
  });

/** A paragraph of an answer: its words, with the marks that lead to a page. `sources` is set for a collection's, whose marks name a document too. */
export function pieces(whole: string, sources = false): Piece[] {
  const text = apart(whole, sources);
  const set = (s: string) => stressed(kept(raised(curly(s))));
  /** What is known of the words a mark follows, to find them on its page. */
  const known = (before: string, all: string): { quote?: string; claim?: string } => {
    // They are looked for on the page, which has no marks of what an answer stresses.
    const quote = QUOTED.exec(unmarked(before))?.[1]?.trim();
    const claim = quote ? "" : saying(unmarked(all));
    return quote ? { quote } : claim ? { claim } : {};
  };
  if (sources) {
    let said = "";
    return splitCites(text).flatMap((p, i, all): Piece[] => {
      const before = all[i - 1];
      const its = "source" in p ? [{ ...p, ...known(before && !("source" in before) ? before.text : "", said) }] : set(p.text);
      said += p.text;
      return its;
    });
  }
  const out: Piece[] = [];
  let from = 0;
  for (const m of text.matchAll(PAGES)) {
    const before = text.slice(from, m.index);
    const its = known(before, text.slice(0, m.index));
    out.push(...set(before));
    for (const [, page] of m[1]!.matchAll(/(\d{1,5})(?:\s*[-–]\s*\d{1,5})?/g)) out.push({ page: Number(page), text: `p. ${page}`, ...its });
    from = m.index + m[0].length;
  }
  out.push(...set(text.slice(from)));
  return out;
}

/** A name at the beginning of a paragraph, before what is said of it. */
const NAMED = /^((?:\p{Lu}[\p{L}\p{N}'’-]+|[-−+]?\d+(?:[.,]\d+)?%?)(?: (?:\d+[.,]\d+|[\p{L}\p{N}'’°%-]+)){0,3})(\.(?= +\p{Lu})|:(?= +\p{L}))/u;
/** The paragraphs of an answer that takes several things in turn, each with the name it begins with set off. One alone is a sentence like any other. */
export function headed(all: readonly string[]): string[] {
  // What it begins with may be a plain yes or no.
  const its = (p: string, i: number) => NAMED.test(p) && (i > 0 || !/^(yes|no|not|partly|true|false)\b/i.test(p));
  const named = all.filter((p, i) => i > 0 && its(p, i)).length;
  return all.map((p, i) => (named > 1 && its(p, i) ? p.replace(NAMED, "**$1$2**") : p));
}

/** An answer's paragraphs. A line that an AI set as a heading or a list is one of its own. */
export const paragraphs = (answer: string): string[] =>
  answer
    .split(/\n{2,}/)
    .map((p) => p.replace(/^#{1,6}\s+/gm, "").replace(/^\s*[-*•]\s+/gm, "– ").replace(/\s+$/, ""))
    .filter((p) => p.trim() !== "");
