import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { extractPages, formatTextFile, joinItems } from "../../src/core/pdf-text";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);

describe("extractPages", () => {
  it("extracts text page by page", async () => {
    expect(await extractPages(fx("two-pages.pdf"))).toEqual(["Alpha page one", "Beta page two"]);
  });

  it("returns an empty string for a page with no text", async () => {
    expect(await extractPages(fx("no-text.pdf"))).toEqual([""]);
  });

  it("rejects a file that is not a PDF", async () => {
    await expect(extractPages(fx("../unit/pdf-text.test.ts"))).rejects.toThrow();
  });
});

describe("joinItems", () => {
  it("keeps the library's own spacing and breaks lines where it says a line ends", () => {
    // Shape observed from pdfjs-dist on a real two-column paper: gaps arrive as their own " " items.
    const items = [
      { str: "We in-", hasEOL: true },
      { str: "troduce", hasEOL: false },
      { str: " ", hasEOL: false },
      { str: "RADF", hasEOL: false },
      { str: ", whose decoder", hasEOL: true },
      { str: "preserves mass.", hasEOL: false },
      { str: "", hasEOL: true },
    ];
    expect(joinItems(items)).toBe("We in-\ntroduce RADF, whose decoder\npreserves mass.");
  });

  it("drops spaces left at the end of a line", () => {
    expect(joinItems([{ str: "one ", hasEOL: true }, { str: "two", hasEOL: false }])).toBe("one\ntwo");
  });

  it("ignores items that carry no text", () => {
    expect(joinItems([{ type: "beginMarkedContent" }, { str: "one", hasEOL: false }])).toBe("one");
  });
});

describe("formatTextFile", () => {
  it("formats the text file with page markers", () => {
    expect(formatTextFile(["A", "B"])).toBe("=== Page 1 ===\nA\n\n=== Page 2 ===\nB\n");
  });
});
