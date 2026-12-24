/** A stretch of an answer: plain text, or a marker saying which document of a collection, and which page, a statement rests on. */
export type Piece = { text: string } | { source: number; page: number; text: string };

const BRACKET = /\[([^[\]]{1,80})\]/g;
/** One place: a document's number, then "p." and a page; a range of pages counts as its first. */
const PLACE = /^\s*(\d{1,4})\s*,\s*pp?\.\s*(\d{1,5})(?:\s*[-–]\s*\d{1,5})?\s*$/;

/**
 * Splits an answer at its source markers, written "[2, p. 5]". Several places in one bracket, set apart by
 * semicolons, are several markers. A bracket that is anything else is left in the text as it is.
 */
export function splitCites(text: string): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const m of text.matchAll(BRACKET)) {
    const places = m[1]!.split(";").map((part) => PLACE.exec(part));
    const cites = places.map((p) => (p ? { source: Number(p[1]), page: Number(p[2]) } : null));
    if (cites.some((c) => !c || c.source < 1 || c.page < 1)) continue;
    const last = out.at(-1);
    // Named twice running, a place is given once.
    if (last && "source" in last && text.slice(from, m.index).trim() === "" && cites.every((c) => c!.source === last.source && c!.page === last.page)) {
      from = m.index + m[0].length;
      continue;
    }
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    for (const c of cites) out.push({ source: c!.source, page: c!.page, text: cites.length === 1 ? m[0] : `[${c!.source}, p. ${c!.page}]` });
    from = m.index + m[0].length;
  }
  if (from < text.length || out.length === 0) out.push({ text: text.slice(from) });
  return out;
}
