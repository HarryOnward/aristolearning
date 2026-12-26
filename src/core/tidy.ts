import { setOutOf, worthSettingOut } from "../shared/notes";
import type { Note } from "../shared/types";
import type { Library } from "./library";
import { ready, replyOf, type Run } from "./providers/reply";
import type { Provider } from "./providers/types";
import { loadRecord, locked, saveRecord, setOutNote } from "./record";

/** Has an AI set out what the reader wrote in their notebook: the same words, easier to read again. */
export class TidyService {
  private readonly runs = new Set<Run>();

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
  ) {}

  /**
   * Sets one note out and keeps the reader's own words beside it. Null, with the note as it was, when there is too
   * little in it, when what came back is not the note, or when the reader changed it meanwhile. Rejects when the AI fails.
   */
  async setOut(docId: string, noteId: number, providerId: string): Promise<Note | null> {
    const provider = Object.hasOwn(this.providers, providerId) ? this.providers[providerId] : undefined;
    if (!provider) throw new Error(`There is no AI provider called "${providerId}".`);
    const dir = this.lib.dir(docId);
    const wrote = (await loadRecord(dir)).notes?.find((n) => n.id === noteId)?.text;
    if (wrote === undefined || !worthSettingOut(wrote)) return null;
    const run: Run = { stopped: false, stop: () => {} };
    this.runs.add(run);
    try {
      await ready(provider);
      if (run.stopped) return null;
      const text = setOutOf(wrote, await replyOf(provider, { cwd: dir, textFile: null, anchor: null, pageText: null, thread: [], question: "", tidying: { note: wrote } }, run));
      if (!text) return null;
      return await locked(dir, async () => {
        const made = setOutNote(await loadRecord(dir), noteId, wrote, text);
        if (made) await saveRecord(dir, made.rec);
        return made?.note ?? null;
      });
    } catch (e) {
      if (run.stopped) return null;
      throw e;
    } finally {
      this.runs.delete(run);
    }
  }

  /** Gives up whatever is being set out; the notes stay as they were written. */
  stopAll(): void {
    for (const run of this.runs) {
      run.stopped = true;
      run.stop();
    }
  }
}
