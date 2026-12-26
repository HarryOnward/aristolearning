import { unmarked } from "../shared/answer";
import type { DocRecord, SearchHit } from "../shared/types";

/** Finding a document by keyword: in its title, anywhere in its text, or in what the reader asked and noted there. */

/** Text as it is compared: one width, one case. */
const fold = (text: string) => text.normalize("NFKC").toLowerCase();

/** The words searched for. Every one of them has to be found. */
export const termsOf = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

export interface Found {
  /** Every word is in the title. */
  inTitle: boolean;
  /** Otherwise: the page, counted from 1, where the words stand together, or as many of them as stand on one, and what is around them there. */
  page?: number;
  snippet?: string;
  /** Which of the words those are, to be marked on the page. */
  words?: string;
}

const BEFORE = 40;
const AFTER = 100;

function around(text: string, at: number, length: number): string {
  const from = Math.max(0, at - BEFORE);
  const to = Math.min(text.length, at + length + AFTER);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

/** The pages as they are searched: on one line each, and as they are compared. */
interface Ready {
  shown: string;
  folded: string;
}
const ready = new WeakMap<readonly string[], Ready[]>();
function readied(pages: readonly string[]): Ready[] {
  let all = ready.get(pages);
  if (!all) {
    all = pages.map((page) => {
      const flat = page.replace(/\s+/g, " ").trim();
      const folded = fold(flat);
      // Folding can change a text's length (a ligature becomes two letters); then the folded text is what is quoted.
      return { folded, shown: folded.length === flat.length ? flat : folded };
    });
    ready.set(pages, all);
  }
  return all;
}

/** Where on a page most of the terms stand near one another, and how many do. */
function thickest(text: string, terms: readonly string[]): { at: number; term: string; near: number } | null {
  const all = terms.flatMap((term) => {
    const out: { at: number; term: string }[] = [];
    for (let at = text.indexOf(term); at >= 0 && out.length < 200; at = text.indexOf(term, at + term.length)) out.push({ at, term });
    return out;
  });
  all.sort((a, b) => a.at - b.at);
  let best: { at: number; term: string; near: number } | null = null;
  all.forEach((hit, i) => {
    const near = new Set<string>();
    for (let k = i; k < all.length && all[k]!.at <= hit.at + AFTER; k++) near.add(all[k]!.term);
    if (!best || near.size > best.near) best = { ...hit, near: near.size };
  });
  return best;
}

/** Where `terms` (from `termsOf`) are found in a document, or null when any of them is nowhere in it. */
export function findIn(terms: readonly string[], title: string, pages: readonly string[]): Found | null {
  if (terms.length === 0) return null;
  const name = fold(title);
  const missing = terms.filter((t) => !name.includes(t));
  if (missing.length === 0) return { inTitle: true };
  const all = readied(pages);
  if (missing.some((t) => !all.some((p) => p.folded.includes(t)))) return null;

  // As they were typed, one after the other: that is what was meant, if it is there.
  const phrase = terms.join(" ");
  const i = terms.length > 1 ? all.findIndex((p) => p.folded.includes(phrase)) : -1;
  if (i >= 0) return { inTitle: false, page: i + 1, snippet: around(all[i]!.shown, all[i]!.folded.indexOf(phrase), phrase.length), words: phrase };

  let best: { page: number; at: number; term: string; near: number } | null = null;
  for (const [n, p] of all.entries()) {
    const here = thickest(p.folded, missing);
    if (here && (!best || here.near > best.near)) best = { page: n + 1, ...here };
    if (best?.near === missing.length) break;
  }
  return best && { inTitle: false, page: best.page, snippet: around(all[best.page - 1]!.shown, best.at, best.term.length), words: best.term };
}

/** Where `terms` are found in one question, one answer or one note of the reader's on a document. */
export function findAsked(terms: readonly string[], rec: { questions: DocRecord["questions"]; notes?: DocRecord["notes"] }): Omit<SearchHit, "id"> | null {
  const own = [
    ...rec.questions.flatMap((q) => {
      const page = q.anchor?.page ?? q.at?.page;
      return q.turns.map((t, i) => ({ in: "question" as const, text: t.question, asked: { n: q.n, i }, ...(page ? { page } : {}) }));
    }),
    ...(rec.notes ?? []).map((n) => ({ in: "note" as const, note: n.id, text: n.text, ...(n.anchor || n.at ? { page: n.anchor?.page ?? n.at!.page } : {}) })),
    ...rec.questions.flatMap((q) => {
      const page = q.anchor?.page ?? q.at?.page;
      return q.turns.flatMap((t, i) => Object.values(t.mine ?? {}).map((text: string) => ({ in: "note" as const, text, asked: { n: q.n, i }, ...(page ? { page } : {}) })));
    }),
    ...rec.questions.flatMap((q) => {
      const page = q.anchor?.page ?? q.at?.page;
      // What an answer stresses is no part of its words: they are found across it, and shown without its marks.
      return q.turns.map((t, i) => ({ in: "answer" as const, text: unmarked(t.answer), asked: { n: q.n, i }, ...(page ? { page } : {}) }));
    }),
  ];
  for (const { text, ...where } of own) {
    const found = findIn(terms, "", [text]);
    if (found?.snippet) return { inTitle: false, ...where, snippet: found.snippet };
  }
  return null;
}
