import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asLeft, keepPlace, placeIn, placeOf } from "../../src/main/window-place";

const LAPTOP = { x: 0, y: 25, width: 1512, height: 920 };
const BESIDE = { x: 1512, y: 0, width: 2560, height: 1440 };
const LEAST = { width: 720, height: 600 };

describe("the window's place", () => {
  it("is where the reader left it, on any of the screens there are", () => {
    const left = { x: 1700, y: 90, width: 1900, height: 1200 };
    expect(placeIn(left, [LAPTOP, BESIDE], LEAST)).toEqual(left);
  });

  it("keeps its size but not its position when the screen it was on is gone", () => {
    expect(placeIn({ x: 1700, y: 90, width: 1400, height: 900 }, [LAPTOP], LEAST)).toEqual({ width: 1400, height: 900 });
  });

  it("is never larger than the screen, nor smaller than the window may be", () => {
    expect(placeIn({ x: 1700, y: 90, width: 2500, height: 1400 }, [LAPTOP], LEAST)).toEqual({ width: 1512, height: 920 });
    expect(placeIn({ x: 10, y: 40, width: 200, height: 90 }, [LAPTOP], LEAST)).toEqual({ x: 10, y: 40, width: 720, height: 600 });
  });

  it("is not taken from where its top could not be reached", () => {
    expect(placeIn({ x: 100, y: -500, width: 1000, height: 800 }, [LAPTOP], LEAST)).toEqual({ width: 1000, height: 800 });
    expect(placeIn({ x: 1500, y: 100, width: 1000, height: 800 }, [LAPTOP], LEAST)).toEqual({ width: 1000, height: 800 });
  });

  it("does not creep: a window nobody touched is kept as it was opened, though Windows says it is some pixels larger", () => {
    let opened = { x: 300, y: 120, width: 1101, height: 734 };
    for (let i = 0; i < 50; i++) opened = asLeft(opened, { x: 299, y: 120, width: opened.width + 4, height: opened.height + 2 });
    expect(opened).toEqual({ x: 300, y: 120, width: 1101, height: 734 });
  });

  it("is where it was moved to, and as large as it was made", () => {
    const opened = { x: 300, y: 120, width: 1101, height: 734 };
    expect(asLeft(opened, { x: 40, y: 60, width: 1105, height: 736 })).toEqual({ x: 40, y: 60, width: 1101, height: 734 });
    expect(asLeft(opened, { x: 300, y: 120, width: 1400, height: 900 })).toEqual({ x: 300, y: 120, width: 1400, height: 900 });
    // One that was put in the middle was not asked to be anywhere.
    expect(asLeft({ width: 1280, height: 860 }, { x: 116, y: 58, width: 1284, height: 862 })).toEqual({ x: 116, y: 58, width: 1280, height: 860 });
  });

  it("is kept in a file, and a file that is missing or is not one tells nothing", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "window-")), "window.json");
    expect(placeOf(file)).toBeNull();
    keepPlace(file, { x: 1, y: 2, width: 900, height: 700, maximized: true });
    expect(placeOf(file)).toEqual({ x: 1, y: 2, width: 900, height: 700, maximized: true });
    for (const bad of ["", "[]", '{"x":1}', '{"x":1,"y":2,"width":"9","height":3}']) {
      await writeFile(file, bad);
      expect(placeOf(file)).toBeNull();
    }
    expect(await readFile(file, "utf8")).toContain("width");
  });
});
