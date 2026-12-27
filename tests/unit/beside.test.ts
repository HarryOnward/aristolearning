import { describe, expect, it } from "vitest";
import { arrange, clear, findQuote, GUTTER, REACH, settle } from "../../src/renderer/src/beside";

describe("the page and the margin beside it", () => {
  const WIDE = [1108, 1280, 1440, 1920, 2560];
  it("stands in the middle while nothing is open beside it", () => {
    for (const width of WIDE) {
      const a = arrange(width);
      expect(a.narrow, String(width)).toBe(false);
      expect(Math.abs(a.left - (width - a.left - a.page)), String(width)).toBeLessThanOrEqual(1);
      // A folded question has room at its edge.
      expect(a.flags).toBeGreaterThanOrEqual(200);
      expect(a.left + a.page + a.flags).toBeLessThanOrEqual(width);
    }
  });
  it("moves over just far enough to leave an open answer its full width, and stays the same size", () => {
    for (const width of WIDE) {
      const a = arrange(width);
      const left = a.left + a.shift;
      expect(a.shift).toBeLessThanOrEqual(0);
      expect(left).toBeGreaterThanOrEqual(GUTTER);
      expect(a.slip).toBeGreaterThanOrEqual(440);
      expect(left + a.page + a.slip + GUTTER, String(width)).toBeLessThanOrEqual(width);
    }
    expect(arrange(2560).shift).toBe(0);
  });
  it("makes the page larger with the window, up to its widest", () => {
    expect(arrange(1280).page).toBeGreaterThan(arrange(1120).page);
    expect(arrange(1920).page).toBe(920);
    expect(arrange(2560).page).toBe(920);
  });
  it("is as much smaller or larger as the reader made it, and never larger than there is room for", () => {
    for (const width of [900, ...WIDE]) {
      const usual = arrange(width);
      const small = arrange(width, null, 0.8);
      expect(small.page).toBeLessThan(usual.page);
      expect(small.full).toBe(false);
      const large = arrange(width, null, 1.3);
      expect(large.page).toBeGreaterThanOrEqual(usual.page);
      expect(large.left + large.shift).toBeGreaterThanOrEqual(GUTTER);
      if (!large.narrow) expect(large.left + large.shift + large.page + large.slip + GUTTER, String(width)).toBeLessThanOrEqual(width);
    }
    expect(arrange(2560, null, 0.8).page).toBe(736);
    expect(arrange(2560, null, 1.2).page).toBe(1104);
    expect(arrange(900, null, 1.3).full).toBe(true);
    expect(arrange(2560).full).toBe(false);
  });
  it("grows to half as large again wherever a question has room beside it as usual, each step larger than the last", () => {
    for (let width = 1108; width <= 2600; width += 4) {
      const sizes = [1, 1.1, 1.2, 1.3, 1.4, 1.5].map((size) => arrange(width, null, size));
      for (const [i, a] of sizes.entries()) {
        if (i > 0) expect(a.page, `${width} at ${i}`).toBeGreaterThan(sizes[i - 1]!.page);
        expect(a.full, `${width} at ${i}`).toBe(false);
        // Even then a flag has room for its number, and the page is all in sight.
        expect(a.left).toBeGreaterThanOrEqual(GUTTER);
        expect(a.left + a.page + 48).toBeLessThanOrEqual(width);
      }
      expect(sizes[5]!.page, String(width)).toBe(Math.floor(Math.min(920, width * 0.6) * 1.5));
    }
  });
  it("made larger, has the question beside it narrower first, and only then under it no more but over its edge", () => {
    const [usual, larger, largest] = [arrange(1280), arrange(1280, null, 1.1), arrange(1280, null, 1.5)];
    expect(larger.narrow).toBe(false);
    expect(larger.slip).toBeLessThan(usual.slip);
    expect(larger.slip).toBeGreaterThanOrEqual(340);
    expect(largest).toMatchObject({ narrow: true, shift: 0, slip: 560 });
    // What the reader gave the question does not make the text smaller again.
    expect(arrange(1440, 700, 1.1).page).toBe(arrange(1440, null, 1.1).page);
  });
  it("gives the question more room in a large window, but never a line too long to read", () => {
    expect(arrange(1920).slip).toBeGreaterThan(arrange(1440).slip);
    expect(arrange(2560).slip).toBe(560);
  });
  it("takes the width the reader chose, the page moving over and then making room by growing smaller", () => {
    const usual = arrange(1440);
    const less = arrange(1440, 380);
    expect(less.slip).toBe(380);
    expect(less.page).toBe(usual.page);
    expect(less.shift).toBeGreaterThan(usual.shift);
    const more = arrange(1440, 700);
    expect(more.slip).toBe(700);
    expect(more.page).toBeLessThan(usual.page);
    expect(more.left + more.shift).toBe(GUTTER);
    expect(more.left + more.shift + more.page + more.slip + GUTTER).toBe(1440);
  });
  it("keeps what the reader chose within what can be read, on both sides", () => {
    expect(arrange(1440, 10).slip).toBe(340);
    expect(arrange(2560, 5000).slip).toBe(720);
    const tight = arrange(1120, 700);
    expect(tight.page).toBeGreaterThanOrEqual(560);
    expect(tight.slip).toBeLessThan(700);
  });
  it("gives a page of small print more, as long as what is opened beside it keeps its usual width", () => {
    for (const width of [1000, 1120, 1280, 1440, 1728, 2560]) {
      const [plainly, more] = [arrange(width), arrange(width, null, 1, 1.1)];
      expect(more.page, String(width)).toBeGreaterThanOrEqual(plainly.page);
      expect([more.slip, more.narrow], String(width)).toEqual([plainly.slip, plainly.narrow]);
    }
    expect([arrange(1440, null, 1, 1.1).page, arrange(2560, null, 1, 1.1).page]).toEqual([950, 1012]);
  });

  it("keeps a page of large print to its own widest in a window of any width, and makes it smaller or larger from there as the reader says", () => {
    for (const width of [1280, 1440, 1920, 2560]) {
      const [any, large] = [arrange(width), arrange(width, null, 1, 1, 666)];
      expect(large.page, String(width)).toBe(666);
      // It stands in the middle as any page does, and what is opened beside it is as wide as beside any.
      expect(Math.abs(large.left - (width - large.left - large.page)), String(width)).toBeLessThanOrEqual(1);
      expect([large.slip, large.narrow, large.wide], String(width)).toEqual([any.slip, any.narrow, any.wide]);
    }
    // Where there is room for less than that, it has what any page has.
    expect(arrange(1108, null, 1, 1, 666).page).toBe(arrange(1108).page);
    // In a narrow window too, where a page is otherwise as wide as the window lets it be.
    expect([arrange(1000).page, arrange(1000, null, 1, 1, 666).page]).toEqual([760, 666]);
    expect(arrange(700, null, 1, 1, 666).page).toBe(arrange(700).page);
    expect([arrange(1920, null, 0.8, 1, 666).page, arrange(1920, null, 1.2, 1, 666).page, arrange(1000, null, 1.1, 1, 666).page]).toEqual([532, 799, 732]);
  });

  it("in a narrow window what is opened lies over the page as wide as the reader made it, and never beyond the window", () => {
    const usual = arrange(1000);
    expect(usual).toMatchObject({ narrow: true, slip: 560 });
    for (const [chosen, slip] of [[700, 700], [100, 340], [5000, 720]] as const) expect(arrange(1000, chosen), String(chosen)).toEqual({ ...usual, slip });
    // In a smaller window still, the window is the limit before the reader's widest is: it then reaches from beyond the page's far edge to the room kept clear at the near one.
    const small = arrange(700, 5000);
    expect(small.slip).toBeGreaterThan(560);
    expect(small.slip).toBeLessThan(720);
    expect(small.left + small.page + REACH - small.slip).toBe(GUTTER);
  });

  it("in a narrow window keeps the page readable and leaves only room for a flag's number", () => {
    const a = arrange(900, 500);
    expect(a.narrow).toBe(true);
    expect(a.shift).toBe(0);
    expect(a.page).toBeGreaterThanOrEqual(700);
    expect(a.left + a.page + 48).toBeLessThanOrEqual(900);
  });
});

describe("flags at the edge of the page", () => {
  it("stand level with their passages when there is room", () => {
    expect(settle([100, 300, 500], [34, 34, 34])).toEqual([100, 300, 500]);
  });
  it("are moved down just far enough not to overlap", () => {
    expect(settle([100, 110, 112, 400], [34, 34, 34, 34])).toEqual([100, 140, 180, 400]);
  });
  it("leave the open one where it is: the ones before it go up, the ones after it go down", () => {
    expect(settle([100, 110, 112], [34, 300, 34], { index: 1, top: 110 })).toEqual([70, 110, 416]);
  });
  it("never leave the top of the pages, even to make room for the open one", () => {
    expect(settle([20, 24, 30], [34, 34, 200], { index: 2, top: 30 })).toEqual([8, 48, 88]);
  });
});

describe("an open question lying over the page, in a narrow window", () => {
  it("stands below its passage when there is as much room there as above it", () => {
    expect(clear({ from: 0, to: 600 }, { top: 200, bottom: 240 })).toEqual({ top: 248, room: 336 });
  });
  it("stands above it otherwise, from the top of what is seen down to the passage", () => {
    expect(clear({ from: 1000, to: 1600 }, { top: 1400, bottom: 1440 })).toEqual({ top: 1016, room: 376 });
  });
  it("stands below it all the same when the whole of it can be read there, however much more room there is above", () => {
    // 236 below the passage, 276 above it.
    const seen = { from: 1000, to: 1600 };
    const passage = { top: 1300, bottom: 1340 };
    expect(clear(seen, passage, [], 200, 150)).toEqual({ top: 1348, room: 236 });
    // Taller than that, or needing more than there is to be read in: where there is more room.
    expect(clear(seen, passage, [], 200, 240)).toEqual({ top: 1016, room: 276 });
    expect(clear(seen, passage, [], 250, 150)).toEqual({ top: 1016, room: 276 });
  });
  it("still leaves its passage clear once the flags before it have been given their room", () => {
    const passage = { top: 390, bottom: 430 };
    const spot = clear({ from: 0, to: 560 }, passage, [34, 34])!;
    const tops = settle([0, 0, passage.top], [34, 34, spot.room], { index: 2, top: spot.top });
    expect(tops[2]).toBe(spot.top);
    expect(tops[2]! + spot.room).toBeLessThan(passage.top);
    // With too many of them above, it stands below instead.
    expect(clear({ from: 0, to: 800 }, passage, Array(8).fill(34))!.top).toBe(438);
  });
  it("gives up when neither side has room for it, as with a passage that fills the window", () => {
    expect(clear({ from: 0, to: 600 }, { top: 100, bottom: 500 })).toBeNull();
  });
});

describe("finding a passage again by its words", () => {
  const line = (text: string, top: number) => ({ text, rect: { left: 0, top, width: text.length * 10, height: 10 } });
  it("gives the part of each line the passage takes up, whatever white space the lines were joined with", () => {
    const found = findQuote([line("The model uses scaled", 0), line("dot-product attention here", 20)], "scaled dot-product attention");
    expect(found).toEqual([
      { left: expect.closeTo(153, 0), top: 0, width: expect.closeTo(57, 0), height: 10 },
      { left: 0, top: 20, width: expect.closeTo(210, 0), height: 10 },
    ]);
  });
  it("allows for how wide letters are, as a PDF tells the width of a whole line only", () => {
    const [narrow] = findQuote([line("illi mmmm", 0)], "illi");
    const [wide] = findQuote([line("illi mmmm", 0)], "mmmm");
    expect(narrow!.width).toBeLessThan(wide!.width / 2);
    expect(wide!.left + wide!.width).toBeCloseTo(90, 5);
  });
  it("goes by the letters' own widths where they are known, and leaves the rest of a justified line to its spaces", () => {
    const wide = (c: string) => (c === " " ? 0.25 : c === "m" ? 0.8 : 0.4);
    // Six letters of 4 and four of 8 are 56 wide; the two spaces have what is left of 80.
    const run = { text: "aaa mmmm bbb", rect: { left: 0, top: 0, width: 80, height: 11 }, letters: { em: 10, wide } };
    const [found] = findQuote([run], "mmmm");
    expect(found!.left).toBeCloseTo(24, 5);
    expect(found!.width).toBeCloseTo(32, 5);
    // One whose width is not known is taken to be as wide as such letters mostly are.
    const partly = { ...run, letters: { em: 10, wide: (c: string) => (c === "a" ? undefined : wide(c)) } };
    expect(findQuote([partly], "mmmm")[0]!.width).toBeCloseTo(32, 5);
    // Where that cannot be so, as in letters set wide apart, all are taken to be as much wider.
    const apart = { ...run, rect: { ...run.rect, width: 400 } };
    expect(findQuote([apart], "bbb")[0]!.width).toBeCloseTo((400 * 1.2) / 6.1, 5);
  });
  it("finds one copied with other quotation marks, capitals or a joined hyphen, and the first part of one with a piece left out", () => {
    const runs = [line("He “named” the pro-", 0), line("ject after it. It held.", 20)];
    expect(findQuote(runs, 'he "named" the project after it').map((r) => r.top)).toEqual([0, 20]);
    expect(findQuote(runs, "after it … held").map((r) => r.top)).toEqual([20]);
  });
  it("gives nothing when the words are not there", () => {
    expect(findQuote([line("Something else", 0)], "scaled")).toEqual([]);
    expect(findQuote([], "scaled")).toEqual([]);
    expect(findQuote([line("Something else", 0)], " ")).toEqual([]);
  });
});
