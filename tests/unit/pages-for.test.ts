import { describe, expect, it } from "vitest";
import { pagesFor, pagesOf, roomFor, saidPages, weigh } from "../../src/core/providers/pages-for";

const book = Array.from({ length: 60 }, (_, i) => `=== Page ${i + 1} ===\n${i % 3 === 0 ? `Chapter ${i / 3 + 1}\n` : ""}Plain text about towns and weather. ${i === 40 ? "The magistrate bears responsibility for the drains." : ""}\n`);
const contents = `=== Page 1 ===\nContents\n${Array.from({ length: 20 }, (_, i) => `Chapter ${i + 1}`).join("\n")}\n`;

describe("the pages of a long document that a question turns on", () => {
  it("are the ones it names, whole chapters too, wherever the reader is", () => {
    expect(pagesFor(book, "What does chapter 17 add?", 5, 90)).toEqual(expect.arrayContaining([4, 48, 49, 50]));
    expect(pagesFor([contents, ...book], "What does chapter 17 add?", null, 60)).toEqual(expect.arrayContaining([49, 50, 51]));
    expect(pagesFor(book, "What is said on page 12?", null, 20)).toContain(11);
  });

  it("are the last chapter's or the first's, asked for as such, and all of one that has its name on every page", () => {
    expect(pagesFor(book, "Does the last chapter conclude otherwise?", null, 60)).toEqual(expect.arrayContaining([57, 58, 59]));
    expect(pagesFor([contents, ...book], "What does the first chapter say?", 50, 60)).toEqual(expect.arrayContaining([1, 2, 3]));
    const headed = book.map((p, i) => p.replace("\n", `\nChapter ${Math.floor(i / 3) + 1}\n`));
    expect(pagesFor(headed, "What does chapter 17 add?", null, 90)).toEqual(expect.arrayContaining([48, 49, 50]));
    expect(pagesFor(headed, "What does the first chapter say?", 50, 90)).toEqual(expect.arrayContaining([0, 1, 2]));
  });

  it("have more room where the question is about the whole, or names a chapter longer than there is room for", () => {
    const all = book.reduce((sum, p) => sum + weigh(p), 0);
    for (const q of ["Does the author support this anywhere in the book?", "Summarise the book.", "Does anything in it differ from the other chapters?", "Is it said in the rest of the book?", "跟其他章节有什么不同？", "What is the argument of the whole document?", "What do all the chapters have in common?", "全书的主旨是什么？", "作者在整本书里有没有证明这一点？"]) expect(pagesFor(book, q, 5, roomFor(book, q, 100))).toHaveLength(60);
    for (const q of ["Who pays for the drains?", "Summarise this page.", "Is the whole street warmer?", "这一章讲了什么？"]) expect(roomFor(book, q, 100)).toBe(100);
    const three = roomFor(book, "What does chapter 17 say as a whole?", 20);
    expect(three).toBeGreaterThan(40);
    expect(three).toBeLessThan(all / 4);
    expect(pagesFor(book, "What does chapter 17 say as a whole?", null, three)).toEqual(expect.arrayContaining([48, 49, 50]));
  });

  it("are the ones with its rarer words", () => {
    expect(pagesFor(book, "Who bears responsibility for the drains?", 1, 60)).toContain(40);
  });

  it("are those it begins with where none has any of the question's words", () => {
    expect(pagesFor(book, "Zyx qwerty?", null, 60).slice(0, 3)).toEqual([0, 1, 2]);
    expect(pagesFor(book, "Zyx qwerty?", null, 100_000)).toHaveLength(60);
  });

  it("are as many as there is room for, in their order", () => {
    const all = pagesFor(book, "towns", 30, 100);
    expect(all.length).toBeGreaterThan(3);
    expect(all.length).toBeLessThan(12);
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(pagesFor(book, "towns", 30, 100_000)).toHaveLength(60);
  });

  it("are said in runs", () => {
    expect(saidPages([2, 80, 81, 82, 139])).toBe("3, 81 to 83 and 140");
    expect(pagesOf(book.join(""))).toHaveLength(60);
  });
});
