import { join } from "node:path";
import { isLanguage, type Language } from "../shared/i18n";
import { NAMED, bare, parseTranslation, type Translated, type TranslatedBlock, type TranslatedPage, type Translating } from "../shared/translation";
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

/** One translating of a page: whether it has been told to stop, and what stops it. */
interface Run {
  stopped: boolean;
  stop: () => void;
}

interface Running {
  page: number;
  language: Language;
  done: Promise<Translated>;
  stop(): void;
}

/**
 * Has a provider put the pages of a document into the reader's language, a page at a time and only the page asked for, and
 * keeps each beside the document once it is whole: `translation.<language>.json` in its folder. A document's text never
 * changes, so what is kept stays good. Of one document one page is translated at a time.
 */
export class TranslateService {
  private readonly active = new Map<string, Running>();
  /** How often translating was stopped, all of it and each document's: a page asked for before a stop is not begun after it. */
  private stops = 0;
  private readonly stopsOf = new Map<string, number>();

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
    private readonly now: () => Date,
    /** Told of the blocks of a page there are so far, while the rest of it is still arriving. */
    private readonly tell: (made: Translating) => void = () => {},
  ) {}

  /** The pages of a document kept in a language, by their numbers. */
  async kept(docId: string, language: Language): Promise<Record<number, TranslatedPage>> {
    return this.read(this.file(docId, language));
  }

  /**
   * Has a page translated, unless it is kept. `ahead`: before the reader is there, so nothing gives way to it. `again`: though
   * it is kept, and what is kept of it stays until the new page is whole: one that goes wrong, or is stopped, leaves the
   * reader the page they had. A page the reader has come to stops the one being translated, which is then not kept.
   */
  async page(docId: string, page: number, language: Language, providerId: string, how: { ahead?: boolean; again?: boolean } = {}): Promise<Translated> {
    const file = this.file(docId, language);
    if (!Number.isInteger(page) || page < 1) throw new Error(`The document has no page ${String(page)}.`);
    const same = () => {
      const on = this.active.get(docId);
      return on?.page === page && on.language === language ? on : null;
    };
    const on = same();
    if (on) return on.done;
    const turn = this.turn(docId);
    // A file that is there and cannot be read is found out here, before a translation is paid for that could not be kept.
    const kept = (await this.read(file, true))[page];
    if (kept && !how.again) return { state: "done", page: kept };
    // Meanwhile it may have been stopped, or the same page begun: from here to where it stands in `active` nothing is waited for.
    if (this.turn(docId) !== turn) throw new Error("Stopped.");
    const begun = same();
    if (begun) return begun.done;
    const other = this.active.get(docId);
    if (other && how.ahead) return { state: "busy" };
    other?.stop();
    const run: Run = { stopped: false, stop: () => {} };
    const done: Promise<Translated> = this.translate(docId, file, page, language, providerId, run).finally(() => this.active.get(docId)?.done === done && this.active.delete(docId));
    this.active.set(docId, {
      page,
      language,
      done,
      stop: () => {
        run.stopped = true;
        run.stop();
      },
    });
    return done;
  }

  private async translate(docId: string, file: string, page: number, language: Language, providerId: string, run: Run): Promise<Translated> {
    const live = () => {
      if (run.stopped) throw new Error("Stopped.");
    };
    const provider = this.provider(providerId);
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
          if (now !== told) this.tell({ docId, language, page, blocks });
          told = now;
        } else if (e.type === "done") resolve(all);
        else if (e.type === "failed") reject(new Error(e.message));
      });
      run.stop = () => {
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

  /** Stops the page of a document that is being translated, if any; it is not kept. */
  async stop(docId: string): Promise<void> {
    this.stopsOf.set(docId, (this.stopsOf.get(docId) ?? 0) + 1);
    const running = this.active.get(docId);
    running?.stop();
    await running?.done.catch(() => {});
  }

  /** Stops every page that is being translated; none is kept. */
  async stopAll(): Promise<void> {
    this.stops++;
    const running = [...this.active.values()];
    for (const r of running) r.stop();
    await Promise.all(running.map((r) => r.done.catch(() => {})));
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
