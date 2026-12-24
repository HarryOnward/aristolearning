import { numbersOf } from "../shared/map";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { isCover } from "../shared/covers";
import type { CollectionRecord, CollectionSummary, CollectionView, DocRecord, SearchHit, Source, SourceView } from "../shared/types";
import { folderName, stamp, type Library } from "./library";
import type { AskSource } from "./providers/types";
import { loadCollection, loadRecord, locked, saveRecord } from "./record";
import { findAsked, findIn, termsOf } from "./search";

const FOLDER = "collections";
export const UNREADABLE = "None of this collection's documents has text that can be read.";

/** Which documents are in a collection now. Two records with the same documents in them give the same. */
export const membersOf = (rec: CollectionRecord): string => rec.sources.filter((s) => !s.removed).map((s) => s.n).join(",");

/** The record with other documents in it. Questions suggested about the ones it had go with them. */
function withSources(rec: CollectionRecord, sources: Source[]): CollectionRecord {
  const next = { ...rec, sources };
  if (membersOf(next) !== membersOf(rec)) delete next.starters;
  return next;
}
const oneLine = (s: string) => [...s.replace(/\s+/g, " ").trim()].slice(0, 300).join("");

/**
 * The collections of a library: documents asked about together. Each is one sub-folder of the library's
 * "collections" folder, holding its record. A collection names its documents; it holds no copy of them.
 */
export class Collections {
  constructor(private readonly lib: Library) {}

  /** The folder of a collection. Ids come from the interface, so anything that could leave the library is refused. */
  dir(id: string): string {
    if (!id || id === "." || id === ".." || /[/\\\0]/.test(id)) throw new Error(`${JSON.stringify(id)} is not a collection id.`);
    return join(this.lib.root, FOLDER, id);
  }

  /** The folder of a collection that is there, whether or not its record can be read. */
  async existing(id: string): Promise<string> {
    const dir = this.dir(id);
    if (!(await stat(dir).then((s) => s.isDirectory(), () => false))) throw new Error("There is no such collection.");
    return dir;
  }

  /** A document's record, or null when the document is not in the library (any more). */
  private async doc(id: string): Promise<DocRecord | null> {
    return loadRecord(this.lib.dir(id)).catch(() => null);
  }

  /** The documents named, each checked to be in the library, none twice. */
  private async docs(ids: string[]): Promise<{ id: string; rec: DocRecord }[]> {
    const out: { id: string; rec: DocRecord }[] = [];
    for (const id of new Set(ids)) {
      const dir = this.lib.dir(id);
      const rec = await loadRecord(dir).catch(() => null);
      if (!rec) throw new Error(`There is no document ${JSON.stringify(id)} in the library.`);
      out.push({ id, rec });
    }
    return out;
  }

  /** Makes a collection of the documents named. With no name given, it is named after the first of them. */
  async create(title: string, docIds: string[], now: Date): Promise<CollectionSummary> {
    const docs = await this.docs(docIds);
    if (docs.length < 2) throw new Error("A collection needs at least two documents.");
    const name = oneLine(title) || oneLine(`${docs[0]!.rec.title} and ${docs.length - 1} more`);
    await mkdir(join(this.lib.root, FOLDER), { recursive: true });
    const base = `${stamp(now)}-${folderName(name)}`;
    let id = base;
    for (let i = 2; ; i++) {
      try {
        await mkdir(this.dir(id));
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        id = `${base}-${i}`;
      }
    }
    const rec: CollectionRecord = { version: 1, id, title: name, added: now.toISOString(), sources: docs.map((d, i) => ({ n: i + 1, id: d.id, title: d.rec.title })), questions: [] };
    try {
      await saveRecord(this.dir(id), rec);
    } catch (e) {
      await rm(this.dir(id), { recursive: true, force: true });
      throw e;
    }
    return { id, title: name, added: rec.added, docs: docs.length, books: docs.map((d) => d.id), questions: 0 };
  }

  /** Every collection, newest first. One whose record does not load is listed as broken, never skipped. */
  async list(): Promise<CollectionSummary[]> {
    let entries;
    try {
      entries = await readdir(join(this.lib.root, FOLDER), { withFileTypes: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
    const out: CollectionSummary[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      try {
        const rec = await loadCollection(this.dir(entry.name));
        const books = rec.sources.filter((s) => !s.removed).map((s) => s.id);
        out.push({ id: entry.name, title: rec.title, added: rec.added, docs: books.length, books, questions: numbersOf(rec.questions).size });
      } catch (e) {
        out.push({ id: entry.name, title: entry.name, added: "", docs: 0, books: [], questions: 0, broken: e instanceof Error ? e.message : String(e) });
      }
    }
    // Folder names start with the time the collection was made.
    return out.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  }

  /** The collections in whose name, or in one question or answer of which, every word of `query` is found. */
  async search(query: string): Promise<SearchHit[]> {
    const terms = termsOf(query);
    if (terms.length === 0) return [];
    const hits: SearchHit[] = [];
    for (const { id, title, broken } of await this.list()) {
      if (broken) continue;
      const found = findIn(terms, title, []) ?? (await loadCollection(this.dir(id)).then((rec) => findAsked(terms, rec), () => null));
      if (found) hits.push({ id, collection: true, ...found });
    }
    return [...hits.filter((h) => h.inTitle), ...hits.filter((h) => !h.inTitle)];
  }

  private async look(source: Source): Promise<SourceView> {
    const doc = await this.doc(source.id);
    return doc ? { ...source, title: doc.title, pages: doc.pages, hasText: doc.hasText, ...(isCover(doc.cover) ? { cover: doc.cover } : {}) } : { ...source, pages: 0, hasText: false, missing: true };
  }

  private async shown(rec: CollectionRecord): Promise<CollectionView> {
    return { id: rec.id, title: rec.title, added: rec.added, sources: await Promise.all(rec.sources.map((s) => this.look(s))), questions: rec.questions, ...(rec.starters ? { starters: rec.starters } : {}) };
  }

  /** A collection with each of its documents as it is now. Reads only. */
  async view(id: string): Promise<CollectionView> {
    return this.shown(await loadCollection(this.dir(id)));
  }

  /** Gives a collection the name the reader chose, and returns it as kept. Its folder keeps its name: that is its id. */
  async rename(id: string, title: string): Promise<string> {
    const kept = oneLine(title);
    if (!kept) throw new Error("A collection needs a name.");
    const dir = this.dir(id);
    await locked(dir, async () => saveRecord(dir, { ...(await loadCollection(dir)), title: kept }));
    return kept;
  }

  /** Puts documents in a collection. One already in it is left as it is; one that was taken out comes back under its old number. */
  async addDocs(id: string, docIds: string[]): Promise<CollectionView> {
    const docs = await this.docs(docIds);
    const dir = this.dir(id);
    return locked(dir, async () => {
      const rec = await loadCollection(dir);
      let sources = rec.sources;
      for (const d of docs) {
        const had = sources.find((s) => s.id === d.id);
        if (had) sources = sources.map((s) => (s === had ? { n: s.n, id: s.id, title: d.rec.title } : s));
        else sources = [...sources, { n: sources.reduce((max, s) => Math.max(max, s.n), 0) + 1, id: d.id, title: d.rec.title }];
      }
      const next = withSources(rec, sources);
      await saveRecord(dir, next);
      return this.shown(next);
    });
  }

  /** Takes a document out of a collection. The document itself, and what was asked of it alone, are untouched. */
  async removeSource(id: string, n: number): Promise<CollectionView> {
    const dir = this.dir(id);
    return locked(dir, async () => {
      const rec = await loadCollection(dir);
      if (!rec.sources.some((s) => s.n === n && !s.removed)) throw new Error(`This collection has no document ${n}.`);
      const next = withSources(rec, rec.sources.map((s) => (s.n === n ? { ...s, removed: true as const } : s)));
      await saveRecord(dir, next);
      return this.shown(next);
    });
  }

  /**
   * What asking a collection needs: its record, with its documents' names brought up to date, and the documents
   * that are in it and in the library now, with where each one's text is. Reads only; the caller saves the record.
   */
  async forAsking(id: string): Promise<{ rec: CollectionRecord; sources: AskSource[] }> {
    const rec = await loadCollection(this.dir(id));
    const views = await Promise.all(rec.sources.map((s) => this.look(s)));
    const sources = views.filter((v) => !v.removed && !v.missing).map((v) => ({ n: v.n, title: v.title, pages: v.pages, textFile: v.hasText ? join(this.lib.dir(v.id), "text.txt") : null, dir: this.lib.dir(v.id) }));
    return { rec: { ...rec, sources: rec.sources.map((s, i) => ({ ...s, title: views[i]!.title })) }, sources };
  }
}
