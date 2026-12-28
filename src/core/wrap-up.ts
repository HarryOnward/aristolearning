/** Has a document's questions written up as one text, when the reader asks for it, and keeps what came of it. */
import { unmarked } from "../shared/answer";
import { correctedBy, hasPlace, idOf } from "../shared/map";
import type { Question, Stated, WrapUp, WrapUpSoFar } from "../shared/types";
import { finished, readWrapUp, wrappable } from "../shared/wrap-up";
import type { Library } from "./library";
import { ready, replyOf, type Run } from "./providers/reply";
import type { Provider, WrappingRequest } from "./providers/types";
import { loadRecord, locked, saveRecord } from "./record";

/**
 * What an AI is given so as to write the questions up: each as it was asked, with its answer whole. What the reader
 * wrote themself, of a question or beside it, is no part of it.
 */
export function wrappingOf(title: string, questions: Question[]): WrappingRequest {
  const all = wrappable(questions);
  const num = new Map(all.map((a) => [a.id, a.num]));
  const puts = new Map([...correctedBy(all)].map(([was, by]) => [by, was]));
  return {
    title,
    questions: all.map((a) => {
      const s = a.turn.stands;
      // One that has no place on the map yet is taken to be about the question it follows.
      const over = hasPlace(s) ? s.under : a.i > 0 ? idOf(a.n, 0) : null;
      const under = over === null ? undefined : num.get(over);
      const right = puts.get(a.id);
      const corrects = right === undefined ? undefined : num.get(right);
      return { num: a.num, question: a.turn.question, answer: unmarked(a.turn.answer), ...(under !== undefined && under < a.num ? { under } : {}), ...(corrects !== undefined ? { corrects } : {}) };
    }),
  };
}

/** One that is being written: the paragraphs there are of it, and the way to stop it. */
interface Writing extends Run {
  text: Stated[][];
  /** It has come to nothing, whatever it still waits for. */
  end: () => void;
}

/**
 * Writes a document's questions up when the reader asks for it, and keeps what came of it in the record. Meanwhile `tell`
 * is given what there is of it, whenever a paragraph is finished. It goes on when the document is left: whoever opens it
 * again finds with `writing` that one is on its way, and waits for it with `write`.
 */
export class WrapUpService {
  private readonly on = new Map<string, { run: Writing; done: Promise<WrapUp | null> }>();

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
    private readonly now: () => Date = () => new Date(),
    private readonly tell: (far: WrapUpSoFar) => void = () => {},
  ) {}

  /**
   * The questions written up, from all that are answered now. Null when none is, and when it was stopped. One that is
   * being written for the document is waited for, not asked for again. When it fails, the one there was stays.
   */
  write(docId: string, providerId: string): Promise<WrapUp | null> {
    const on = this.on.get(docId);
    if (on) return on.done;
    const run: Writing = { stopped: false, stop: () => {}, text: [], end: () => {} };
    const done = new Promise<WrapUp | null>((resolve, reject) => {
      run.end = () => resolve(null);
      this.make(docId, providerId, run).then(resolve, reject);
    }).finally(() => {
      // After a stop another may have been begun.
      if (this.on.get(docId)?.run === run) this.on.delete(docId);
    });
    this.on.set(docId, { run, done });
    return done;
  }

  /** What there is of the one that is being written for the document: no paragraph when it has only begun, and null when none is being written. */
  writing(docId: string): Stated[][] | null {
    return this.on.get(docId)?.run.text ?? null;
  }

  /** Calls off the one that is being written for the document, if one is: it is over at once, nothing of it is kept, and the one there was stays. */
  stop(docId: string): void {
    const run = this.on.get(docId)?.run;
    if (!run) return;
    this.on.delete(docId);
    run.stopped = true;
    run.stop();
    run.end();
  }

  stopAll(): void {
    for (const docId of [...this.on.keys()]) this.stop(docId);
  }

  private async make(docId: string, providerId: string, run: Writing): Promise<WrapUp | null> {
    const provider = Object.hasOwn(this.providers, providerId) ? this.providers[providerId] : undefined;
    if (!provider) throw new Error(`There is no AI provider called "${providerId}".`);
    const dir = this.lib.dir(docId);
    try {
      const { title, questions } = await loadRecord(dir);
      const from = wrappable(questions);
      if (from.length === 0) return null;
      await ready(provider);
      if (run.stopped) return null;
      const ids = new Map(from.map((a) => [a.num, a.id]));
      let read = "";
      const hear = (soFar: string) => {
        const whole = finished(soFar);
        if (whole === read) return;
        read = whole;
        const text = readWrapUp(whole, ids) ?? [];
        if (text.length > run.text.length) this.tell({ docId, text: (run.text = text) });
      };
      const reply = await replyOf(provider, { cwd: dir, textFile: null, anchor: null, pageText: null, thread: [], question: "", wrapping: wrappingOf(title, questions) }, run, hear);
      const text = readWrapUp(reply, ids);
      if (!text) throw new Error("The AI wrote nothing that could be kept. Try again.");
      const made: WrapUp = { text, from: from.map((a) => a.id), provider: provider.id, made: this.now().toISOString() };
      // The record is read again: what was asked or written while this was on its way stays.
      return await locked(dir, async () => {
        if (run.stopped) return null;
        await saveRecord(dir, { ...(await loadRecord(dir)), wrapUp: made });
        return made;
      });
    } catch (e) {
      if (run.stopped) return null;
      throw e;
    }
  }
}
