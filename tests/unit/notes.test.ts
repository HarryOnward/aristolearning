import { describe, expect, it } from "vitest";
import { inReadingOrder } from "../../src/shared/notes";
import type { Note } from "../../src/shared/types";

const note = (id: number, page: number | null, y: number, x: number, made: string): Note => ({
  id,
  anchor: page === null ? null : { page, quote: `q${id}` },
  boxes: page === null ? [] : [{ page, x, y, w: 0.2, h: 0.02 }],
  text: "",
  made,
});

describe("the order of a notebook", () => {
  it("puts notes on the whole document first, as they were made, then the passages as they lie in the document", () => {
    const notes = [note(1, 7, 0.2, 0.1, "2026-12-18T09:01:00Z"), note(2, null, 0, 0, "2026-12-18T09:05:00Z"), note(3, 2, 0.8, 0.1, "2026-12-18T09:02:00Z"), note(4, 2, 0.1, 0.5, "2026-12-18T09:03:00Z"), note(5, null, 0, 0, "2026-12-18T09:04:00Z"), note(6, 2, 0.1, 0.1, "2026-12-18T09:06:00Z")];
    expect(inReadingOrder(notes).map((n) => n.id)).toEqual([5, 2, 6, 4, 3, 1]);
    // The list it was given is left as it was.
    expect(notes.map((n) => n.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("places a passage with no boxes by its page alone", () => {
    const bare: Note = { id: 9, anchor: { page: 3, quote: "q" }, boxes: [], text: "", made: "2026-12-18T09:00:00Z" };
    expect(inReadingOrder([note(1, 3, 0.5, 0.1, "2026-12-18T09:01:00Z"), bare, note(2, 2, 0.9, 0.1, "2026-12-18T09:02:00Z")]).map((n) => n.id)).toEqual([2, 9, 1]);
  });
});
