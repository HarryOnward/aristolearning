import { describe, expect, it } from "vitest";
import { chooseTitle, pageTitle, usableMetaTitle, type TextRun } from "../../src/core/pdf-title";

/** A run of text as PDF.js reports it: `y` grows up the page. */
const run = (text: string, size: number, x: number, y: number, upright = true): TextRun => ({ text, size, x, y, upright });

describe("the title printed on the first page", () => {
  it("is the largest text, read line by line from the top", () => {
    const page = [
      run("Journal of Examples, vol. 3", 8, 50, 760),
      run("Attention Is All", 17.2, 150, 700),
      run("You Need", 17.2, 200, 680),
      run("Ashish Vaswani, Noam Shazeer", 10, 150, 640),
      run("The dominant sequence transduction models are based on complex recurrent networks.", 10, 100, 500),
    ];
    expect(pageTitle(page)).toBe("Attention Is All You Need");
  });

  it("joins the pieces of one line in reading order, whatever order they come in", () => {
    expect(pageTitle([run("Networks", 20, 300, 700), run("Deep ", 20, 100, 700), run("Residual ", 20, 180, 700), run("body text here that is long enough", 10, 100, 600)])).toBe("Deep Residual Networks");
  });

  it("passes over large text that is not a title: a stamp printed sideways, a drop capital, a one-word label", () => {
    const page = [
      run("arXiv:1706.03762v7 [cs.CL] 2 Aug 2023", 20, 20, 300, false),
      run("ARTICLE", 30, 50, 780),
      run("T", 48, 50, 500),
      run("A Study of Reading Habits", 16, 100, 700),
      run("he reader of this paper will find the body text here.", 10, 80, 500),
    ];
    expect(pageTitle(page)).toBe("A Study of Reading Habits");
  });

  it("stops at a gap: text of the same size further down the page is not part of the title", () => {
    const page = [run("How We Read Now", 18, 100, 720), run("A second line of it", 18, 100, 700), run("1 Introduction to things", 18, 100, 400), run("Body text of the usual size goes here.", 10, 100, 380)];
    expect(pageTitle(page)).toBe("How We Read Now A second line of it");
  });

  it("keeps the spaces a PDF gives as pieces of their own, placed where the word before them starts", () => {
    const words = [run("Mosaic", 20, 100, 700), run(" ", 20, 100, 700), run("integration", 20, 162, 700), run(" ", 20, 162, 700), run("of", 20, 262, 700), run(" ", 20, 262, 700), run("omics", 20, 284, 700)].map((r) => ({ ...r, width: r.text === " " ? 0 : r.text.length * 9 }));
    expect(pageTitle([...words, run("Body text of the usual size goes here.", 10, 100, 600)])).toBe("Mosaic integration of omics");
  });

  it("closes up a word broken at the end of a line", () => {
    expect(pageTitle([run("Intrinsic and spatial-", 18, 100, 720), run("induced cellular states", 18, 100, 700), run("Body text of the usual size goes here.", 10, 100, 600)])).toBe("Intrinsic and spatial-induced cellular states");
  });

  it("does not take a date for a title", () => {
    const letter = [run("5 December 2024", 14, 100, 740), ...Array.from({ length: 12 }, (_, i) => run("This letter confirms the terms that were set out to you when we last wrote.", 11, 72, 700 - i * 14))];
    expect(pageTitle(letter)).toBeNull();
  });

  it("reads a title in Chinese", () => {
    expect(pageTitle([run("深度学习综述", 22, 100, 700), run("本文回顾了深度学习的发展。", 10.5, 100, 600)])).toBe("深度学习综述");
  });

  it("finds none where the page is all one size, or has no text", () => {
    const body = Array.from({ length: 12 }, (_, i) => run("This is a line of a page that is set in one size from top to bottom.", 11, 72, 720 - i * 14));
    expect(pageTitle(body)).toBeNull();
    expect(pageTitle([])).toBeNull();
    // A title stands out from something: one short line alone on a page is as likely a note as a title.
    expect(pageTitle([run("Alpha page one", 12, 72, 700)])).toBeNull();
  });
});

describe("the title stored in the file", () => {
  it("is used as it stands when it reads like a title", () => {
    expect(usableMetaTitle("  Attention  Is All You Need ")).toBe("Attention Is All You Need");
    expect(usableMetaTitle("深度学习综述")).toBe("深度学习综述");
  });
  it("is ignored when it is a file name, a placeholder or an identifier", () => {
    for (const junk of ["", "   ", "paper_final_v3.pdf", "Microsoft Word - thesis.docx", "untitled", "Untitled-3", "Document1", "Slide 1", "Layout 1", "PowerPoint Presentation", "R Graphics Output", "doi:10.1038/nature14539", "arXiv:1706.03762v7", "PII: S0092-8674(02)00001-2", "1706.03762", "nature14539 1..9", null, undefined, 7]) {
      expect(usableMetaTitle(junk), String(junk)).toBeNull();
    }
  });
  it("keeps what follows a program's own prefix when that is a title", () => {
    expect(usableMetaTitle("Microsoft Word - How We Read Now")).toBe("How We Read Now");
  });
});

describe("which title a new document gets", () => {
  const page1 = "Journal of Examples\nAttention Is All\nYou Need\nAshish Vaswani";
  it("is the stored title when the first page bears it out", () => {
    expect(chooseTitle({ meta: "Attention is all you need", page: "Attention Is All You Need Ashish", pageText: page1, fileName: "1706.03762v7" })).toBe("Attention is all you need");
  });
  it("is the printed title when the stored one is not on the page", () => {
    expect(chooseTitle({ meta: "Template for a conference paper", page: "Attention Is All You Need", pageText: page1, fileName: "x" })).toBe("Attention Is All You Need");
  });
  it("is the stored title when nothing was found on the page, and the file's name when there is neither", () => {
    expect(chooseTitle({ meta: "A Scanned Report", page: null, pageText: "", fileName: "scan0001" })).toBe("A Scanned Report");
    expect(chooseTitle({ meta: null, page: null, pageText: "", fileName: "scan0001" })).toBe("scan0001");
  });
});
