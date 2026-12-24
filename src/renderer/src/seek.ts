import { OPS, type PDFDocumentProxy, type PDFPageProxy } from "pdfjs-dist";
import type { Box } from "../../shared/types";
import { findAll, type Run } from "./beside";
import { boxesFrom } from "./selection";

/** A page's runs of text, each with where it lies, in the page's own measure. */
export interface PageText {
  runs: Run[];
  width: number;
  height: number;
}

/** How wide each letter of a document's faces is, by the face and the letter: null for one that no page has told of when asked. */
const known = new WeakMap<PDFDocumentProxy, Map<string, Map<string, number | null>>>();
type Words = Awaited<ReturnType<PDFPageProxy["getTextContent"]>>["items"];

/** Learns them from what a page has drawn, which gives each letter with its width. The next pages mostly have the same. */
async function widthsOf(doc: PDFDocumentProxy, page: PDFPageProxy, items: Words): Promise<Map<string, Map<string, number | null>>> {
  const faces = known.get(doc) ?? new Map<string, Map<string, number | null>>();
  known.set(doc, faces);
  const face = (name: string) => faces.get(name) ?? faces.set(name, new Map()).get(name)!;
  const wanted = items.flatMap((item) => ("str" in item ? [...item.str].filter((c) => !face(item.fontName).has(c)).map((c) => ({ its: face(item.fontName), c })) : []));
  if (wanted.length === 0) return faces;
  const { fnArray, argsArray } = await page.getOperatorList();
  let now = "";
  fnArray.forEach((fn, i) => {
    if (fn === OPS.setFont) now = String(argsArray[i][0]);
    else if (fn === OPS.showText) for (const g of argsArray[i][0] as ({ unicode?: string; width?: number } | number)[]) if (typeof g === "object" && g?.unicode && typeof g.width === "number") face(now).set(g.unicode, g.width / 1000);
  });
  for (const { its, c } of wanted) if (!its.has(c)) its.set(c, null);
  return faces;
}

export async function textOf(doc: PDFDocumentProxy, n: number): Promise<PageText> {
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const faces = await widthsOf(doc, page, items).catch(() => null);
  const runs = items.flatMap((item): Run[] => {
    if (!("str" in item)) return [];
    // Where a run of text starts on its baseline; it stands on that, as tall as its letters.
    const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number];
    const its = faces?.get(item.fontName);
    return [{ text: item.str, ...(its && item.height > 0 ? { letters: { em: item.height, wide: (c) => its.get(c) ?? undefined } } : {}), rect: { left: x, top: y - item.height * 0.85, width: item.width, height: item.height * 1.1 } }];
  });
  return { runs, width: view.width, height: view.height };
}

/** Each place on a page where the words stand, whatever their capitals and wherever a line ends in them. */
export const hitsOn = (n: number, { runs, width, height }: PageText, words: string): Box[][] =>
  findAll(runs, words)
    .map((rects) => boxesFrom(rects, [{ page: n, rect: { left: 0, top: 0, width, height } }]))
    .filter((boxes) => boxes.length > 0);

/** The words that were looked for, with what stands around them. */
export interface Excerpt {
  before: string;
  words: string;
  after: string;
}
const AROUND = 46;

/** A page's words in one line, as they are read. */
export function textIn({ runs }: PageText): string {
  let all = "";
  runs.forEach(({ text, rect }, i) => {
    const last = runs[i - 1]?.rect;
    // A new line, or a gap in one, stands for a space, which a PDF need not write.
    const apart = last && (Math.abs(rect.top - last.top) > last.height / 2 || rect.left - (last.left + last.width) > rect.height * 0.12);
    all += (apart ? " " : "") + text;
  });
  return all.replace(/\s+/g, " ");
}

/** What stands around each place `hitsOn` finds, in the same order. */
export function excerptsOn(page: PageText, words: string): Excerpt[] {
  const all = textIn(page);
  const letters = [...words.replace(/\s+/g, "")].map((c) => (/['’‘]/.test(c) ? "['’‘]" : /["“”]/.test(c) ? '["“”]' : c.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")));
  if (letters.length === 0) return [];
  return [...all.matchAll(new RegExp(letters.join("\\s*"), "giu"))].map((m) => {
    const end = m.index + m[0].length;
    const [from, to] = [Math.max(0, m.index - AROUND), Math.min(all.length, end + AROUND)];
    // Whole words only, at both ends.
    const before = from === 0 ? all.slice(0, m.index) : `…${all.slice(from, m.index).replace(/^[\p{L}\p{N}]*(?<!\p{Script=Han})\s/u, "")}`;
    const after = to === all.length ? all.slice(end) : `${all.slice(end, to).replace(/\s[\p{L}\p{N}]*$/u, "")}…`;
    return { before, words: m[0], after };
  });
}
