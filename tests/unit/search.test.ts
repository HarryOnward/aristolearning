import { describe, expect, it } from "vitest";
import { findIn, termsOf } from "../../src/core/search";

const pages = ["Attention Is All You Need\nThe dominant sequence transduction models are based on recurrent networks.", "We propose the Transformer, a model architecture that relies entirely on self-attention to draw global dependencies.", ""];

describe("the words searched for", () => {
  it("are split at spaces, whatever their case or width", () => {
    expect(termsOf("  Self-Attention  ＧＬＯＢＡＬ ")).toEqual(["self-attention", "global"]);
    expect(termsOf("   ")).toEqual([]);
  });
});

describe("finding a document by keyword", () => {
  it("finds it by its title, whatever the case", () => {
    expect(findIn(termsOf("attention NEED"), "Attention Is All You Need", pages)).toEqual({ inTitle: true });
  });

  it("finds it by its text, and says on which page and in what words", () => {
    const found = findIn(termsOf("transformer"), "1706.03762v7", pages);
    expect(found).toMatchObject({ inTitle: false, page: 2 });
    expect(found?.snippet).toContain("We propose the Transformer, a model architecture");
  });

  it("wants every word, each from the title or from anywhere in the text", () => {
    expect(findIn(termsOf("attention dependencies"), "Attention Is All You Need", pages)).toMatchObject({ inTitle: false, page: 2 });
    expect(findIn(termsOf("attention convolution"), "Attention Is All You Need", pages)).toBeNull();
  });

  it("prefers the words as they were typed to a page that has one of them, and one where they stand together to one where they do not", () => {
    const book = ["Bearing walls and duties.", "A sense of duty.", "Who will bear responsibility for this?", "duty without end, and far below it the walls"];
    expect(findIn(termsOf("bear responsibility"), "Haystack", ["Responsibility comes first.", "They bear fruit.", ...book])).toMatchObject({ page: 5, words: "bear responsibility" });
    expect(findIn(termsOf("walls duties"), "Haystack", ["The walls fell.", ...book])).toMatchObject({ page: 2 });
    expect(findIn(termsOf("sense fruit"), "Haystack", ["They bear fruit.", ...book])).toMatchObject({ page: 1, words: "fruit" }); // nowhere together
  });

  it("cuts a long page down to the words around the match", () => {
    const long = `${"word ".repeat(200)}needle ${"more ".repeat(200)}`;
    const found = findIn(["needle"], "Haystack", [long])!;
    expect(found.snippet!.length).toBeLessThan(170);
    expect(found.snippet).toMatch(/^…word .*needle more .*…$/);
  });

  it("reads Chinese, which has no spaces between words", () => {
    expect(findIn(termsOf("注意力"), "深度学习综述", ["本文回顾了注意力机制的发展。"])).toMatchObject({ inTitle: false, page: 1, snippet: "本文回顾了注意力机制的发展。" });
    expect(findIn(termsOf("综述"), "深度学习综述", [])).toEqual({ inTitle: true });
  });
});
