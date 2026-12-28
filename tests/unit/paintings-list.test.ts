import { describe, expect, it } from "vitest";
import { closeSync, openSync, readFileSync, readSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { card, ordered, within, type Card, type Source } from "../../scripts/paintings/order.mjs";
import { PAINTINGS, paintingOf } from "../../src/shared/paintings";

const read = <T>(file: string): T => JSON.parse(readFileSync(join("scripts/paintings", file), "utf8")) as T;
const a = (key: string): Source => ({ key, title: `The ${key}`, artist: "Someone", date: "1880", medium: "Oil", dimensions: "1 x 1", credit: "Gift", page: `https://museum.example/${key}`, read: null, large: `https://museum.example/${key}.jpg`, cut: [0, 0, 0, 0] });
const keys = (list: { key: string }[]) => list.map((p) => p.key).join(" ");

describe("which paintings the app comes with", () => {
  const year = ["a", "b", "c", "d", "e"].map(a);
  const before = ["x", "y"].map(a);

  it("are those named to come first, as they are named, then the year's in its order, and last the ones it had before", () => {
    expect(keys(ordered({ year, before, plan: { first: ["d", "x", "b"], count: 6 } }))).toBe("d x b a c y");
  });

  it("are as many as are asked for", () => {
    expect(keys(ordered({ year, before, plan: { first: [], count: 3 } }))).toBe("a x y");
    expect(keys(ordered({ year, before, plan: { first: ["e"], count: 7 } }))).toBe("e a b c d x y");
  });

  it("are all there are where the plan asks for all, however many that comes to be", () => {
    expect(keys(ordered({ year, before, plan: { first: ["d", "x"], count: "all" } }))).toBe("d x a b c e y");
    expect(keys(ordered({ year: [...year, a("f")], before, plan: { first: [], count: "all" } }))).toBe("a b c d e f x y");
  });

  it("are refused when the plan cannot be kept", () => {
    expect(() => ordered({ year, before, plan: { first: [], count: "many" as "all" } })).toThrow("How many paintings there are to be is a number, or “all”.");
    expect(() => ordered({ year, before, plan: { first: [], count: 2.5 } })).toThrow("How many paintings there are to be is a number, or “all”.");
    expect(() => ordered({ year, before, plan: { first: ["q"], count: 4 } })).toThrow("There is no painting q.");
    expect(() => ordered({ year, before, plan: { first: ["a", "a"], count: 4 } })).toThrow("a is named twice.");
    expect(() => ordered({ year, before, plan: { first: ["a"], count: 2 } })).toThrow("3 paintings are named or were there before, which is more than 2.");
    expect(() => ordered({ year, before, plan: { first: [], count: 8 } })).toThrow("There are only 7 paintings.");
    expect(() => ordered({ year, before: [a("c")], plan: { first: [], count: 2 } })).toThrow("c is there twice.");
  });
});

describe("the part of a museum's picture that is the painting", () => {
  it("is what is left without the frame, in whole pixels", () => {
    expect(within(4000, 3000, [0.1, 0.05, 0.2, 0.15])).toEqual({ left: 400, top: 150, width: 2800, height: 2400 });
    expect(within(4001, 3001, [0, 0, 0, 0])).toEqual({ left: 0, top: 0, width: 4001, height: 3001 });
  });

  it("never reaches past the picture", () => {
    const { left, top, width, height } = within(1001, 667, [0.0197, 0.0237, 0.0254, 0.0219]);
    expect(left + width).toBeLessThanOrEqual(1001);
    expect(top + height).toBeLessThanOrEqual(667);
  });
});

describe("the list the app has", () => {
  const plan = read<{ first: string[]; count: number | "all" }>("plan.json");

  it("is what scripts/paintings.mjs makes of the year's list, the ten from before and the plan", () => {
    const [year, before] = [read<Source[]>("year.json"), read<Card[]>("before.json")];
    expect(PAINTINGS).toEqual(ordered({ year, before, plan }).map(card));
    expect(PAINTINGS).toHaveLength(plan.count === "all" ? year.length + before.length : plan.count);
  });

  it("tells of each what a reader is told, and nothing of where its picture was fetched", () => {
    for (const p of PAINTINGS) {
      expect(Object.keys(p).sort()).toEqual(["artist", "credit", "date", "dimensions", "key", "medium", "page", "read", "title"]);
      expect(p.key).toMatch(/^(met|cma)-[\w.]+$/);
      expect(p.title).not.toBe("");
      expect(p.page).toMatch(/^https:\/\/(www\.metmuseum\.org|www\.clevelandart\.org|clevelandart\.org)\//);
    }
  });

  it("finds a painting by its key, and none by anything else", () => {
    expect(paintingOf(plan.first[0])).toBe(PAINTINGS[0]);
    expect(paintingOf("../year")).toBeUndefined();
    expect(paintingOf(7)).toBeUndefined();
  });
});

describe("the pictures that come with the app", () => {
  /** How a file begins. */
  const head = (file: string) => {
    const bytes = Buffer.alloc(12);
    const from = openSync(file, "r");
    try {
      readSync(from, bytes, 0, 12, 0);
    } finally {
      closeSync(from);
    }
    return bytes;
  };

  it("are a small one and a large one for every painting, and no other", () => {
    expect(readdirSync("paintings").sort()).toEqual(["large", "small"]);
    expect(readdirSync("paintings/small").sort()).toEqual(PAINTINGS.map((p) => `${p.key}.jpg`).sort());
    expect(readdirSync("paintings/large").sort()).toEqual(PAINTINGS.map((p) => `${p.key}.webp`).sort());
  });

  it("are pictures of the kinds their names say", () => {
    for (const { key } of PAINTINGS) {
      expect(head(join("paintings/small", `${key}.jpg`)).subarray(0, 3).toString("hex"), key).toBe("ffd8ff");
      const large = head(join("paintings/large", `${key}.webp`));
      expect(large.subarray(0, 4).toString("latin1") + large.subarray(8, 12).toString("latin1"), key).toBe("RIFFWEBP");
    }
  });
});
