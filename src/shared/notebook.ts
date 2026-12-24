/** How a document's notebook is put together: what the reader asked, marked and wrote, under the document's own sections. */
import { closed } from "./answer";
import { askings, idOf, numbersOf, pointsOf, type Asking, type Point } from "./map";
import { columnsOf, sectionAt, startOf, type Section } from "./sections";
import type { Note, Place, Question, Turn } from "./types";

/** A question, with what was asked about its answer. */
export interface Entry {
  asking: Asking;
  /** Its place on the map, once it has one. */
  point: Point | null;
  /** The follow-ups that have no place of their own, and are read with it. */
  with: Asking[];
  under: Entry[];
}

export type Item = { note: Note } | { entry: Entry };

/** What there is of one section of the document; with `section` null, before the first of them, or where none are known. */
export interface Part {
  section: Section | null;
  /** What the reader wrote of the section itself. */
  written: Note[];
  /** Their highlights and their questions, in the order of the text. */
  items: Item[];
}

type Spot = Place & { x?: number };
/** Where a question was asked: at its passage or, with none, at what was being read. Null when that was not kept. */
const askedAt = (q: Question): Spot | null => startOf(q.boxes ?? []) ?? q.at ?? (q.anchor ? { page: q.anchor.page, y: 0 } : null);
const markedAt = (n: Note): Spot => startOf(n.boxes) ?? n.at ?? { page: n.anchor?.page ?? 1, y: 0 };

/**
 * The questions as they led on from one another, each line of them where it began in the document. A follow-up with no
 * place of its own is read with the question it follows. One about a passage in another of the `sections` than the
 * question it led on from begins a line there. One that never had an answer is left out, unless `all` are wanted.
 */
export function entriesOf(questions: Question[], { sections = [], all: every = false }: { sections?: readonly Section[]; all?: boolean } = {}): Entry[] {
  const answered = askings(questions);
  let all = answered;
  if (every) {
    const numbers = numbersOf(questions);
    const there = new Set(answered.map((a) => a.id));
    const others = questions.flatMap((q) => q.turns.map((turn, i) => ({ id: idOf(q.n, i), n: q.n, i, turn }))).filter((a) => !there.has(a.id) && numbers.has(a.id));
    const when = (a: Asking) => numbers.get(a.id) ?? answered.indexOf(a);
    all = others.length > 0 ? [...answered, ...others].sort((a, b) => (a.n === b.n ? a.i - b.i : when(a) - when(b))) : answered;
  }
  const by = new Map(questions.map((q) => [q.n, q]));
  const part = ({ n }: Asking) => {
    const at = askedAt(by.get(n)!);
    return at ? sectionAt(sections, at) : -1;
  };
  const points = new Map(pointsOf(answered).map((p) => [p.id, p]));
  const made = new Map<string, Entry>();
  const partOf = new Map<string, number>();
  const roots: Entry[] = [];
  for (const a of all) {
    const point = points.get(a.id) ?? null;
    const before = point ? undefined : all.filter((b) => b.n === a.n && b.i < a.i && made.has(b.id)).sort((b, c) => c.i - b.i)[0];
    if (before) {
      made.get(before.id)!.with.push(a);
      continue;
    }
    const entry: Entry = { asking: a, point, with: [], under: [] };
    const over = point?.under ? made.get(point.under) : undefined;
    const inherited = over && partOf.get(over.asking.id)!;
    const own = inherited === undefined || (a.i === 0 && by.get(a.n)!.anchor) ? part(a) : inherited;
    const led = over && own === inherited;
    made.set(a.id, entry);
    partOf.set(a.id, own);
    (led ? over.under : roots).push(entry);
  }
  const place = ({ asking }: Entry) => {
    const at = askedAt(by.get(asking.n)!);
    return at ? at.page + at.y : 0;
  };
  return roots.map((e, i) => ({ e, i })).sort((a, b) => place(a.e) - place(b.e) || a.i - b.i).map(({ e }) => e);
}

/** The notebook of a document: what the reader wrote of it as a whole, and then its sections, those with nothing in them too. */
export function notebookOf(questions: Question[], notes: readonly Note[], sections: readonly Section[]): { whole: Note[]; parts: Part[] } {
  const by = new Map(questions.map((q) => [q.n, q]));
  const parts: Part[] = [null, ...sections].map((section) => ({ section, written: [], items: [] }));
  const column = columnsOf(sections);
  const placed = [
    ...notes.filter((n) => n.anchor).map((note) => ({ item: { note } as Item, at: markedAt(note) as Spot | null, id: note.id })),
    ...entriesOf(questions, { sections, all: true }).map((entry, id) => ({ item: { entry } as Item, at: askedAt(by.get(entry.asking.n)!), id })),
  ];
  // What is not known to lie anywhere comes first, with what is about the whole of it.
  const from = (at: Spot | null): Spot => at ?? { page: 0, y: 0 };
  placed.sort(({ at: p, id: i }, { at: q, id: j }) => {
    const [a, b] = [from(p), from(q)];
    return a.page - b.page || column(a) - column(b) || a.y - b.y || (a.x ?? 0) - (b.x ?? 0) || i - j;
  });
  for (const { item, at } of placed) parts[at ? sectionAt(sections, at) + 1 : 0]!.items.push(item);
  const written = notes.filter((n) => !n.anchor && n.at).sort((a, b) => a.at!.page - b.at!.page || a.at!.y - b.at!.y || a.id - b.id);
  for (const n of written) parts[sectionAt(sections, n.at!) + 1]!.written.push(n);
  const whole = notes.filter((n) => !n.anchor && !n.at).sort((a, b) => (a.made < b.made ? -1 : a.made > b.made ? 1 : a.id - b.id));
  const [first, ...rest] = parts as [Part, ...Part[]];
  return { whole, parts: first.items.length + first.written.length > 0 || rest.length === 0 ? parts : rest };
}

/** Whether there is anything in it. */
export const holds = ({ items, written }: Part): boolean => items.length + written.length > 0;

export const LONGEST = 200;
/** An answer begins with the answer itself: its first sentence, for one that was never put in short. */
function opening(answer: string): string {
  const text = answer.replace(/\s+/g, " ").trim();
  const first = /^.{12,}?(?:[.!?](?=\s|$)|[。！？])/u.exec(text)?.[0] ?? text;
  return first.length > LONGEST ? `${first.slice(0, LONGEST).trimEnd()}…` : first;
}

/** What an answer comes to: as the reader puts it, as the AI did, or as it begins. */
export const inBrief = (turn: Turn): string => turn.mine?.gist ?? (closed(turn.core?.gist ?? "") || opening(turn.answer));
