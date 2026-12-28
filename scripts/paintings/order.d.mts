/** What the app is told of a painting. */
export interface Card {
  key: string;
  title: string;
  artist: string;
  date: string;
  medium: string;
  dimensions: string;
  credit: string;
  page: string;
  read: string | null;
}
/** One whose pictures are made from its museum's own. */
export interface Source extends Card {
  large: string;
  cut: readonly number[];
}
export function ordered(from: { year: readonly Source[]; before: readonly Card[]; plan: { first: readonly string[]; count: number | "all" } }): (Card | Source)[];
export function card(painting: Card): Card;
export function within(width: number, height: number, cut: readonly number[]): { left: number; top: number; width: number; height: number };
