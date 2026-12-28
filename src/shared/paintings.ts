import type { PaintingCard } from "./types";
import LIST from "./paintings.json" with { type: "json" };

/** One of the paintings the app comes with: what is known of it. Its pictures come with the app too, under its key. */
export interface Painting extends Omit<PaintingCard, "picture"> {
  /** Its museum, and its number there. */
  key: string;
}

/**
 * The paintings the app comes with, in the order they take their days in. They are from what the Metropolitan Museum
 * of Art and the Cleveland Museum of Art give away for any use. The list is made by scripts/paintings.mjs, and their
 * pictures with it: to have other paintings, or another order, change what that works from and run it again.
 */
export const PAINTINGS: readonly Painting[] = LIST;

const PLACES = new Map(PAINTINGS.map((p, k) => [p.key, k]));

export const paintingOf = (key: unknown): Painting | undefined => PAINTINGS[PLACES.get(key as string) ?? -1];
