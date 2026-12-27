import { join } from "node:path";
import { isLanguage, type Language } from "../shared/i18n";
import { NAMED, bare, parseTranslation, type Translated, type TranslatedBlock, type TranslatedPage, type Translating, type TranslationProgress } from "../shared/translation";
import { readWhole, writeWhole } from "./files";
import type { Library } from "./library";
import type { AskRequest, Provider } from "./providers/types";
import { loadRecord, locked } from "./record";

/** A page with fewer letters than this has nothing on it to translate: a figure, a blank side, a page number. */
const FEWEST = 20;
/** How much of the page before and of the page after goes with a page, in characters: a sentence may run over. */
const AROUND = 600;

const KINDS: readonly string[] = ["title", "heading", "text", "caption", "note"] satisfies TranslatedBlock["kind"][];
const isBlock = (b: unknown): b is TranslatedBlock => {
  const { kind, opens, closes, text } = (b ?? {}) as Record<string, unknown>;
  return typeof kind === "string" && KINDS.includes(kind) && [opens, closes, text].every((s) => typeof s === "string");
};
const isPage = (p: unknown): p is TranslatedPage => {
  const { blocks, same, by, made } = (p ?? {}) as Record<string, unknown>;
  return Array.isArray(blocks) && blocks.every(isBlock) && (same === undefined || same === true) && typeof by === "string" && typeof made === "string";
};

/** How pages are translated before the reader comes to them. */
export interface Pace {
  /** How many pages are kept going at once, over all documents, the one the reader is at among them. */
  atOnce: number;
  /** How many pages beyond the one the reader is at are translated before they come to them. */
  ahead: number;
  /** More pages than this are never being translated, over all documents: at that many, the one begun last gives way to a page the reader comes to. */
  most: number;
}
/**
 * Four at once: asked for together, four pages each took as long as one asked for alone (measured 2026-12-27); more than
 * four were not measured, so that many are going only for as long as a reader who leaps from page to page makes it so.
 * Ten ahead: a paper is whole while its first pages are read, and of a book no more is paid for than the reader is near.
 */
export const PACE: Pace = { atOnce: 4, ahead: 10, most: 6 };

/** One translating of a page. */
interface Running {
  docId: string;
  page: number;
  language: Language;
  done: Promise<Translated>;
  /** The reader has come to it: they wait for it, and hear what goes wrong with it. */
  awaited: boolean;
  /** It was under way when another page went wrong: how it fares shows nothing of how the AI is now. */
  before: boolean;
  /** What there is of it so far. */
  blocks: TranslatedBlock[];
  /** It has been told to stop, and is not kept. */
  stopped: boolean;
  /** Stops the AI, once it has been asked. */
  halt: () => void;
}

/** What is known of a document whose pages are being translated. */
interface Doc {
  /** Where the reader is: the page they came to last, the language they read it in, and the AI that translates for them. */
  at: { page: number; language: Language; providerId: string };
  /** How many pages it has. */
  pages: number;
  /** The pages with nothing on them to translate. */
  blank: ReadonlySet<number>;
  /** The pages kept in that language: true for one that is in it already. */
  kept: Map<number, boolean>;
  /** A page went wrong: nothing more is begun ahead of the reader until one they wait for, begun since, arrives. */
  halted: boolean;
}

/**
 * Has a provider put the pages of a document into the reader's language, and keeps each beside the document once it is
 * whole: `translation.<language>.json` in its folder. A document's text never changes, so what is kept stays good.
 *
 * The page the reader comes to is begun at once. Once it has shown its first words, the pages after it are translated
 * too, a few at a time and no further than a few pages beyond the reader (see `Pace`): in the document the reader came to
 * last, and in no other. Nothing is stopped because the reader has gone elsewhere, to another view or another document:
 * what was begun is finished and kept. A document is translated into one language at a time.
 */
export class TranslateService {
  /** The pages being translated, of all documents, in the order they were begun. */
  private runs: readonly Running[] = [];
  private readonly docs = new Map<string, Doc>();
  /** The document the reader came to a page of last: pages are begun ahead of the reader there, and nowhere else. */
  private reading: string | null = null;
  /** How often translating was stopped, all of it and each document's: a page asked for before a stop is not begun after it. */
  private stops = 0;
  private readonly stopsOf = new Map<string, number>();

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
    private readonly now: () => Date,
    /** Told of the blocks of a page there are so far, while the rest of it is still arriving. */
    private readonly tell: (made: Translating) => void = () => {},
    /** Told how far a document is, whenever a page of it is begun or ends. */
    private readonly say: (far: TranslationProgress) => void = () => {},
    private readonly pace: Pace = PACE,
  ) {}

  /** The pages of a document kept in a language, by their numbers. */
  async kept(docId: string, language: Language): Promise<Record<number, TranslatedPage>> {
    return this.read(this.file(docId, language));
  }

  /**
   * The reader has come to a page: it is translated, unless it is kept, and the pages after it are from then on. `again`:
   * though it is kept, and what is kept of it stays until the new page is whole: one that goes wrong, or is stopped, leaves
   * the reader the page they had.
   */
  async page(docId: string, page: number, language: Language, providerId: string, how: { again?: boolean } = {}): Promise<Translated> {
    const file = this.file(docId, language);
    if (!Number.isInteger(page) || page < 1) throw new Error(`The document has no page ${String(page)}.`);
    const turn = this.turn(docId);
    // A file that is there and cannot be read is found out here, before a translation is paid for that could not be kept.
    const [kept, texts] = await Promise.all([this.read(file, true), this.lib.pages(docId)]);
    // Meanwhile it may have been stopped: from here to where the page stands among those being translated nothing is waited for.
    if (this.turn(docId) !== turn) throw new Error("Stopped.");
    const text = texts?.[page - 1];
    if (!texts || text === undefined) throw new Error(`The document has no page ${String(page)}.`);

    let doc = this.docs.get(docId);
    if (!doc || doc.at.language !== language) {
      doc = { at: { page, language, providerId }, pages: texts.length, blank: new Set(texts.flatMap((t, i) => (bare(t).length < FEWEST ? [i + 1] : []))), kept: new Map(), halted: false };
      this.docs.set(docId, doc);
      for (const other of this.running(docId).filter((r) => r.language !== language)) this.drop(other);
    }
    doc.at = { page, language, providerId };
    this.reading = docId;
    // What was made meanwhile is known here already; the file knows of no page that this does not.
    for (const [n, made] of Object.entries(kept)) doc.kept.set(Number(n), made.same === true);

    let out: Promise<Translated>;
    const on = this.on(docId, page);
    if (on) {
      on.awaited = true;
      // It may have been begun, and its first words told, while nobody was at it.
      if (on.blocks.length > 0) this.tell({ docId, language, page, blocks: on.blocks });
      out = on.done;
    } else if (kept[page] && !how.again) out = Promise.resolve({ state: "done", page: kept[page] });
    else if (doc.blank.has(page)) out = Promise.resolve({ state: "none" });
    else {
      // The one begun last gives way: of that one the least is lost.
      if (this.runs.length >= this.pace.most) this.drop(this.runs.at(-1)!);
      out = this.begin(docId, page, language, providerId, true).done;
    }
    this.ahead();
    this.far(docId);
    return out;
  }

  /** Begins the pages after the reader's that are not translated yet, in the document they are in, as many as may be going at once. */
  private ahead(): void {
    const docId = this.reading;
    const doc = docId === null ? undefined : this.docs.get(docId);
    if (docId === null || !doc || doc.halted) return;
    const { page, language, providerId } = doc.at;
    // Only from a page that has shown that the document can be translated: one that is kept as a translation, one whose first words have arrived, or one with nothing on it.
    const here = this.on(docId, page);
    if (!(doc.kept.get(page) === false || doc.blank.has(page) || (here !== null && here.blocks.length > 0))) return;
    const last = Math.min(page + this.pace.ahead, doc.pages);
    for (let n = page + 1; n <= last && this.runs.length < this.pace.atOnce; n++) if (!doc.kept.has(n) && !doc.blank.has(n) && !this.on(docId, n)) this.begin(docId, n, language, providerId, false);
  }

  private begin(docId: string, page: number, language: Language, providerId: string, awaited: boolean): Running {
    const run: Running = { docId, page, language, awaited, before: false, blocks: [], stopped: false, halt: () => {}, done: Promise.resolve({ state: "none" }) };
    run.done = this.translate(docId, page, language, providerId, run).then(
      (out) => (this.ended(run, out), out),
      (e: unknown) => {
        this.ended(run, null);
        throw e;
      },
    );
    // A page begun ahead of the reader has nobody waiting for it: what went wrong with it is said when they come to it.
    run.done.catch(() => {});
    this.runs = [...this.runs, run];
    this.far(docId);
    return run;
  }

  /** A page has come to its end: translated (`out`), or gone wrong. */
  private ended(run: Running, out: Translated | null): void {
    const { docId } = run;
    // One that was stopped is no longer among them, and nothing follows from how it ended.
    if (!this.runs.includes(run)) return;
    this.leave(run);
    const doc = this.docs.get(docId);
    if (doc && doc.at.language === run.language) {
      if (out === null) {
        doc.halted = true;
        for (const other of this.running(docId)) other.before = true;
      } else if (out.state === "done") {
        doc.kept.set(run.page, out.page.same === true);
        if (run.awaited && !run.before && !out.page.same) doc.halted = false;
      }
    }
    // It has made room for the next page: of the document the reader is in, which need not be its own.
    this.ahead();
    this.far(docId, out?.state === "done" ? { page: run.page, translated: out.page } : undefined);
  }

  private async translate(docId: string, page: number, language: Language, providerId: string, run: Running): Promise<Translated> {
    const live = () => {
      if (run.stopped) throw new Error("Stopped.");
    };
    const provider = this.provider(providerId);
    const file = this.file(docId, language);
    const dir = this.lib.dir(docId);
    const [{ title }, pages] = await Promise.all([loadRecord(dir), this.lib.pages(docId)]);
    const text = pages?.[page - 1];
    if (text === undefined) throw new Error(`The document has no page ${String(page)}.`);
    if (bare(text).length < FEWEST) return { state: "none" };
    const availability = await provider.available();
    if (!availability.ok) throw new Error(availability.reason ?? `${provider.name} is not available.`);
    live();

    // By characters, not by the halves some are written in.
    const [before, after] = [[...(pages![page - 2] ?? "")].slice(-AROUND).join(""), [...(pages![page] ?? "")].slice(0, AROUND).join("")];
    const request: AskRequest = { cwd: dir, textFile: null, anchor: null, pageText: null, thread: [], question: "", language: NAMED[language], translating: { title, page, text, before, after } };
    const written = await new Promise<string>((resolve, reject) => {
      let all = "";
      let told = "[]";
      const asked = provider.ask(request, (e) => {
        if (run.stopped) return;
        if (e.type === "text") {
          all += e.delta;
          const { blocks } = parseTranslation(all, false);
          const now = JSON.stringify(blocks);
          if (now !== told) {
            const first = run.blocks.length === 0;
            run.blocks = blocks;
            this.tell({ docId, language, page, blocks });
            if (run.awaited) this.arriving(docId, run, first);
          }
          told = now;
        } else if (e.type === "done") resolve(all);
        else if (e.type === "failed") reject(new Error(e.message));
      });
      run.halt = () => {
        asked.stop();
        reject(new Error("Stopped."));
      };
    });

    const { blocks, same } = parseTranslation(written, true);
    if (!same && blocks.length === 0) throw new Error("No translation came back. Try again.");
    const made: TranslatedPage = { blocks, ...(same ? { same: true as const } : {}), by: provider.id, made: this.now().toISOString() };
    await this.keep(file, language, page, made);
    return { state: "done", page: made };
  }

  /** Words of a page the reader waits for have arrived: the AI is at work, and with the first of them the pages after it may be begun. */
  private arriving(docId: string, run: Running, first: boolean): void {
    const doc = this.docs.get(docId);
    if (!doc || doc.at.language !== run.language) return;
    const halted = doc.halted && !run.before;
    if (halted) doc.halted = false;
    if (first || halted) this.ahead();
  }

  /** Stops the pages of a document that are being translated; none of them is kept, and none is begun until the reader comes to a page again. */
  async stop(docId: string): Promise<void> {
    this.stopsOf.set(docId, (this.stopsOf.get(docId) ?? 0) + 1);
    const running = this.running(docId);
    for (const run of running) this.drop(run);
    this.far(docId);
    this.docs.delete(docId);
    if (this.reading === docId) this.reading = null;
    await Promise.all(running.map((r) => r.done.catch(() => {})));
  }

  /** Stops every page that is being translated; none is kept. */
  async stopAll(): Promise<void> {
    this.stops++;
    const running = this.runs;
    for (const run of running) this.drop(run);
    this.docs.clear();
    this.reading = null;
    await Promise.all(running.map((run) => run.done.catch(() => {})));
  }

  /** The pages of one document that are being translated, in the order they were begun. */
  private running(docId: string): readonly Running[] {
    return this.runs.filter((r) => r.docId === docId);
  }

  /** The translating of a page of a document that is under way, if any. */
  private on(docId: string, page: number): Running | null {
    return this.runs.find((r) => r.docId === docId && r.page === page) ?? null;
  }

  private leave(run: Running): void {
    this.runs = this.runs.filter((r) => r !== run);
  }

  /** Stops one page: it is no longer among those being translated, and is not kept. */
  private drop(run: Running): void {
    run.stopped = true;
    this.leave(run);
    run.halt();
  }

  private far(docId: string, made?: { page: number; translated: TranslatedPage }): void {
    const doc = this.docs.get(docId);
    if (!doc) return;
    const ready = doc.kept.size + [...doc.blank].filter((n) => !doc.kept.has(n)).length;
    this.say({ docId, language: doc.at.language, working: this.running(docId).map((r) => r.page).sort((a, b) => a - b), ready, pages: doc.pages, ...(made ? { made } : {}) });
  }

  private turn(docId: string): number {
    return this.stops + (this.stopsOf.get(docId) ?? 0);
  }

  private provider(id: string): Provider {
    const provider = Object.hasOwn(this.providers, id) ? this.providers[id] : undefined;
    if (!provider) throw new Error(`There is no AI provider called "${id}".`);
    return provider;
  }

  /** The file a document's pages in one language are kept in. The language comes from the interface, and names the file: only one of the app's own is taken. */
  private file(docId: string, language: Language): string {
    if (!isLanguage(language)) throw new Error("The app does not know that language.");
    return join(this.lib.dir(docId), `translation.${language}.json`);
  }

  /**
   * The pages kept in a file. One that is not there, or that makes no sense, counts as empty, and so does what in it is no
   * page. `strictly`: one that is there and cannot be read is an error, as it must be before the file is written anew.
   */
  private async read(file: string, strictly = false): Promise<Record<number, TranslatedPage>> {
    let text: string;
    try {
      text = await readWhole(file);
    } catch (e) {
      if (strictly && (e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      return {};
    }
    try {
      const { pages } = JSON.parse(text) as { pages?: unknown };
      return Object.fromEntries(Object.entries(pages && typeof pages === "object" ? pages : {}).filter(([n, p]) => /^[1-9]\d*$/.test(n) && isPage(p))) as Record<number, TranslatedPage>;
    } catch {
      return {};
    }
  }

  /** Puts a page into the file of its language, in place of what was kept of it. The file is read and written whole, by one at a time. */
  private keep(file: string, language: Language, page: number, made: TranslatedPage): Promise<void> {
    return locked(file, async () => {
      const pages = await this.read(file, true);
      pages[page] = made;
      await writeWhole(file, `${JSON.stringify({ language, pages }, null, 2)}\n`);
    });
  }
}
