import { GROUND, alike, askings, hasPlace, isLong, widthOf, moved, type Asking } from "../shared/map";
import { join } from "node:path";
import type { CollectionRecord, Core, DocRecord, Level, MapUpdate, Move, PointId, Remark, Standing } from "../shared/types";
import { keyOf } from "./ask";
import { Collections } from "./collections";
import { objectIn } from "./json";
import type { Library } from "./library";
import { ready, replyOf, type Run } from "./providers/reply";
import type { PlacingRequest, Provider } from "./providers/types";
import { loadCollection, loadRecord, locked, saveRecord, setRemark, setSaid, setStandings } from "./record";

const LONGEST_NEXT = 300;
const LONGEST_GIST = 400;
const LONGEST_REST = 200;
const MOST_RESTS = 5;
const LONGEST_REMARK = 400;
/** A line of the overview, in letters; a Chinese character is as wide as two. */
const LONGEST_NAME = 28;

const line = (v: unknown, longest: number): string => {
  const text = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return text.length <= longest ? text : "";
};

const bare = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** What the answers come down to, in what an AI wrote back when it was asked to place their questions. What says nothing is left out. */
export function parseCores(text: string, all: Asking[], wanted: PointId[]): Record<PointId, Core> {
  const value = objectIn(text) as { places?: unknown } | null;
  const out: Record<PointId, Core> = {};
  if (!Array.isArray(value?.places)) return out;
  for (const entry of value.places as unknown[]) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const id = String(e["id"] ?? "");
    const asked = all.find((a) => a.id === id);
    if (!asked || !wanted.includes(id) || e["kind"] === "same") continue;
    const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
    const gist = line(e["gist"], LONGEST_GIST);
    const rests = list(e["rests"]).map((r) => line(r, LONGEST_REST)).filter(Boolean).slice(0, MOST_RESTS);
    if (!gist && rests.length === 0) continue;
    const short = isLong(asked.turn.question) ? line(e["short"], LONGEST_GIST) : "";
    const named = line(e["name"], LONGEST_NAME).replace(/[.。]$/, "");
    const name = widthOf(named) <= LONGEST_NAME ? named : "";
    // That one was asked about the other is drawn already, and says nothing of a shared idea.
    const over = asked.turn.about ?? String(e["under"] ?? "");
    const alike = [...new Set(list(e["alike"]).map(String))].filter((other) => other !== id && other !== over && all.some((a) => a.id === other));
    const wrong = String(e["corrects"] ?? "");
    const corrects = all.slice(0, all.indexOf(asked)).some((a) => a.id === wrong) ? wrong : null;
    const stance = e["stance"] === "objects" || e["stance"] === "holds" ? e["stance"] : null;
    // Quoted as theirs, so it has to be: anything else was made up for them.
    const theirs = stance ? line(e["view"], LONGEST_GIST) : "";
    const view = bare(theirs) && bare(asked.turn.question).includes(bare(theirs)) ? theirs : "";
    out[id] = { gist, rests, ...(stance ? { stance } : {}), ...(view ? { view } : {}), ...(alike.length > 0 ? { alike } : {}), ...(corrects ? { corrects } : {}), ...(short && !isLong(short) ? { short } : {}), ...(name ? { name } : {}) };
  }
  return out;
}

/**
 * The places in what an AI wrote back, for the questions it was asked to place. Each is checked, and one that does not
 * make sense is left out: that question stays unplaced, rather than being put where the app guesses it belongs.
 */
export function parsePlaces(text: string, all: Asking[], wanted: PointId[]): Record<PointId, Standing> {
  const value = objectIn(text) as { places?: unknown } | null;
  const out: Record<PointId, Standing> = {};
  if (!Array.isArray(value?.places)) return out;
  const standing = (id: PointId) => out[id] ?? all.find((a) => a.id === id)?.turn.stands;
  const explaining = new Set<PointId>();
  const loose = new Set<PointId>();
  const doubting = new Set<PointId>();
  for (const entry of value.places as unknown[]) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const id = String(e["id"] ?? "");
    const at = all.findIndex((a) => a.id === id);
    if (!wanted.includes(id) || at < 0) continue;
    const asked = all[at]!;
    if (e["kind"] === "same") {
      // Only of the answer just before it, which one asked from the map need not be about.
      if (asked.i > 0 && (!asked.turn.about || asked.turn.about === ownerOf(all, asked.n, asked.i, standing))) out[id] = { same: true, by: "ai" };
      continue;
    }
    const level = e["level"];
    if (!Number.isInteger(level) || (level as number) < 0 || (level as number) > GROUND) continue;
    // One that was offered under an answer goes on from that answer: the reader saw it there.
    const offered = asked.turn.about ? undefined : all.slice(0, at).findLast((a) => {
      const its = standing(a.id);
      return its && hasPlace(its) && its.next !== undefined && alike(its.next, asked.turn.question);
    });
    const written = asked.turn.about ?? offered?.id ?? (e["under"] === null || e["under"] === undefined ? null : String(e["under"]));
    const over = all.slice(0, at).find((a) => a.id === written);
    if (written !== null && !over) continue;
    // Typed beneath an answer, it goes on from there: the reader saw it asked there, and would look for it there.
    const strays = over !== undefined && !asked.turn.about && asked.i > 0 && over.n !== asked.n;
    const named = strays ? ownerOf(all, asked.n, asked.i, standing) : written;
    const next = typeof e["next"] === "string" ? e["next"].replace(/\s+/g, " ").trim() : "";
    if (e["stance"] === "objects") doubting.add(id);
    if (e["explains"] === true && named !== null && !strays) explaining.add(id);
    // Asked afresh, it was asked of the text, whatever it has in common with an earlier one.
    if (asked.i === 0 && !asked.turn.about && !offered && named !== null) loose.add(id);
    // Typed beneath an answer, it was led to by that: standing alone, it would seem to have come from nowhere.
    const under = named ?? (asked.i > 0 ? ownerOf(all, asked.n, asked.i, standing) : null);
    out[id] = { level: level as Level, under, by: "ai", ...(next && next.length <= LONGEST_NEXT && level !== GROUND ? { next } : {}) };
  }
  // A question about one that turned out to be part of another is about that other.
  for (const s of Object.values(out)) {
    while ("under" in s && s.under !== null) {
      const over = standing(s.under);
      if (!over || !("same" in over)) break;
      const { n, i }: Asking = all.find((a) => a.id === s.under)!;
      s.under = ownerOf(all, n, i, standing);
    }
  }
  // What gives the reason for an answer lies deeper than that answer: this is what the levels mean, whatever was written.
  for (const { id } of all) {
    const s = out[id];
    const over = s && hasPlace(s) && explaining.has(id) && s.under !== null ? standing(s.under) : undefined;
    if (s && hasPlace(s) && hasPlace(over) && s.level <= over.level) s.level = Math.min(over.level + 1, GROUND) as Level;
    // A doubt does not ask what the text says but whether it holds, and one about an answer goes at least as far as that.
    const pressed = s && hasPlace(s) && s.under !== null ? standing(s.under) : undefined;
    if (s && hasPlace(s) && doubting.has(id)) s.level = Math.max(s.level, 1, hasPlace(pressed) ? pressed.level : 1) as Level;
    // One that the map offered was shown a step further down, and stays where the reader saw it.
    const from = s && hasPlace(s) && s.under !== null ? standing(s.under) : undefined;
    if (s && hasPlace(s) && hasPlace(from) && from.next && alike(from.next, all.find((a) => a.id === id)!.turn.question)) s.level = Math.min(from.level + 1, GROUND) as Level;
    // Such a one is joined to an earlier answer only where it goes further down from there.
    const above = s && hasPlace(s) && s.under !== null ? standing(s.under) : undefined;
    if (s && hasPlace(s) && hasPlace(above) && loose.has(id) && s.level <= above.level) s.under = null;
    if (s && hasPlace(s) && s.level === GROUND) delete s.next;
  }
  return out;
}

/** The question that a follow-up with no place of its own is part of: the nearest one before it, in the same exchange, that has one. */
function ownerOf(all: Asking[], n: number, i: number, standing: (id: PointId) => Standing | undefined): PointId {
  for (let k = i - 1; k > 0; k--) {
    const before = all.find((a) => a.n === n && a.i === k);
    if (before && !("same" in (standing(before.id) ?? {}))) return before.id;
  }
  return String(n);
}

/** How the reader's words compare with an answer, in what an AI wrote back when it was asked; null when it did not say. */
export function parseRemark(text: string, rests: readonly string[] = []): Remark | null {
  const value = objectIn(text) as { is?: unknown; say?: unknown; yours?: unknown; given?: unknown; also?: unknown } | null;
  const numbers = Array.isArray(value?.given) && rests.length > 0 ? new Set<unknown>(value.given) : null;
  const others = (Array.isArray(value?.also) ? value.also : []).flatMap((a) => line(a, LONGEST_REMARK) || []).slice(0, 2);
  const given = { ...(numbers ? { given: rests.filter((_r, i) => numbers.has(i + 1)) } : {}), ...(others.length > 0 ? { also: others } : {}) };
  const yours = line(value?.yours, LONGEST_REMARK);
  if (value?.is === "fits") return { is: "fits", ...(yours ? { yours } : {}), ...given };
  const say = line(value?.say, LONGEST_REMARK);
  return (value?.is === "differs" || value?.is === "missing" || value?.is === "objects") && say ? { is: value.is, text: say, ...given } : null;
}

/** News of a map, before it is said whose. */
type News = { type: "placing" } | { type: "placed"; stands: Record<PointId, Standing>; cores?: Record<PointId, Core> } | { type: "failed"; message: string };

/**
 * Has a provider say where questions stand on the map: how deep each goes, and which earlier answer it is about. It is
 * a small request, apart from the answer. What the reader has decided is told to the AI and never changed by it.
 */
export class PlaceService {
  /** One after another for each document or collection: where a question stands depends on where those before it do. */
  private readonly queues = new Map<string, Promise<void>>();
  private readonly runs = new Set<Run>();
  private readonly cols: Collections;

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
  ) {
    this.cols = new Collections(lib);
  }

  /** Where the questions of a document, or of a collection, are kept, and how they are read from there. */
  private record(id: string, collection: boolean): { dir: string; load: () => Promise<DocRecord | CollectionRecord> } {
    const dir = collection ? this.cols.dir(id) : this.lib.dir(id);
    return { dir, load: () => (collection ? loadCollection(dir) : loadRecord(dir)) };
  }

  /**
   * Places the questions named, or, with null, all that have no place, and has what their answers come down to written.
   * One that has a place keeps it, whoever put it there, and is only given the rest. Resolves when done; `emit` is told how it went.
   */
  private closed = false;

  place(docId: string, ids: PointId[] | null, providerId: string, emit: (u: MapUpdate) => void, collection = false): Promise<void> {
    const key = keyOf(docId, collection);
    const tell = (u: News) => emit({ docId, ...(collection ? { collection: true as const } : {}), ...u });
    const run: Run = { stop: () => {}, stopped: this.closed };
    this.runs.add(run);
    const work = (this.queues.get(key) ?? Promise.resolve())
      .then(() => this.begin(docId, collection, ids, providerId, tell, run))
      .catch((e: unknown) => {
        if (!run.stopped) tell({ type: "failed", message: e instanceof Error ? e.message : String(e) });
      })
      .finally(() => this.runs.delete(run));
    this.queues.set(key, work);
    void work.then(() => this.queues.get(key) === work && this.queues.delete(key));
    return work;
  }

  private async begin(docId: string, collection: boolean, ids: PointId[] | null, providerId: string, tell: (u: News) => void, run: Run): Promise<void> {
    const provider = this.provider(providerId);
    const { dir, load } = this.record(docId, collection);
    const rec = await load();
    const all = askings(rec.questions);
    const wanted = all.filter((a) => (ids ? ids.includes(a.id) : !a.turn.stands)).map((a) => a.id);
    if (wanted.length === 0 || run.stopped) return;
    await ready(provider);
    if (run.stopped) return;
    const documents = collection ? (await this.cols.view(docId)).sources.filter((s) => !s.removed).map((s) => s.title) : null;
    if (run.stopped) return;
    tell({ type: "placing" });
    const without = (id: PointId) => !all.find((a) => a.id === id)!.turn.stands;
    const ask = async (ids: PointId[]) => {
      const text = await replyOf(provider, { cwd: dir, textFile: null, anchor: null, pageText: null, thread: [], question: "", placing: request(rec, documents, all, ids) }, run);
      return { places: parsePlaces(text, all, ids), cores: parseCores(text, all, ids) };
    };
    let found = await ask(wanted);
    // Now and then a reply cannot be read, or passes one over: that is asked for once more before the reader hears of it.
    const left = wanted.filter((id) => without(id) && !found.places[id]);
    if (left.length > 0) {
      const more = await ask(left).catch(() => null);
      if (run.stopped) return;
      if (more) found = { places: { ...found.places, ...more.places }, cores: { ...found.cores, ...more.cores } };
    }
    const { places } = found;
    const { stands, cores } = await locked(dir, async () => {
      const now = await load();
      // A question that was taken away leaves its number to the next one.
      const here = askings(now.questions).filter((a) => all.some((b) => b.id === a.id && b.turn.asked === a.turn.asked));
      const stands = keep(here, places);
      const cores = Object.fromEntries(Object.entries(found.cores).filter(([id]) => here.some((a) => a.id === id)));
      if (Object.keys(stands).length + Object.keys(cores).length > 0) await saveRecord(dir, setStandings(now, stands, cores));
      return { stands, cores };
    });
    tell({ type: "placed", stands, ...(Object.keys(cores).length > 0 ? { cores } : {}) });
    const summed = wanted.filter((id) => !without(id));
    if (summed.length === wanted.length && summed.some((id) => !cores[id])) throw new Error(summed.length === 1 ? "The AI did not say what the answer rests on." : "The AI did not say what some of the answers rest on.");
    if (wanted.some((id) => without(id) && !places[id])) throw new Error(wanted.length === 1 ? "The AI did not say where that question belongs." : "The AI did not say where some of the questions belong.");
  }

  /** Puts a question where the reader says it belongs. */
  async move(docId: string, id: PointId, move: Move, collection = false): Promise<Standing> {
    const { dir, load } = this.record(docId, collection);
    return locked(dir, async () => {
      const rec = await load();
      const stands = moved(askings(rec.questions), id, move);
      await saveRecord(dir, setStandings(rec, { [id]: stands }));
      return stands;
    });
  }

  /** Keeps what the reader said of an answer in their own words; with none, takes that away. */
  async say(docId: string, id: PointId, text: string, collection = false): Promise<void> {
    const { dir, load } = this.record(docId, collection);
    await locked(dir, async () => saveRecord(dir, setSaid(await load(), id, text)));
  }

  /** Has the AI hold what the reader said against the answer. What it says is kept, unless the words were changed meanwhile: then it is null. */
  async compare(docId: string, id: PointId, providerId: string, collection = false): Promise<Remark | null> {
    const run: Run = { stop: () => {}, stopped: false };
    this.runs.add(run);
    try {
      const provider = this.provider(providerId);
      const { dir, load } = this.record(docId, collection);
      const all = askings((await load()).questions);
      const from = all.find((a) => a.id === id);
      const turn = from?.turn;
      if (!turn) throw new Error(`There is no question ${id} here.`);
      const { said } = turn;
      if (!said) throw new Error("Nothing has been said about that answer yet.");
      await ready(provider);
      if (run.stopped) throw new Error("Stopped.");
      const about = all.find((a) => a.id === turn.about)?.turn.question;
      const later = all.filter(({ id: other, n, i, turn: { asked, stands, core } }) => {
        // One that only wanted the same answer again says nothing new.
        if (other === id || asked < turn.asked || (stands && "same" in stands)) return false;
        return (n === from.n && i > from.i) || stands?.under === id || core?.corrects === id;
      });
      const since = later.map(({ turn: t }) => ({ question: t.question, answer: t.answer }));
      const comparing = { ...(about ? { about } : {}), question: turn.question, answer: turn.answer, rests: turn.core?.rests ?? [], ...(since.length > 0 ? { since } : {}), said };
      const sources = collection ? (await this.cols.forAsking(docId)).sources : null;
      const rec = await load();
      const textFile = "hasText" in rec && rec.hasText ? join(dir, "text.txt") : null;
      const remark = parseRemark(await replyOf(provider, { cwd: dir, textFile, ...(sources ? { sources } : {}), anchor: null, pageText: null, thread: [], question: "", comparing }, run), comparing.rests);
      if (!remark) throw new Error("The AI did not say how your words compare with the answer.");
      return await locked(dir, async () => {
        const now = await load();
        if (askings(now.questions).find((a) => a.id === id)?.turn.said !== said) return null;
        await saveRecord(dir, setRemark(now, id, remark));
        return remark;
      });
    } finally {
      this.runs.delete(run);
    }
  }

  private provider(id: string): Provider {
    const provider = Object.hasOwn(this.providers, id) ? this.providers[id] : undefined;
    if (!provider) throw new Error(`There is no AI provider called "${id}".`);
    return provider;
  }

  /** Stops every request, for good; nothing more is kept. */
  async stopAll(): Promise<void> {
    this.closed = true;
    for (const r of this.runs) {
      r.stopped = true;
      r.stop();
    }
    await Promise.all(this.queues.values());
  }
}

/** What of the AI's places may be kept, given the record as it is now. One that has a place stays there: the reader may have decided meanwhile, and what they know their way about must not move. The deeper question offered there keeps its words too. */
function keep(all: Asking[], places: Record<PointId, Standing>): Record<PointId, Standing> {
  const out: Record<PointId, Standing> = {};
  for (const a of all) {
    const made = places[a.id];
    if (!made) continue;
    const now = a.turn.stands;
    if (!now) out[a.id] = made;
    else if (hasPlace(now) && hasPlace(made) && now.level !== GROUND && !now.next && made.next) out[a.id] = { ...now, next: made.next };
  }
  return out;
}

function request(rec: DocRecord | CollectionRecord, documents: string[] | null, all: Asking[], wanted: PointId[]): PlacingRequest {
  return {
    title: rec.title,
    ...(documents ? { documents } : {}),
    wanted,
    questions: all.map((a) => ({
      id: a.id,
      question: a.turn.question,
      answer: a.turn.answer,
      ...(a.i > 0 ? { follows: a.i === 1 ? String(a.n) : `${a.n}.${a.i - 1}` } : {}),
      ...(a.turn.about ? { about: a.turn.about } : {}),
      ...(a.turn.stands ? { stands: a.turn.stands } : {}),
    })),
  };
}
