import { describe, expect, it } from "vitest";
import { findQuote, lettersIn, rectsBetween, translationWidth } from "../../src/renderer/src/beside";
import { passageAt, passageOver, passagesOn, reachOf } from "../../src/renderer/src/passages";
import { boxesFrom } from "../../src/renderer/src/selection";
import { wordsBetween } from "../../src/renderer/src/seek";
import { bare } from "../../src/shared/translation";

const line = (text: string, top: number, left = 0) => ({ text, rect: { left, top, width: text.length * 10, height: 10 } });

describe("a page's letters, and where they lie", () => {
  it("are its runs laid end to end, letters and digits alone", () => {
    expect(lettersIn([line("Com-", 0), line("pression, 2nd", 20)])).toBe("compression2nd");
    expect(lettersIn([])).toBe("");
  });

  it("lie where the same words are found by looking for them", () => {
    const runs = [line("The model uses scaled", 0), line("dot-product attention here", 20)];
    const start = lettersIn(runs).indexOf(bare("scaled dot-product attention"));
    const found = rectsBetween(runs, start, start + bare("scaled dot-product attention").length);
    expect(found).toHaveLength(2);
    expect(found).toEqual(findQuote(runs, "scaled dot-product attention"));
  });

  it("are given one place for each run they stand in, and none where none stand", () => {
    const runs = [line("First line of it", 0), line("— 12 —", 20), line("and the second", 40)];
    const rects = rectsBetween(runs, 0, lettersIn(runs).length);
    expect(rects.map((r) => r.top)).toEqual([0, 20, 40]);
    // The dashes around the number are no part of it.
    expect(rects[1]!.left).toBeGreaterThan(0);
    expect(rects[1]!.left + rects[1]!.width).toBeLessThan(60);
    expect(rectsBetween(runs, 5, 5)).toEqual([]);
    expect(rectsBetween(runs, 900, 950)).toEqual([]);
  });

  it("count a character that stands for several letters as each of them, at its one place", () => {
    const runs = [line("an oﬃce", 0)];
    expect(lettersIn(runs)).toBe("anoffice");
    const first = rectsBetween(runs, 3, 4);
    expect(first[0]!.width).toBeGreaterThan(0);
    expect(rectsBetween(runs, 5, 6)).toEqual(first);
    expect(rectsBetween(runs, 6, 7)[0]!.left).toBeCloseTo(first[0]!.left + first[0]!.width, 5);
  });
});

describe("the words a stretch of a page's letters stands in", () => {
  const page = (...runs: ReturnType<typeof line>[]) => ({ runs, width: 1000, height: 1000 });

  it("are given as they are read, with a space where a line ends and the stop that closes them", () => {
    const text = page(line("Before it. The model uses scaled", 0), line("dot-product attention (see below).", 20), line("After it.", 40));
    const letters = lettersIn(text.runs);
    expect(wordsBetween(text, letters.indexOf(bare("The model")), letters.indexOf(bare("After it")))).toBe("The model uses scaled dot-product attention (see below).");
  });

  it("keep what closes a line in their middle, and what opens one, also where it is set by itself", () => {
    const text = page(line("Before. It begins here,", 0), line("(and goes on) for a line more;", 20), line("“then” it ends. After.", 40));
    const letters = lettersIn(text.runs);
    expect(wordsBetween(text, letters.indexOf(bare("It begins")), letters.indexOf(bare("After")))).toBe("It begins here, (and goes on) for a line more; “then” it ends.");
    // A stop that the page sets apart from the words before it.
    const apart = page(line("One thing", 0), line(";", 0, 90), line("another thing", 0, 110), line(".", 0, 240), line("And more", 20));
    expect(wordsBetween(apart, 0, bare("One thing another thing").length)).toBe("One thing; another thing");
  });

  it("have a space where a line leaves a gap", () => {
    // The first two stand apart; the third follows the second with nothing between them.
    const text = page(line("Left", 0), line("right", 0, 60), line("ly", 0, 110));
    expect(wordsBetween(text, 0, lettersIn(text.runs).length)).toBe("Left rightly");
  });

  it("keep the bracket or the quotation mark that opens them, and leave the one that opens what follows", () => {
    const text = page(line("He said “named” things (so)“and more”", 0));
    const from = lettersIn(text.runs).indexOf("named");
    expect(wordsBetween(text, from, from + "namedthingsso".length)).toBe("“named” things (so)");
  });

  it("are nothing for a stretch with no letters in it", () => {
    expect(wordsBetween(page(line("Some words", 0)), 4, 4)).toBe("");
  });
});

describe("the column of the translation", () => {
  it("is a share of the window, never too narrow to read in nor a line too long", () => {
    expect([1280, 1512, 1728, 1920, 2560].map((w) => translationWidth(w))).toEqual([440, 440, 501, 557, 600]);
  });
  it("leaves the pages 660 pixels, down to the narrowest it can be", () => {
    expect(translationWidth(1000)).toBe(340);
    expect(translationWidth(900)).toBe(340);
  });
  it("is as wide as the reader made it, within what it may be and what the pages need", () => {
    expect(translationWidth(1920, 2000)).toBe(720);
    expect(translationWidth(1920, 520)).toBe(520);
    expect(translationWidth(1280, 720)).toBe(620);
    expect(translationWidth(1920, 100)).toBe(340);
  });
});

describe("the passages the blocks of a translated page are of", () => {
  /** A page of two columns, 1000 wide and 1000 high: the left one is read to its foot before the right one is begun. */
  const left = [line("Its first passage opens here", 100, 50), line("and closes on this line.", 130, 50), line("The second one begins low in", 880, 50), line("the left column and goes", 910, 50)];
  const right = [line("on at the head of the right", 100, 550), line("one, where it also ends.", 130, 550), line("A third passage stands alone.", 300, 550)];
  const text = { runs: [...left, ...right], width: 1000, height: 1000 };
  const blocks = [
    { opens: "Its first passage opens", closes: "closes on this line." },
    { opens: "The second one begins", closes: "where it also ends." },
    { opens: "A third passage", closes: "stands alone." },
    { opens: "Nothing of this is on the page", closes: "at all." },
  ];
  const found = passagesOn(7, text, blocks);

  it("lie where the same letters lie when the whole page is gone through for them", () => {
    const whole = [{ page: 7, rect: { left: 0, top: 0, width: 1000, height: 1000 } }];
    expect(found.of.map((p) => p !== null)).toEqual([true, true, true, false]);
    for (const p of found.of) if (p) expect(p.boxes).toEqual(boxesFrom(rectsBetween(text.runs, p.start, p.end), whole));
    expect(found.of[0]!.boxes.map((b) => [b.page, b.y])).toEqual([
      [7, 0.1],
      [7, 0.13],
    ]);
    expect(found.gaps).toEqual([]);
  });

  it("begin where they are begun to be read, which in columns is not at their highest line", () => {
    const second = found.of[1]!;
    // Its lines are given from the top of the page down, the right column's first.
    expect(second.boxes.map((b) => b.y)).toEqual([0.1, 0.13, 0.88, 0.91]);
    expect(second.y).toBe(0.88);
    expect(reachOf(second)).toEqual({ from: 0.1, to: expect.closeTo(0.92, 5) });
  });

  it("are found again by a point on one of their lines, or in the white next to it, and by none elsewhere", () => {
    const at = (x: number, y: number) => passageAt(found.of, { page: 7, x, y });
    expect(at(0.1, 0.11)).toBe(0);
    expect(at(0.6, 0.11)).toBe(1);
    expect(at(0.1, 0.89)).toBe(1);
    // Between two lines of one, and just under its last.
    expect(at(0.1, 0.125)).toBe(0);
    expect(at(0.1, 0.145)).toBe(0);
    expect(at(0.6, 0.31)).toBe(2);
    // Well clear of every line, beside a line, and on another page.
    expect(at(0.1, 0.5)).toBe(-1);
    expect(at(0.45, 0.11)).toBe(-1);
    expect(passageAt(found.of, { page: 8, x: 0.1, y: 0.11 })).toBe(-1);
  });

  it("make one passage with another, from where the earlier one on the page begins to where the later one ends", () => {
    const [first, third] = [found.of[0]!, found.of[2]!];
    const over = passageOver(7, text, first, third)!;
    expect([over.start, over.end]).toEqual([first.start, third.end]);
    expect(over.boxes.map((b) => b.y)).toEqual([0.1, 0.1, 0.13, 0.13, 0.3, 0.88, 0.91]);
    expect(over.y).toBe(0.1);
    // Whichever is given first: a translation's blocks need not be in the order of the page's print.
    expect(passageOver(7, text, third, first)).toEqual(over);
    // One that lies in the other is nothing more.
    expect(passageOver(7, text, over, found.of[1]!)).toEqual(over);
  });

  it("are none where the page has no print, or the translation no blocks", () => {
    expect(passagesOn(1, { runs: [], width: 1000, height: 1000 }, blocks)).toEqual({ of: [null, null, null, null], gaps: [] });
    expect(passagesOn(1, text, [])).toEqual({ of: [], gaps: [] });
  });
});
