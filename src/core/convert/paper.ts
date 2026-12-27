import { INK, PRINT, SHEET } from "../../shared/sheet";
import { escapeHtml } from "./open-file";

/**
 * How a text that has no pages of its own is set. The page is the size of a book's, and its print is large for it:
 * how wide such a page is shown follows from the two (see sheet.ts), so that the print is of a size to read in
 * beside the questions. Ligatures are off because they are read back from the PDF as one character.
 * Chinese is set in a sans serif: the system's Songti has one shape for 口 and a radical that stands for 又, so
 * what is read back is the wrong character.
 *
 * A link is printed as the words around it are. It is the page that shows it which gives its words their colour
 * (see LINK_INK): a text set long ago then has its links to be seen as much as one set today. The only links left
 * in what is printed are those that lead out to the web (see the cleaner), which are the ones the reader can
 * follow from the page.
 */
const STYLE = `
@page { size: ${SHEET.width}mm ${SHEET.height}mm; margin: 16mm 15mm 18mm; }
body { margin: 0; color: ${INK}; font: ${PRINT.usual}pt/1.6 "New York", "Iowan Old Style", Charter, Georgia, "PingFang SC", "PingFang TC", "Microsoft YaHei", "Noto Sans CJK SC", serif; font-variant-ligatures: none; overflow-wrap: anywhere; }
body.han { font-family: "PingFang SC", "PingFang TC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif; font-size: ${PRINT.han}pt; line-height: 1.8; }
h1, h2, h3, h4, h5, h6 { margin: 18pt 0 6pt; font: 600 12pt/1.35 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif; break-after: avoid; }
h1 { margin: 0 0 12pt; font-family: "New York", "Iowan Old Style", Charter, Georgia, "PingFang SC", "PingFang TC", "Microsoft YaHei", "Noto Sans CJK SC", serif; font-size: 22pt; font-weight: 600; line-height: 1.22; text-wrap: balance; }
h2 { font-size: 15pt; } h3 { font-size: 13pt; }
.from { margin: 0 0 18pt; color: #5d616b; font: 10pt/1.4 system-ui, "PingFang SC", sans-serif; }
.part + .part { break-before: page; }
p { margin: 0 0 8pt; orphans: 2; widows: 2; }
ul, ol, dl { margin: 0 0 8pt; padding-left: 18pt; } li { margin: 0 0 3pt; } dd { margin-left: 14pt; }
img { max-width: 100%; max-height: 130mm; height: auto; object-fit: contain; }
figure { margin: 12pt 0; break-inside: avoid; } figcaption, caption { margin: 4pt 0 0; color: #44474f; font-size: 9.5pt; line-height: 1.45; text-align: left; }
.missing { color: #5d616b; }
pre { margin: 0 0 8pt; padding: 8pt; border-radius: 4pt; background: #f1f2f4; font: 9pt/1.5 ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; }
code, kbd, samp { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; } pre code { font-size: 1em; }
table { width: 100%; margin: 0 0 10pt; border-collapse: collapse; font-size: 9.5pt; line-height: 1.4; } td, th { padding: 3pt 6pt; border-bottom: 0.5pt solid #d5d8dd; text-align: left; vertical-align: top; } tr { break-inside: avoid; }
blockquote { margin: 0 0 8pt; padding-left: 14pt; color: #44474f; }
a { color: inherit; text-decoration: none; } hr { margin: 14pt 25%; border: 0; border-top: 0.5pt solid #b9bdc6; }
sub, sup { font-size: 0.75em; line-height: 0; }
`;

/** More Chinese characters than Latin words: the page is set for Chinese. */
export const isHan = (text: string): boolean => (text.match(/\p{Script=Han}/gu)?.length ?? 0) > (text.match(/[a-z]+/gi)?.length ?? 0);

export interface Paper {
  /** For the document's properties, and printed at its head with `from` when `headed`. */
  title: string;
  headed: boolean;
  from: string;
  lang: string | null;
  opening: string;
  /** Cleaned HTML, its pictures in place. */
  parts: string[];
}

/** The whole document that is printed. Nothing in it can run, and nothing is loaded from outside it. */
export function paper({ title, headed, from, lang, opening, parts }: Paper): string {
  const head = headed ? `<h1>${escapeHtml(title)}</h1>${from ? `<p class="from">${escapeHtml(from)}</p>` : ""}` : "";
  const tongue = lang && /^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(lang) ? ` lang="${lang}"` : "";
  return `<!doctype html><html${tongue}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body${isHan(opening) ? ' class="han"' : ""}>${head}${parts.map((p) => `<div class="part">${p}</div>`).join("")}</body></html>`;
}
