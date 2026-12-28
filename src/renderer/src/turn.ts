import { day } from "../../shared/day";

/**
 * Which painting is on the ground. Each day has its own; the reader can ask for another, and for them to keep
 * changing. When one gives way to the next, the squares go over to the new colours each in its own time.
 */

/** How long a painting stays when they keep changing, in milliseconds. */
export const CHANGE_EVERY = 20_000;
/** Over how long the squares begin to go over to the next painting's colours, and how long each takes. */
export const SPREAD = 900;
export const FADE = 700;

/** How many paintings on from the day's own the reader has gone, and on which day that was. */
export interface Turn {
  day: number;
  by: number;
}

/**
 * Which of `count` paintings is on the ground at a time: the day's own, or the one `first` if one was asked for
 * by number, and as many on from it as the reader went that day. What was asked for on another day is over.
 */
export function which(count: number, now: number, kept: Turn | null, first?: number): number {
  const today = day(now);
  return ((first ?? today) + (kept?.day === today ? kept.by : 0)) % count;
}

/**
 * Which of `count` paintings is a day's own: the first of them on the day they were first seen on this computer,
 * and one further on each day after it, round to the first again. A clock set back still gives one of them.
 */
export function ofDay(today: number, first: number, count: number): number {
  return (((today - first) % count) + count) % count;
}

/** How far to go today for the painting at `index` to be the one on the ground. */
export function towards(index: number, count: number, now: number, first?: number): Turn {
  const today = day(now);
  return { day: today, by: (((index - (first ?? today)) % count) + count) % count };
}

export const write = (turn: Turn) => `${turn.day}:${turn.by}`;

export function read(text: string | null): Turn | null {
  const found = /^(\d+):(\d+)$/.exec(text ?? "");
  return found ? { day: Number(found[1]), by: Number(found[2]) } : null;
}

/**
 * How far a square has gone over to the next painting's colour, 0 to 1, so long after the change. `own` is the
 * square's own number from 0 to 1: it is what makes one begin before another.
 */
export function through(since: number, own: number): number {
  return Math.min(1, Math.max(0, (since - own * SPREAD) / FADE));
}
