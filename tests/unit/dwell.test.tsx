// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { dwell, neededToRead } from "../../src/renderer/src/dwell";

afterEach(() => localStorage.clear());

describe("the pages before the reader", () => {
  it("count as read once they have been there long enough, and are told once", () => {
    const read = dwell(6);
    expect(read([3], 4, "2026-12-24")).toEqual([]);
    expect(read([3, 4], 3, "2026-12-24")).toEqual([3]);
    expect(read([3, 4], 3, "2026-12-24")).toEqual([4]);
    expect(read([3, 4], 9, "2026-12-24")).toEqual([]);
  });

  it("add up the moments they were there", () => {
    const read = dwell(6);
    expect(read([7], 2, "2026-12-24")).toEqual([]);
    expect(read([8], 2, "2026-12-24")).toEqual([]);
    expect(read([7], 4, "2026-12-24")).toEqual([7]);
  });

  it("count again on another day", () => {
    const read = dwell(6);
    expect(read([3], 6, "2026-12-24")).toEqual([3]);
    expect(read([3], 1, "2026-12-25")).toEqual([]);
    expect(read([3], 5, "2026-12-25")).toEqual([3]);
  });
});

describe("how long a page has to stay", () => {
  it("is a few seconds, unless a test says how many", () => {
    expect(neededToRead()).toBe(6);
    localStorage.setItem("reading-app.dwell", "0.5");
    expect(neededToRead()).toBe(0.5);
    for (const not of ["0", "-3", "soon", ""]) {
      localStorage.setItem("reading-app.dwell", not);
      expect(neededToRead()).toBe(6);
    }
  });
});
