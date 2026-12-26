import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readWhole, writeWhole } from "./files";
import { COVERS, isCover } from "../shared/covers";
import { byName, FEWEST_TO_SORT } from "../shared/topics";
import type { DocSummary, Topic } from "../shared/types";
import { objectIn } from "./json";
import type { Library } from "./library";
import { ready, replyOf, type Run } from "./providers/reply";
import type { Provider, SortingRequest } from "./providers/types";
import { locked } from "./record";

const FILE = "topics.json";
/** How many documents are sorted by one request. */
const AT_ONCE = 100;
const LONGEST_NAME = 60;
const LONGEST_OPENING = 400;
/** How many titles of a folder the AI is shown, to know what the reader means by its name. */
const SOME = 4;
const NOT_SPLIT = "The AI does not split a folder you made yourself.";

type KeptTopic = Omit<Topic, "docs">;

/**
 * Which folder each document is in, as kept in the library's folder on the disk (where a folder of the library is still
 * called a topic). A document that has gone keeps its entry, so that it is back in its place when it is taken out of the
 * Trash.
 */
interface Kept {
  version: 1;
  /** The number the next folder gets. None is used twice: a reply still on its way may name one that has gone. */
  next: number;
  topics: KeptTopic[];
  docs: Record<string, string>;
  /** The documents the reader wants in no folder: the AI is not asked about them. Written only when there are some. */
  out: string[];
}

/** Documents that belong together, by their numbers in the request: in a folder there is, or under a new name. */
export type Group = { docs: number[] } & ({ id: string } | { name: string });

const oneLine = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const same = (a: string, b: string): boolean => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** The groups in what an AI wrote back. What does not make sense is left out, and so are documents it was not asked about; one named twice counts once. */
export function parseGroups(text: string, documents: number): Group[] {
  const value = objectIn(text) as { topics?: unknown } | null;
  if (!Array.isArray(value?.topics)) return [];
  const seen = new Set<number>();
  return (value.topics as unknown[]).flatMap((entry): Group[] => {
    const e = (entry ?? {}) as Record<string, unknown>;
    const name = oneLine(e["name"]);
    const under = typeof e["id"] === "string" && e["id"] ? { id: e["id"] } : name && name.length <= LONGEST_NAME ? { name } : null;
    if (!under || !Array.isArray(e["documents"])) return [];
    const docs = (e["documents"] as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= documents && !seen.has(n) && seen.add(n));
    return docs.length > 0 ? [{ ...under, docs }] : [];
  });
}

/**
 * The library's folders, each document in one or in none. The reader makes them by hand, and one of theirs is there
 * until they remove it, with documents or without; an AI, when asked to, sorts what is in no folder yet. What is in one
 * is never moved by it, so that a document stays where the reader found it, and it adds nothing to a folder the reader
 * made, nor sorts again what they took out of one.
 */
export class TopicService {
  /** Those an AI was asked about since the app was started and did not place, or could not: not asked about again unasked. */
  private readonly tried = new Set<string>();
  private readonly runs = new Set<Run>();
  private sorting: Promise<void> | null = null;

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
  ) {}

  private async load(): Promise<Kept> {
    const file = join(this.lib.root, FILE);
    let text: string;
    try {
      text = await readWhole(file);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, next: 1, topics: [], docs: {}, out: [] };
      throw e;
    }
    try {
      const kept = JSON.parse(text) as Kept;
      if (kept.version === 1 && Number.isInteger(kept.next) && Array.isArray(kept.topics) && kept.docs && typeof kept.docs === "object" && !Array.isArray(kept.docs)) {
        for (const t of kept.topics) {
          // One kept before folders had colours, or while a folder could leave each of its books a colour of its own ("mixed"), gets its own, the same at every reading until it is written.
          if (!isCover(t.cover)) t.cover = freeCover(kept);
          // One kept before folders were made by hand says nothing of who made it, and counts as the AI's.
          if (t.hand !== true) delete t.hand;
        }
        kept.out = Array.isArray(kept.out) ? kept.out.filter((d) => typeof d === "string") : [];
        return kept;
      }
    } catch {
      // Said below, as for one that is not what it should be.
    }
    throw new Error(`The folders of this library could not be read. They are in the file ${file}; if it cannot be mended, move it away and the library starts without folders.`);
  }

  /** Changes what is kept, one change after another. */
  private change<T>(how: (kept: Kept) => T | Promise<T>): Promise<T> {
    return locked(join(this.lib.root, FILE), async () => {
      const kept = await this.load();
      const done = await how(kept);
      const { out, ...rest } = kept;
      await writeWhole(join(this.lib.root, FILE), JSON.stringify(out.length > 0 ? { ...rest, out } : rest, null, 2) + "\n");
      return done;
    });
  }

  /** The reader's folders and those of the AI's that have documents, in the order of their names, and how many documents are still to be sorted. */
  async view(): Promise<{ topics: Topic[]; left: number }> {
    const [kept, docs] = await Promise.all([this.load(), this.lib.list()]);
    return { topics: topicsOf(kept, docs), left: this.waiting(kept, docs).length };
  }

  private waiting(kept: Kept, docs: DocSummary[]): DocSummary[] {
    const whole = docs.filter((d) => !d.broken);
    // A library seen at a glance is not sorted, unless the AI has sorted it before; folders the reader made say nothing of that.
    const sorted = new Set(kept.topics.filter((t) => !t.hand).map((t) => t.id));
    if (whole.length < FEWEST_TO_SORT && !docs.some((d) => sorted.has(kept.docs[d.id] ?? ""))) return [];
    const out = new Set(kept.out);
    return whole.filter((d) => !kept.docs[d.id] && !out.has(d.id) && !this.tried.has(d.id));
  }

  /** Has an AI sort the documents that are in no folder, a hundred at most. With `again`, also those it left out before. */
  sort(providerId: string, again = false): Promise<void> {
    this.sorting ??= this.sortSome(providerId, again).finally(() => (this.sorting = null));
    return this.sorting;
  }

  private async sortSome(providerId: string, again: boolean): Promise<void> {
    if (again) this.tried.clear();
    const [kept, docs] = await Promise.all([this.load(), this.lib.list()]);
    const batch = this.waiting(kept, docs).slice(0, AT_ONCE);
    if (batch.length === 0) return;
    for (const d of batch) this.tried.add(d.id);
    // Only the folders it made itself are the AI's to add to, so only those are told.
    const groups = await this.ask(providerId, batch, { total: docs.length, topics: told(topicsOf(kept, docs).filter((t) => !t.hand), docs) });
    await this.change(async (now) => {
      const listed = await this.lib.list();
      // Whatever the reader has decided meanwhile stands.
      for (const g of groups) byAi(now, g, g.docs.map((n) => batch[n - 1]!.id).filter((d) => !now.docs[d] && !now.out.includes(d)), listed, "out");
    });
  }

  /** Has an AI split a folder that it made into narrower ones. */
  async split(id: string, providerId: string): Promise<void> {
    const [kept, docs] = await Promise.all([this.load(), this.lib.list()]);
    const all = topicsOf(kept, docs);
    const topic = all.find((t) => t.id === id);
    if (!topic) throw new Error("There is no such folder.");
    if (topic.hand) throw new Error(NOT_SPLIT);
    const inside = docs.filter((d) => topic.docs.includes(d.id) && !d.broken);
    const groups = await this.ask(providerId, inside, { total: docs.length, topics: told(all.filter((t) => t !== topic && !t.hand), docs), splitting: topic.name });
    const named = groups.filter((g): g is Group & { name: string } => "name" in g);
    if (named.length < 2) throw new Error("The AI found no good way to split this folder: its documents belong together.");
    await this.change(async (now) => {
      // The reader may have made the folder their own while the AI was thinking.
      if (now.topics.find((t) => t.id === id)?.hand) throw new Error(NOT_SPLIT);
      const listed = await this.lib.list();
      // Only what is still in the folder is moved out of it.
      for (const g of named) if (!same(g.name, topic.name)) byAi(now, g, g.docs.map((n) => inside[n - 1]!.id).filter((d) => now.docs[d] === id), listed, "stay");
    });
  }

  private async ask(providerId: string, docs: DocSummary[], about: Omit<SortingRequest, "documents">): Promise<Group[]> {
    const provider = Object.hasOwn(this.providers, providerId) ? this.providers[providerId] : undefined;
    if (!provider) throw new Error("Choose an AI first.");
    const run: Run = { stop: () => {}, stopped: false };
    this.runs.add(run);
    try {
      const documents = await Promise.all(docs.map(async (d, i) => ({ n: i + 1, title: d.title, opening: await this.opening(d.id) })));
      await ready(provider);
      if (run.stopped) throw new Error("Stopped.");
      const text = await replyOf(provider, { cwd: this.lib.root, textFile: null, anchor: null, pageText: null, thread: [], question: "", sorting: { ...about, documents } }, run);
      const groups = parseGroups(text, docs.length);
      if (groups.length === 0) throw new Error("The AI did not say where the documents belong.");
      return groups;
    } finally {
      this.runs.delete(run);
    }
  }

  /** The first words of a document. One whose text cannot be read is sorted by its title. */
  private async opening(id: string): Promise<string> {
    const pages: unknown = await readFile(join(this.lib.dir(id), "pages.json"), "utf8").then(JSON.parse, () => []);
    const text = Array.isArray(pages) ? pages.slice(0, 5).filter((p) => typeof p === "string").join(" ") : "";
    return [...text.replace(/\s+/g, " ").trim()].slice(0, LONGEST_OPENING).join("");
  }

  /** Makes a folder of the reader's, with nothing in it. `shown` says whether the folders the AI made are in sight. */
  async create(name: string, shown: boolean): Promise<void> {
    const wanted = asName(name);
    await this.change(async (kept) => {
      const listed = await this.lib.list();
      for (const other of kept.topics.filter((t) => same(t.name, wanted))) {
        if (inView(kept, other, listed, shown)) throw new Error(`There is already a folder called "${other.name}".`);
        // One of the AI's that is not seen would come back beside the new one under the same name. It is no more: what it had is in no folder, which is where the reader sees it now.
        for (const [doc, at] of Object.entries(kept.docs)) if (at === other.id) delete kept.docs[doc];
        kept.topics = kept.topics.filter((t) => t !== other);
      }
      fresh(kept, wanted).hand = true;
    });
  }

  /** Gives a folder another name. `shown` says whether the folders the AI made are in sight. */
  async rename(id: string, name: string, shown: boolean): Promise<void> {
    const wanted = asName(name);
    await this.change(async (kept) => {
      const topic = known(kept, id);
      const listed = await this.lib.list();
      for (const other of kept.topics.filter((t) => t.id !== id && same(t.name, wanted))) {
        if (inView(kept, other, listed, shown)) throw new Error(`There is already a folder called "${other.name}". Merge the two instead.`);
        // One of the AI's that is not seen (it is put away, or nothing in it is in the library now) would come back beside this one under the same name: the two are one from now on.
        const had = holds(kept, other, listed);
        for (const [doc, at] of Object.entries(kept.docs)) if (at === other.id) kept.docs[doc] = id;
        kept.topics = kept.topics.filter((t) => t !== other);
        // With what the AI had put there, it is the reader's.
        if (had) topic.hand = true;
      }
      topic.name = wanted;
    });
  }

  async setCover(id: string, cover: Topic["cover"]): Promise<void> {
    await this.change((kept) => void (known(kept, id).cover = cover));
  }

  /** Puts all of a folder's documents in another one, which stays whose it was. `shown` says whether the folders the AI made are in sight. */
  async merge(id: string, into: string, shown: boolean): Promise<void> {
    if (id === into) throw new Error("Choose another folder to merge it with.");
    await this.change((kept) => {
      inSight(kept, id, shown);
      inSight(kept, into, shown);
      for (const [doc, topic] of Object.entries(kept.docs)) if (topic === id) kept.docs[doc] = into;
      kept.topics = kept.topics.filter((t) => t.id !== id);
    });
  }

  /**
   * Puts documents in a folder there is, in one called `name` (see `own`), or in none: those the AI then leaves alone.
   * `shown` says whether the folders the AI made are in sight.
   */
  async move(docIds: string[], to: { id: string } | { name: string } | null, shown: boolean): Promise<void> {
    for (const d of docIds) await this.lib.existing(d);
    const under = to && "name" in to ? { name: asName(to.name) } : to;
    await this.change(async (kept) => {
      const topic = !under ? null : "id" in under ? inSight(kept, under.id, shown) : own(kept, under.name, await this.lib.list(), shown);
      const out = new Set(kept.out);
      for (const d of docIds) {
        if (topic) {
          kept.docs[d] = topic.id;
          out.delete(d);
        } else {
          delete kept.docs[d];
          out.add(d);
        }
      }
      kept.out = [...out];
    });
  }

  /** Removes a folder. Its documents stay in the library, in no folder, and the AI leaves them alone. */
  async remove(id: string): Promise<void> {
    await this.change((kept) => {
      known(kept, id);
      const out = new Set(kept.out);
      for (const [doc, at] of Object.entries(kept.docs)) {
        if (at !== id) continue;
        delete kept.docs[doc];
        out.add(doc);
      }
      kept.topics = kept.topics.filter((t) => t.id !== id);
      kept.out = [...out];
    });
  }

  async stopAll(): Promise<void> {
    for (const r of this.runs) {
      r.stopped = true;
      r.stop();
    }
    await this.sorting?.catch(() => {});
  }
}

function asName(v: string): string {
  const name = [...oneLine(v)].slice(0, LONGEST_NAME).join("");
  if (!name) throw new Error("A folder needs a name.");
  return name;
}

/** The order folders are given their colours in: those that differ most come first, and the palest last. Not white: a row of white books looks empty. */
const GIVEN = ["Blue", "Brick", "Sage", "Brown", "Plum", "Charcoal", "Sea", "Rose", "Olive", "Sky", "Mist"].map((name) => COVERS.findIndex((c) => c === name));

/** The colour that the fewest folders have. One of the AI's that has no documents left is not seen, and does not count. */
function freeCover(kept: Kept): number {
  const seen = new Set(Object.values(kept.docs));
  const having = (cover: number) => kept.topics.filter((t) => t.cover === cover && (t.hand || seen.has(t.id))).length;
  return GIVEN.toSorted((a, b) => having(a) - having(b))[0]!;
}

function known(kept: Kept, id: string): KeptTopic {
  const topic = kept.topics.find((t) => t.id === id);
  if (!topic) throw new Error("There is no such folder.");
  return topic;
}

/** A folder the reader can mean. One of the AI's that is put away is not there for them: nothing of theirs is to end up in it unseen. */
function inSight(kept: Kept, id: string, shown: boolean): KeptTopic {
  const topic = known(kept, id);
  if (!topic.hand && !shown) throw new Error("There is no such folder.");
  return topic;
}

function fresh(kept: Kept, name: string): KeptTopic {
  const topic: KeptTopic = { id: `t${kept.next++}`, name, cover: freeCover(kept) };
  kept.topics.push(topic);
  return topic;
}

/** Whether a folder has a document that is in the library now. */
const holds = (kept: Kept, topic: KeptTopic, listed: DocSummary[]): boolean => listed.some((d) => kept.docs[d.id] === topic.id);

/** Whether the reader sees a folder: one of their own always, one of the AI's while those are shown and it has a document. */
const inView = (kept: Kept, topic: KeptTopic, listed: DocSummary[], shown: boolean): boolean => topic.hand === true || (shown && holds(kept, topic, listed));

/**
 * The folder the reader means by a name. One of that name that is in sight takes what is put in it as it is. One of
 * the AI's that is out of sight (it has emptied, or those are put away) is the reader's from now on, under the name as
 * they wrote it, so that no second folder of that name comes back beside it. With none, a new one of theirs.
 */
function own(kept: Kept, name: string, listed: DocSummary[], shown: boolean): KeptTopic {
  const called = kept.topics.filter((t) => same(t.name, name));
  const seen = called.find((t) => inView(kept, t, listed, shown));
  if (seen) return seen;
  const topic = called.find((t) => holds(kept, t, listed)) ?? called[0] ?? fresh(kept, name);
  topic.name = name;
  topic.hand = true;
  return topic;
}

/**
 * Puts documents where the AI said: in a folder there is, or in one of a name, made when there is none. A folder the
 * reader made is not the AI's to add to, with documents or without: what it meant for one is then left out of sorting
 * for good (`out`), so that it is not asked about again and again, or is left where it is (`stay`). In one that has
 * gone meanwhile nothing is put.
 */
function byAi(kept: Kept, under: { id: string } | { name: string }, docs: string[], listed: DocSummary[], otherwise: "out" | "stay"): void {
  if (docs.length === 0) return;
  const called = "id" in under ? kept.topics.filter((t) => t.id === under.id) : kept.topics.filter((t) => same(t.name, under.name));
  if ("id" in under && called.length === 0) return;
  if (called.some((t) => t.hand)) {
    if (otherwise === "out") kept.out.push(...docs.filter((d) => !kept.out.includes(d)));
    return;
  }
  // Of several of one name (an earlier version could keep an emptied one beside another), the one that is seen.
  const topic = called.find((t) => holds(kept, t, listed)) ?? called[0] ?? fresh(kept, (under as { name: string }).name);
  for (const d of docs) kept.docs[d] = topic.id;
}

const topicsOf = (kept: Kept, docs: DocSummary[]): Topic[] => kept.topics.map((t) => ({ ...t, docs: docs.filter((d) => kept.docs[d.id] === t.id).map((d) => d.id) })).filter((t) => t.hand || t.docs.length > 0).toSorted(byName);

const told = (topics: Topic[], docs: DocSummary[]): SortingRequest["topics"] => topics.map((t) => ({ id: t.id, name: t.name, count: t.docs.length, some: docs.filter((d) => t.docs.includes(d.id)).slice(0, SOME).map((d) => d.title) }));
