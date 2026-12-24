import type { PDFDocumentProxy } from "pdfjs-dist";
import { plain } from "../../shared/plain";
import { headings, type Line, type Section } from "../../shared/sections";

const tidy = (s: string) => plain(s).replace(/\s+/g, " ").trim();
const fraction = (n: number) => Math.min(1, Math.max(0, n));

/** The sections that the file itself lists, down to the first level at which there are several. */
async function listed(doc: PDFDocumentProxy): Promise<Section[]> {
  let level = await doc.getOutline();
  while (level?.length === 1) level = level[0]!.items as typeof level;
  const out: Section[] = [];
  for (const { title, dest } of level ?? []) {
    const to = typeof dest === "string" ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(to) || !to[0] || !tidy(title)) continue;
    const page = typeof to[0] === "number" ? to[0] + 1 : (await doc.getPageIndex(to[0])) + 1;
    const view = (await doc.getPage(page)).getViewport({ scale: 1 });
    const how = (to[1] as { name?: string } | undefined)?.name;
    // Written as the file has it: from the left, or not at all, and from the foot of the page.
    const [left, top] = how === "XYZ" ? [to[2], to[3]] : how === "FitH" ? [null, to[2]] : [null, null];
    const [x, y] = typeof top === "number" ? view.convertToViewportPoint(typeof left === "number" ? left : 0, top) : [0, 0];
    out.push({ title: tidy(title), page, y: fraction(y! / view.height), x: fraction(x! / view.width) });
  }
  return out;
}

/** The lines of every page, in the order they are read. */
async function linesOf(doc: PDFDocumentProxy): Promise<Line[]> {
  const out: Line[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const view = page.getViewport({ scale: 1 });
    let now: Line | null = null;
    /** How many letters of the line are set in each font. */
    let fonts = new Map<string, number>();
    const end = () => {
      if (now && now.text.trim()) out.push({ ...now, font: [...fonts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "" });
      now = null;
      fonts = new Map();
    };
    for (const item of (await page.getTextContent()).items) {
      if (!("str" in item)) continue;
      const [a, b, c, d, left, base] = item.transform as [number, number, number, number, number, number];
      const size = Math.hypot(c, d);
      if (item.str.trim() && a > 0 && Math.abs(b) < 0.1 * a) {
        const [x, foot] = view.convertToViewportPoint(left, base) as [number, number];
        const y = fraction((foot - size * 0.85) / view.height);
        const line: Line | null = now;
        if (line && Math.abs(line.y - y) * view.height > size * 0.6) end();
        now ??= { page: n, y, x: fraction(x / view.width), text: "", size: 0, tall: 0, font: "" };
        (now as Line).size = Math.max((now as Line).size, size);
        (now as Line).tall = (now as Line).size / view.height;
        fonts.set(item.fontName, (fonts.get(item.fontName) ?? 0) + item.str.length);
      }
      if (now) (now as Line).text += plain(item.str);
      if (item.hasEOL) end();
    }
    end();
  }
  return out;
}

/** A document's main sections, as the file lists them or, when it lists none, as its headings show them; empty when it has neither. */
export async function sectionsOf(doc: PDFDocumentProxy): Promise<Section[]> {
  const own = await listed(doc).catch(() => []);
  return own.length >= 2 ? own : headings(await linesOf(doc));
}
