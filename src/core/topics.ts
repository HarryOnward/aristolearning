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
/** How many titles of a topic the AI is shown, to know what the reader means by its name. */
const SOME = 4;

type KeptTopic = Omit<Topic, "docs">;

/**
 * Which topic each document is under, as kept in the library's folder. A document that has gone keeps its entry, so
 * that it is back in its place when it is taken out of the Trash.
 */
interface Kept {
  version: 1;
  /** The number the next topic gets. None is used twice: a reply still on its way may name one that has gone. */
  next: number;
  topics: KeptTopic[];
  docs: Record<string, string>;
}

/** Documents that belong together, by their numbers in the request: under a topic there is, or a new name. */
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
 * The library sorted into topics, each document under one. An AI sorts what has no topic yet; what has one is never
 * moved by it, so that a document stays where the reader found it, and the reader changes whatever they like.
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
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, next: 1, topics: [], docs: {} };
      throw e;
    }
    try {
      const kept = JSON.parse(text) as Kept;
      if (kept.version === 1 && Number.isInteger(kept.next) && Array.isArray(kept.topics) && kept.docs && typeof kept.docs === "object") {
        // One kept before topics had colours gets its own, the same at every reading until it is written.
        for (const t of kept.topics) if (t.cover !== "mixed" && !isCover(t.cover)) t.cover = freeCover(kept);
        return kept;
      }
    } catch {
      // Said below, as for one that is not what it should be.
    }
    throw new Error(`The topics of this library could not be read. They are in the file ${file}; if it cannot be mended, move it away and the library can be sorted afresh.`);
  }

  /** Changes what is kept, one change after another. */
  private change<T>(how: (kept: Kept) => T | Promise<T>): Promise<T> {
    return locked(join(this.lib.root, FILE), async () => {
      const kept = await this.load();
      const out = await how(kept);
      await writeWhole(join(this.lib.root, FILE), JSON.stringify(kept, null, 2) + "\n");
      return out;
    });
  }

  /** The topics that have documents, in the order of their names, and how many documents are still to be sorted. */
  async view(): Promise<{ topics: Topic[]; left: number }> {
    const [kept, docs] = await Promise.all([this.load(), this.lib.list()]);
    return { topics: topicsOf(kept, docs), left: this.waiting(kept, docs).length };
  }

  private waiting(kept: Kept, docs: DocSummary[]): DocSummary[] {
    const whole = docs.filter((d) => !d.broken);
    if (whole.length < FEWEST_TO_SORT && !docs.some((d) => kept.docs[d.id])) return [];
    return whole.filter((d) => !kept.docs[d.id] && !this.tried.has(d.id));
  }

  /** Has an AI sort the documents that have no topic, a hundred at most. With `again`, also those it left out before. */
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
    const groups = await this.ask(providerId, batch, { total: docs.length, topics: told(topicsOf(kept, docs), docs) });
    await this.change((now) => {
      // Whatever the reader has decided meanwhile stands.
      for (const g of groups) place(now, g, g.docs.map((n) => batch[n - 1]!.id).filter((id) => !now.docs[id]));
    });
  }

  /** Has an AI split a topic into narrower ones. */
  async split(id: string, providerId: string): Promise<void> {
    const [kept, docs] = await Promise.all([this.load(), this.lib.list()]);
    const all = topicsOf(kept, docs);
    const topic = all.find((t) => t.id === id);
    if (!topic) throw new Error("There is no such topic.");
    const inside = docs.filter((d) => topic.docs.includes(d.id) && !d.broken);
    const groups = await this.ask(providerId, inside, { total: docs.length, topics: told(all.filter((t) => t !== topic), docs), splitting: topic.name });
    const named = groups.filter((g): g is Group & { name: string } => "name" in g);
    if (named.length < 2) throw new Error("The AI found no good way to split this topic: its documents belong together.");
    await this.change((now) => {
      // Only what is still in the topic is moved out of it.
      for (const g of named) if (!same(g.name, topic.name)) place(now, g, g.docs.map((n) => inside[n - 1]!.id).filter((d) => now.docs[d] === id));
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

  async rename(id: string, name: string): Promise<void> {
    const wanted = asName(name);
    await this.change((kept) => {
      const topic = known(kept, id);
      const other = kept.topics.find((t) => t.id !== id && same(t.name, wanted));
      // One whose documents have all gone is not seen, and is not in the way.
      if (other && Object.values(kept.docs).includes(other.id)) throw new Error(`There is already a topic called "${other.name}". Merge the two instead.`);
      topic.name = wanted;
    });
  }

  async setCover(id: string, cover: Topic["cover"]): Promise<void> {
    await this.change((kept) => void (known(kept, id).cover = cover));
  }

  /** Puts all of a topic's documents under another one. */
  async merge(id: string, into: string): Promise<void> {
    if (id === into) throw new Error("Choose another topic to merge it with.");
    await this.change((kept) => {
      known(kept, id);
      known(kept, into);
      for (const [doc, topic] of Object.entries(kept.docs)) if (topic === id) kept.docs[doc] = into;
      kept.topics = kept.topics.filter((t) => t.id !== id);
    });
  }

  /** Puts a document under a topic there is, or under one called `name`, which is made when there is none. */
  async move(docId: string, to: { id: string } | { name: string }): Promise<void> {
    await this.lib.existing(docId);
    const under = "name" in to ? { name: asName(to.name) } : to;
    await this.change((kept) => {
      if ("id" in under) known(kept, under.id);
      place(kept, under, [docId]);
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
  if (!name) throw new Error("A topic needs a name.");
  return name;
}

/** The order topics are given their colours in: those that differ most come first, and the palest last. Not white: a row of white books looks empty. */
const GIVEN = ["Blue", "Brick", "Sage", "Brown", "Plum", "Charcoal", "Sea", "Rose", "Olive", "Sky", "Mist"].map((name) => COVERS.findIndex((c) => c === name));

/** The colour that the fewest topics have. One that has no documents left is not seen, and does not count. */
function freeCover(kept: Kept): number {
  const seen = new Set(Object.values(kept.docs));
  const having = (cover: number) => kept.topics.filter((t) => t.cover === cover && seen.has(t.id)).length;
  return GIVEN.toSorted((a, b) => having(a) - having(b))[0]!;
}

function known(kept: Kept, id: string): KeptTopic {
  const topic = kept.topics.find((t) => t.id === id);
  if (!topic) throw new Error("There is no such topic.");
  return topic;
}

/** Puts documents under a topic, making it when it is new. Under one that has gone meanwhile nothing is put. */
function place(kept: Kept, under: { id: string } | { name: string }, docs: string[]): void {
  if (docs.length === 0) return;
  let topic = "id" in under ? kept.topics.find((t) => t.id === under.id) : kept.topics.find((t) => same(t.name, under.name));
  if (!topic) {
    if ("id" in under) return;
    topic = { id: `t${kept.next++}`, name: under.name, cover: freeCover(kept) };
    kept.topics.push(topic);
  }
  for (const d of docs) kept.docs[d] = topic.id;
}

const topicsOf = (kept: Kept, docs: DocSummary[]): Topic[] => kept.topics.map((t) => ({ ...t, docs: docs.filter((d) => kept.docs[d.id] === t.id).map((d) => d.id) })).filter((t) => t.docs.length > 0).toSorted(byName);

const told = (topics: Topic[], docs: DocSummary[]): SortingRequest["topics"] => topics.map((t) => ({ id: t.id, name: t.name, count: t.docs.length, some: docs.filter((d) => t.docs.includes(d.id)).slice(0, SOME).map((d) => d.title) }));
