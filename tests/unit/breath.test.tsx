import { describe, expect, it } from "vitest";
import { BREATH_EVERY, lies, over, raised, swell } from "../../src/renderer/src/breath";

const [COLS, ROWS] = [60, 38];
/** How high the swell stands on every square of a ground 60 by 38, at a time. */
const ground = (at: number) => Array.from({ length: COLS * ROWS }, (_, k) => swell(k % COLS, Math.floor(k / COLS), at, 7));
const mean = (of: number[]) => of.reduce((a, b) => a + b, 0) / of.length;
/** The mean height in each row of a strip four squares wide that starts at a column: a crest leans, so a wide strip would smear it. */
const rows = (of: number[], from = 28) => Array.from({ length: ROWS }, (_, y) => mean(of.slice(y * COLS + from, y * COLS + from + 4)));
/** The same, each row taken with the two above it and the two below: squares are each a little before or behind, which is not the crest. */
const smooth = (of: number[], from = 28) => rows(of, from).map((_, y, all) => mean(all.slice(Math.max(0, y - 2), y + 3)));
/** The rows of such a strip where a crest lies: higher than the rows next to them, and high. */
const crests = (of: number[], from = 28) => smooth(of, from).flatMap((v, y, all) => (v > 0.3 && v >= (all[y - 1] ?? 0) && v > (all[y + 1] ?? 0) ? [y] : []));

describe("the swell that crosses the mosaic", () => {
  it("stands between nothing and a whole crest, and reaches both: there are crests and there are troughs", () => {
    const seen = [0, 3000, 9000, 20_000, 47_000].flatMap(ground);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1);
    expect(Math.max(...seen)).toBeGreaterThan(0.9);
    expect(Math.min(...seen)).toBeLessThan(0.05);
    // The sea is mostly low, with crests on it: more of the ground is under the middle than over it.
    expect(seen.filter((v) => v < 0.5).length).toBeGreaterThan(seen.length * 0.55);
  });

  it("is a wave: down the ground it is high and low by turns, a crest or two at a time", () => {
    const at = ground(5000);
    const down = rows(at);
    expect(Math.max(...down) - Math.min(...down)).toBeGreaterThan(0.45);
    expect(crests(at).length).toBeGreaterThanOrEqual(1);
    expect(crests(at).length).toBeLessThanOrEqual(3);
  });

  it("does not lie level: ten squares to the right, a crest is some way higher up the page", () => {
    for (const at of [0, 4000, 13_000]) {
      const now = ground(at);
      const left = crests(now, 20).find((y) => y > 12)!;
      // The crest that is the same one is the nearest above: a crest comes every thirty rows or so in a strip.
      const right = crests(now, 30).filter((y) => y < left).at(-1)!;
      expect(left - right).toBeGreaterThanOrEqual(3);
      expect(left - right).toBeLessThanOrEqual(12);
    }
  });

  it("rolls on briskly: in a strip, a crest is lower on the page a second and a half later by six or seven squares", () => {
    const start = crests(ground(0))[0]!;
    const later = crests(ground(1500)).find((y) => y > start && y - start < 12)!;
    expect(later - start).toBeGreaterThanOrEqual(5);
    expect(later - start).toBeLessThanOrEqual(9);
  });

  it("comes on without steps: from one drawing of it to the next no square rises or falls by more than a twentieth of a crest", () => {
    const [before, after] = [ground(12_000), ground(12_000 + BREATH_EVERY)];
    expect(Math.max(...before.map((b, k) => Math.abs(after[k]! - b)))).toBeLessThan(1 / 20);
  });

  it("is one line along its length: where a crest is, it is there all the way across, higher here and lower there", () => {
    for (const at of [0, 5000, 11_000, 26_000]) {
      const now = ground(at);
      // In every strip the highest the swell stands, somewhere down the ground, is a good part of a crest.
      for (let x = 0; x < COLS - 4; x += 8) expect(Math.max(...rows(now, x))).toBeGreaterThan(0.3);
    }
  });

  it("is ragged at its edge: squares side by side are near each other and not the same", () => {
    const at = ground(30_000);
    const beside = at.slice(0, -1).flatMap((v, k) => (k % COLS === COLS - 1 ? [] : [Math.abs(at[k + 1]! - v)]));
    expect(mean(beside)).toBeGreaterThan(0.01);
    expect(mean(beside)).toBeLessThan(0.12);
  });

  it("is the same again for the same square at the same time", () => {
    expect(swell(12, 5, 8000, 7)).toBe(swell(12, 5, 8000, 7));
    expect(swell(12, 5, 8000, 7)).not.toBe(swell(12, 5, 8000, 8));
  });
});

describe("how much of a square's colour lies on the ground under the swell", () => {
  it("is far more on a crest than in a trough, even for the faintest square: a third of its colour and more", () => {
    expect(lies(0.05, 1) - lies(0.05, 0)).toBeGreaterThan(0.33);
    expect(lies(0.33, 1) - lies(0.33, 0)).toBeGreaterThan(0.33);
    // In a trough the ground is nearly paper.
    expect(lies(0.05, 0)).toBeLessThan(0.02);
    expect(lies(0.33, 0)).toBeLessThan(0.12);
  });

  it("is never heavy: the strongest square on a whole crest is under two thirds of its colour, and no square is bare", () => {
    expect(lies(0.33, 1)).toBeLessThan(0.66);
    expect(lies(0.05, 0)).toBeGreaterThan(0);
  });

  it("leaves the ground, taken all together, pale: no more than a quarter fuller than it was with no swell", () => {
    const heights = [0, 7000, 19_000, 33_000].flatMap(ground);
    const amounts = heights.map((_, k) => 0.05 + 0.28 * ((k * 0.6180339887) % 1) ** 2);
    const [was, is] = [mean(amounts), mean(heights.map((h, k) => lies(amounts[k]!, h)))];
    expect(is).toBeLessThan(was * 1.25);
    expect(is).toBeGreaterThan(was * 0.75);
  });
});

describe("a square under the pointer", () => {
  it("is as a square on a crest, and never fuller than that: the pointer raises the swell where it is", () => {
    for (const amount of [0.05, 0.2, 0.33])
      for (const height of [0, 0.4, 1])
        for (const by of [0.3, 1]) {
          expect(raised(amount, height, by)).toBeLessThanOrEqual(lies(amount, 1));
          expect(raised(amount, height, by)).toBeGreaterThanOrEqual(lies(amount, height));
        }
    expect(raised(0.05, 0, 1)).toBe(lies(0.05, 1));
    expect(raised(0.2, 0.4, 0)).toBe(lies(0.2, 0.4));
  });

  it("is laid over what lies there by just what brings it to that much, its colour being the same", () => {
    // One colour over itself: what shows is the first and, of what the first leaves, the second.
    for (const [under, wanted] of [[0.1, 0.45], [0.3, 0.3], [0.02, 0.6]] as const) {
      const more = over(under, wanted);
      expect(under + more * (1 - under)).toBeCloseTo(wanted, 10);
    }
    // Nothing is ever taken away by it.
    expect(over(0.5, 0.4)).toBe(0);
  });
});
