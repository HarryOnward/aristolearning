/**
 * What the reader has read, day by day: which pages were before them long enough to count, how much text those
 * hold, and what all of it is as long as. The library keeps it in one file, `reading.json`.
 */

/** How much text there is: words, in writing that parts them with spaces, and characters, in writing that does not (Chinese, Japanese). */
export interface Amount {
  words: number;
  chars: number;
}

// A letter or a numeral of Chinese or Japanese writing. Their full stops and commas are of the same scripts and are none.
const CHARACTER = /(?=[\p{L}\p{N}])[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/gu;
const WORD = /[\p{L}\p{N}]/u;

export function amountOf(text: string): Amount {
  const chars = text.match(CHARACTER)?.length ?? 0;
  const words = text.replace(CHARACTER, " ").split(/\s+/).filter((w) => WORD.test(w)).length;
  return { words, chars };
}

const two = (n: number) => String(n).padStart(2, "0");

/** The day a moment falls on where the reader is, as "2026-12-24". */
export const dayOf = (at: Date): string => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const utc = (day: string): Date => new Date(`${day}T00:00:00Z`);
const later = (day: string, by: number): string => new Date(utc(day).getTime() + by * 86_400_000).toISOString().slice(0, 10);
/** The Monday of the week a day is in. */
const mondayOf = (day: string): string => later(day, -((utc(day).getUTCDay() + 6) % 7));

export interface ReadingLog {
  version: 1;
  /** For each day, the pages of each document that were read on it, in order. */
  days: Record<string, Record<string, number[]>>;
  /**
   * How much is on each of those pages, as [words, characters]: taken when the page was first read, so that it is
   * still known once the document is gone, and so that nothing but this file is read to say how much that was.
   */
  pages: Record<string, Record<string, [number, number]>>;
}

export const noReadings = (): ReadingLog => ({ version: 1, days: {}, pages: {} });

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isCount = (v: unknown, least: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= least;

export function isReadingLog(v: unknown): v is ReadingLog {
  if (!isMap(v) || v["version"] !== 1 || !isMap(v["days"]) || !isMap(v["pages"])) return false;
  const days = Object.entries(v["days"]).every(([day, docs]) => DAY.test(day) && isMap(docs) && Object.values(docs).every((pages) => Array.isArray(pages) && pages.every((p) => isCount(p, 1))));
  const pages = Object.values(v["pages"]).every((held) => isMap(held) && Object.entries(held).every(([page, a]) => /^[1-9]\d*$/.test(page) && Array.isArray(a) && a.length === 2 && a.every((n) => isCount(n, 0))));
  return days && pages;
}

/** The log with these pages of a document read on a day. The log itself when none of that is new. */
export function withRead(log: ReadingLog, day: string, doc: string, read: readonly { page: number; amount: Amount }[]): ReadingLog {
  const had = log.days[day]?.[doc] ?? [];
  const held = log.pages[doc] ?? {};
  const fresh = [...new Set(read.map((r) => r.page))].filter((p) => !had.includes(p));
  const unheld = read.filter((r) => !(r.page in held));
  if (fresh.length === 0 && unheld.length === 0) return log;
  return {
    version: 1,
    days: fresh.length === 0 ? log.days : { ...log.days, [day]: { ...log.days[day], [doc]: [...had, ...fresh].sort((a, b) => a - b) } },
    // What a page held when it was first read stays: the last of two that say otherwise is not believed over the first.
    pages: unheld.length === 0 ? log.pages : { ...log.pages, [doc]: { ...Object.fromEntries(unheld.map((r) => [r.page, [r.amount.words, r.amount.chars]])), ...held } },
  };
}

/** What a document, or a collection, shows of the days the reader was at it. */
export interface Activity {
  id: string;
  /** False for a collection: questions are asked of it, but it is its documents that are read. */
  document: boolean;
  /** The days on which something was asked or noted there. */
  days: readonly string[];
  questions: number;
}

export interface DayRead {
  day: string;
  words: number;
  chars: number;
}

export interface ReadingSummary {
  /** The day this was made on, where the reader is. */
  today: string;
  /**
   * Every day something is known of, earliest first, with how much was on the pages read on it: nothing where a
   * question or a note is all there is of the day, as of every day before pages were counted.
   */
  days: DayRead[];
  /** All that was read, each page once however many days it was read on. */
  words: number;
  chars: number;
  /** The documents of which a page was read, or about which something was asked or noted. */
  documents: number;
  questions: number;
}

export function summaryOf(log: ReadingLog, activity: readonly Activity[], today: string): ReadingSummary {
  const days = new Map<string, Amount>();
  for (const [day, docs] of Object.entries(log.days)) {
    const sum = { words: 0, chars: 0 };
    for (const [doc, pages] of Object.entries(docs))
      for (const page of pages) {
        const [words, chars] = log.pages[doc]?.[page] ?? [0, 0];
        sum.words += words;
        sum.chars += chars;
      }
    days.set(day, sum);
  }
  for (const a of activity) for (const day of a.days) if (!days.has(day)) days.set(day, { words: 0, chars: 0 });
  const all = Object.values(log.pages).flatMap((held) => Object.values(held));
  const read = new Set([...Object.values(log.days).flatMap((docs) => Object.keys(docs)), ...activity.filter((a) => a.document && a.days.length > 0).map((a) => a.id)]);
  return {
    today,
    days: [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, sum]) => ({ day, ...sum })),
    words: all.reduce((n, [words]) => n + words, 0),
    chars: all.reduce((n, [, chars]) => n + chars, 0),
    documents: read.size,
    questions: activity.reduce((n, a) => n + a.questions, 0),
  };
}

/** How deep a day is drawn: 0 where nothing is known of it, and 1 to 4. */
export type Level = 0 | 1 | 2 | 3 | 4;

/**
 * How deep each of the days is drawn: by where it stands among the reader's own days, a quarter of them to each
 * depth, so that it says much or little for this reader and needs no measure of what much is. A day with a question
 * or a note and nothing read is the lightest.
 */
export function levelsOf(days: readonly DayRead[]): Map<string, Level> {
  const much = (d: DayRead) => d.words + d.chars;
  const counted = days.map(much).filter((n) => n > 0);
  return new Map(days.map((d) => [d.day, (much(d) === 0 ? 1 : Math.ceil((4 * counted.filter((n) => n <= much(d)).length) / counted.length)) as Level]));
}

/** How many weeks the picture of the days holds: half a year. */
export const WEEKS = 26;

export interface Square {
  day: string;
  level: Level;
  /** Not come yet. */
  ahead: boolean;
}

export interface Grid {
  /** Week after week, each from its Monday to its Sunday. */
  squares: Square[];
  /** The months to be named over it, each with the week its name stands over. */
  months: { week: number; month: number }[];
}

/**
 * The picture of the days. It begins with the week the reader began in, and so fills from the left; once there are
 * more weeks than it holds, it ends with this week.
 */
export function gridOf(summary: ReadingSummary): Grid {
  const levels = levelsOf(summary.days);
  const thisWeek = mondayOf(summary.today);
  const [earliest, began] = [later(thisWeek, -7 * (WEEKS - 1)), mondayOf(summary.days[0]?.day ?? summary.today)];
  const from = began < earliest ? earliest : began > thisWeek ? thisWeek : began;
  const squares = Array.from({ length: WEEKS * 7 }, (_, n): Square => {
    const day = later(from, n);
    const ahead = day > summary.today;
    return { day, level: ahead ? 0 : (levels.get(day) ?? 0), ahead };
  });
  const months = squares.flatMap((s, n) => (s.day.endsWith("-01") ? [{ week: Math.floor(n / 7), month: Number(s.day.slice(5, 7)) }] : []));
  // The month it begins in is named too, where its name is not in the way of the next one's.
  if ((months[0]?.week ?? WEEKS) >= 3) months.unshift({ week: 0, month: Number(from.slice(5, 7)) });
  return { squares, months };
}

export interface Book {
  /** In English; it is said in the reader's language (see the lists of words). */
  title: string;
  /** In words or in characters, as the list it is in says. */
  length: number;
}

export interface Books {
  /** Works known the world over, by the words of their English text. */
  words: readonly Book[];
  /** Works written in Chinese, by their characters. */
  chars: readonly Book[];
}

/**
 * What the text read is likened to, each list from the shortest to the longest. The lengths are those that are
 * published for these works, rounded, and none was counted here; texts and translations differ by a few in a hundred.
 * Beside each is what was found for it on 24 December 2026, and where: a page by its name where the page was read or
 * a search named it, and "a search" where a search gave the figure without saying which of its pages has it. A work
 * for which no two of the counts that were found agree is left out, as Dream of the Red Chamber is: those quoted for
 * it lie between about 730,000 and 1,075,000 characters.
 */
export const BOOKS: Books = {
  words: [
    { title: "The Gettysburg Address", length: 272 }, // 272 in the copy Lincoln signed (a search)
    { title: "The Gift of the Magi", length: 2200 }, // 2,225 as in The Four Million of 1906 (Lit2Go)
    { title: "The Little Prince", length: 15_500 }, // 14,516 (Bookroo) and 16,534 (TeachingBooks), by edition
    { title: "Animal Farm", length: 30_000 }, // 29,966 (Nathan Bransford's list of the lengths of novels, and a word counter's)
    { title: "The Great Gatsby", length: 47_000 }, // 47,094 (a search)
    { title: "Frankenstein", length: 75_000 }, // 74,800 (eNotes), 75,380 (TeachingBooks), 76,855 (Lit2Go)
    { title: "Pride and Prejudice", length: 122_000 }, // 122,189, and about 122,500 (a search)
    { title: "Moby-Dick", length: 206_000 }, // 206,052 and 209,117 (a search)
    { title: "Anna Karenina", length: 350_000 }, // about 350,000 (editoreric.com); 331,000 by an audiobook's length (Reading Length)
    { title: "War and Peace", length: 587_000 }, // 561,304 (Bransford's list) to 587,287 (a word counter's), by translation
    { title: "In Search of Lost Time", length: 1_270_000 }, // 1,267,069 in translation (pages that draw on Wikipedia); 1.2 to 1.3 million elsewhere
  ],
  chars: [
    { title: "Preface to the Orchid Pavilion Poems", length: 324 }, // 324 (Wikipedia, "Lantingji Xu")
    { title: "The Thousand Character Classic", length: 1000 }, // a thousand, each another (Project Gutenberg's entry for it, by a search)
    { title: "Tao Te Ching", length: 5200 }, // 5,162 to 5,450, by text (Wikipedia, "Tao Te Ching")
    { title: "The Analects", length: 16_000 }, // 15,913 to 16,509 (a study of how long the pre-Qin classics' digital texts are, at synologia.ru)
    { title: "Mencius", length: 35_000 }, // 35,258 to 35,454 (the same study)
    { title: "The Zuo Tradition", length: 180_000 }, // 178,563 and 179,814, without the Annals it goes with (the same study)
    { title: "Records of the Grand Historian", length: 526_500 }, // around 526,500 (Wikipedia, "Records of the Grand Historian")
    { title: "Zizhi Tongjian", length: 3_000_000 }, // around 3 million (Wikipedia, "Zizhi Tongjian")
  ],
};

export interface Likeness {
  book: string;
  /** How many times it: a half, most of it (three quarters), once, one and a half times, and so on. */
  times: number;
}

/** By how many times a book is taken, the plainest to say first. */
const TIMES = [1, 0.5, 2, 3, 0.75, 1.5, 2.5];
/** As near as a tenth, a plainer way of saying it is taken before a nearer one. */
const NEAR = Math.log(1.1);
/** Further than a quarter from every one of them, the text is like none. */
const FAR = Math.log(1.25);

/**
 * All that was read, in the kind there is more of, and the book it is about as long as. Between half of a book and
 * three times it there is always one way of taking it that is near, so the lists need not be dense; more than three
 * times the longest is so many times that.
 */
export function likened(amount: Amount, books: Books = BOOKS): { kind: "words" | "chars"; count: number; like: Likeness | null } {
  const kind = amount.chars > amount.words ? "chars" : "words";
  const count = amount[kind];
  const longest = books[kind].at(-1);
  if (count <= 0 || !longest) return { kind, count, like: null };
  type Taken = Likeness & { length: number };
  const off = (l: Taken) => Math.abs(Math.log(count / (l.times * l.length)));
  const nearest = (among: Taken[]): Taken | null => among.reduce<Taken | null>((best, l) => (best === null || off(l) < off(best) ? l : best), null);
  const all: Taken[] = TIMES.flatMap((times) => books[kind].map((b) => ({ book: b.title, times, length: b.length })));
  const many = Math.round(count / longest.length);
  if (many > 3) all.push({ book: longest.title, times: many, length: longest.length });
  const plain = TIMES.map((times) => nearest(all.filter((l) => l.times === times && off(l) <= NEAR))).find((l) => l !== null);
  const found = plain ?? nearest(all);
  return { kind, count, like: found && off(found) <= FAR ? { book: found.book, times: found.times } : null };
}

/** A count as it is said when it is said to be about so many: to two or three figures. */
export function roughly(n: number): number {
  const to = n < 100 ? 1 : n < 1000 ? 10 : n < 10_000 ? 100 : n < 1_000_000 ? 1000 : 10_000;
  return Math.round(n / to) * to;
}
