/** The map of a document's questions: which of them has a place on it, and how they are drawn under one another. */
import { t } from "./i18n";
import type { Core, Level, Mine, Move, PointId, Question, Standing, Turn } from "./types";

export const LEVELS = ["What the text says", "How it works", "Why it must be so", "Basic facts"] as const;
/** What each level is, in a few words under its name. */
export const LEVEL_MEANS = ["What it claims", "The steps behind it", "The reason for the steps", "True beyond this text"] as const;
/** The levels as they are named for a document, or for a collection of them. */
export const levelNames = (collection = false): readonly string[] => (collection ? ["What the texts say", ...LEVELS.slice(1)] : LEVELS).map((l) => t(l));
export const GROUND = (LEVELS.length - 1) as Level;

/** One question as the map sees it. */
export interface Asking {
  id: PointId;
  n: number;
  /** Which turn of question `n` it is: 0 is the question itself. */
  i: number;
  turn: Turn;
}

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
/** How wide words are, in letters. */
export const widthOf = (text: string): number => text.length + (text.match(WIDE)?.length ?? 0);
/** What there is room for under a flag, in letters; a Chinese, Japanese or Korean one is as wide as two. */
const ROOM = 90;
/** Whether a question is too long to stand on the map as it was asked, as many a spoken one is. */
export const isLong = (question: string): boolean => widthOf(question) > ROOM;
/** A question as it stands on the map. */
export const briefly = (turn: Turn): string => turn.mine?.question ?? turn.core?.short ?? turn.question;

/** A question with the reader's own wording, or their note on it, changed. What is empty, or as the AI or they first had it, is not kept. */
export function reworded({ mine: was, ...turn }: Turn, change: Mine): Turn {
  const next = { ...was, ...change };
  const first: Mine = { question: turn.core?.short ?? turn.question, gist: turn.core?.gist ?? "" };
  const mine = Object.fromEntries((["question", "gist", "note"] as const).map((k) => [k, next[k]?.trim() ?? ""] as const).filter(([k, text]) => text && text !== first[k]?.trim()));
  return { ...turn, ...(Object.keys(mine).length > 0 ? { mine } : {}) };
}

export const idOf = (n: number, i: number): PointId => (i === 0 ? String(n) : `${n}.${i}`);

/**
 * Every question that has been answered, or is being, follow-ups included, in the order they were asked. A follow-up
 * comes after what it follows even where the times say otherwise, as they do when a computer's clock was set back.
 */
export function askings(questions: Question[], running: number | null = null): Asking[] {
  return questions
    .flatMap((q) => {
      let since = "";
      return q.turns.map((turn, i) => {
        since = turn.asked > since ? turn.asked : since;
        return { since, last: i === q.turns.length - 1, asking: { id: idOf(q.n, i), n: q.n, i, turn } };
      });
    })
    .filter(({ asking: a, last }) => a.turn.answer.trim() !== "" || (a.n === running && last))
    .sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : a.asking.n - b.asking.n || a.asking.i - b.asking.i))
    .map(({ asking }) => asking);
}

/**
 * The number each question is known by, on the pages, in the notebook and on the map: 1, 2, 3 as they were asked,
 * follow-ups included. One that only asks for the same answer again is no question of its own and has none, and
 * neither has a follow-up that was never answered.
 */
export function numbersOf(questions: Question[]): Map<PointId, number> {
  const all = questions.flatMap((q) => {
    let since = "";
    return q.turns.flatMap((t, i) => {
      since = t.asked > since ? t.asked : since;
      const own = i === 0 || (!(t.stands && "same" in t.stands) && (t.answer.trim() !== "" || i === q.turns.length - 1));
      return own ? [{ id: idOf(q.n, i), since, n: q.n, i }] : [];
    });
  });
  all.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : a.n - b.n || a.i - b.i));
  return new Map(all.map((a, k) => [a.id, k + 1]));
}

/** A question with a place of its own. */
export interface Point extends Asking {
  level: Level;
  under: PointId | null;
  by: "ai" | "reader";
  next?: string;
}

export const hasPlace = (s: Standing | undefined): s is Exclude<Standing, { same: true }> => s !== undefined && !("same" in s);

/** The questions that have a place, in the order they were asked. One said to be under a question that has none now starts a line of its own. */
export function pointsOf(all: Asking[]): Point[] {
  const out: Point[] = [];
  for (const a of all) {
    const s = a.turn.stands;
    if (!hasPlace(s)) continue;
    out.push({ ...a, level: s.level, under: out.some((p) => p.id === s.under) ? s.under : null, by: s.by, ...(s.next ? { next: s.next } : {}) });
  }
  return out;
}

/** What stands on the map at one spot: a question that was asked, or one that could be asked next. */
export interface Spot {
  /** A question's id; for one not asked yet, that of the question it would go deeper from, or its words, with a "+". */
  key: string;
  level: Level;
  /** How many steps it is set in from the edge of its depth: one for each question no deeper than the one it is about. */
  indent: number;
  under: PointId | null;
  point: Point | null;
  offer: string | null;
}

export interface Lane {
  /** The part of the text that its line of questions began at. */
  part: number;
  items: Spot[];
}

/** A question that could be asked next: about an answer, or, with `under` null, about the text. */
export interface Offer {
  under: PointId | null;
  text: string;
}

/**
 * The questions as they are drawn. One asked about a passage in another part of the text than the question it leads on
 * from stands beside its own part, at the head of a line: where it was asked is what the shore is for.
 */
export function byPart(points: Point[], partOf: (p: Point) => number, anchored: (p: Point) => boolean): { points: Point[]; partOf: (p: Point) => number } {
  const part = new Map<PointId, number>();
  const drawn = points.map((p) => {
    const over = p.under === null ? undefined : part.get(p.under);
    const own = over === undefined || (p.i === 0 && anchored(p)) ? partOf(p) : over;
    part.set(p.id, own);
    return over !== undefined && own !== over ? { ...p, under: null } : p;
  });
  return { points: drawn, partOf: (p) => part.get(p.id) ?? partOf(p) };
}

/**
 * Gives each question a lane, from the top down. A line of questions keeps to one lane as long as each goes deeper. A
 * second question about one answer begins a lane of its own beneath all that came of the first; one that is no deeper
 * than what it is about comes last. The lanes are in the order of the parts of the text their lines began at.
 */
export function laid(points: Point[], offers: Offer[], partOf: (p: Point) => number): Lane[] {
  const lanes: Lane[] = [];
  const lay = (spot: Spot, lane: Lane) => {
    lane.items.push(spot);
    if (!spot.point) return;
    const { id, level } = spot.point;
    const asked = points.filter((p) => p.under === id);
    const deeper: Spot[] = [
      ...asked.filter((p) => p.level > level).map((p) => ({ key: p.id, level: p.level, indent: 0, under: id, point: p, offer: null })),
      ...offers.filter((o) => o.under === id).map((o) => ({ key: `${id}+`, level: Math.min(level + 1, GROUND) as Level, indent: 0, under: id, point: null, offer: o.text })),
    ];
    const rest: Spot[] = asked.filter((p) => p.level <= level).map((p) => ({ key: p.id, level: p.level, indent: p.level === level ? spot.indent + 1 : 0, under: id, point: p, offer: null }));
    [...deeper, ...rest].forEach((s, i) => {
      if (i === 0 && s.level > level) return lay(s, lane);
      const own = { part: lane.part, items: [] };
      lanes.push(own);
      lay(s, own);
    });
  };
  const begin = (part: number, spot: Spot) => {
    const lane = { part, items: [] };
    lanes.push(lane);
    lay(spot, lane);
  };
  for (const p of points) if (p.under === null) begin(partOf(p), { key: p.id, level: p.level, indent: 0, under: null, point: p, offer: null });
  for (const o of offers) if (o.under === null) begin(0, { key: `+${o.text}`, level: 0, indent: 0, under: null, point: null, offer: o.text });
  return lanes.map((l, i) => ({ l, i })).sort((a, b) => a.l.part - b.l.part || a.i - b.i).map(({ l }) => l);
}

/** The questions whose answers a later answer put right, each with the question that did. */
export function correctedBy(all: Asking[]): Map<PointId, PointId> {
  const out = new Map<PointId, PointId>();
  const last = new Map(all.map((a, i) => [a.id, i]));
  all.forEach((a, i) => {
    const was = a.turn.core?.corrects;
    if (was !== undefined && (last.get(was) ?? i) < i) out.set(was, a.id);
  });
  return out;
}

/** The reader's own words for an answer, unless they are known to say it wrongly or to leave out why. */
export const ownAnswer = ({ said, remark }: Turn): string | undefined => (said && remark?.is !== "differs" && remark?.is !== "missing" ? said : undefined);
/** Whether the reader has said it in their own words, and those were found to hold, or to be a view of their own. */
export const explained = (turn: Turn): boolean => turn.remark !== undefined && ownAnswer(turn) !== undefined;

/** The questions whose answers turn on the same idea as this one's, whichever of the two was said to. */
export const alikeOf = (points: Point[], id: PointId): Point[] => {
  const mine = points.find((p) => p.id === id)?.turn.core?.alike ?? [];
  return points.filter((p) => p.id !== id && (mine.includes(p.id) || p.turn.core?.alike?.includes(id)));
};

/** The standing a question gets when the reader decides, or why it cannot have it. */
export function moved(all: Asking[], id: PointId, move: Move): Standing {
  const at = all.findIndex((a) => a.id === id);
  if (at < 0) throw new Error(`There is no question ${id} here.`);
  if ("same" in move) {
    if (all[at]!.i === 0) throw new Error("Only a follow-up can be part of another question.");
    return { same: true, by: "reader" };
  }
  if (move.under !== null && !all.slice(0, at).some((a) => a.id === move.under)) throw new Error("A question can only be about one that was asked before it.");
  const was = all[at]!.turn.stands;
  const next = hasPlace(was) && was.level === move.level ? was.next : undefined;
  return { level: move.level, under: move.under, by: "reader", ...(next ? { next } : {}) };
}

/** The questions with the places some of them were given. */
export const withStandings = (questions: Question[], stands: Record<PointId, Standing>): Question[] =>
  questions.map((q) => (q.turns.some((_t, i) => stands[idOf(q.n, i)]) ? { ...q, turns: q.turns.map((t, i) => ({ ...t, ...(stands[idOf(q.n, i)] ? { stands: stands[idOf(q.n, i)]! } : {}) })) } : q));

/** The questions with what the answers to some of them come down to. */
export const withCores = (questions: Question[], cores: Record<PointId, Core>): Question[] =>
  questions.map((q) => (q.turns.some((_t, i) => cores[idOf(q.n, i)]) ? { ...q, turns: q.turns.map((t, i) => ({ ...t, ...(cores[idOf(q.n, i)] ? { core: cores[idOf(q.n, i)]! } : {}) })) } : q));

const plain = (question: string) => question.toLowerCase().replace(/[\s\p{P}]+/gu, " ").trim();

/** Two questions ask much the same when they have most of their letters in common, two by two, and every number: that holds in any language. */
const MUCH = 0.7;
const lettersOf = (question: string) => {
  const s = plain(question);
  return { numbers: (s.match(/\d+/g) ?? []).join(), pairs: new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2))) };
};
const same = (a: ReturnType<typeof lettersOf>, b: ReturnType<typeof lettersOf>) => {
  const both = [...a.pairs].filter((p) => b.pairs.has(p)).length;
  return a.numbers === b.numbers && both > MUCH * (a.pairs.size + b.pairs.size - both);
};

/** Whether two questions are the same, apart from how they are set. */
export const alike = (a: string, b: string): boolean => same(lettersOf(a), lettersOf(b));

/** The deeper questions that can be asked next: one for each line of questions that has not reached the ground, unless it has been asked. Of `all` that were asked, some may have no place yet. */
export function nexts(points: Point[], all: Asking[] = points): { under: Point; text: string }[] {
  const taken = all.map((p) => lettersOf(p.turn.question));
  return points.flatMap((p) => {
    if (p.level === GROUND || !p.next || goesDeeper(points, p)) return [];
    const its = lettersOf(p.next);
    if (taken.some((t) => same(t, its))) return [];
    taken.push(its);
    return [{ under: p, text: p.next }];
  });
}

/** Whether something deeper has been asked about its answer. */
export const goesDeeper = (points: Point[], p: Point): boolean => points.some((q) => q.under === p.id && q.level > p.level);
