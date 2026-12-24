/** For how many seconds in all a page has to be before the reader to count as read: looked at, and not only passed. */
const NEEDED = 6;

/** That, unless `localStorage["reading-app.dwell"]` says how many: for a test, which cannot wait as a reader reads. */
export function neededToRead(): number {
  const asked = Number(localStorage.getItem("reading-app.dwell"));
  return asked > 0 ? asked : NEEDED;
}

/**
 * Says which pages have been read: those that were before the reader for `needed` seconds in all. It is told, every
 * little while, which pages are there and for how long they have been since it was last told, and answers with the
 * pages that have now been there long enough, each once a day.
 */
export function dwell(needed: number): (pages: readonly number[], seconds: number, day: string) => number[] {
  let on = "";
  let spent = new Map<number, number>();
  const told = new Set<number>();
  return (pages, seconds, day) => {
    // What was read yesterday can be read again today.
    if (day !== on) {
      on = day;
      spent = new Map();
      told.clear();
    }
    return pages.filter((page) => {
      if (told.has(page)) return false;
      const there = (spent.get(page) ?? 0) + seconds;
      spent.set(page, there);
      if (there < needed) return false;
      told.add(page);
      return true;
    });
  };
}
