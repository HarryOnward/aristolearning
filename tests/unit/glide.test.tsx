import { describe, expect, it } from "vitest";
import { brought, carried, carry, timingOf, type Carry, type Drawn } from "../../src/renderer/src/glide";

/** Where a point that lies `u` to the right of and `v` below an element's own corner is drawn, the element at `at` and transformed as told. */
const through = (transform: string, at: { left: number; top: number }, u: number, v: number) => {
  const [, x, y, scale = 1] = /^translate\((-?[\d.]+)px, (-?[\d.]+)px\)(?: scale\(([\d.]+)\))?$/.exec(transform)!.map((n) => (n === undefined ? undefined : Number(n)));
  return { left: at.left + x! + scale * u, top: at.top + y! + scale * v };
};

/** The transform a part of the way from `from` to none: each of its numbers that part of the way, as an animation of it goes. */
const partWay = (from: string, part: number) => {
  const [, x, y, scale = 1] = /^translate\((-?[\d.]+)px, (-?[\d.]+)px\)(?: scale\(([\d.]+)\))?$/.exec(from)!.map((n) => (n === undefined ? undefined : Number(n)));
  return `translate(${x! * (1 - part)}px, ${y! * (1 - part)}px) scale(${scale + (1 - scale) * part})`;
};

describe("how the pages are carried from where they were drawn to where they are", () => {
  // As measured in a window 1512 wide: the page beside nothing, and beside the translation's column.
  const before: Drawn = { left: 300, top: -412, width: 901 };
  const now: Drawn = { left: 127, top: -347.5, width: 760 };

  it("is the one enlargement and move that draws the page where it was", () => {
    const by = carry(before, now)!;
    expect(by.scale).toBeCloseTo(901 / 760, 6);
    expect(by.scale * now.left + by.x).toBeCloseTo(before.left, 6);
    expect(by.scale * now.top + by.y).toBeCloseTo(before.top, 6);
    // Its far edge too: it is as wide as it was.
    expect(by.scale * (now.left + now.width) + by.x).toBeCloseTo(before.left + before.width, 6);
  });

  it("is none where the page is drawn as it was, or is not drawn at all", () => {
    expect(carry(before, before)).toBeNull();
    expect(carry(before, { left: before.left + 0.3, top: before.top - 0.2, width: before.width + 0.2 })).toBeNull();
    expect(carry({ left: 0, top: 0, width: 0 }, now)).toBeNull();
    expect(carry(before, { left: 0, top: 0, width: 0 })).toBeNull();
    // A page that only moved is carried without being enlarged.
    expect(carry(before, { ...before, left: 26 })).toEqual({ scale: 1, x: 274, y: 0 });
  });

  it("gives the pages, of which the page is one, the transform that draws it where it was, from their own corner", () => {
    const by: Carry = carry(before, now)!;
    const pages = { left: 127, top: -1203 };
    const shown = through(carried(by, pages), pages, now.left - pages.left, now.top - pages.top);
    expect(shown.left).toBeCloseTo(before.left, 2);
    expect(shown.top).toBeCloseTo(before.top, 2);
    // And nothing is moved by a carrying that is none.
    expect(carried({ scale: 1, x: 0, y: 0 }, pages)).toBe("translate(0px, 0px) scale(1)");
  });
});

describe("how what stands beside the pages is brought along", () => {
  // As measured in the same window, far down a document: the page a passage is on, and the flag of a question about it.
  const page = { before: { left: 300, top: -4630, width: 901 }, now: { left: 127, top: -3897, width: 760 } };
  const flag = { before: { left: 1193, top: 387.5, width: 151.3 }, now: { left: 879, top: 334.5, width: 36.4 } };

  it("is moved from where it was drawn, and never enlarged: the pages are made larger and smaller, and it is not", () => {
    expect(brought(flag.before, flag.now)).toBe("translate(314px, 53px)");
    expect(brought({ left: 363, top: 366.5, width: 560 }, { left: 1019, top: 387, width: 459 })).toBe("translate(-656px, -20.5px)");
  });

  it("is left alone where it is drawn as it was", () => {
    expect(brought(flag.before, flag.before)).toBeNull();
    expect(brought(flag.before, { ...flag.before, left: flag.before.left + 0.3, top: flag.before.top - 0.4 })).toBeNull();
    // Become wider or narrower where it stands, it has nowhere to go.
    expect(brought(flag.before, { ...flag.before, width: 36.4 })).toBeNull();
  });

  it("is as far from its page's edge all the way as at either end, and as far down it", () => {
    const by = carry(page.before, page.now)!;
    const pages = { left: 127, top: -9000 };
    // A passage, as far down its page as the flag stands, at the page's far edge.
    const [across, down] = [page.now.left + page.now.width - pages.left, flag.now.top + 1.5 - pages.top];
    for (const part of [0, 0.2, 0.5, 0.9, 1]) {
      const passage = through(partWay(carried(by, pages), part), pages, across, down);
      const its = through(partWay(brought(flag.before, flag.now)!, part), flag.now, 0, 0);
      expect(its.left - passage.left).toBeCloseTo(-8, 1);
      expect(Math.abs(its.top - passage.top)).toBeLessThan(2);
    }
  });
});

describe("how long the pages take to go over, and how", () => {
  it("is read from the transition they have when something is opened over their margin", () => {
    expect(timingOf({ transitionDuration: "0.32s", transitionTimingFunction: "cubic-bezier(0.32, 0.72, 0, 1)" })).toEqual({ duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
    expect(timingOf({ transitionDuration: "0.2s", transitionTimingFunction: "ease" })).toEqual({ duration: 200, easing: "ease" });
    // Of several, the first: the one for their place.
    expect(timingOf({ transitionDuration: "0.32s, 0.15s", transitionTimingFunction: "cubic-bezier(0.32, 0.72, 0, 1), ease" })).toEqual({ duration: 320, easing: "cubic-bezier(0.32, 0.72, 0, 1)" });
  });

  it("is nothing for a reader who has asked for less motion, while the window is resized, and where it cannot be told", () => {
    expect(timingOf({ transitionDuration: "0s", transitionTimingFunction: "ease" })).toBeNull();
    expect(timingOf({ transitionDuration: "", transitionTimingFunction: "" })).toBeNull();
  });
});
