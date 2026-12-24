import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Collections } from "./collections";
import { readWhole, writeWhole } from "./files";
import type { Library } from "./library";
import { loadCollection, loadRecord, locked, RecordError } from "./record";
import { numbersOf } from "../shared/map";
import { amountOf, dayOf, isReadingLog, noReadings, summaryOf, withRead, type Activity, type ReadingLog, type ReadingSummary } from "../shared/readings";
import type { CollectionRecord, DocRecord } from "../shared/types";

/** What the file is, as it is named where it cannot be read as one. */
const WHAT = "reading record";

/** The days on which something was asked or noted in a record, where the reader is. A time that cannot be read is none. */
function daysOf(rec: DocRecord | CollectionRecord): string[] {
  const times = [...rec.questions.flatMap((q) => q.turns.map((t) => t.asked)), ...("notes" in rec ? (rec.notes ?? []).map((n) => n.made) : [])];
  return [...new Set(times.map((time) => new Date(time)).filter((at) => !Number.isNaN(at.getTime())).map(dayOf))];
}

/**
 * What the reader has read, day by day, in one file in the library's folder: `reading.json`. Beside the records
 * of the documents and not in them, so that it is still there when a document is gone.
 */
export class Readings {
  constructor(
    private readonly lib: Library,
    private readonly collections: Collections,
  ) {}

  private get file(): string {
    return join(this.lib.root, "reading.json");
  }

  /** What is kept: nothing where there is no file yet. Never writes: a file that cannot be used is reported and left exactly as it is. */
  private async load(): Promise<ReadingLog> {
    let text: string;
    try {
      text = await readWhole(this.file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return noReadings();
      throw e;
    }
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      throw new RecordError("corrupt", `The record file ${this.file} is not valid JSON. It was left unchanged.`);
    }
    if (!isReadingLog(value)) throw new RecordError("corrupt", `The record file ${this.file} is not a version 1 ${WHAT}. It was left unchanged.`);
    return value;
  }

  /** These pages of a document were read, on the day `now` falls on where the reader is. A page it has not is refused, and nothing is kept then. */
  async read(id: string, pages: readonly number[], now: Date): Promise<void> {
    const dir = await this.lib.existing(id);
    const { pages: count } = await loadRecord(dir);
    // How many pages there are is not known of every document; of one where it is, no page beyond them was read.
    const no = pages.findIndex((page) => !Number.isInteger(page) || page < 1 || (count > 0 && page > count));
    if (no >= 0) throw new Error(`The document has no page ${String(pages[no])}.`);
    // A document whose text cannot be read was read all the same: its pages count, with nothing on them.
    const texts = await this.lib.pages(id).catch(() => null);
    const read = pages.map((page) => ({ page, amount: amountOf(texts?.[page - 1] ?? "") }));
    await locked(this.file, async () => {
      const log = await this.load();
      const next = withRead(log, dayOf(now), id, read);
      if (next !== log) await writeWhole(this.file, JSON.stringify(next) + "\n");
    });
  }

  /**
   * What has been read so far, with the days on which something was asked or noted: those are all there is of
   * the time before pages were counted. A record that cannot be read is passed over here; the library says so.
   */
  async summary(now: Date): Promise<ReadingSummary> {
    const log = await this.load();
    const activity: Activity[] = [];
    const folders = await readdir(this.lib.root, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return [];
      throw e;
    });
    for (const entry of folders) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const rec = await loadRecord(join(this.lib.root, entry.name)).catch(() => null);
      if (rec) activity.push({ id: entry.name, document: true, days: daysOf(rec), questions: numbersOf(rec.questions).size });
    }
    for (const col of await this.collections.list()) {
      const rec = col.broken ? null : await loadCollection(this.collections.dir(col.id)).catch(() => null);
      if (rec) activity.push({ id: col.id, document: false, days: daysOf(rec), questions: numbersOf(rec.questions).size });
    }
    return summaryOf(log, activity, dayOf(now));
  }
}
