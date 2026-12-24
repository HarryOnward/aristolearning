import { describe, expect, it } from "vitest";
import { advance, atRest, settle, spring } from "../../src/renderer/src/spring";

/** Where it is every 4 ms for a second, on its way from 0 to 100. */
const path = (damping: number) => {
  const s = spring(0, 400, damping);
  s.to = 100;
  return Array.from({ length: 250 }, () => (advance(s, 0.004), s.at));
};

describe("a spring", () => {
  it("with full damping comes to its target without passing it", () => {
    const went = path(1);
    expect(Math.max(...went)).toBeLessThanOrEqual(100);
    expect(went.at(-1)).toBeCloseTo(100, 1);
    // Fast at first, then slower: most of the way in the first fifth of a second.
    expect(went[49]).toBeGreaterThan(85);
  });

  it("with less damping passes its target a little, and comes back to it", () => {
    const went = path(0.8);
    expect(Math.max(...went)).toBeGreaterThan(100.5);
    expect(Math.max(...went)).toBeLessThan(104);
    expect(went.at(-1)).toBeCloseTo(100, 1);
  });

  it("keeps the speed it has when it is sent somewhere else on the way", () => {
    const s = spring(0, 400, 1);
    s.to = 100;
    advance(s, 0.05);
    const speed = s.speed;
    expect(speed).toBeGreaterThan(0);
    s.to = -100;
    advance(s, 0.004);
    // Still going the way it was going: it turns round, it is not started again from standing.
    expect(s.speed).toBeGreaterThan(0);
    expect(s.speed).toBeLessThan(speed);
  });

  it("goes the same way however the time is cut up", () => {
    const [a, b] = [spring(0, 400, 0.8), spring(0, 400, 0.8)];
    a.to = b.to = 100;
    advance(a, 0.096);
    for (let i = 0; i < 6; i++) advance(b, 0.016);
    expect(a.at).toBeCloseTo(b.at, 6);
  });

  it("is at rest only when it is where it is going and no longer moving, and can be put there", () => {
    const s = spring(0, 400, 1);
    expect(atRest(s, 0.05)).toBe(true);
    s.to = 100;
    expect(atRest(s, 0.05)).toBe(false);
    settle(s);
    expect([s.at, s.speed, atRest(s, 0.05)]).toEqual([100, 0, true]);
  });
});
