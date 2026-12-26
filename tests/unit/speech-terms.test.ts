import { describe, expect, it, vi } from "vitest";
import { remembered, strangeness, termsIn, told, wordsIn } from "../../src/core/speech/terms";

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

// A paper that says "cells" and "expression" all the time, and names its enzyme mostly inside longer words.
const biology = [
  "Cells were infected at low MOI. Expression in the cells was read out. The cells and their expression were profiled, and the genetic screens were pooled. " + "The expression of the cells changed. ".repeat(12),
  "Cas9-expressing cells carry the guide RNA. The dCas9-KRAB fusion silences the target, and the Cas9–sgRNA complex cuts it. A guide RNA was cloned for every gene. The guide RNA library came as a lentivirus. CRISPR screens need a lentivirus.",
  "Each guide RNA pairs with its target. CRISPR and CRISPR interference with dCas9-KRAB were compared in Cas9-expressing cells. Primers: TCGTCGGCAGCGTCAGATGTGTAT AAGAGACAG and again TCGTCGGCAGCGTCAGATGTGTAT AAGAGACAG were used. December 2016. Figures in December.",
];
/** As the speech model's vocabulary would have it: the place of each word it knows whole, the commonest first. */
const vocabulary: Record<string, number> = { "Ġthe": 2, "Ġcells": 11, "Ġexpression": 12, "Ġguide": 12, "Ġgenetic": 25, "Ġscreens": 22, "ĠDecember": 15, "Ġfigures": 19, "Ġtarget": 8, "ĠRNA": 45, "Ġmotif": 79, "Ġenzyme": 49, "Ġgene": 24, "Ġlibrary": 13, "Ġinfected": 31, "Ġinterference": 30, "Ġcomplex": 9, "Ġfusion": 20, "Ġprofiled": 60, "Ġstrands": 30, "Ġcuts": 20, "Ġlooks": 5, "Ġnext": 4, "Ġcut": 6, "Ġget": 3 };
for (let i = Object.keys(vocabulary).length; i < 100; i++) vocabulary[`Ġfiller${i}`] = 1;

describe("names the speech model cannot spell by itself", () => {
  it("are told though plain words are said far more often, and are counted inside the longer words they are part of", () => {
    const terms = termsIn(["A screen"], biology);
    for (const name of ["Cas9", "CRISPR", "dCas9-KRAB", "guide RNA"]) expect(terms, name).toContain(name);
    // However many plain words a document repeats, they do not crowd its names out.
    const plain = Array.from({ length: 40 }, (_, i) => `zor${String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))}q`);
    const crowded = termsIn([""], [`${plain.join(". ")}. `.repeat(10), "The line K562 was used. K562 again. Cas9 here. With Cas9."]);
    expect(crowded).toHaveLength(24);
    for (const name of ["K562", "Cas9"]) expect(crowded, name).toContain(name);
  });

  it("are told once, not again as several of them, and not for being two common words with a hyphen between", () => {
    const pages = ["One sgRNA per cell. The sgRNAs were pooled. Every sgRNA has a barcode. Many sgRNAs target a gene. Single-cell data. A single-cell atlas. Single-cell profiles."];
    const terms = termsIn([""], pages, strangeness({ ...vocabulary, "Ġsingle": 3, "Ġcell": 4 }));
    expect(terms).toContain("sgRNA");
    expect(terms).not.toContain("sgRNAs");
    const short = termsIn([""], ["A TF binds. Two TFs bind. The TF is a protein. TFs again."]);
    expect(short).toContain("TF");
    expect(short).not.toContain("TFs");
    expect(terms.map((x) => x.toLowerCase())).not.toContain("single-cell");
  });

  it("do not include what nobody says: the letters of a DNA sequence", () => {
    expect(termsIn(["A screen"], biology).join(" ")).not.toMatch(/TCGTCGG|AAGAGACAG/);
  });

  it("with the model's vocabulary at hand, leave out the plain words it knows well and keep the ones it does not", () => {
    const strange = strangeness(vocabulary);
    expect(strange("the")).toBeLessThan(0.1);
    expect(strange("Figures")).toBeLessThan(0.3);
    expect(strange("motif")).toBeGreaterThan(0.7);
    expect(strange("lentivirus")).toBe(1);
    const terms = termsIn(["A screen"], biology, strange);
    for (const kept of ["Cas9", "CRISPR", "lentivirus", "guide RNA"]) expect(terms, kept).toContain(kept);
    for (const left of ["cells", "expression", "genetic", "screens", "December", "Figures", "target"]) expect(terms.map((x) => x.toLowerCase()), left).not.toContain(left.toLowerCase());
  });
});

describe("the words of what was just asked and answered", () => {
  const strange = strangeness(vocabulary);
  it("are its names and its uncommon words, the latest first, each once", () => {
    const said = "How do the cells get cut?\nThe enzyme Cas9 looks for a PAM motif next to the target. Cas9 then cuts both strands of the gene.";
    expect(wordsIn(said, strange)).toEqual(["Cas9", "motif", "PAM", "enzyme"]);
    expect(wordsIn("", strange)).toEqual([]);
  });
  it("are only its names when the model's vocabulary is not at hand", () => {
    expect(wordsIn("The enzyme Cas9 looks for a PAM motif.")).toEqual(["PAM", "Cas9"]);
  });
  it("are no more than a dozen, however much was said", () => {
    expect(wordsIn(Array.from({ length: 40 }, (_, i) => `Gene${i}a`).join(" and "), strange)).toHaveLength(12);
  });
  it("come before the document's own, and no word is told twice", () => {
    expect(told(["motif", "Cas9"], ["Perturb-seq", "cas9", "sgRNA"])).toEqual(["motif", "Cas9", "Perturb-seq", "sgRNA"]);
  });
});

describe("a document's terms, asked for again with every stretch the reader speaks", () => {
  it("are made out once, for as long as its words and what the model knows stay as they are", () => {
    const made = vi.fn(termsIn);
    const terms = remembered(made);
    const first = terms(["Attention"], paper);
    expect(first).toEqual(termsIn(["Attention"], paper));
    // The same words, read from the file anew.
    expect(terms(["Attention"], [...paper])).toBe(first);
    expect(made).toHaveBeenCalledOnce();
    // Another document, another name for it, or a vocabulary that has come since: made out again.
    expect(terms(["Attention"], chinese)).toEqual(termsIn(["Attention"], chinese));
    expect(terms(["Notes"], chinese)).toEqual(termsIn(["Notes"], chinese));
    const strange = strangeness({ Ġthe: 0, Ġcondenser: 1 });
    expect(terms(["Notes"], chinese, strange)).toEqual(termsIn(["Notes"], chinese, strange));
    expect(made).toHaveBeenCalledTimes(4);
    expect(terms(["Notes"], chinese, strange)).toEqual(termsIn(["Notes"], chinese, strange));
    expect(made).toHaveBeenCalledTimes(4);
  });
});
