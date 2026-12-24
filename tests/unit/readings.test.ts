import { describe, expect, it } from "vitest";
import { amountOf, BOOKS, dayOf, gridOf, isReadingLog, levelsOf, likened, noReadings, roughly, summaryOf, WEEKS, withRead, type Books, type ReadingLog, type ReadingSummary } from "../../src/shared/readings";

describe("how much text there is", () => {
  it("counts the words of writing that parts them with spaces", () => {
    expect(amountOf("The quick brown fox — it jumps, doesn't it?\nOver 3 lazy dogs.")).toEqual({ words: 12, chars: 0 });
    expect(amountOf("나는 책을 읽는다")).toEqual({ words: 3, chars: 0 });
  });

  it("counts the characters of writing that does not", () => {
    expect(amountOf("学而时习之，不亦说乎？")).toEqual({ words: 0, chars: 9 });
    expect(amountOf("吾輩は猫である。")).toEqual({ words: 0, chars: 7 });
    // The long mark is a character of the word, and the full stop is none.
    expect(amountOf("コンピューター。")).toEqual({ words: 0, chars: 7 });
  });

  it("counts both in a text that has both", () => {
    expect(amountOf("Transformer 模型的 attention 机制")).toEqual({ words: 2, chars: 5 });
  });

  it("finds nothing in what has no words", () => {
    expect(amountOf(" \n — … 。")).toEqual({ words: 0, chars: 0 });
  });
});

it("names the day where the reader is", () => {
  expect(dayOf(new Date(2026, 11, 24, 23, 59))).toBe("2026-12-24");
  expect(dayOf(new Date(2027, 0, 5, 0, 1))).toBe("2027-01-05");
});

describe("the pages that were read", () => {
  const page = (n: number, words: number, chars = 0) => ({ page: n, amount: { words, chars } });

  it("are kept by day and document, each page once, with how much is on it", () => {
    let log = withRead(noReadings(), "2026-12-24", "a", [page(2, 500), page(1, 300)]);
    log = withRead(log, "2026-12-24", "a", [page(2, 500), page(3, 200, 10)]);
    log = withRead(log, "2026-12-25", "a", [page(3, 200, 10)]);
    log = withRead(log, "2026-12-25", "b", [page(1, 0, 800)]);
    expect(log).toEqual({
      version: 1,
      days: { "2026-12-24": { a: [1, 2, 3] }, "2026-12-25": { a: [3], b: [1] } },
      pages: { a: { 1: [300, 0], 2: [500, 0], 3: [200, 10] }, b: { 1: [0, 800] } },
    });
  });

  it("are the same log when none of them is new", () => {
    const log = withRead(noReadings(), "2026-12-24", "a", [page(1, 300)]);
    expect(withRead(log, "2026-12-24", "a", [page(1, 300)])).toBe(log);
    expect(withRead(log, "2026-12-24", "a", [])).toBe(log);
  });

  it("keep what a page held when it was first read", () => {
    const log = withRead(withRead(noReadings(), "2026-12-24", "a", [page(1, 300)]), "2026-12-25", "a", [page(1, 9)]);
    expect(log.pages).toEqual({ a: { 1: [300, 0] } });
  });

  it("leave the log they are added to as it was", () => {
    const log = withRead(noReadings(), "2026-12-24", "a", [page(1, 300)]);
    withRead(log, "2026-12-24", "a", [page(2, 500)]);
    expect(log).toEqual({ version: 1, days: { "2026-12-24": { a: [1] } }, pages: { a: { 1: [300, 0] } } });
  });

  it("are told from what is no such log", () => {
    expect(isReadingLog(noReadings())).toBe(true);
    expect(isReadingLog({ version: 1, days: { "2026-12-24": { a: [1, 2] } }, pages: { a: { 1: [3, 0], 2: [0, 4] } } })).toBe(true);
    const not: unknown[] = [
      null,
      [],
      "{}",
      { version: 2, days: {}, pages: {} },
      { version: 1, days: [], pages: {} },
      { version: 1, days: {} },
      { version: 1, days: { "24 Dec": { a: [1] } }, pages: {} },
      { version: 1, days: { "2026-12-24": { a: ["1"] } }, pages: {} },
      { version: 1, days: { "2026-12-24": { a: [0] } }, pages: {} },
      { version: 1, days: { "2026-12-24": [1] }, pages: {} },
      { version: 1, days: {}, pages: { a: { 1: [3] } } },
      { version: 1, days: {}, pages: { a: { 1: [3, -1] } } },
      { version: 1, days: {}, pages: { a: { one: [3, 0] } } },
    ];
    expect(not.map(isReadingLog)).toEqual(not.map(() => false));
  });
});

describe("what has been read so far", () => {
  const log: ReadingLog = {
    version: 1,
    days: { "2026-12-24": { a: [2, 3], b: [1] }, "2026-12-22": { a: [1, 2] } },
    pages: { a: { 1: [300, 0], 2: [500, 0], 3: [200, 10] }, b: { 1: [0, 800] } },
  };

  it("is how much was on the pages read each day, and each page once in all", () => {
    const s = summaryOf(log, [], "2026-12-24");
    expect(s.days).toEqual([
      { day: "2026-12-22", words: 800, chars: 0 },
      { day: "2026-12-24", words: 700, chars: 810 },
    ]);
    expect([s.today, s.words, s.chars, s.documents, s.questions]).toEqual(["2026-12-24", 1000, 810, 2, 0]);
  });

  it("has the days on which something was only asked or noted, with nothing read on them", () => {
    const s = summaryOf(
      log,
      [
        { id: "a", document: true, days: ["2026-12-01", "2026-12-22"], questions: 3 },
        { id: "c", document: true, days: ["2026-11-30"], questions: 1 },
        { id: "d", document: true, days: [], questions: 0 },
        { id: "k", document: false, days: ["2026-12-23"], questions: 2 },
      ],
      "2026-12-24",
    );
    expect(s.days.map((d) => [d.day, d.words])).toEqual([
      ["2026-11-30", 0],
      ["2026-12-01", 0],
      ["2026-12-22", 800],
      ["2026-12-23", 0],
      ["2026-12-24", 700],
    ]);
    // Pages of a and b were read and c was asked about; d was only added, and k is a collection, which is not read.
    expect([s.documents, s.questions]).toEqual([3, 6]);
  });

  it("is nothing where nothing is known", () => {
    expect(summaryOf(noReadings(), [], "2026-12-24")).toEqual({ today: "2026-12-24", days: [], words: 0, chars: 0, documents: 0, questions: 0 });
  });
});

describe("how deep a day is drawn", () => {
  const day = (n: number, words: number, chars = 0) => ({ day: `2026-12-${String(n).padStart(2, "0")}`, words, chars });

  it("goes by where the day stands among the reader's own", () => {
    const levels = levelsOf([day(1, 100), day(2, 800), day(3, 300), day(4, 400), day(5, 500), day(6, 600), day(7, 700), day(8, 200)]);
    expect([...levels]).toEqual([
      ["2026-12-01", 1],
      ["2026-12-02", 4],
      ["2026-12-03", 2],
      ["2026-12-04", 2],
      ["2026-12-05", 3],
      ["2026-12-06", 3],
      ["2026-12-07", 4],
      ["2026-12-08", 1],
    ]);
  });

  it("is deepest for the only day there is", () => {
    expect([...levelsOf([day(1, 40)]).values()]).toEqual([4]);
  });

  it("is lightest for a day with a question or a note and nothing read", () => {
    expect([...levelsOf([day(1, 0), day(2, 5000)]).values()]).toEqual([1, 4]);
  });

  it("counts characters as it does words", () => {
    expect([...levelsOf([day(1, 0, 900), day(2, 100)]).values()]).toEqual([4, 2]);
  });
});

describe("the picture of the days", () => {
  const summary = (today: string, ...days: [string, number][]): ReadingSummary => ({ today, days: days.map(([day, words]) => ({ day, words, chars: 0 })), words: 0, chars: 0, documents: 0, questions: 0 });
  // 24 December 2026 is a Thursday.

  it("has 26 weeks of seven days, Monday first", () => {
    const { squares } = gridOf(summary("2026-12-24", ["2025-01-01", 100]));
    expect([WEEKS, squares.length]).toEqual([26, 182]);
    expect([squares[0]!.day, squares[6]!.day, squares[7]!.day, squares[181]!.day]).toEqual(["2026-06-29", "2026-07-05", "2026-07-06", "2026-12-27"]);
  });

  it("ends with this week once there are more weeks than it holds, and the days to come are empty", () => {
    const { squares } = gridOf(summary("2026-12-24", ["2025-01-01", 100], ["2026-12-23", 300], ["2026-12-24", 200], ["2026-12-25", 900]));
    expect(squares.slice(175).map((s) => [s.day.slice(8), s.level, s.ahead])).toEqual([
      ["21", 0, false],
      ["22", 0, false],
      ["23", 3, false],
      ["24", 2, false],
      ["25", 0, true],
      ["26", 0, true],
      ["27", 0, true],
    ]);
  });

  it("begins with the week the reader began in, until then", () => {
    const began = gridOf(summary("2026-12-24", ["2026-12-09", 0], ["2026-12-24", 500]));
    expect(began.squares[0]!.day).toBe("2026-12-07");
    expect(began.squares.flatMap((s, n) => (s.level ? [[n, s.day, s.level]] : []))).toEqual([
      [2, "2026-12-09", 1],
      [17, "2026-12-24", 4],
    ]);
    expect(gridOf(summary("2026-12-24")).squares[0]!.day).toBe("2026-12-21");
  });

  it("names each month over the week its first day is in", () => {
    expect(gridOf(summary("2026-12-24", ["2025-01-01", 100])).months).toEqual([
      { week: 0, month: 7 },
      { week: 4, month: 8 },
      { week: 9, month: 9 },
      { week: 13, month: 10 },
      { week: 17, month: 11 },
      { week: 22, month: 12 },
    ]);
    expect(gridOf(summary("2026-12-24")).months).toEqual([
      { week: 1, month: 1 },
      { week: 6, month: 2 },
      { week: 10, month: 3 },
      { week: 14, month: 4 },
      { week: 18, month: 5 },
      { week: 23, month: 6 },
    ]);
  });

  it("names the month it begins in too, where there is room before the next", () => {
    expect(gridOf(summary("2026-12-24", ["2026-12-09", 0])).months.slice(0, 2)).toEqual([
      { week: 0, month: 12 },
      { week: 3, month: 1 },
    ]);
  });
});

describe("what the text read is as long as", () => {
  const few: Books = {
    words: [
      { title: "Short", length: 1000 },
      { title: "Long", length: 10_000 },
    ],
    chars: [{ title: "短", length: 500 }],
  };
  const like = (words: number, chars = 0, books = few) => likened({ words, chars }, books).like;

  it("is the book it is nearest to, whole or by halves", () => {
    expect(likened({ words: 1040, chars: 0 }, few)).toEqual({ kind: "words", count: 1040, like: { book: "Short", times: 1 } });
    expect(like(540)).toEqual({ book: "Short", times: 0.5 });
    expect(like(760)).toEqual({ book: "Short", times: 0.75 });
    expect(like(1450)).toEqual({ book: "Short", times: 1.5 });
    expect(like(2600)).toEqual({ book: "Short", times: 2.5 });
    expect(like(5600)).toEqual({ book: "Long", times: 0.5 });
    expect(like(31_000)).toEqual({ book: "Long", times: 3 });
  });

  it("is said the plain way where that is near enough", () => {
    const two: Books = { words: [{ title: "A", length: 1000 }, { title: "B", length: 2100 }], chars: [] };
    // Twice A is nearer, but all of B is near enough and plainer.
    expect(like(2020, 0, two)).toEqual({ book: "B", times: 1 });
    // Not near enough: 2400 is a seventh more than B.
    expect(like(2400, 0, two)).toEqual({ book: "A", times: 2.5 });
  });

  it("is nothing where no book comes near", () => {
    expect(like(300)).toBeNull();
    expect(like(0)).toBeNull();
    expect(like(3900)).toBeNull();
  });

  it("is many times the longest where there is more than that", () => {
    expect(like(68_000)).toEqual({ book: "Long", times: 7 });
    expect(like(1_000_000)).toEqual({ book: "Long", times: 100 });
  });

  it("goes by characters where there are more of those", () => {
    expect(likened({ words: 100, chars: 520 }, few)).toEqual({ kind: "chars", count: 520, like: { book: "短", times: 1 } });
    expect(likened({ words: 520, chars: 520 }, few).kind).toBe("words");
  });

  it("has its books in order of length, each named once", () => {
    for (const books of [BOOKS.words, BOOKS.chars]) {
      expect(books.map((b) => b.length)).toEqual(books.map((b) => b.length).sort((a, b) => a - b));
      expect(new Set(books.map((b) => b.length)).size).toBe(books.length);
    }
    const titles = [...BOOKS.words, ...BOOKS.chars].map((b) => b.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("likens each of its books to itself", () => {
    for (const kind of ["words", "chars"] as const) for (const b of BOOKS[kind]) expect(likened({ words: 0, chars: 0, [kind]: b.length }).like).toEqual({ book: b.title, times: 1 });
  });

  it("finds a book for anything from the shortest of them upwards, and never one that is far off", () => {
    const far: unknown[] = [];
    for (const kind of ["words", "chars"] as const)
      for (let n = BOOKS[kind][0]!.length; n < 30_000_000; n = Math.ceil(n * 1.02)) {
        const found = likened({ words: 0, chars: 0, [kind]: n }).like;
        const of = BOOKS[kind].find((b) => b.title === found?.book);
        if (!found || !of || Math.abs(Math.log(n / (found.times * of.length))) > Math.log(1.25)) far.push([kind, n, found]);
      }
    expect(far).toEqual([]);
  });
});

it("rounds a count to what can be said of it", () => {
  expect([0, 37, 544, 1234, 8960, 12_449, 123_600, 999_600, 1_274_000].map(roughly)).toEqual([0, 37, 540, 1200, 9000, 12_000, 124_000, 1_000_000, 1_270_000]);
});
