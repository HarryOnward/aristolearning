import { basename, join } from "node:path";
import { idOf } from "../shared/map";
import type { Anchor, AskInput, AskUpdate, CollectionRecord, DocRecord, Question } from "../shared/types";
import { Collections, UNREADABLE } from "./collections";
import { withPagesRight } from "./cite-check";
import type { Library } from "./library";
import type { Looks } from "./looks";
import type { AskRequest, AskSource, Provider } from "./providers/types";
import { addFollowUp, addQuestion, loadCollection, loadRecord, locked, patchLastTurn, type RemovedQuestion, removeQuestion, restoreQuestion, saveRecord } from "./record";

/** A question whose record and request are still being prepared: whether a stop was asked for meanwhile, and when the preparing is over. */
interface SetUp {
  stop: boolean;
  settled: Promise<void>;
}

interface Running {
  n: number;
  stop(): Promise<void>;
}

/** What something in flight is filed under: a collection and a document are told apart even if their ids were the same. */
export const keyOf = (id: string, collection = false) => (collection ? `collection/${id}` : id);

/**
 * Asks a provider and keeps the record in step with the answer as it arrives. A question is asked of one
 * document, or of a collection of them. One question at a time per document or collection, so a record has only one writer.
 */
export class AskService {
  /** Documents and collections with a question in flight. `null` means the question is still being set up. */
  private readonly settingUp = new Map<string, SetUp>();
  private readonly active = new Map<string, Running | null>();
  private readonly cols: Collections;
  /** The questions taken away since the app was started, each with what is needed to put it back. */
  private readonly removed = new Map<string, RemovedQuestion>();

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
    private readonly now: () => Date,
    /** Pictures of a document's pages, where some are kept. */
    private readonly looks: ((docId: string) => Promise<Looks>) | null = null,
  ) {
    this.cols = new Collections(lib);
  }

  /** The reader is writing a question about a document or a collection: the provider may begin what takes it time. Nothing comes of it when it cannot. */
  async prepare(docId: string, providerId: string, collection = false): Promise<void> {
    const provider = Object.hasOwn(this.providers, providerId) ? this.providers[providerId] : undefined;
    if (!provider?.prepare || this.active.has(keyOf(docId, collection))) return;
    const { sources } = collection ? await this.cols.forAsking(docId) : { sources: null };
    const dir = collection ? this.cols.dir(docId) : this.lib.dir(docId);
    const hasText = !collection && (await loadRecord(dir)).hasText;
    provider.prepare({ cwd: dir, textFile: hasText ? join(dir, "text.txt") : null, anchor: null, pageText: null, thread: [], question: "", ...(await this.pictures(docId, provider, collection)), ...(sources ? { sources } : {}) });
  }

  /** The pictures of a document's pages, for a provider that can look at them. */
  private async pictures(docId: string, provider: Provider, collection: boolean): Promise<Pick<AskRequest, "looks">> {
    if (collection || !this.looks || !provider.images) return {};
    return this.looks(docId).then((looks) => (looks.pages.length ? { looks } : {}), () => ({}));
  }

  /**
   * Resolves with the question's number once the question is on disk and the provider has been started.
   * Rejects, having written nothing, when the question cannot be asked.
   */
  async start(input: AskInput, emit: (u: AskUpdate) => void): Promise<{ n: number }> {
    const question = input.question.trim();
    if (!question) throw new Error("Type a question first.");
    const provider = Object.hasOwn(this.providers, input.providerId) ? this.providers[input.providerId] : undefined;
    if (!provider) throw new Error(`There is no AI provider called "${input.providerId}".`);
    const key = keyOf(input.docId, input.collection);
    if (this.active.has(key)) throw new Error(`A question is already being answered for this ${input.collection ? "collection" : "document"}.`);

    this.active.set(key, null);
    const setUp: SetUp = { stop: false, settled: Promise.resolve() };
    const work = this.begin(input, question, provider, emit, setUp);
    setUp.settled = work.then(
      () => {},
      () => {},
    );
    this.settingUp.set(key, setUp);
    try {
      return await work;
    } catch (e) {
      this.active.delete(key);
      throw e;
    } finally {
      this.settingUp.delete(key);
    }
  }

  private async begin(input: AskInput, question: string, provider: Provider, emit: (u: AskUpdate) => void, setUp: SetUp): Promise<{ n: number }> {
    const { docId } = input;
    const col = input.collection === true;
    const key = keyOf(docId, col);
    const mark = col ? { collection: true as const } : {};
    const dir = col ? this.cols.dir(docId) : this.lib.dir(docId);
    const availability = await provider.available();
    if (!availability.ok) throw new Error(availability.reason ?? `${provider.name} is not available.`);

    let rec!: DocRecord | CollectionRecord;
    /** The documents the question is put to, when it is put to a collection. */
    let sources: AskSource[] | null = null;
    let n!: number;
    let anchor!: Anchor | null;
    let thread: AskRequest["thread"] = [];
    /** The earlier question whose answer is asked about, where the exchange has gone on since. */
    let about: string | undefined;
    // Under the record's lock: nothing else may write between reading the record and adding the question to it.
    await locked(dir, async () => {
      if (col) {
        const found = await this.cols.forAsking(docId);
        if (!found.sources.some((s) => s.textFile)) throw new Error(UNREADABLE);
        ({ rec, sources } = found);
      } else rec = await loadRecord(dir);
      if (input.n === null) {
        // A collection has no page to select a passage on.
        anchor = col ? null : input.anchor;
        ({ rec, n } = addQuestion(rec, anchor, question, provider.id, this.now(), { ...(col ? {} : { boxes: input.boxes, at: input.at }), suggested: input.suggested === true }));
      } else {
        n = input.n;
        const earlier = rec.questions.find((q) => q.n === n);
        rec = addFollowUp(rec, n, question, provider.id, this.now(), input.about);
        anchor = earlier?.anchor ?? null;
        thread = (earlier?.turns ?? []).map((t) => ({ question: t.question, answer: t.answer, ...(t.drawn ? { drawn: t.drawn } : {}) }));
        about = earlier?.turns.slice(0, -1).find((_t, i) => idOf(n, i) === input.about)?.question;
      }
      await saveRecord(dir, rec);
    });

    const request: AskRequest = {
      cwd: dir,
      textFile: "hasText" in rec && rec.hasText ? join(dir, "text.txt") : null,
      anchor,
      // The passage itself goes with the question, which is kept by now: without its page it can still be answered.
      pageText: anchor ? await this.lib.pageText(docId, anchor.page).catch(() => null) : null,
      thread,
      question,
      ...(await this.pictures(docId, provider, col)),
      ...(about ? { about } : {}),
      ...(sources ? { sources } : {}),
    };

    if (setUp.stop) {
      // Stopped before the provider was started. The question is on disk, as stopped with no answer.
      this.active.delete(key);
      return { n };
    }

    // Saves are coalesced: while one write is in progress, later changes wait and go out together.
    let pending: Promise<void> | null = null;
    let dirty = false;
    let latest: Parameters<typeof patchLastTurn>[2] = {};
    const save = (): Promise<void> => {
      dirty = true;
      pending ??= (async () => {
        try {
          while (dirty) {
            dirty = false;
            // Only the answer is this one's to write: the document may have been named, or questions placed on the map, since it began.
            await locked(dir, async () => saveRecord(dir, patchLastTurn(await (col ? loadCollection(dir) : loadRecord(dir)), n, latest)));
          }
        } finally {
          pending = null;
        }
      })();
      return pending;
    };

    let over = false;
    let answer = "";
    let run: { stop(): void } | null = null;
    /** The end of it, on its way to the disk: the app may not quit before it is there. */
    let ending: Promise<void> = Promise.resolve();
    const end = (final: AskUpdate | null): Promise<void> => {
      over = true;
      return (ending = finish(final));
    };
    const finish = async (final: AskUpdate | null): Promise<void> => {
      const right = await withPagesRight(answer, (source) => (source === null ? this.lib.pages(docId) : this.pagesOf(sources, source))).catch(() => answer);
      if (right !== answer) {
        latest = { ...latest, answer: right };
        if (final?.type === "done") final = { ...final, answer: right };
      }
      try {
        await save();
      } catch (e) {
        final = { type: "failed", message: `The answer could not be saved: ${e instanceof Error ? e.message : String(e)}`, docId, n, ...mark };
      }
      this.active.delete(key);
      if (final) emit(final);
    };

    run = provider.ask(request, (e) => {
      if (over) return;
      if (e.type === "text") {
        answer += e.delta;
        latest = { answer };
        emit({ ...e, docId, n, ...mark });
        save().catch((err: unknown) => {
          if (over) return;
          // The record on disk is behind what the reader saw. Stop here and say so; `end` tries once more to save.
          const message = `The answer could not be saved: ${err instanceof Error ? err.message : String(err)}`;
          run?.stop();
          latest = { answer, status: "failed", error: message };
          void end({ type: "failed", message, docId, n, ...mark });
        });
      } else if (e.type === "waiting") {
        emit({ ...e, docId, n, ...mark });
      } else if (e.type === "done") {
        const drawn = e.drawn ? { drawn: e.drawn } : {};
        latest = { answer, status: "done", ...drawn };
        void end({ type: "done", ...drawn, docId, n, ...mark });
      } else {
        latest = { answer, status: "failed", error: e.message };
        void end({ type: "failed", message: e.message, docId, n, ...mark });
      }
    });

    this.active.set(key, {
      n,
      stop: async () => {
        if (over) return ending;
        run?.stop();
        await end(null);
      },
    });
    return { n };
  }

  /** The text of a collection's document, page by page, by its number there. */
  private async pagesOf(sources: AskSource[] | null, n: number): Promise<string[] | null> {
    const source = sources?.find((s) => s.n === n);
    return source ? this.lib.pages(basename(source.dir)) : null;
  }

  /** The number of the question being answered for a document (or, with `collection`, a collection), or null. */
  running(docId: string, collection = false): number | null {
    return this.active.get(keyOf(docId, collection))?.n ?? null;
  }

  /** Stops the answer in flight for a document or a collection. What arrived so far is kept and the turn stays "stopped". */
  async stop(docId: string, collection = false): Promise<void> {
    const key = keyOf(docId, collection);
    const setUp = this.settingUp.get(key);
    if (setUp) {
      setUp.stop = true;
      await setUp.settled;
    }
    await this.active.get(key)?.stop();
  }

  private load(docId: string, collection: boolean): { dir: string; read: () => Promise<DocRecord | CollectionRecord> } {
    const dir = collection ? this.cols.dir(docId) : this.lib.dir(docId);
    return { dir, read: () => (collection ? loadCollection(dir) : loadRecord(dir)) };
  }

  /**
   * Takes question `n` of a document, or of a collection, away, follow-ups and answers and all, and returns the
   * questions that are left. Its answer is stopped first if it is still arriving: nothing may write for a
   * question that is gone.
   */
  async remove(docId: string, n: number, collection = false): Promise<Question[]> {
    if (this.running(docId, collection) === n) await this.stop(docId, collection);
    const { dir, read } = this.load(docId, collection);
    return locked(dir, async () => {
      const { rec, removed } = removeQuestion(await read(), n);
      await saveRecord(dir, rec);
      this.removed.set(`${keyOf(docId, collection)}/${n}`, removed);
      return rec.questions;
    });
  }

  /** Takes back the removal of a question, and returns the questions as they are then kept. Its number may be another. */
  async restore(docId: string, n: number, collection = false): Promise<Question[]> {
    const { dir, read } = this.load(docId, collection);
    const key = `${keyOf(docId, collection)}/${n}`;
    return locked(dir, async () => {
      const removed = this.removed.get(key);
      if (!removed) throw new Error(`There is no removed question ${n} to put back.`);
      const { rec } = restoreQuestion(await read(), removed);
      await saveRecord(dir, rec);
      this.removed.delete(key);
      return rec.questions;
    });
  }

  /** Stops every answer, including one whose question is still being set up, so that none is started after this resolves. */
  async stopAll(): Promise<void> {
    for (const p of Object.values(this.providers)) p.unprepare?.();
    const settingUp = [...this.settingUp.values()];
    for (const s of settingUp) s.stop = true;
    await Promise.all(settingUp.map((s) => s.settled));
    await Promise.all([...this.active.values()].map((r) => r?.stop()));
  }
}
