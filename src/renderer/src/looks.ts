import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { OPS } from "pdfjs-dist";

/** The width of a picture of a page, in pixels: the labels on a figure's axes can be read, and it is quick to send. */
const WIDE = 1400;
/** No more pages than this are looked through, and no more are pictured: a book with a figure on each page would take minutes. */
const THROUGH = 400;
const MOST = 60;
/** A page drawn with this many lines and shapes has a figure on it, not only a rule or two. */
const DRAWN = 40;

/** What the words of a page say of a figure or a table set on it. */
export const captioned = (text: string): boolean => /(^|\n|\s{2,})\s*(fig(ure|\.)?|table|chart|plate|scheme|exhibit|图|表|圖)\s*\.?\s*[\dIVXA-Z]/i.test(text);

const idle = () => new Promise<void>((go) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => go(), { timeout: 4000 }) : setTimeout(go, 50)));

async function hasFigure(page: PDFPageProxy): Promise<boolean> {
  const text = (await page.getTextContent()).items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("");
  if (captioned(text)) return true;
  const { fnArray } = await page.getOperatorList();
  let shapes = 0;
  for (const fn of fnArray) {
    if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) return true;
    if (fn === OPS.constructPath && ++shapes >= DRAWN) return true;
  }
  return false;
}

async function picture(page: PDFPageProxy): Promise<Uint8Array | null> {
  const natural = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: WIDE / natural.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
  canvas.width = canvas.height = 0;
  return blob && new Uint8Array(await blob.arrayBuffer());
}

/**
 * Makes pictures of the pages that have figures, for an AI to look at, one at a time and only while nothing else is
 * going on. The pages nearest `from` come first. Returns the way to put an end to it.
 */
export function pictureFigures(doc: PDFDocumentProxy, from: number, kept: () => Promise<number[]>, keep: (page: number, picture: Uint8Array) => Promise<void>): () => void {
  let live = true;
  void (async () => {
    const there = new Set(await kept());
    if (there.size >= MOST) return;
    const pages = Array.from({ length: Math.min(doc.numPages, THROUGH) }, (_, i) => i + 1).sort((a, b) => Math.abs(a - from) - Math.abs(b - from) || a - b);
    let made = there.size;
    for (const n of pages) {
      if (there.has(n)) continue;
      await idle();
      if (!live || made >= MOST) return;
      const page = await doc.getPage(n);
      if (!(await hasFigure(page))) continue;
      const shot = live ? await picture(page) : null;
      if (!live || !shot) return;
      await keep(n, shot);
      made++;
    }
  })().catch(() => {}); // The AI is then told of fewer pictures, and says that it cannot see the figure.
  return () => void (live = false);
}
