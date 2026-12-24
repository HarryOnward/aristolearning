/** A library smaller than this is taken in at a glance: it is not sorted, and the app does not offer to. */
export const FEWEST_TO_SORT = 15;

/** Names are in the order a reader looks them up in, whatever their language and case. */
const order = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
export const byName = (a: { name: string }, b: { name: string }): number => order.compare(a.name, b.name);

/** About how many topics suit a library: few enough to look through, and none too full. Tried on 200 titles, all at once and growing from 15. */
export const suitable = (documents: number): number => Math.round(1.4 * Math.sqrt(documents));
