import { describe, expect, it } from "vitest";
import { pieces } from "../../src/shared/answer";
import { sentenceAround, sentenceFor } from "../../src/shared/rests";

const PAGE =
  "3.4 Broken canopies Six streets had trees in clusters separated by gaps of at least one crown width. At equal cover their daytime cooling was 8% lower than that of evenly planted streets, but their night-time penalty was 64% lower. Through a gap the paving sees the coldest part of the sky, near the zenith, and loses heat to it at the full clear-sky rate. 4. Discussion The benefit of street trees is real and large, but it is a benefit of the day.";

describe("finding the sentence a statement rests on", () => {
  it("finds it by its words and figures, though it is put differently", () => {
    expect(sentenceFor(PAGE, "Broken canopies lost 64% of the night-time penalty")).toBe("At equal cover their daytime cooling was 8% lower than that of evenly planted streets, but their night-time penalty was 64% lower.");
    expect(sentenceFor(PAGE, "A gap lets the paving lose heat to the coldest part of the sky")).toMatch(/^Through a gap/);
  });

  it("goes by the figures and names where the statement is in another script than the page", () => {
    expect(sentenceFor(PAGE, "成簇种植时白天降温只少 8%，夜间的代价却少了 64%")).toMatch(/^At equal cover/);
    expect(sentenceFor(PAGE, "成簇种植时夜间的代价小得多")).toBeNull();
  });

  it("does not run on from a table into the section after it", () => {
    const page = "Table 1. Causes Shading −2.1 0.0 −0.8 Evaporation −0.9 −0.1 −0.4 Total −2.6 +0.6 −0.6 3.4 Broken canopies Six streets had trees in clusters.";
    expect(sentenceFor(page, "shading −2.1 and evaporation −0.9 at 14:00")).toMatch(/−0\.6$/);
  });

  it("takes the words under a figure for one sentence, and never what is written along its axes", () => {
    const page = "for every ten points. 3 2 1 0 -1 0 20 40 60 80 Canopy cover (%) Cooling day (14:00) night (02:00) Figure 2. Cooling by trees against canopy cover at 14:00 (circles, solid line) and at 02:00 (squares, dashed line). Positive values mean that the tree-lined street is cooler.";
    expect(sentenceFor(page, "The two curves you need are in Figure 2: cooling at 14:00 against cover and cooling at 02:00 against cover")).toMatch(/^Figure 2\. Cooling by trees/);
  });

  it("finds it by few words where those are in no other sentence of the page", () => {
    expect(sentenceFor(PAGE, "It draws the practical conclusion to plant in clusters with gaps, since through a gap the paving sees the coldest part of the sky near the zenith, which keeps about nine tenths of the daytime benefit while cutting the penalty at night by well over half")).toMatch(/^Through a gap/);
  });

  it("finds it by the few words of it that the statement quotes, unless they are there more than once", () => {
    const page = "Its error is the sum of the errors of the other terms, which we put at 24 W by day and 9 W by night. The street is warm. The roof is warm. The leaves of it are warm.";
    expect(sentenceFor(page, "A bias in the flux plates would not shrink, and the paper gives only its error “by night”")).toMatch(/^Its error/);
    expect(sentenceFor(page, "They say that something “is warm”")).toBeNull();
    expect(sentenceFor(page, "They say that something “are warm”")).toBe("The leaves of it are warm.");
  });

  it("gives none rather than a wrong one", () => {
    expect(sentenceFor(PAGE, "Evaporation needs soil that has not dried out")).toBeNull();
    expect(sentenceFor(PAGE, "The streets were cooler")).toBeNull();
    expect(sentenceFor("", "Broken canopies lost 64%")).toBeNull();
  });
});

describe("the sentence a word stands in", () => {
  it("is the one it was marked in, where it is on the page more than once", () => {
    expect(sentenceAround(PAGE, "gap", 1)).toMatch(/^Through a gap/);
    expect(sentenceAround(PAGE, "crown width", 0)).toMatch(/separated by gaps of at least one crown width\.$/);
    // As the page has it in lines, and as it was selected.
    expect(sentenceAround("The crumb gets\nfirm on standing. Warming undoes the ordering of the starch.", "gets firm", 0)).toBe("The crumb gets firm on standing.");
  });

  it("is none where it cannot be found, or where it is no more than the word", () => {
    expect(sentenceAround(PAGE, "amylopectin", 0)).toBeNull();
    expect(sentenceAround(PAGE, "gap", 9)).toBeNull();
    expect(sentenceAround("Alpha page one", "Alpha page one", 0)).toBeNull();
  });
});

describe("a way to a page with no quotation before it", () => {
  it("marks nothing of a table whose rows run together", () => {
    const table = `Table 2 Cover, cooling and penalty by street ${Array.from({ length: 30 }, (_, i) => `street ${i} cover ${i}% cooling ${i}.1 penalty 0.${i}`).join(" ")} mean penalty 64% lower for broken canopies.`;
    expect(sentenceFor(table, "Broken canopies lost 64% of the night-time penalty")).toBeNull();
  });

  it("knows the sentence it follows", () => {
    const found = pieces("It is real. Broken canopies lost 64% of the penalty [p. 3], rather than on the model. The sky “is covered by the leaves of trees” [p. 1].").filter((p) => "page" in p);
    expect(found).toEqual([
      { page: 3, text: "p. 3", claim: "Broken canopies lost 64% of the penalty" },
      { page: 1, text: "p. 1", quote: "is covered by the leaves of trees" },
    ]);
  });
});
