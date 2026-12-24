import type { Topic } from "../../shared/types";

/** How many of the colours (covers.ts) are given to books by themselves: the first ones, so that a book keeps the look it had when there were no others. */
export const TONES = 6;

/**
 * FNV-1a, then a final stir. Ids start with the time a document was added and so differ mostly at their
 * ends; without the stir, books added one after another come out in the same few covers.
 */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** How many shades the books of one topic have, so that they are seen to be several. */
const SHADES = 3;

/** The classes that give a document's book its colour (see tokens.css): the one the reader chose, else its topic's, else one of its own. */
export function coverOf(id: string, chosen?: number, topic?: Topic): string {
  if (chosen !== undefined) return `cover-${chosen}`;
  if (!topic || topic.cover === "mixed") return `cover-${hash(id) % TONES}`;
  const shade = hash(id) % SHADES;
  return shade === 0 ? `cover-${topic.cover}` : `cover-${topic.cover} lift-${shade}`;
}
