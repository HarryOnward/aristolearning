// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { planOf, type Measure } from "../../src/renderer/src/your-reading/picture";
import type { Shown } from "../../src/renderer/src/your-reading/YourReading";

/** Every letter a little less than half as wide as it is high. */
const measure: Measure = (text, font) => text.length * font.size * 0.45;
const SHOWN: Shown = {
  title: "Your reading",
  months: [
    { week: 0, name: "Jul" },
    { week: 5, name: "Aug" },
  ],
  squares: Array.from({ length: 26 * 7 }, (_, n) => (n === 0 ? "rgb(200 40 40)" : n === 8 ? "rgb(30 60 20)" : null)),
  lines: ["You have read about 124,000 words,", "as many as in all of “Pride and Prejudice”."],
  spaced: true,
  sum: "18 documents read, 143 questions asked.",
};
const said = (shown: Shown) => planOf(shown, measure).texts.map((t) => t.text);
/** How many letters fill a line of what the card says: as many as go into the days' width, at the size it is said in. */
const fits = (): number => {
  const { grid, texts } = planOf(SHOWN, measure);
  return Math.floor((grid.weeks * grid.cell + 1) / measure("n", texts[3]!.font));
};

describe("the picture of the card", () => {
  it("holds what the card says and the app's name, and no other words", () => {
    expect(said(SHOWN)).toEqual(["Your reading", "Jul", "Aug", ...SHOWN.lines, SHOWN.sum, "Aristolearning"]);
    expect(said({ ...SHOWN, sum: null })).toEqual(["Your reading", "Jul", "Aug", ...SHOWN.lines, "Aristolearning"]);
  });

  it("lays the days out in weeks from the left, each from its Monday down, and the months over their weeks", () => {
    const { cells, texts, grid } = planOf(SHOWN, measure);
    expect(cells.map((c) => c.colour)).toEqual(["rgb(200 40 40)", "rgb(30 60 20)"]);
    expect([cells[1]!.x - cells[0]!.x, cells[1]!.y - cells[0]!.y]).toEqual([grid.cell, grid.cell]);
    const [jul, aug] = [texts[1]!, texts[2]!];
    expect(aug.x - jul.x).toBe(5 * grid.cell);
    expect(jul.y).toBeLessThan(grid.y);
  });

  it("is the card with some of the ground around it, and as high as what the card holds", () => {
    const [whole, less] = [planOf(SHOWN, measure), planOf({ ...SHOWN, sum: null }, measure)];
    expect(whole.card.x).toBeGreaterThan(0);
    expect(whole.width).toBe(whole.card.width + 2 * whole.card.x);
    expect(whole.height).toBe(whole.card.height + 2 * whole.card.y);
    expect(less.height).toBeLessThan(whole.height);
    // Everything said stands within the card, and the name of the app under all of it.
    for (const t of whole.texts) expect(t.y > whole.card.y && t.y < whole.card.y + whole.card.height && t.x >= whole.card.x).toBe(true);
    expect(Math.max(...whole.texts.map((t) => t.y))).toBe(whole.texts.at(-1)!.y);
    expect(whole.icon.y + whole.icon.size).toBeLessThan(whole.card.y + whole.card.height);
  });

  it("writes what it comes to along the days' lower edge, in letters as large as a day's square", () => {
    const { texts, grid } = planOf(SHOWN, measure);
    const first = texts[3]!;
    expect(first.font.size).toBe(grid.cell - 1);
    // From the days' edge to the middle of its first line it is less than a day and a half.
    const under = first.y - (grid.y + 7 * grid.cell + 1);
    expect(under > 0 && under < 1.5 * grid.cell).toBe(true);
  });

  it("sets two sentences on one line where both fit, parted as the language parts them, and else one under the other", () => {
    const short = { ...SHOWN, lines: ["You have read about 40 words,", "as in “Animal Farm”."] };
    const [one, other] = planOf(short, measure).texts.slice(3, 5);
    expect(other!.y).toBe(one!.y);
    expect(other!.x).toBeCloseTo(one!.x + measure(one!.text + " ", one!.font));
    const [first, second] = planOf({ ...short, spaced: false }, measure).texts.slice(3, 5);
    expect(second!.y).toBe(first!.y);
    expect(second!.x).toBeCloseTo(first!.x + measure(first!.text, first!.font));

    expect(SHOWN.lines.join(" ").length).toBeGreaterThan(fits());
    const [upper, lower] = planOf(SHOWN, measure).texts.slice(3, 5);
    expect(lower!.y).toBeGreaterThan(upper!.y);
    expect(lower!.x).toBe(upper!.x);
    expect(planOf(short, measure).height).toBeLessThan(planOf(SHOWN, measure).height);
  });

  it("breaks a line that is longer than the card is wide, into lines of much the same length", () => {
    const long = "as many as in “In Search of Lost Time” two and a half times over, or so.";
    expect(long.length).toBeGreaterThan(fits());
    const [short, broken] = [planOf(SHOWN, measure), planOf({ ...SHOWN, lines: [SHOWN.lines[0]!, long] }, measure)];
    const lines = broken.texts.slice(4, -2).map((t) => t.text);
    expect(lines).toHaveLength(2);
    expect(lines.join(" ")).toBe(long);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(fits());
    expect(Math.abs(lines[0]!.length - lines[1]!.length)).toBeLessThan(12);
    // No mark that closes begins a line, and none that opens ends one.
    expect(lines.some((line) => /^[”.,]/.test(line) || /“$/.test(line))).toBe(false);
    expect(broken.height).toBeGreaterThan(short.height);
  });

  it("breaks between the characters of a language that writes no spaces, and not before a mark that closes", () => {
    const long = `读过的文字约 12.4 万词，相当于读了两遍半《${"追忆似水年华".repeat(9)}》。`;
    expect(long.length).toBeGreaterThan(fits());
    const lines = planOf({ ...SHOWN, lines: [long], spaced: false }, measure).texts.slice(3, -2).map((t) => t.text);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join("").replace(/\s/g, "")).toBe(long.replace(/\s/g, ""));
    expect(lines.some((line) => /^[，。》]/.test(line) || /《$/.test(line))).toBe(false);
  });
});
