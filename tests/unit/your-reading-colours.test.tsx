// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { FLAG, LIGHT, colourOf, lightOf, poolOf, toned, type Rgb } from "../../src/renderer/src/your-reading/colours";

describe("the colours of the days", () => {
  it("are the painting's own, without the lightest and the darkest of them", () => {
    // A picture of a hundred greys, from black to white.
    const pixels = Uint8ClampedArray.from(Array.from({ length: 100 }, (_, n) => [Math.round(n * 2.55), Math.round(n * 2.55), Math.round(n * 2.55), 255]).flat());
    const lights = poolOf(pixels).map(lightOf);
    expect(lights.length).toBeGreaterThan(1000);
    expect(Math.max(...lights)).toBeLessThan(240);
    expect(Math.min(...lights)).toBeGreaterThan(15);
    // Lightest first.
    expect(lights).toEqual([...lights].sort((a, b) => b - a));
  });

  it("are none where there is no picture to take them from", () => {
    expect(poolOf(new Uint8ClampedArray(0))).toEqual([]);
  });

  it("keep their hue, and are as light as says how much was read on the day", () => {
    for (const hue of [[200, 40, 40], [30, 60, 20], [250, 250, 200]] as Rgb[]) for (const to of LIGHT) expect(Math.abs(lightOf(toned(hue, to)) - to)).toBeLessThan(1.5);
    const [r, g, b] = toned([200, 40, 40], 60);
    expect([Math.round(r / g), Math.round(g / b)]).toEqual([5, 1]);
    // A grey stays a grey.
    expect(new Set(toned([90, 90, 90], 188)).size).toBe(1);
  });

  it("are the same for a day whenever it is asked for, and none for a day nothing was read on", () => {
    const pool: Rgb[] = [[200, 40, 40], [30, 60, 20], [40, 80, 160]];
    expect(colourOf(pool, "2026-12-24", 3)).toBe(colourOf(pool, "2026-12-24", 3));
    expect(colourOf(pool, "2026-12-24", 3)).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
    expect(colourOf(pool, "2026-12-24", 0)).toBeNull();
    // Not one hue for every day.
    expect(new Set(Array.from({ length: 28 }, (_, n) => colourOf(pool, `2026-11-${String(n + 1).padStart(2, "0")}`, 4))).size).toBe(3);
  });

  it("are the yellows of the flags where there is no painting", () => {
    expect([1, 2, 3, 4].map((level) => colourOf(null, "2026-12-24", level as 1 | 2 | 3 | 4))).toEqual([...FLAG]);
    expect(colourOf([], "2026-12-24", 2)).toBe(FLAG[1]);
  });
});
