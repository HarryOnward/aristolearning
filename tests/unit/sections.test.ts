import { describe, expect, it } from "vitest";
import { headings, sectionAt, startOf, type Line } from "../../src/shared/sections";

const body = (page: number, y: number): Line => ({ page, y, size: 10, tall: 0.012, font: "body", text: "A sentence of the text that runs on for as long as a line does, and on to the next." });
const lines = (...all: (Line | Line[])[]) => all.flat();
const text = (page: number) => Array.from({ length: 12 }, (_, i) => body(page, 0.3 + i * 0.04));
const head = (page: number, y: number, t: string, over: Partial<Line> = {}): Line => ({ page, y, size: 14, tall: 0.017, font: "head", text: t, ...over });
const titles = (l: Line[]) => headings(l).map((s) => s.title);

describe("the headings of a document", () => {
  it("are the lines set larger than the text, apart from its title", () => {
    const found = headings(lines(head(1, 0.1, "How a cold box is kept cold", { size: 22 }), head(1, 0.2, "Heat goes one way"), text(1), head(2, 0.1, "Around the loop"), text(2), head(3, 0.5, "Two temperatures"), text(3)));
    expect(found).toEqual([{ title: "Heat goes one way", page: 1, y: 0.2 }, { title: "Around the loop", page: 2, y: 0.1 }, { title: "Two temperatures", page: 3, y: 0.5 }]);
  });

  it("are the largest kind there are several of, and the next one down only when there are few", () => {
    const small = (page: number, y: number, t: string) => head(page, y, t, { size: 12 });
    expect(titles(lines(head(1, 0.1, "One thing"), text(1), small(1, 0.9, "A detail"), head(2, 0.1, "Another thing"), text(2), small(2, 0.9, "A second detail"), head(3, 0.1, "A third thing"), text(3)))).toEqual(["One thing", "Another thing", "A third thing"]);
    expect(titles(lines(head(1, 0.1, "One thing"), text(1), small(1, 0.9, "A detail"), head(2, 0.1, "Another thing"), text(2), small(2, 0.9, "A second detail")))).toEqual(["One thing", "A detail", "Another thing", "A second detail"]);
  });

  it("are known by name in a paper that sets them no larger than its text", () => {
    const bold = (page: number, y: number, t: string) => head(page, y, t, { size: 10, font: "bold" });
    expect(titles(lines(bold(1, 0.2, "Introduction"), text(1), bold(2, 0.2, "2. Results"), bold(2, 0.25, "Cells divide faster in the warm"), text(2), bold(3, 0.2, "Discussion"), text(3)))).toEqual(["Introduction", "2. Results", "Cells divide faster in the warm", "Discussion"]);
  });

  it("are one when they run over two lines, and are not what is printed at the head of every page, or a letter in a figure", () => {
    const run = [1, 2, 3, 4].map((p) => head(p, 0.02, "Journal of Cold Things"));
    expect(titles(lines(run, head(1, 0.1, "Why the liquid boils at"), head(1, 0.125, "twenty below zero", { font: "another name for it" }), head(1, 0.6, "A", { size: 18 }), text(1), head(2, 0.1, "Around the loop"), text(2), head(3, 0.5, "Two temperatures"), text(3)))).toEqual(["Why the liquid boils at twenty below zero", "Around the loop", "Two temperatures"]);
  });

  it("are as short as two characters in Chinese, and what is asked under such a one is filed there", () => {
    const found = headings(lines(head(1, 0.1, "冰箱是怎样制冷的", { size: 22 }), head(1, 0.2, "开头"), text(1), head(2, 0.1, "一个闭合的回路"), text(2), head(3, 0.1, "在低温里沸腾"), text(3), head(4, 0.1, "压缩机的用处"), text(4), head(5, 0.1, "代价"), text(5), head(6, 0.1, "好用的流体不好找"), text(6), head(7, 0.1, "回到厨房"), text(7)));
    expect(found.map((s) => s.title)).toEqual(["开头", "一个闭合的回路", "在低温里沸腾", "压缩机的用处", "代价", "好用的流体不好找", "回到厨房"]);
    expect(found[sectionAt(found, { page: 5, y: 0.5 })]?.title).toBe("代价");
  });

  it("are known by name in a Chinese paper that sets them no larger than its text, where the names are two characters", () => {
    const bold = (page: number, y: number, t: string) => head(page, y, t, { size: 10, font: "bold" });
    expect(titles(lines(bold(1, 0.1, "摘要"), text(1), bold(2, 0.1, "引言"), text(2), bold(3, 0.1, "方法"), text(3), bold(4, 0.1, "结果"), bold(4, 0.2, "低温下细胞分裂得更慢"), text(4), bold(5, 0.1, "讨论"), text(5), bold(6, 0.1, "结论"), text(6)))).toEqual(["摘要", "引言", "方法", "结果", "低温下细胞分裂得更慢", "讨论", "结论"]);
  });

  it("are as short as two characters in Japanese, whether both are kanji or one is kana", () => {
    expect(titles(lines(head(1, 0.1, "序論"), text(1), head(2, 0.1, "方法"), text(2), head(3, 0.1, "結果"), text(3), head(4, 0.1, "考察"), text(4), head(5, 0.1, "結び"), text(5)))).toEqual(["序論", "方法", "結果", "考察", "結び"]);
  });

  it("are as short as two syllables in Korean", () => {
    expect(titles(lines(head(1, 0.1, "서론"), text(1), head(2, 0.1, "방법"), text(2), head(3, 0.1, "결과"), text(3), head(4, 0.1, "결론"), text(4)))).toEqual(["서론", "방법", "결과", "결론"]);
  });

  it("are not the short labels of a page, though set as its headings are: a cell, a numeral, a figure's number, one character", () => {
    const label = (page: number, t: string) => head(page, 0.9, t);
    expect(titles(lines(head(1, 0.1, "一个闭合的回路"), text(1), label(1, "A1"), head(2, 0.1, "在低温里沸腾"), text(2), label(2, "II"), head(3, 0.1, "压缩机的用处"), text(3), label(3, "图 2"), head(4, 0.1, "代价"), text(4), label(4, "ア"), head(5, 0.1, "回到厨房"), text(5), label(5, "가")))).toEqual(["一个闭合的回路", "在低温里沸腾", "压缩机的用处", "代价", "回到厨房"]);
  });

  it("are none in a text set in one size", () => {
    expect(headings(lines(text(1), text(2)))).toEqual([]);
    expect(headings([])).toEqual([]);
  });
});

describe("the section a place lies in", () => {
  const all = [{ title: "a", page: 1, y: 0.4 }, { title: "b", page: 1, y: 0.8 }, { title: "c", page: 3, y: 0.1 }];
  it("is the last one that begins at or above it", () => {
    expect([{ page: 1, y: 0.1 }, { page: 1, y: 0.4 }, { page: 1, y: 0.75 }, { page: 2, y: 0.5 }, { page: 9, y: 0 }].map((p) => sectionAt(all, p))).toEqual([-1, 0, 0, 1, 2]);
  });
  it("goes down one column before the next where the text is set in two", () => {
    const two = [{ title: "a", page: 1, y: 0.4, x: 0.08 }, { title: "b", page: 1, y: 0.3, x: 0.52 }, { title: "c", page: 2, y: 0.5, x: 0.52 }];
    expect([{ page: 1, y: 0.9, x: 0.1 }, { page: 1, y: 0.2, x: 0.6 }, { page: 1, y: 0.35, x: 0.6 }, { page: 2, y: 0.9, x: 0.1 }].map((p) => sectionAt(two, p))).toEqual([0, 0, 1, 1]);
    // In one column, a passage that begins far along its line is not in another.
    expect(sectionAt([{ title: "a", page: 1, y: 0.1, x: 0.1 }, { title: "b", page: 1, y: 0.8, x: 0.1 }], { page: 1, y: 0.3, x: 0.7 })).toBe(0);
  });
  it("takes a passage that runs on over both columns to be above them, wherever on its line it begins", () => {
    const two = [{ title: "a", page: 1, y: 0.4, x: 0.08 }, { title: "b", page: 1, y: 0.5, x: 0.52 }, { title: "c", page: 1, y: 0.8, x: 0.52 }];
    const box = (x: number, y: number, w: number) => ({ page: 1, x, y, w, h: 0.01 });
    expect(sectionAt(two, startOf([box(0.55, 0.23, 0.38), box(0.07, 0.25, 0.86)])!)).toBe(-1);
    expect(sectionAt(two, startOf([box(0.7, 0.6, 0.2), box(0.52, 0.62, 0.4)])!)).toBe(1);
    // Neither line of it is a whole one: a passage never goes from the second column back up the page to the first.
    expect(sectionAt(two, startOf([box(0.61, 0.25, 0.32), box(0.07, 0.27, 0.38)])!)).toBe(-1);
    // From the foot of the first column to the head of the second.
    expect(sectionAt(two, startOf([box(0.08, 0.9, 0.4), box(0.52, 0.1, 0.4)])!)).toBe(0);
    expect(startOf([])).toBeNull();
  });
  it("counts a passage that begins a hair above its heading's own height as being in it", () => {
    expect(sectionAt(all, { page: 3, y: 0.095 })).toBe(2);
  });
});
