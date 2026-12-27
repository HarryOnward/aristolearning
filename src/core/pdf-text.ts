import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import * as pdfjsWorker from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { webLinks, type Link } from "../shared/links";
import { plain } from "../shared/plain";
import { pageTitle, usableMetaTitle, type TextRun } from "./pdf-title";

// PDF.js would look for its second half in a file beside itself, which is not there once the app is built into a few files.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

/**
 * One page's text from PDF.js text items. PDF.js reports gaps between runs as their own " " items,
 * so items are concatenated as they are; an item flagged `hasEOL` ends a line.
 */
export function joinItems(items: readonly object[]): string {
  let out = "";
  for (const item of items) {
    if (!("str" in item) || typeof item.str !== "string") continue;
    out += plain(item.str);
    if ("hasEOL" in item && item.hasEOL === true) out += "\n";
  }
  return out.replace(/[ \t]+\n/g, "\n").trim();
}

/** A page's text items as runs with their place and size, for finding the title. */
export function runsOf(items: readonly object[]): TextRun[] {
  const runs: TextRun[] = [];
  for (const item of items) {
    if (!("str" in item) || typeof item.str !== "string" || !("transform" in item) || !Array.isArray(item.transform)) continue;
    const [a, b, c, d, x, y] = item.transform as number[];
    const width = "width" in item && typeof item.width === "number" ? item.width : undefined;
    runs.push({ text: plain(item.str), size: Math.hypot(c!, d!), x: x!, y: y!, ...(width === undefined ? {} : { width }), upright: a! > 0 && Math.abs(b!) < 0.1 * a! });
  }
  return runs;
}

export interface PdfContents {
  /** The text of every page, in order. A page with no text layer gives an empty string. */
  pages: string[];
  /** The title stored in the file's properties, when it is usable as one. */
  storedTitle: string | null;
  /** The title printed on the first page, when one can be made out. */
  printedTitle: string | null;
}

export async function readPdf(pdfPath: string): Promise<PdfContents> {
  const data = new Uint8Array(await readFile(pdfPath));
  const task = getDocument({ data, verbosity: 0, useSystemFonts: true });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    let printedTitle: string | null = null;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      pages.push(joinItems(items));
      if (n === 1) printedTitle = pageTitle(runsOf(items));
      page.cleanup();
    }
    // A file whose properties cannot be read still has its pages.
    const info: unknown = await doc.getMetadata().then((m) => m.info, () => null);
    const stored = info && typeof info === "object" && "Title" in info ? info.Title : null;
    return { pages, storedTitle: usableMetaTitle(stored), printedTitle };
  } finally {
    await task.destroy();
  }
}

/** What a PDF says its title is, read from its properties and its first page only. */
export async function readTitle(pdfPath: string): Promise<Pick<PdfContents, "storedTitle" | "printedTitle"> & { firstPage: string }> {
  const data = new Uint8Array(await readFile(pdfPath));
  const task = getDocument({ data, verbosity: 0, useSystemFonts: true });
  try {
    const doc = await task.promise;
    const { items } = await (await doc.getPage(1)).getTextContent();
    const info: unknown = await doc.getMetadata().then((m) => m.info, () => null);
    const stored = info && typeof info === "object" && "Title" in info ? info.Title : null;
    return { storedTitle: usableMetaTitle(stored), printedTitle: pageTitle(runsOf(items)), firstPage: joinItems(items) };
  } finally {
    await task.destroy();
  }
}

/** The text of every page, in order. */
export const extractPages = async (pdfPath: string): Promise<string[]> => (await readPdf(pdfPath)).pages;

/** The extracted text as one file an agent can read, with a marker line before each page. */
export function formatTextFile(pages: readonly string[]): string {
  return pages.map((text, i) => `=== Page ${i + 1} ===\n${text}\n`).join("\n");
}

/** The pages of a text file that `formatTextFile` made. */
export const splitPages = (text: string): string[] =>
  text
    .split(/^=== Page \d+ ===$/m)
    .slice(1)
    .map((page) => page.trim());

/** The links out to the web on one page of a PDF; none on a page it does not have. */
export async function linksOn(pdfPath: string, n: number): Promise<Link[]> {
  const data = new Uint8Array(await readFile(pdfPath));
  const task = getDocument({ data, verbosity: 0, useSystemFonts: true });
  try {
    const doc = await task.promise;
    if (!Number.isInteger(n) || n < 1 || n > doc.numPages) return [];
    const page = await doc.getPage(n);
    return webLinks(await page.getAnnotations(), page.getViewport({ scale: 1 }));
  } finally {
    await task.destroy();
  }
}
