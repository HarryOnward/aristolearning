import { describe, expect, it } from "vitest";
import { FADE, SPREAD, read, through, towards, which, write } from "../../src/renderer/src/turn";

const DAY = 86_400_000;
/** A moment of a day where the reader is, in milliseconds from its midnight. */
const on = (day: number, ms = 0) => new Date(1970, 0, 1 + day).getTime() + ms;

describe("which painting is on the ground", () => {
  it("can be any one of them, on any day", () => {
    for (const now of [on(20_003), on(20_009, 5)]) for (let k = 0; k < 7; k++) {
      expect(which(7, now, towards(k, 7, now))).toBe(k);
      expect(which(7, now, towards(k, 7, now, 3), 3)).toBe(k);
    }
  });

  it("is the day's, a different one each day, round and round", () => {
    expect(which(10, on(20_000, 5), null)).toBe(0);
    expect(which(10, on(20_001), null)).toBe(1);
    expect(which(10, on(20_009, DAY - 1), null)).toBe(9);
    expect(which(10, on(20_010), null)).toBe(0);
  });

  it("is as many on from the day's as the reader has asked for another, that day", () => {
    expect(which(10, on(20_000), { day: 20_000, by: 3 })).toBe(3);
    expect(which(10, on(20_008), { day: 20_008, by: 3 })).toBe(1);
  });

  it("is the day's own again the next day", () => {
    expect(which(10, on(20_001), { day: 20_000, by: 3 })).toBe(1);
  });

  it("starts from a painting that was asked for by number, when one was", () => {
    expect(which(10, on(20_000), null, 7)).toBe(7);
    expect(which(10, on(20_000), { day: 20_000, by: 4 }, 7)).toBe(1);
  });
});

describe("what is remembered of it", () => {
  it("is written and read back", () => {
    expect(read(write({ day: 20_000, by: 3 }))).toEqual({ day: 20_000, by: 3 });
  });

  it("is nothing when there is nothing, or nothing that can be read", () => {
    for (const text of [null, "", "x", "20000", "20000:-1", "20000:1.5", "a:b"]) expect(read(text)).toBeNull();
  });
});

describe("a square going over to the next painting's colour", () => {
  it("has not begun at the start and is done at the end, whichever square it is", () => {
    for (const own of [0, 0.3, 1]) {
      expect(through(0, own)).toBe(0);
      expect(through(SPREAD + FADE, own)).toBe(1);
      expect(through(10 * (SPREAD + FADE), own)).toBe(1);
    }
  });

  it("goes in its own time: part of the way through, some squares are over, some on the way and some not begun", () => {
    const at = (SPREAD + FADE) / 2;
    const now = Array.from({ length: 101 }, (_, k) => through(at, k / 100));
    expect(now.filter((m) => m === 1).length).toBeGreaterThan(10);
    expect(now.filter((m) => m === 0).length).toBeGreaterThan(10);
    expect(now.filter((m) => m > 0 && m < 1).length).toBeGreaterThan(10);
  });

  it("only ever goes on", () => {
    for (const own of [0, 0.5, 1]) {
      let last = 0;
      for (let since = 0; since <= SPREAD + FADE; since += 40) {
        expect(through(since, own)).toBeGreaterThanOrEqual(last);
        last = through(since, own);
      }
    }
  });
});
