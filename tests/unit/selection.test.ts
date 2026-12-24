import { describe, expect, it } from "vitest";
import { anchorFromSelection, boxesFrom, noteAt } from "../../src/renderer/src/selection";

describe("anchorFromSelection", () => {
  it("collapses the white space a text layer puts between lines and runs", () => {
    expect(anchorFromSelection("  scaled\n dot-product   attention ", 4)).toEqual({ page: 4, quote: "scaled dot-product attention" });
  });

  it("is null for a selection with no text", () => {
    expect(anchorFromSelection("   \n ", 4)).toBeNull();
  });

  it("leaves out the stop of the sentence before, and nothing that belongs to the passage", () => {
    expect(anchorFromSelection(". From then until sunrise.", 2)?.quote).toBe("From then until sunrise.");
    expect(anchorFromSelection("。从那时起", 2)?.quote).toBe("从那时起");
    expect(anchorFromSelection(".5 °C warmer", 2)?.quote).toBe(".5 °C warmer");
    expect(anchorFromSelection("... and so on", 2)?.quote).toBe("... and so on");
    expect(anchorFromSelection(".", 2)?.quote).toBe(".");
    expect(anchorFromSelection("", 4)).toBeNull();
  });

  it("is null when the selection is not on a page", () => {
    expect(anchorFromSelection("text", null)).toBeNull();
  });
});

describe("boxesFrom", () => {
  // Two pages, 500 wide and 1000 tall, one under the other with a gap, as they sit on the screen.
  const pages = [
    { page: 1, rect: { left: 100, top: 50, width: 500, height: 1000 } },
    { page: 2, rect: { left: 100, top: 1070, width: 500, height: 1000 } },
  ];
  const r = (left: number, top: number, width: number, height = 20) => ({ left, top, width, height });

  it("says where on its page each piece of a selection is, as fractions of the page", () => {
    expect(boxesFrom([r(150, 250, 100)], pages)).toEqual([{ page: 1, x: 0.1, y: 0.2, w: 0.2, h: 0.02 }]);
    expect(boxesFrom([r(350, 1570, 50)], pages)).toEqual([{ page: 2, x: 0.5, y: 0.5, w: 0.1, h: 0.02 }]);
  });

  it("joins the pieces of one line, which a PDF gives word by word and sometimes twice over", () => {
    expect(boxesFrom([r(150, 250, 40), r(194, 251, 60), r(150, 250, 40), r(150, 290, 100)], pages)).toEqual([
      { page: 1, x: 0.1, y: 0.2, w: 0.208, h: 0.021 },
      { page: 1, x: 0.1, y: 0.24, w: 0.2, h: 0.02 },
    ]);
  });

  it("does not bridge the gap between two columns that happen to share a line", () => {
    expect(boxesFrom([r(150, 250, 100), r(400, 250, 100)], pages)).toHaveLength(2);
  });

  it("leaves out what is empty or not on a page, and keeps a box within its page", () => {
    expect(boxesFrom([r(150, 250, 0), r(150, 250, 100, 0), r(10, 250, 50), r(150, 1055, 100, 10)], pages)).toEqual([]);
    expect(boxesFrom([r(560, 250, 60)], pages)).toEqual([{ page: 1, x: 0.92, y: 0.2, w: 0.08, h: 0.02 }]);
  });
});


describe("which highlight a point on a page is on", () => {
  const marks = [
    { id: 1, boxes: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }, { page: 1, x: 0.1, y: 0.12, w: 0.1, h: 0.02 }] },
    { id: 2, boxes: [{ page: 2, x: 0.1, y: 0.1, w: 0.3, h: 0.02 }] },
    { id: 3, boxes: [{ page: 1, x: 0.28, y: 0.1, w: 0.3, h: 0.02 }] },
  ];

  it("is the highlight with a box around the point, on that page", () => {
    expect(noteAt(marks, { page: 1, x: 0.15, y: 0.13 })).toBe(1);
    expect(noteAt(marks, { page: 2, x: 0.15, y: 0.11 })).toBe(2);
    expect(noteAt(marks, { page: 1, x: 0.7, y: 0.11 })).toBeNull();
    expect(noteAt(marks, { page: 3, x: 0.15, y: 0.11 })).toBeNull();
  });

  it("is the one made later where two lie over each other", () => {
    expect(noteAt(marks, { page: 1, x: 0.29, y: 0.11 })).toBe(3);
  });

  it("reaches a little past a highlight's edges when asked to, but a point inside another highlight is that one's", () => {
    expect(noteAt(marks, { page: 1, x: 0.6, y: 0.11 })).toBeNull();
    expect(noteAt(marks, { page: 1, x: 0.6, y: 0.11 }, { x: 0.03, y: 0 })).toBe(3);
    // Inside highlight 1, and within reach of highlight 3's left edge.
    expect(noteAt(marks, { page: 1, x: 0.27, y: 0.11 }, { x: 0.03, y: 0 })).toBe(1);
  });
});
