import { splitCites } from "../shared/cites";

/** A quotation, and after it the one page, or document and page, it is said to stand on. A mark and a word or two may come between, but no other quotation and no other page. */
const QUOTED_AT = /[“"「『]([^“”"「」『』]{12,600})[”"」』]([^“”"「」『』[\]\n]{0,24})\[((?:\d{1,4}\s*,\s*)?pp?\.\s*)(\d{1,5})\]/gu;
/** Shorter than this, in letters and figures, a quotation may stand anywhere. */
const TELLING = 16;

const bare = (text: string): string => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The page, counted from 1, that a quotation stands on: the one it is said to, or else the one nearest to that. Null when it is on none. */
function pageOf(quote: string, said: number, pages: readonly string[]): number | null {
  const part = quote.split(/…|\.{3}|\[[^\]]*\]/).map(bare).sort((a, b) => b.length - a.length)[0]!;
  if (part.length < TELLING) return null;
  const on = pages.flatMap((p, i) => (p.includes(part) ? [i + 1] : []));
  // One that begins on a page and ends on the next stands on either.
  if (on.length === 0) for (let i = 0; i + 1 < pages.length; i++) if ((pages[i]! + pages[i + 1]!).includes(part)) return said === i + 2 ? said : i + 1;
  return on.sort((a, b) => Math.abs(a - said) - Math.abs(b - said))[0] ?? null;
}

/**
 * An answer with the page of each quotation as it is in the text. An AI copies words faithfully but miscounts pages, and a
 * wrong number sends the reader to a page without those words, and goes out with their notes. A quotation that is found nowhere is left as it was.
 * `textOf` gives the pages of the document, or of a collection's document by its number.
 */
export async function withPagesRight(answer: string, textOf: (source: number | null) => Promise<readonly string[] | null>): Promise<string> {
  const read = new Map<number | null, readonly string[] | null>();
  let out = "";
  let from = 0;
  for (const m of answer.matchAll(QUOTED_AT)) {
    const [all, quote, , lead, page] = m as unknown as [string, string, string, string, string];
    const cite = splitCites(`[${lead}${page}]`)[0]!;
    const source = "source" in cite ? cite.source : null;
    if (!read.has(source)) read.set(source, (await textOf(source).catch(() => null))?.map(bare) ?? null);
    const pages = read.get(source);
    const right = pages ? pageOf(quote, Number(page), pages) : null;
    if (right === null || right === Number(page)) continue;
    const at = m.index + all.length - page.length - 1;
    out += answer.slice(from, at) + String(right);
    from = at + page.length;
  }
  return out + answer.slice(from);
}
