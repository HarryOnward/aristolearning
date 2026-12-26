import { rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readWhole, writeWhole } from "./files";
import { idOf, reworded, withCores, withStandings } from "../shared/map";
import type { Anchor, Box, CollectionRecord, Core, DocRecord, Mine, Note, NoteChange, NoteInput, Place, PointId, Question, Remark, Standing, Turn } from "../shared/types";
import { renderMarkdown } from "./markdown";

export class RecordError extends Error {
  override name = "RecordError";
  constructor(
    readonly code: "missing" | "corrupt",
    message: string,
  ) {
    super(message);
  }
}

function isRecord(v: unknown): v is DocRecord {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const r = v as Partial<DocRecord>;
  return r.version === 1 && Array.isArray(r.questions);
}

function isCollection(v: unknown): v is CollectionRecord {
  return isRecord(v) && Array.isArray((v as Partial<CollectionRecord>).sources);
}

/** Reads a document's `record.json`. Never writes: a file that cannot be used is reported and left exactly as it is. */
export const loadRecord = (dir: string): Promise<DocRecord> => load(dir, isRecord, "record");

/** Reads a collection's `record.json`, as `loadRecord` does a document's. */
export const loadCollection = (dir: string): Promise<CollectionRecord> => load(dir, isCollection, "collection record");

async function load<R>(dir: string, ok: (v: unknown) => v is R, what: string): Promise<R> {
  const file = join(dir, "record.json");
  let text: string;
  try {
    text = await readWhole(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new RecordError("missing", `There is no record file in ${dir}.`);
    throw e;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RecordError("corrupt", `The record file ${file} is not valid JSON. It was left unchanged.`);
  }
  if (!ok(value)) throw new RecordError("corrupt", `The record file ${file} is not a version 1 ${what}. It was left unchanged.`);
  return value;
}

const queues = new Map<string, Promise<void>>();

/**
 * Runs `work` when nothing else is writing the record in `dir`. Whatever reads a record in order to write it
 * back (an answer arriving, a rename) does so in here, so that one never undoes or trips over the other.
 */
export function locked<T>(dir: string, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(dir) ?? Promise.resolve()).then(work);
  const tail = run.then(
    () => {},
    () => {},
  );
  queues.set(dir, tail);
  void tail.then(() => queues.get(dir) === tail && queues.delete(dir));
  return run;
}

/** Writes the record, then refreshes the Markdown copy. */
export async function saveRecord(dir: string, rec: DocRecord | CollectionRecord): Promise<void> {
  await writeWhole(join(dir, "record.json"), JSON.stringify(rec, null, 2) + "\n");
  // Only a copy, for reading elsewhere: put in place whole, so that nobody reads half of it, and tried once. When it cannot
  // be written (another program holds it) the record is saved all the same, and the next save writes it.
  const [copy, made] = [join(dir, "record.md"), join(dir, `record.md.${process.pid}.tmp`)];
  await writeFile(made, renderMarkdown(rec), "utf8")
    .then(() => rename(made, copy))
    .catch(() => rm(made, { force: true }).catch(() => {}));
}

function newTurn(question: string, provider: string, now: Date): Turn {
  return { question, answer: "", status: "stopped", provider, asked: now.toISOString() };
}

/** Anything that questions are asked of: a document, or a collection of them. */
type Asked = { questions: Question[] };

function mapQuestion<R extends Asked>(rec: R, n: number, change: (q: Question) => Question): R {
  if (!rec.questions.some((q) => q.n === n)) throw new Error(`There is no question ${n} here.`);
  return { ...rec, questions: rec.questions.map((q) => (q.n === n ? change(q) : q)) };
}

export function addQuestion<R extends Asked>(rec: R, anchor: Anchor | null, question: string, provider: string, now: Date, { boxes, at, suggested }: { boxes?: Box[] | undefined; at?: Place | undefined; suggested?: boolean } = {}): { rec: R; n: number } {
  const n = rec.questions.reduce((max, q) => Math.max(max, q.n), 0) + 1;
  return { rec: { ...rec, questions: [...rec.questions, { n, anchor, turns: [newTurn(question, provider, now)], ...(anchor && boxes?.length ? { boxes } : {}), ...(!anchor && at ? { at } : {}), ...(suggested ? { suggested: true as const } : {}) }] }, n };
}

/** Adds a note of the reader's own. Refuses one with neither a passage nor words. */
export function addNote(rec: DocRecord, input: NoteInput, now: Date, sentence: string | null = null): { rec: DocRecord; note: Note } {
  const text = input.text.trim();
  if (!input.anchor && !text) throw new Error("A note needs a passage or some words.");
  const notes = rec.notes ?? [];
  const note: Note = { id: notes.reduce((max, n) => Math.max(max, n.id), 0) + 1, anchor: input.anchor, boxes: input.anchor ? input.boxes : [], text, ...(input.anchor && input.color ? { color: input.color } : {}), ...(input.anchor && sentence ? { sentence } : {}), ...(!input.anchor && input.at ? { at: input.at } : {}), made: now.toISOString() };
  return { rec: { ...rec, notes: [...notes, note] }, note };
}

/** Changes the reader's words on a note, its colour, or both. A highlight may be left with no words; a note with no passage may not. */
export function editNote(rec: DocRecord, id: number, change: NoteChange): { rec: DocRecord; note: Note } {
  const old = (rec.notes ?? []).find((n) => n.id === id);
  if (!old) throw new Error(`This document has no note ${id}.`);
  // Words the reader has changed are theirs: what they wrote before an AI set it out is kept no longer.
  const { wrote: _wrote, ...theirs } = old;
  const note: Note = { ...(change.text !== undefined ? theirs : old), ...(change.text !== undefined ? { text: change.text.trim() } : {}), ...(change.color && old.anchor ? { color: change.color } : {}) };
  if (!note.anchor && !note.text) throw new Error("A note needs a passage or some words.");
  return { rec: { ...rec, notes: (rec.notes ?? []).map((n) => (n.id === id ? note : n)) }, note };
}

/** Puts what an AI set out of a note in its place, and keeps the reader's words beside it. Null when the note is gone or no longer says `wrote`. */
export function setOutNote(rec: DocRecord, id: number, wrote: string, text: string): { rec: DocRecord; note: Note } | null {
  const old = (rec.notes ?? []).find((n) => n.id === id);
  if (!old || old.text !== wrote) return null;
  const note: Note = { ...old, text, wrote };
  return { rec: { ...rec, notes: rec.notes!.map((n) => (n.id === id ? note : n)) }, note };
}

export function removeNote(rec: DocRecord, id: number): DocRecord {
  const notes = rec.notes ?? [];
  if (!notes.some((n) => n.id === id)) throw new Error(`This document has no note ${id}.`);
  return { ...rec, notes: notes.filter((n) => n.id !== id) };
}

/** Puts a removed note back as it was, where it was. Its number may have been given to another since; it then gets a new one. */
export function restoreNote(rec: DocRecord, removed: Note): { rec: DocRecord; note: Note } {
  const notes = rec.notes ?? [];
  const note = notes.some((n) => n.id === removed.id) ? { ...removed, id: Math.max(...notes.map((n) => n.id)) + 1 } : removed;
  return { rec: { ...rec, notes: [...notes, note].sort((a, b) => a.id - b.id) }, note };
}

/** Adds a follow-up to question `n`. `about` names the question whose answer it is asked about, when that is known. */
export function addFollowUp<R extends Asked>(rec: R, n: number, question: string, provider: string, now: Date, about?: PointId): R {
  if (about !== undefined && !rec.questions.some((q) => q.turns.some((_t, i) => idOf(q.n, i) === about))) throw new Error(`There is no question ${about} here.`);
  return mapQuestion(rec, n, (q) => ({ ...q, turns: [...q.turns, { ...newTurn(question, provider, now), ...(about !== undefined ? { about } : {}) }] }));
}

/** A question that was taken away, with what is needed to put it back as it was. */
export interface RemovedQuestion {
  question: Question;
  /** The questions that stood under one of its answers, and which answer each stood under. */
  under: Record<PointId, PointId>;
  /** The questions said to share an idea with one of its answers, and which of them. */
  alike: Record<PointId, PointId[]>;
  /** The questions whose answers put one of its answers right, and which. */
  corrects?: Record<PointId, PointId>;
}

const sharing = ({ alike: _was, ...core }: Core, alike: PointId[]): Core => ({ ...core, ...(alike.length > 0 ? { alike } : {}) });

const correcting = ({ corrects: _was, ...core }: Core, corrects: PointId | null): Core => ({ ...core, ...(corrects ? { corrects } : {}) });

const ownIds = (q: Question) => new Set(q.turns.map((_t, i) => idOf(q.n, i)));

/** What one of a question's answers stands under, outside that question: where a line through it goes on once it is gone. */
function beyond(q: Question, id: PointId | null): PointId | null {
  const own = ownIds(q);
  let at = id;
  for (let steps = 0; at !== null && own.has(at) && steps <= q.turns.length; steps++) {
    const stands = q.turns.find((_t, i) => idOf(q.n, i) === at)?.stands;
    at = stands && "under" in stands ? stands.under : null;
  }
  return at !== null && own.has(at) ? null : at;
}

/** Takes question `n` away, follow-ups and all. What stood under one of its answers on the map then stands under what that answer stood under. */
export function removeQuestion<R extends Asked>(rec: R, n: number): { rec: R; removed: RemovedQuestion } {
  const question = rec.questions.find((q) => q.n === n);
  if (!question) throw new Error(`There is no question ${n} here.`);
  const own = ownIds(question);
  const under: Record<PointId, PointId> = {};
  const alike: Record<PointId, PointId[]> = {};
  const corrects: Record<PointId, PointId> = {};
  const questions = rec.questions
    .filter((q) => q.n !== n)
    .map((q) => ({
      ...q,
      turns: q.turns.map((whole, i) => {
        const wrong = whole.core?.corrects;
        const its = wrong !== undefined && own.has(wrong);
        if (its) corrects[idOf(q.n, i)] = wrong;
        const turn = its ? { ...whole, core: correcting(whole.core!, null) } : whole;
        const gone = turn.core?.alike?.filter((id) => own.has(id)) ?? [];
        // Its number may be given to another question, which must not be taken for it.
        if (gone.length > 0) alike[idOf(q.n, i)] = gone;
        const t = gone.length > 0 ? { ...turn, core: sharing(turn.core!, turn.core!.alike!.filter((id) => !own.has(id))) } : turn;
        const s = t.stands;
        if (!s || !("under" in s) || s.under === null || !own.has(s.under)) return t;
        under[idOf(q.n, i)] = s.under;
        return { ...t, stands: { ...s, under: beyond(question, s.under) } };
      }),
    }));
  return { rec: { ...rec, questions }, removed: { question, under, alike, corrects } };
}

/**
 * Puts a removed question back as it was, where it was, with what stood under it under it again, unless the reader
 * has moved that since. Its number may have been given to another since; it then gets a new one.
 */
export function restoreQuestion<R extends Asked>(rec: R, removed: RemovedQuestion): { rec: R; question: Question } {
  const was = removed.question;
  const own = ownIds(was);
  const taken = rec.questions.some((q) => q.n === was.n);
  const n = taken ? rec.questions.reduce((max, q) => Math.max(max, q.n), 0) + 1 : was.n;
  const now = (id: PointId): PointId => (taken && own.has(id) ? id.replace(/^\d+/, String(n)) : id);
  const question: Question = {
    ...was,
    n,
    turns: was.turns.map((t) => ({
      ...t,
      ...(t.about !== undefined ? { about: now(t.about) } : {}),
      ...(t.stands && "under" in t.stands && t.stands.under !== null ? { stands: { ...t.stands, under: now(t.stands.under) } } : {}),
      ...(t.core ? { core: correcting(t.core.alike ? sharing(t.core, t.core.alike.map(now)) : t.core, t.core.corrects ? now(t.core.corrects) : null) } : {}),
    })),
  };
  const questions = rec.questions.map((q) => ({
    ...q,
    turns: q.turns.map((whole, i) => {
      const wrong = removed.corrects?.[idOf(q.n, i)];
      const turn = wrong && whole.core && !whole.core.corrects ? { ...whole, core: correcting(whole.core, now(wrong)) } : whole;
      const again = removed.alike[idOf(q.n, i)];
      const t = again && turn.core ? { ...turn, core: sharing(turn.core, [...(turn.core.alike ?? []), ...again.map(now)]) } : turn;
      const before = removed.under[idOf(q.n, i)];
      const s = t.stands;
      // Only where it still stands as the removal left it: what was moved since stays where it was put.
      if (before === undefined || !s || !("under" in s) || s.under !== beyond(was, before)) return t;
      return { ...t, stands: { ...s, under: now(before) } };
    }),
  }));
  return { rec: { ...rec, questions: [...questions, question].sort((a, b) => a.n - b.n) }, question };
}

/** Records where questions stand on the map, and what the answers to them come down to. */
export const setStandings = <R extends Asked>(rec: R, stands: Record<PointId, Standing>, cores: Record<PointId, Core> = {}): R => ({ ...rec, questions: withCores(withStandings(rec.questions, stands), cores) });

/** Records what the reader said of an answer in their own words; with none, takes that away. */
export function setSaid<R extends Asked>(rec: R, id: PointId, text: string): R {
  const said = text.trim();
  if (!rec.questions.some((q) => q.turns.some((_t, i) => idOf(q.n, i) === id))) throw new Error(`There is no question ${id} here.`);
  return { ...rec, questions: rec.questions.map((q) => ({ ...q, turns: q.turns.map((t, i) => (idOf(q.n, i) === id ? saying(t, said) : t)) })) };
}

/** Records the reader's own wording of a question or of its answer in short, or a note on it. What is empty, or as it was, is taken away. */
export function reword<R extends Asked>(rec: R, id: PointId, change: Mine): R {
  if (!rec.questions.some((q) => q.turns.some((_t, i) => idOf(q.n, i) === id))) throw new Error(`There is no question ${id} here.`);
  return { ...rec, questions: rec.questions.map((q) => ({ ...q, turns: q.turns.map((t, i) => (idOf(q.n, i) === id ? reworded(t, change) : t)) })) };
}

/** What was found about the words there before does not hold of these. */
export const saying = ({ said: _was, remark: _of, ...turn }: Turn, said: string): Turn => ({ ...turn, ...(said ? { said } : {}) });

/** Records how the reader's words for an answer compare with it. */
export function setRemark<R extends Asked>(rec: R, id: PointId, remark: Remark): R {
  return { ...rec, questions: rec.questions.map((q) => ({ ...q, turns: q.turns.map((t, i) => (idOf(q.n, i) === id ? { ...t, remark } : t)) })) };
}

export function patchLastTurn<R extends Asked>(rec: R, n: number, patch: Partial<Pick<Turn, "answer" | "status" | "error" | "drawn">>): R {
  return mapQuestion(rec, n, (q) => ({ ...q, turns: q.turns.map((t, i) => (i === q.turns.length - 1 ? { ...t, ...patch } : t)) }));
}
