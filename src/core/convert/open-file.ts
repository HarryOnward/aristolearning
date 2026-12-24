import { readFile, realpath } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, posix, resolve, sep } from "node:path";
import { unzipSync } from "fflate";
import mammoth from "mammoth";
import { marked } from "marked";
import { usableMetaTitle } from "../pdf-title";
import type { FindPicture, Picture } from "./press";

export type FileKind = "pdf" | "epub" | "docx" | "markdown" | "text" | "html";

const EXTENSIONS: Record<FileKind, string[]> = {
  pdf: ["pdf"],
  epub: ["epub"],
  docx: ["docx"],
  markdown: ["md", "markdown"],
  text: ["txt"],
  html: ["html", "htm", "xhtml"],
};
const TYPES: Record<string, FileKind> = {
  "application/pdf": "pdf",
  "application/epub+zip": "epub",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/markdown": "markdown",
  "text/x-markdown": "markdown",
  "text/plain": "text",
  "text/html": "html",
  "application/xhtml+xml": "html",
};

/** The extensions of the files that can be read, the one a file is kept under first. */
export const READABLE = Object.values(EXTENSIONS).flat();
export const extensionOf = (kind: FileKind): string => EXTENSIONS[kind][0]!;

export function kindOf(name: string): FileKind | null {
  const ext = extname(name).slice(1).toLowerCase();
  return (Object.keys(EXTENSIONS) as FileKind[]).find((k) => EXTENSIONS[k].includes(ext)) ?? null;
}
/** The kind a site says a file is. */
export const kindOfType = (type: string): FileKind | null => TYPES[type.split(";")[0]!.trim().toLowerCase()] ?? null;

/** One piece of a document (a book has one for each chapter), and the way to find the pictures it names. */
export interface Part {
  html: string;
  picture: FindPicture;
}
export interface Opened {
  title: string | null;
  /** The title may be a leftover (Word keeps the one of whatever the file was made from), and has to be borne out by the text. */
  doubtful?: true;
  lang?: string;
  /** What is to be read has to be found among menus and the like. */
  article?: true;
  parts: Part[];
}

const PICTURES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", bmp: "image/bmp" };
const pictureType = (path: string): string | null => PICTURES[extname(path).slice(1).toLowerCase()] ?? null;

const nothing: FindPicture = async () => null;

export const escapeHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The path an address in a document names, or null when it is not one (it is on the web, say). */
function pathIn(src: string): string | null {
  if (!src || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("/") || src.startsWith("\\")) return null;
  try {
    return decodeURIComponent(src.replace(/[?#].*$/s, ""));
  } catch {
    return null;
  }
}

/** Finds pictures in a file's own folder. A document cannot name anything outside it. */
function beside(path: string): FindPicture {
  return async (src): Promise<Picture | null> => {
    const rel = pathIn(src);
    const type = rel && pictureType(rel);
    if (!rel || !type || isAbsolute(rel)) return null;
    try {
      const folder = await realpath(dirname(path));
      const file = await realpath(resolve(folder, rel));
      return file.startsWith(folder + sep) ? { type, bytes: new Uint8Array(await readFile(file)) } : null;
    } catch {
      return null;
    }
  };
}

/** Text whose encoding is not stated: Unicode if it can be, then the Chinese encoding, then the Western one, which reads anything. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  for (const encoding of ["utf-8", "gb18030"]) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      // Not in this one.
    }
  }
  return new TextDecoder("windows-1252").decode(bytes);
}

/** A saved page says what encoding it is in near its start. */
function decodeHtml(bytes: Uint8Array): string {
  const stated = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder("windows-1252").decode(bytes.subarray(0, 4096)))?.[1];
  if (stated && !/^utf-?16/i.test(stated)) {
    try {
      return new TextDecoder(stated, { fatal: true }).decode(bytes);
    } catch {
      // It says so wrongly, or names one that is not known.
    }
  }
  return decodeText(bytes);
}

/** A paragraph of plain text. Lines of a full width were broken to fit and run on; shorter ones (a verse, a list) are kept. */
function paragraph(block: string): string {
  const lines = block.split("\n").map((l) => l.trim());
  const filled = lines.length > 1 && lines.slice(0, -1).every((l) => l.length >= 55) && lines.every((l) => l.length <= 100);
  return `<p>${lines.map(escapeHtml).join(filled ? " " : "<br>")}</p>`;
}

function openText(text: string): Opened {
  const blocks = text.replace(/\r\n?|\f/g, "\n").split(/\n[ \t]*\n\s*/).map((b) => b.trim()).filter(Boolean);
  return { title: null, parts: [{ html: blocks.map(paragraph).join(""), picture: nothing }] };
}

function openMarkdown(text: string, path: string): Opened {
  const front = /^---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)/s.exec(text);
  const title = front && /^title:[ \t]*(.+)$/m.exec(front[1]!)?.[1]?.trim().replace(/^(["'])(.*)\1$/, "$2");
  return { title: title || null, parts: [{ html: marked.parse(front ? text.slice(front[0].length) : text, { async: false, gfm: true }), picture: beside(path) }] };
}

/** Characters written by number or by name, in the few places where XML is read here. */
const unescapeXml = (s: string): string =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_all, hex?: string, dec?: string, name?: string) =>
    name ? { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name.toLowerCase()]! : String.fromCodePoint(Math.min(hex ? parseInt(hex, 16) : Number(dec), 0x10ffff)),
  );

const titleIn = (xml: string): string | null => {
  const text = /<dc:title\b[^>]*>(.*?)<\/dc:title>/s.exec(xml)?.[1];
  return text ? unescapeXml(text).replace(/\s+/g, " ").trim() || null : null;
};

async function openDocx(bytes: Uint8Array): Promise<Opened> {
  const core = unzipSync(bytes, { filter: (f) => f.name === "docProps/core.xml" })["docProps/core.xml"];
  const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
  return { title: core ? usableMetaTitle(titleIn(new TextDecoder().decode(core))) : null, doubtful: true, parts: [{ html: value, picture: nothing }] };
}

/** More than this, unpacked, is no book. */
const MOST_UNPACKED = 600_000_000;

class Protected extends Error {}

/** The attributes of each tag of one name, whatever its prefix. Enough for a book's table of parts, which holds nothing else. */
function tags(xml: string, name: string): Record<string, string>[] {
  return [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\s((?:[^>"']|"[^"]*"|'[^']*')*)>`, "g"))].map((m) =>
    Object.fromEntries([...m[1]!.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [a[1]!, unescapeXml(a[2] ?? a[3] ?? "")])),
  );
}

function openEpub(bytes: Uint8Array): Opened {
  let unpacked = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (/\.(mp3|mp4|m4a|m4v|ogg|webm|ttf|otf|woff2?)$/i.test(f.name)) return false;
      if ((unpacked += f.originalSize) > MOST_UNPACKED) throw new Error("It is too large.");
      return true;
    },
  });
  const text = (name: string) => (files[name] ? decodeText(files[name]).replace(/<!--.*?-->/gs, "") : "");
  const opf = tags(text("META-INF/container.xml"), "rootfile")[0]?.["full-path"];
  if (!opf || !files[opf]) throw new Error("It has no table of its parts.");
  const book = text(opf);
  const at = (from: string, href: string) => {
    const rel = pathIn(href);
    return rel === null ? null : posix.join(posix.dirname(from), rel);
  };
  const items = new Map(tags(book, "item").map((i) => [i["id"], i]));
  const chapters = tags(book, "itemref").flatMap(({ idref }) => {
    const item = items.get(idref);
    const name = item?.["href"] ? at(opf, item["href"]) : null;
    // The table of contents is a list of links, which lead nowhere on paper.
    return name && files[name] && !item!["properties"]?.split(/\s+/).includes("nav") ? [name] : [];
  });
  if (chapters.length === 0) throw new Error("It has no chapters.");
  // Fonts are often scrambled, and are not used. A scrambled chapter means that the book opens only in its seller's own app.
  const scrambled = new Set(tags(text("META-INF/encryption.xml"), "CipherReference").map((c) => pathIn(c["URI"] ?? "")));
  if (chapters.some((c) => scrambled.has(c))) throw new Protected();
  const lang = /<dc:language\b[^>]*>\s*([\w-]+)/.exec(book)?.[1];
  return {
    title: titleIn(book),
    ...(lang ? { lang } : {}),
    parts: chapters.map((name) => ({
      html: text(name),
      picture: async (src) => {
        const path = at(name, src);
        const type = path && pictureType(path);
        return path && type && files[path] ? { type, bytes: files[path] } : null;
      },
    })),
  };
}

/** Opens a file that is not a PDF, as pieces of HTML still to be cleaned. */
export async function openFile(path: string, kind: Exclude<FileKind, "pdf">): Promise<Opened> {
  const name = basename(path);
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(path));
  } catch (cause) {
    throw new Error(`"${name}" could not be read.`, { cause });
  }
  if (kind === "text") return openText(decodeText(bytes));
  if (kind === "markdown") return openMarkdown(decodeText(bytes), path);
  if (kind === "html") return { title: null, article: true, parts: [{ html: decodeHtml(bytes), picture: beside(path) }] };
  try {
    return kind === "docx" ? await openDocx(bytes) : openEpub(bytes);
  } catch (cause) {
    if (cause instanceof Protected) throw new Error(`"${name}" is protected: it can only be opened in the app of the shop it came from.`, { cause });
    throw new Error(`"${name}" could not be read as ${kind === "docx" ? "a Word document" : "an EPUB book"}.`, { cause });
  }
}
