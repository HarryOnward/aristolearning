import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { throwAway } from "../files";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import type { DocSummary, PaintingCard } from "../../shared/types";
import { curly } from "../../shared/answer";
import type { Library, Origin } from "../library";
import { chooseTitle } from "../pdf-title";
import { extensionOf, kindOf, openFile, type Opened } from "./open-file";
import { sheetName, sheetOf } from "./painting";
import { paper } from "./paper";
import type { Cleaned, FindPicture, Press } from "./press";

/** A page with less text than this had nothing to read on it: a form to sign in with, or a notice. */
const LEAST = 100;
/** The most that one picture, and all of a document's together, may come to. */
const MOST_PICTURE = 25_000_000;
const MOST_PICTURES = 200_000_000;

/** An address as typed or pasted, made whole. Only the web's own are taken. */
export function webAddress(typed: string): URL {
  const text = typed.trim();
  const whole = /^https?:\/\//i.test(text) ? text : /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#]|$)/.test(text) ? `https://${text}` : "";
  if (whole && !/\s/.test(whole) && whole.length <= 8000 && URL.canParse(whole)) return new URL(whole);
  throw new Error(`"${[...text].slice(0, 80).join("")}" is not a web address.`);
}

/** Quotation marks and apostrophes in a piece's text, as a printer sets them. What is code stays as it is typed. A sentence is read whole, whatever tags stand in it. */
function printersMarks(html: string): string {
  const bits = html.split(/(<(?:"[^"]*"|'[^']*'|[^>"'])*>)/);
  let code = 0;
  let run: number[] = [];
  const set = () => {
    const whole = curly(run.map((i) => bits[i]).join(""));
    let from = 0;
    for (const i of run) bits[i] = whole.slice(from, (from += bits[i]!.length));
    run = [];
  };
  bits.forEach((bit, i) => {
    if (i % 2 === 0) {
      if (code > 0) return;
      bits[i] = bit.replace(/&quot;|&#0*34;|&#x0*22;/gi, '"').replace(/&apos;|&#0*39;|&#x0*27;/gi, "'");
      run.push(i);
      return;
    }
    const [, end, name = ""] = /^<(\/?)([a-z][a-z0-9]*)/i.exec(bit) ?? [];
    if (/^(pre|code|kbd|samp|svg|math)$/i.test(name) && !bit.endsWith("/>")) code = Math.max(0, code + (end ? -1 : 1));
    if (!/^(a|abbr|b|bdi|bdo|cite|code|em|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr)$/i.test(name)) set();
  });
  set();
  return bits.join("");
}

/** Puts a piece's pictures in it, so that it needs nothing from anywhere else. One that is not to be had leaves its description. */
async function withPictures({ html, pictures }: Cleaned, find: FindPicture, spent: { bytes: number }): Promise<string> {
  const found: (string | null)[] = pictures.map(() => null);
  let next = 0;
  const work = async () => {
    while (next < pictures.length) {
      const i = next++;
      const src = pictures[i]!;
      if (/^data:image\//i.test(src)) {
        if (src.length <= MOST_PICTURE && (spent.bytes += src.length) <= MOST_PICTURES) found[i] = src.replace(/"/g, "%22");
        continue;
      }
      const picture = await find(src).catch(() => null);
      if (picture && picture.bytes.length <= MOST_PICTURE && (spent.bytes += picture.bytes.length) <= MOST_PICTURES) found[i] = `data:${picture.type.replace(/[^\w/+.-]/g, "")};base64,${Buffer.from(picture.bytes).toString("base64")}`;
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  // As the cleaner writes them: in its text, and in its other attributes, "<" is always written "&lt;".
  return html.replace(/<img src="picture:(\d+)" alt="([^"]*)"/g, (all, n: string, alt: string) => {
    const src = found[Number(n)];
    return src ? `<img src="${src}" alt="${alt}"` : `<gone alt="${alt}"`;
  }).replace(/<gone alt="([^"]*)"[^>]*>/g, (_all, alt: string) => (alt ? `<span class="missing">[${alt.replace(/</g, "&lt;").replace(/>/g, "&gt;")}]</span>` : ""));
}

/** Adds files of any kind, and web pages, to a library. What has no pages of its own is set in pages first; from then on it is read, marked and asked about as any PDF. */
export class Importer {
  constructor(
    private readonly lib: Library,
    private readonly press: Press,
  ) {}

  async file(path: string, now: Date, origin: Origin = {}): Promise<DocSummary> {
    const name = basename(path);
    const kind = kindOf(name);
    if (!kind) throw new Error(/\.doc$/i.test(name) ? `"${name}" is in the old Word format. Save it as .docx first.` : `"${name}" is not a kind of file that can be read here. PDF, EPUB, Word (.docx), Markdown, text and HTML files can.`);
    if (kind === "pdf") return this.lib.add(path, now, origin);
    const opened = await openFile(path, kind);
    const cleaned = await this.press.clean(opened.parts.map((p) => p.html), opened.article === true);
    if (cleaned.every((c) => c.chars === 0 && c.pictures.length === 0)) throw new Error(`"${name}" has nothing in it to read.`);
    const original = { ext: extensionOf(kind), bytes: new Uint8Array(await readFile(path)) };
    return this.set(opened, cleaned, now, { file: name, original, ...origin });
  }

  async link(typed: string, now: Date): Promise<DocSummary> {
    const address = webAddress(typed);
    const url = address.href;
    const visited = await this.press.visit(url);
    if (visited.kind === "file") {
      return inFolder(async (dir) => {
        const path = join(dir, `file.${extensionOf(visited.type)}`);
        await writeFile(path, visited.bytes);
        return this.file(path, now, { url, file: visited.name });
      });
    }
    if (visited.article.chars < LEAST) throw new Error(`No article could be found at ${address.hostname}. The page may ask you to sign in, or may not be something to read.`);
    return this.set({ title: null, article: true, parts: [{ html: "", picture: visited.picture }] }, [visited.article], now, { url });
  }

  /** Keeps a painting to read about: the article about it when there is one to be had, and otherwise a sheet of what its museum says of it. */
  async painting(card: PaintingCard, now: Date): Promise<DocSummary> {
    if (card.read) {
      try {
        return await this.link(card.read, now);
      } catch {
        // The article is not to be had today: the sheet, then.
      }
    }
    return inFolder(async (dir) => {
      const path = join(dir, sheetName(card));
      await writeFile(path, sheetOf(card));
      return this.file(path, now, { url: card.page });
    });
  }

  private async set(opened: Opened, cleaned: Cleaned[], now: Date, origin: Origin): Promise<DocSummary> {
    const first = cleaned[0]!;
    const opening = cleaned.map((c) => c.opening).join(" ").slice(0, 2000);
    const fileName = origin.file ? basename(origin.file, extname(origin.file)) : (origin.url ? new URL(origin.url).hostname : "document");
    const heading = cleaned.find((c) => c.heading)?.heading ?? null;
    const own = opened.doubtful ? null : (opened.title ?? first.title);
    const given = own || chooseTitle({ meta: opened.title, page: heading, pageText: opening, fileName });
    // Other tongues have other marks, and a file's name stays as it is.
    const plain = /^(en|zh)\b/i.test(opened.lang ?? first.lang ?? "en");
    const title = plain && given !== fileName ? curly(given) : given;
    const spent = { bytes: 0 };
    const parts: string[] = [];
    for (const [i, c] of cleaned.entries()) parts.push(await withPictures(c, opened.parts[i]!.picture, spent));
    const site = origin.url ? new URL(origin.url).hostname.replace(/^www\./, "") : null;
    const from = [...new Set([first.byline, first.site, site].filter((s): s is string => !!s))].join(", ");
    if (plain) for (const [i, p] of parts.entries()) parts[i] = printersMarks(p);
    const html = paper({ title, headed: opened.article === true, from, lang: opened.lang ?? first.lang, opening, parts });
    const pdf = await this.press.print(html);
    return inFolder(async (dir) => {
      const path = join(dir, "printed.pdf");
      await writeFile(path, pdf);
      // Of a page on the web there is no file: what was read from it is kept in its place, since the page may change or go.
      const original = origin.original ?? { ext: "html", bytes: new TextEncoder().encode(html) };
      return this.lib.add(path, now, { ...origin, original, title, titled: title !== fileName });
    });
  }
}

async function inFolder<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "reading-app-"));
  try {
    return await work(dir);
  } finally {
    await throwAway(dir);
  }
}
