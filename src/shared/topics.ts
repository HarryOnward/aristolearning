import type { Topic } from "./types";

/** A library smaller than this is taken in at a glance: it is not sorted, and the app does not offer to. */
export const FEWEST_TO_SORT = 15;

/** The folders that are in sight: those the reader made, always; those the AI made, only while it may sort. The others are kept, and are back when it sorts again. */
export const topicsShown = (view: { on: boolean | null; topics: Topic[] } | null): Topic[] => (view ? view.topics.filter((t) => t.hand || view.on === true) : []);

/** Names are in the order a reader looks them up in, whatever their language and case. */
const order = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
export const byName = (a: { name: string }, b: { name: string }): number => order.compare(a.name, b.name);

/** About how many folders suit a library: few enough to look through, and none too full. Tried on 200 titles, all at once and growing from 15. */
export const suitable = (documents: number): number => Math.round(1.4 * Math.sqrt(documents));
