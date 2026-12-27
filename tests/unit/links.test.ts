import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linksOn } from "../../src/core/pdf-text";
import { linkAt, linkWords, shownAddress, tintOf } from "../../src/shared/links";
import { pdfWithLinks } from "./helpers/documents";

let tmp: string;
beforeEach(async () => void (tmp = await mkdtemp(join(tmpdir(), "links-"))));
afterEach(() => rm(tmp, { recursive: true, force: true }));

describe("the links on a page", () => {
  it("are those that lead out to the web, each with where it lies on the page", async () => {
    const pdf = join(tmp, "linked.pdf");
    await writeFile(
      pdf,
      pdfWithLinks([
        { rect: [85, 480.8, 127.5, 510.85], to: "https://example.org/a#:~:text=salt" },
        { rect: [200, 400, 240, 412], to: "http://example.org/plain" },
        // What does not lead out to the web is no link to follow: a letter to write, a place in the document, a file, a script.
        { rect: [200, 300, 240, 312], to: "mailto:someone@example.org" },
        { rect: [200, 200, 240, 212], to: "#top" },
        { rect: [200, 100, 240, 112], to: "file:///etc/hosts" },
        { rect: [200, 50, 240, 62], to: "javascript:alert(1)" },
      ]),
    );
    const links = await linksOn(pdf, 1);
    expect(links.map((l) => l.url)).toEqual(["https://example.org/a#:~:text=salt", "http://example.org/plain"]);
    // A fifth of the way across and 15% of the way down; a tenth of the page wide and a twentieth high.
    const { x, y, w, h } = links[0]!;
    expect([x, y, w, h].map((n) => Math.round(n * 1000) / 1000)).toEqual([0.2, 0.15, 0.1, 0.05]);
    // A page the document does not have has none.
    expect(await linksOn(pdf, 2)).toEqual([]);
    expect(await linksOn(pdf, 0)).toEqual([]);
    expect(await linksOn(pdf, 1.5)).toEqual([]);
  });

  it("the one at a place is the one that holds it, and of two the smaller", () => {
    const wide = { url: "https://a.example/wide", x: 0.1, y: 0.1, w: 0.8, h: 0.1 };
    const word = { url: "https://a.example/word", x: 0.3, y: 0.12, w: 0.1, h: 0.03 };
    expect(linkAt([wide, word], { x: 0.35, y: 0.13 })).toBe(word);
    expect(linkAt([word, wide], { x: 0.35, y: 0.13 })).toBe(word);
    expect(linkAt([wide, word], { x: 0.6, y: 0.13 })).toBe(wide);
    expect(linkAt([wide, word], { x: 0.6, y: 0.5 })).toBeNull();
    expect(linkAt([], { x: 0.5, y: 0.5 })).toBeNull();
  });

  it("has its words where runs of text stand in it: a picture that is a link has none, and neither has what lies in its box beside the words", () => {
    // A page 100 wide and 200 high: measured from its lower left in the file, and from its top left where it is shown.
    const view = { width: 100, height: 200, convertToViewportPoint: (x: number, y: number) => [x, 200 - y] };
    /** A run of text as PDF.js gives it: its line begins at x and y, it is this long, and its letters this high. */
    const run = (x: number, y: number, width: number, height = 10) => ({ str: "words", transform: [height, 0, 0, height, x, y], width, height });
    // From 30 to 50 across and from 40 to 54 down: the box of two words on a line that stands 50 down.
    const words = { url: "https://a.example/words", x: 0.3, y: 0.2, w: 0.2, h: 0.07 };
    const picture = { url: "https://a.example/picture", x: 0.1, y: 0.5, w: 0.5, h: 0.2 };
    const rounded = (boxes: { x: number; y: number; w: number; h: number }[]) => boxes.map(({ x, y, w, h }) => [x, y, w, h].map((n) => Math.round(n * 1000) / 1000));

    const found = linkWords(
      [words, picture],
      [
        // The link's line: a run that began before the link and ends in it, and one that begins in it and runs on after.
        run(10, 150, 30),
        run(40, 150, 30),
        // The line under it, which the link has no part in.
        run(10, 130, 80),
        // What is no run of words across the page: nothing at all, a run of no length, and one turned on its side.
        null,
        run(35, 150, 0),
        { str: "turned", transform: [0, 10, -10, 0, 35, 150], width: 30, height: 10 },
      ],
      view,
    );
    // The link's own box from top to bottom, and across it only as far as each run goes. The picture has no words in it, and so no box.
    expect(rounded(found)).toEqual([
      [0.3, 0.2, 0.1, 0.07],
      [0.4, 0.2, 0.1, 0.07],
    ]);
    expect(linkWords([picture], [run(10, 150, 30)], view)).toEqual([]);
    expect(linkWords([], [run(10, 150, 30)], view)).toEqual([]);
  });

  it("has its words turned to the colour they are shown in by a colour laid over the ink they were printed in, which leaves the paper white", () => {
    const [shown, ink] = [[42, 107, 184], [27, 28, 32]];
    const over = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(tintOf("#2a6bb8", "#1b1c20"))!.slice(1).map((n) => parseInt(n, 16));
    /** What is seen where one colour is laid over another so that the lighter of the two always shows through. */
    const screened = (under: number[]) => under.map((u, i) => 255 - ((255 - u) * (255 - over[i]!)) / 255);
    const near = (seen: number[], wanted: number[]) => expect(Math.max(...seen.map((n, i) => Math.abs(n - wanted[i]!)))).toBeLessThan(1.01);
    near(screened(ink), shown);
    near(screened([255, 255, 255]), [255, 255, 255]);
    // The edge of a letter, where its ink is thinned by the paper, is the colour thinned as much.
    near(screened(ink.map((n) => (n + 255) / 2)), shown.map((n) => (n + 255) / 2));
  });

  it("is told to the reader by its address, cut short where that is very long, its site always in sight", () => {
    expect(shownAddress("https://example.org/a")).toBe("https://example.org/a");
    const long = `https://example.org/articles/1/#:~:text=${"salt%20".repeat(60)}`;
    const shown = shownAddress(long);
    expect(shown.length).toBeLessThanOrEqual(120);
    expect(shown.startsWith("https://example.org/articles/1/")).toBe(true);
    expect(shown.endsWith("…")).toBe(true);
  });
});
