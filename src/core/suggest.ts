import { join } from "node:path";
import { keyOf } from "./ask";
import { Collections, UNREADABLE, membersOf } from "./collections";
import type { Library } from "./library";
import type { Starters } from "../shared/types";
import type { Language } from "../shared/i18n";
import { languageIn } from "../shared/language";
import type { AskRequest, Provider } from "./providers/types";
import { loadCollection, loadRecord, locked, saveRecord } from "./record";

const NAMES: Readonly<Record<Exclude<Language, "en">, string>> = { zh: "Chinese", es: "Spanish", fr: "French", de: "German", pt: "Brazilian Portuguese", ja: "Japanese", ko: "Korean" };

const MOST = 5;
const LONGEST = 300;

/** The questions in what an AI wrote back: one a line, without the numbers, list marks, emphasis or quotes it may have put around them. */
export function parseStarters(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const question = line
      .trim()
      .replace(/^(?:\d+[.)]|[-*\u2022])\s+/, "")
      .replace(/^(\*\*|__|["\u201c\u300c])(.*?)(\*\*|__|["\u201d\u300d])$/, "$2")
      .trim();
    if (question && question.length <= LONGEST && !out.includes(question)) out.push(question);
    if (out.length === MOST) break;
  }
  return out;
}

/** The questions there are so far, for a document or a collection. */
export interface Suggesting {
  docId: string;
  collection: boolean;
  questions: string[];
}

/** One making of suggestions: whether it has been told to stop, and what stops it. */
interface Run {
  stopped: boolean;
  stop: () => void;
}

interface Running {
  done: Promise<string[]>;
  stop(): void;
}

/**
 * Has a provider choose the few questions whose answers carry the core of a document or a collection, once, and keeps them in its record. They are
 * made only when the reader asks for them, or goes to explain the document, and nothing is ever asked on the reader's behalf.
 */
export class SuggestService {
  private readonly active = new Map<string, Running>();
  private readonly cols: Collections;

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
    private readonly now: () => Date,
    /** Told of the questions written so far, each whole, while the rest are still being made. */
    private readonly tell: (made: Suggesting) => void = () => {},
    /** The language the reader asks in. */
    private readonly asks: () => Language = () => "en",
  ) {
    this.cols = new Collections(lib);
  }

  /** The suggested questions of a document (or, with `collection`, a collection): the ones kept with it, or new ones. Asked again while they are being made, it gives the same ones. */
  suggest(docId: string, providerId: string, collection = false): Promise<string[]> {
    const key = keyOf(docId, collection);
    const running = this.active.get(key);
    if (running) return running.done;
    const run = { stopped: false, stop: () => {} };
    const done = (collection ? this.forCollection(docId, providerId, run) : this.forDocument(docId, providerId, run)).finally(() => this.active.delete(key));
    this.active.set(key, {
      done,
      stop: () => {
        run.stopped = true;
        run.stop();
      },
    });
    return done;
  }

  private async forCollection(id: string, providerId: string, run: Run): Promise<string[]> {
    const provider = this.provider(providerId);
    const dir = this.cols.dir(id);
    const { rec, sources } = await this.cols.forAsking(id);
    if (rec.starters?.core) return rec.starters.questions;
    if (!sources.some((s) => s.textFile)) throw new Error(UNREADABLE);
    const questions = await this.make(provider, { cwd: dir, textFile: null, anchor: null, pageText: null, thread: [], question: "", starters: true, sources, ...this.inTheirs([]) }, run, { docId: id, collection: true });
    await locked(dir, async () => {
      const current = await loadCollection(dir);
      if (membersOf(current) !== membersOf(rec)) throw new Error("The documents changed while the questions were being made. Try again.");
      await saveRecord(dir, { ...current, starters: this.kept(questions, provider) });
    });
    return questions;
  }

  private async forDocument(docId: string, providerId: string, run: Run): Promise<string[]> {
    const provider = this.provider(providerId);
    const dir = this.lib.dir(docId);
    const rec = await loadRecord(dir);
    if (rec.starters?.core) return rec.starters.questions;
    if (!rec.hasText) throw new Error("No text could be read from this PDF, so there is nothing to suggest questions from.");
    const asked = rec.questions.filter((q) => !q.suggested).slice(-3).flatMap((q) => q.turns[0]?.question ?? []);
    const questions = await this.make(provider, { cwd: dir, textFile: join(dir, "text.txt"), anchor: null, pageText: null, thread: [], question: "", starters: true, ...this.inTheirs(asked), asked }, run, { docId, collection: false });
    // Under the record's lock, onto the record as it is now: the reader may have asked or noted something meanwhile.
    await locked(dir, async () => saveRecord(dir, { ...(await loadRecord(dir)), starters: this.kept(questions, provider) }));
    return questions;
  }

  /** In English nothing is said, and they come in the document's language. Of the languages with Latin letters it is what the reader asked before that tells best. */
  private inTheirs(asked: readonly string[]): { language?: string } {
    const to = this.asks();
    return to === "en" || (asked.length > 0 && languageIn("latin", to) === to) ? {} : { language: NAMES[to] };
  }

  private provider(id: string): Provider {
    const provider = Object.hasOwn(this.providers, id) ? this.providers[id] : undefined;
    if (!provider) throw new Error(`There is no AI provider called "${id}".`);
    return provider;
  }

  private kept(questions: string[], provider: Provider): Starters {
    return { questions, provider: provider.id, made: this.now().toISOString(), core: true };
  }

  private async make(provider: Provider, request: AskRequest, run: Run, of: Omit<Suggesting, "questions">): Promise<string[]> {
    const availability = await provider.available();
    if (!availability.ok) throw new Error(availability.reason ?? `${provider.name} is not available.`);
    if (run.stopped) throw new Error("Stopped.");

    const written = await new Promise<string>((resolve, reject) => {
      let text = "";
      let told = 0;
      const asked = provider.ask(request, (e) => {
        if (e.type === "text") {
          text += e.delta;
          // A line is a question once the next has begun.
          const questions = parseStarters(text.slice(0, text.lastIndexOf("\n") + 1));
          if (questions.length > told && !run.stopped) this.tell({ ...of, questions });
          told = questions.length;
        } else if (e.type === "done") resolve(text);
        else if (e.type === "failed") reject(new Error(e.message));
      });
      run.stop = () => {
        asked.stop();
        reject(new Error("Stopped."));
      };
    });

    const questions = parseStarters(written);
    if (questions.length === 0) throw new Error("No questions came back. Try again.");
    return questions;
  }

  /** Stops the suggestions being made for a document or a collection, if any; none is kept. */
  async stop(docId: string, collection = false): Promise<void> {
    const running = this.active.get(keyOf(docId, collection));
    running?.stop();
    await running?.done.catch(() => {});
  }

  /** Stops every suggestion being made; none is kept. */
  async stopAll(): Promise<void> {
    const running = [...this.active.values()];
    for (const r of running) r.stop();
    await Promise.all(running.map((r) => r.done.catch(() => {})));
  }
}
