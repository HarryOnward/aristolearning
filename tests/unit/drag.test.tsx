import { describe, expect, it } from "vitest";
import { farFrom, wholeWords } from "../../src/renderer/src/drag";

describe("a passage dragged out on a page", () => {
  const cut = (text: string, from: number, to: number) => text.slice(...wholeWords({ text, offset: from }, { text, offset: to }));
  it("has no word cut in two", () => {
    expect(cut("the canopy cover of a street", 6, 15)).toBe("canopy cover");
    expect(cut("At 60 % it was 2.6 °C.", 4, 21)).toBe("60 % it was 2.6 °C");
  });
  it("is left as it is where words have no spaces between them, and where it already ends between words", () => {
    expect(cut("城市比周围的乡村更暖", 2, 5)).toBe("比周围");
    expect(cut("one two three", 4, 7)).toBe("two");
    expect(cut("one two three", 3, 8)).toBe(" two ");
  });
  it("begins on the line it is beside, though another reaches nearer", () => {
    const [short, long] = [{ left: 120, top: 20, right: 300, bottom: 32 }, { left: 100, top: 36, right: 300, bottom: 48 }];
    expect(farFrom(short, 96, 26)).toBeLessThan(farFrom(long, 96, 26));
    expect(farFrom(long, 150, 40)).toBe(0);
  });
});
