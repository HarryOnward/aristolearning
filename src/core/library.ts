import { access, copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { isCover } from "../shared/covers";
import type { DocRecord, DocSummary, Mine, Note, NoteChange, NoteInput, PointId, SearchHit } from "../shared/types";
import { formatTextFile, readPdf, readTitle } from "./pdf-text";
import { chooseTitle } from "./pdf-title";
import { exportMarkdown } from "./export";
import { addNote, editNote, loadRecord, locked, removeNote, restoreNote, reword, saveRecord } from "./record";
import { findAsked, findIn, termsOf } from "./search";
import { numbersOf } from "../shared/map";
import { isTerm } from "../shared/notes";
import { sentenceAround } from "../shared/rests";
import type { Section } from "../shared/sections";

/** A file's base name made safe as a folder name on any common file system. */
export function folderName(base: string): string {
  const cleaned = [...base.replace(/[/\\:*?"<>|\p{Cc}]/gu, "-")].slice(0, 60).join("").replace(/[. ]+$/u, "").trim();
  return cleaned || "document";
}

export function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Where a document came from, when it was not simply a PDF the reader had. */
export interface Origin {
  /** What to call the document; without it, the PDF is looked at for a name. `titled` is false when that is only its file's name. */
  title?: string;
  titled?: boolean;
  /** The name of the file it was made from, and the address it was found at. */
  file?: string;
  url?: string;
  /** What the PDF was made from, kept beside it. */
  original?: { ext: string; bytes: Uint8Array };
}

const exists = (path: string) => access(path).then(() => true, () => false);

/** The folder the reader chose. Each document is one sub-folder holding its PDF, its text and its record. */
/** What is the matter with a file that PDF.js will not open. */
function unreadable(cause: unknown): string {
  const { name, message } = cause as Error;
  if (name === "PasswordException") return "is protected by a password. Save a copy without one, and add that.";
  if (/zero bytes/i.test(message)) return "is empty.";
  return "could not be read as a PDF.";
}

export class Library {
  constructor(readonly root: string) {}

  /** The notes removed since the app was started, by document and number, so that a removal can be taken back. */
  private readonly removed = new Map<string, Note>();
  /** The text of documents already searched, by id. A document's text never changes once it is added. */
  private readonly texts = new Map<string, string[]>();

  /** The folder of a document. Ids come from the interface, so anything that could leave the library is refused. */
  dir(id: string): string {
    if (!id || id === "." || id === ".." || /[/\\\0]/.test(id)) throw new Error(`${JSON.stringify(id)} is not a document id.`);
    return join(this.root, id);
  }

  /** The folder of a document that is there, whether or not its record can be read. No other folder is ever given: the reader may keep things of their own here. */
  async existing(id: string): Promise<string> {
    const dir = this.dir(id);
    if (!(await exists(join(dir, "record.json"))) && !(await exists(join(dir, "source.pdf")))) throw new Error("There is no such document.");
    return dir;
  }

  /** A folder that has gone is a problem to report. It is never recreated: the reader's documents are wherever it went. */
  private missing(): Error {
    return new Error(`The library folder ${this.root} cannot be found. It may have been moved or renamed, or be on a drive that is not connected.`);
  }

  async add(pdfPath: string, now: Date, origin: Origin = {}): Promise<DocSummary> {
    if (!(await exists(this.root))) throw this.missing();
    let pages: string[];
    let title: string;
    // A web page has no file.
    const file = origin.file ?? (origin.url && origin.title ? null : basename(pdfPath));
    const fileName = basename(file ?? "", extname(file ?? ""));
    try {
      const pdf = await readPdf(pdfPath);
      pages = pdf.pages;
      // Named by what the document calls itself; the file's name is the last resort.
      title = origin.title ?? chooseTitle({ meta: pdf.storedTitle, page: pdf.printedTitle, pageText: pages[0] ?? "", fileName });
    } catch (cause) {
      throw new Error(`"${file ?? origin.url}" ${unreadable(cause)}`, { cause });
    }

    const base = `${stamp(now)}-${folderName(title)}`;
    let id = base;
    for (let i = 2; ; i++) {
      try {
        await mkdir(join(this.root, id));
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        id = `${base}-${i}`;
      }
    }

    const dir = join(this.root, id);
    const rec: DocRecord = { version: 1, id, title, titleSource: (origin.titled ?? title !== fileName) ? "pdf" : "file", ...(file ? { file } : {}), ...(origin.url ? { url: origin.url } : {}), added: now.toISOString(), pages: pages.length, hasText: pages.some((p) => p.trim() !== ""), questions: [] };
    try {
      await copyFile(pdfPath, join(dir, "source.pdf"));
      if (origin.original) await writeFile(join(dir, `original.${origin.original.ext}`), origin.original.bytes);
      await writeFile(join(dir, "text.txt"), formatTextFile(pages), "utf8");
      await writeFile(join(dir, "pages.json"), JSON.stringify(pages), "utf8");
      await saveRecord(dir, rec);
    } catch (e) {
      await rm(dir, { recursive: true, force: true });
      throw e;
    }
    return { id, title, added: rec.added, questions: 0, pages: rec.pages, ...(file ? { file } : {}), ...(origin.url ? { url: origin.url } : {}) };
  }

  /** Gives a document the name the reader chose, and returns it as kept. Its folder keeps its name: that is the document's id. */
  async rename(id: string, title: string): Promise<string> {
    const kept = [...title.replace(/\s+/g, " ").trim()].slice(0, 300).join("");
    if (!kept) throw new Error("A document needs a name.");
    const dir = this.dir(id);
    await locked(dir, async () => saveRecord(dir, { ...(await loadRecord(dir)), title: kept, titleSource: "reader" }));
    return kept;
  }

  /** Keeps the colour the reader chose for the document's book; null leaves it to the app again. */
  async setCover(id: string, cover: number | null): Promise<void> {
    const dir = this.dir(id);
    await locked(dir, async () => {
      const { cover: _, ...rec } = await loadRecord(dir);
      await saveRecord(dir, cover === null ? rec : { ...rec, cover });
    });
  }

  /** Keeps a note of the reader's own with the document. */
  async addNote(id: string, input: NoteInput, now: Date): Promise<Note> {
    const dir = this.dir(id);
    const { anchor, nth = 0 } = input;
    const page = anchor && isTerm(anchor.quote) ? await this.pageText(id, anchor.page).catch(() => null) : null;
    return locked(dir, async () => {
      const { rec, note } = addNote(await loadRecord(dir), input, now, page && sentenceAround(page, anchor!.quote, nth));
      await saveRecord(dir, rec);
      return note;
    });
  }

  async editNote(id: string, noteId: number, change: NoteChange): Promise<Note> {
    const dir = this.dir(id);
    return locked(dir, async () => {
      const { rec, note } = editNote(await loadRecord(dir), noteId, change);
      await saveRecord(dir, rec);
      return note;
    });
  }

  /** Keeps the reader's own wording of a question or of its answer in short, or a note on it. */
  async reword(id: string, point: PointId, change: Mine): Promise<void> {
    const dir = this.dir(id);
    await locked(dir, async () => saveRecord(dir, reword(await loadRecord(dir), point, change)));
  }

  /** The document's notebook as Markdown, for taking elsewhere; under its `sections` where the page has found them. */
  async notebook(id: string, sections: readonly Section[] = []): Promise<string> {
    return exportMarkdown(await loadRecord(this.dir(id)), "notebook", sections);
  }

  async removeNote(id: string, noteId: number): Promise<void> {
    const dir = this.dir(id);
    await locked(dir, async () => {
      const rec = await loadRecord(dir);
      const next = removeNote(rec, noteId);
      await saveRecord(dir, next);
      this.removed.set(`${id}/${noteId}`, rec.notes!.find((n) => n.id === noteId)!);
    });
  }

  /** Takes back the removal of a note, and returns the note as it is then kept. */
  async restoreNote(id: string, noteId: number): Promise<Note> {
    const dir = this.dir(id);
    return locked(dir, async () => {
      const removed = this.removed.get(`${id}/${noteId}`);
      if (!removed) throw new Error(`There is no removed note ${noteId} to put back.`);
      const { rec, note } = restoreNote(await loadRecord(dir), removed);
      await saveRecord(dir, rec);
      this.removed.delete(`${id}/${noteId}`);
      return note;
    });
  }

  /**
   * Names a document kept from before the app named documents (its record does not say where its title came
   * from, and the title is its file's name) by what its PDF calls itself. Done once: the record then says where
   * the title came from. A document whose PDF cannot be read is left as it is, to be tried again.
   */
  private async nameFromPdf(dir: string, rec: DocRecord): Promise<DocRecord> {
    let found;
    try {
      found = await readTitle(join(dir, "source.pdf"));
    } catch {
      return rec;
    }
    return locked(dir, async () => {
      // Read again: reading the PDF takes a moment, in which an answer may have been saved or the reader may have named it.
      const now = await loadRecord(dir);
      if (now.titleSource !== undefined) return now;
      const title = chooseTitle({ meta: found.storedTitle, page: found.printedTitle, pageText: found.firstPage, fileName: now.title });
      // Only a title that the PDF did not bear out is known to have been the file's name.
      const next: DocRecord = title === now.title ? { ...now, titleSource: "file" } : { ...now, title, titleSource: "pdf", file: now.file ?? `${now.title}.pdf` };
      await saveRecord(dir, next);
      return next;
    });
  }

  /** Every document, newest first. A folder whose record does not load is listed as broken, never skipped. Rejects when the library folder itself is gone. */
  async list(): Promise<DocSummary[]> {
    let entries;
    try {
      entries = await readdir(this.root, { withFileTypes: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw this.missing();
      throw e;
    }
    const out: DocSummary[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const dir = join(this.root, entry.name);
      if (!(await exists(join(dir, "record.json"))) && !(await exists(join(dir, "source.pdf")))) continue;
      try {
        let rec = await loadRecord(dir);
        if (rec.titleSource === undefined) rec = await this.nameFromPdf(dir, rec);
        out.push({ id: entry.name, title: rec.title, added: rec.added, questions: numbersOf(rec.questions).size, pages: rec.pages, ...(rec.file ? { file: rec.file } : {}), ...(rec.url ? { url: rec.url } : {}), ...(isCover(rec.cover) ? { cover: rec.cover } : {}) });
      } catch (e) {
        out.push({ id: entry.name, title: entry.name, added: "", questions: 0, pages: 0, broken: e instanceof Error ? e.message : String(e) });
      }
    }
    // Folder names start with the time the document was added.
    return out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  }

  /** The documents in which every word of `query` is found, or else in what the reader asked, was answered and noted there: those found by title first, each group newest first. */
  async search(query: string): Promise<SearchHit[]> {
    const terms = termsOf(query);
    if (terms.length === 0) return [];
    const hits: SearchHit[] = [];
    for (const doc of await this.list()) {
      if (doc.broken) continue;
      let pages = this.texts.get(doc.id);
      if (!pages) {
        // A document whose text cannot be read can still be found by its title.
        const read: unknown = await readFile(join(this.dir(doc.id), "pages.json"), "utf8").then(JSON.parse, () => []);
        pages = Array.isArray(read) ? read.filter((p): p is string => typeof p === "string") : [];
        this.texts.set(doc.id, pages);
      }
      const found = findIn(terms, doc.title, pages) ?? (await loadRecord(this.dir(doc.id)).then((rec) => findAsked(terms, rec), () => null));
      if (found) hits.push({ id: doc.id, ...found });
    }
    return [...hits.filter((h) => h.inTitle), ...hits.filter((h) => !h.inTitle && !h.in), ...hits.filter((h) => h.in)];
  }

  /** A document's name and the text of its pages; no pages when they cannot be read. */
  async text(id: string): Promise<{ title: string; pages: string[] }> {
    const dir = this.dir(id);
    const [{ title }, read] = await Promise.all([loadRecord(dir), readFile(join(dir, "pages.json"), "utf8").then((t): unknown => JSON.parse(t)).catch(() => [])]);
    return { title, pages: Array.isArray(read) ? read.filter((p): p is string => typeof p === "string") : [] };
  }

  /** The text of one page, counted from 1, or null when there is no such page. */
  async pageText(id: string, page: number): Promise<string | null> {
    if (!Number.isInteger(page) || page < 1) return null;
    return (await this.pages(id))?.[page - 1] ?? null;
  }

  /** The text of every page of a document, or null when there is none to be read in what was kept. */
  async pages(id: string): Promise<string[] | null> {
    const pages: unknown = JSON.parse(await readFile(join(this.dir(id), "pages.json"), "utf8"));
    return Array.isArray(pages) ? pages.map((p) => (typeof p === "string" ? p : "")) : null;
  }
}
