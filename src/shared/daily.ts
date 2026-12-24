import type { PaintingCard } from "./types";
import LIST from "./year.json" with { type: "json" };

/** One of the year's paintings: what is known of it, and how to come by its picture. */
export interface DailyPainting extends Omit<PaintingCard, "picture"> {
  /** Its museum, and its number there. */
  key: string;
  /** Where its museum keeps the picture. */
  large: string;
  /** How much of the picture is left out at its left, top, right and bottom, as parts of its width or height: the frame, the mounting, the edge of the canvas. */
  cut: readonly number[];
}

/**
 * A painting for every day of a year, in the order of the days. They were chosen by eye from what the Metropolitan
 * Museum of Art and the Cleveland Museum of Art give away for any use: calm enough to lie behind a list, with no
 * portraits, battles or devotional pictures, and spread so that a painter does not come twice in a week.
 */
export const DAILY: readonly DailyPainting[] = LIST;

/** The day of the first of them: 24 December 2026. */
export const FIRST_DAY = 20_811;
/** How many that have had their day are kept on the reader's computer. */
export const KEPT = 30;

const round = (n: number) => ((n % DAILY.length) + DAILY.length) % DAILY.length;
const PLACES = new Map(DAILY.map((p, k) => [p.key, k]));

export const onDay = (day: number): DailyPainting => DAILY[round(day - FIRST_DAY)]!;
export const paintingOf = (key: unknown): DailyPainting | undefined => DAILY[PLACES.get(key as string) ?? -1];

/** Those of the day and the day after that are not there yet, the day's first. */
export const wanted = (kept: string[], day: number): string[] => [day, day + 1].map((d) => onDay(d).key).filter((key) => !kept.includes(key));

/** Those that have had their day, the latest first. Tomorrow's is kept for tomorrow. */
export function due(kept: string[], day: number): string[] {
  const tomorrow = onDay(day + 1).key;
  const since = (key: string) => round(day - FIRST_DAY - PLACES.get(key)!);
  return kept.filter((key) => PLACES.has(key) && key !== tomorrow).sort((a, b) => since(a) - since(b));
}

/** Those there is no more room for, and those of a list that is no longer the app's. */
export const spare = (kept: string[], day: number): string[] => [...due(kept, day).slice(KEPT), ...kept.filter((key) => !PLACES.has(key))];
