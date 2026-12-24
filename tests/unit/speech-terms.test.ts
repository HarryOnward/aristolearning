import { describe, expect, it } from "vitest";
import { termsIn } from "../../src/core/speech/terms";

const paper = [
  "We propose a new architecture, the Transformer. The encoder maps the input to a sequence. The decoder uses scaled dot-product attention over the encoder output.",
  "Each sub-layer has a residual connection around it, followed by layer normalization. The residual connection keeps the signal. Dropout is applied before the residual connection. Dropout and label smoothing help.",
  "The Transformer reaches 28.4 BLEU. Without label smoothing the BLEU falls. Vaswani and others show that scaled dot-product attention is fast. The encoder and the decoder have six layers. We show the results in the table and we use the same method.",
];
const chinese = ["蒸发器里的制冷剂在零下二十度沸腾。异丁烷是一种制冷剂。压缩机把异丁烷压缩，它在冷凝器里放热。", "冷凝器在冰箱背后。如果冷凝器散热不好，压缩机就要做更多的功。蒸发器里的异丁烷再次沸腾。"];

describe("the words a document keeps coming back to", () => {
  it("are its names and terms, not everyday words", () => {
    const terms = termsIn(["Attention Is All You Need"], paper);
    for (const t of ["Transformer", "encoder", "decoder", "scaled dot-product attention", "residual connection", "label smoothing", "BLEU", "Dropout"]) expect(terms.map((x) => x.toLowerCase())).toContain(t.toLowerCase());
    for (const t of ["the", "we", "for", "show", "results", "method", "same"]) expect(terms.map((x) => x.toLowerCase())).not.toContain(t);
  });

  it("are whole: a term is not listed again as the words it is made of", () => {
    const terms = termsIn([""], paper).map((x) => x.toLowerCase());
    expect(terms).not.toContain("residual");
    expect(terms).not.toContain("smoothing");
    expect(terms).not.toContain("dot-product attention");
  });

  it("keep the capitals of a name, and lose those of a sentence's beginning", () => {
    const terms = termsIn([""], ["Entropy rises. BLEU falls. The entropy of BLEU. Entropy again, and entropy."]);
    expect(terms).toContain("BLEU");
    expect(terms).toContain("entropy");
  });

  it("are found in Chinese, where nothing is written between words", () => {
    const terms = termsIn(["冰箱怎样工作"], chinese);
    for (const t of ["蒸发器", "制冷剂", "异丁烷", "冷凝器", "压缩机"]) expect(terms).toContain(t);
    for (const t of ["如果", "一种", "的"]) expect(terms).not.toContain(t);
  });

  it("are few, however long the document, and none when there is no text", () => {
    const words = Array.from({ length: 300 }, (_, i) => `zor${String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))}q`);
    expect(termsIn([""], [words.join(" "), words.join(". "), words.join(", ")]).length).toBeLessThanOrEqual(24);
    expect(termsIn([""], [])).toEqual([]);
    expect(termsIn([""], ["", "12 34 5.6 12 34"])).toEqual([]);
  });

  it("are found quickly in a whole book", () => {
    const book = Array.from({ length: 600 }, (_, i) => `${paper[i % 3]} ${chinese[i % 2]}`.repeat(4));
    const t = performance.now();
    termsIn(["A book"], book);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});
