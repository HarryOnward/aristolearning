import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../../src/shared/i18n";
import { NAMED, UNTRANSLATED, bare, linkBlocks, parseTranslation } from "../../src/shared/translation";

describe("an AI's translation of a page, read", () => {
  it("is its blocks: the kind of each, the words its passage begins and ends with, and its text", () => {
    const answer = [
      "@@ t | A Sparse Model of Reading",
      "阅读的稀疏模型",
      "",
      "@@ h | 1 Introduction",
      "1 引言",
      "",
      "@@ p | The compression step keeps only | of the original signal.",
      "压缩这一步只保留原始信号的十分之一。",
      "",
      "@@ c | Figure 1. The two stages of | are shown in grey.",
      "图 1：模型的两个阶段。",
      "",
      "@@ n | 1 Code is available at | under an open licence.",
      "1 代码以开放许可发布。",
      "",
    ].join("\n");
    expect(parseTranslation(answer, true)).toEqual({
      same: false,
      blocks: [
        { kind: "title", opens: "A Sparse Model of Reading", closes: "", text: "阅读的稀疏模型" },
        { kind: "heading", opens: "1 Introduction", closes: "", text: "1 引言" },
        { kind: "text", opens: "The compression step keeps only", closes: "of the original signal.", text: "压缩这一步只保留原始信号的十分之一。" },
        { kind: "caption", opens: "Figure 1. The two stages of", closes: "are shown in grey.", text: "图 1：模型的两个阶段。" },
        { kind: "note", opens: "1 Code is available at", closes: "under an open licence.", text: "1 代码以开放许可发布。" },
      ],
    });
  });

  it("takes a kind it does not know for a paragraph, and a kind in capitals for what it is", () => {
    const { blocks } = parseTranslation("@@ x | Some words here\n一些词\n@@ H | Methods\n方法\n@@p|No spaces at all|in this marker\n没有空格", true);
    expect(blocks.map((b) => b.kind)).toEqual(["text", "heading", "text"]);
    expect(blocks[2]).toMatchObject({ opens: "No spaces at all", closes: "in this marker" });
  });

  it("keeps the lines of one block as lines, and passes over blank ones", () => {
    const { blocks } = parseTranslation("@@ p | First words | last words\n第一行\n第二行\n\n\n第三行\r\n\r\n@@ p | Next block | ends here\r\n下一段\r\n", true);
    expect(blocks.map((b) => b.text)).toEqual(["第一行\n第二行\n第三行", "下一段"]);
  });

  it("shows what comes before the first block as a paragraph that belongs to no passage", () => {
    const { blocks } = parseTranslation("这是译文：\n\n@@ p | First words | last words\n第一段", true);
    expect(blocks).toEqual([
      { kind: "text", opens: "", closes: "", text: "这是译文：" },
      { kind: "text", opens: "First words", closes: "last words", text: "第一段" },
    ]);
  });

  it("makes nothing of a block with no text under it", () => {
    expect(parseTranslation("@@ h | 2 Methods\n@@ p | First words | last words\n第一段\n@@ p | Nothing | follows", true).blocks).toHaveLength(1);
  });

  it("reads a marker with a bar too many as beginning with its first words and ending with its last", () => {
    expect(parseTranslation("@@ p | P(a | b) is | the end\n译文", true).blocks[0]).toMatchObject({ opens: "P(a", closes: "the end" });
  });

  it("reads a marker and a fence that an AI given to Markdown put around the answer", () => {
    const { blocks } = parseTranslation("```\n**@@ h | 2 Methods**\n方法\n- @@ p | First words | last words\n第一段\n```", true);
    expect(blocks).toEqual([
      { kind: "heading", opens: "2 Methods", closes: "", text: "方法" },
      { kind: "text", opens: "First words", closes: "last words", text: "第一段" },
    ]);
  });

  it("reads a marker that an AI numbered, set a bullet before or put in quotation marks", () => {
    const block = [{ kind: "text", opens: "First words", closes: "last words", text: "第一段" }];
    for (const before of ["1. ", "12) ", "(3) ", "• ", "+ ", "· ", "– ", "> 2. ", "**1.** "]) expect(parseTranslation(`${before}@@ p | First words | last words\n第一段`, true).blocks, before).toEqual(block);
    for (const [before, after] of ['""', "“”", "「」", "''"]) expect(parseTranslation(`${before}@@ p | First words | last words${after}\n第一段`, true).blocks, before).toEqual(block);
    // A line of the translation is not taken for one, whatever it begins with or has in it.
    expect(parseTranslation("@@ h | 1 Introduction\n1. 引言\n@@ p | First words | last words\n“记号 @@ 是这样写的”", true).blocks.map((b) => b.text)).toEqual(["1. 引言", "“记号 @@ 是这样写的”"]);
  });

  it("reads a marker whose bars are the wide ones of Chinese and Japanese print, and a kind with a sign after it", () => {
    const { blocks } = parseTranslation("@@ h. ｜ 2 Methods\n方法\n@@ p: ｜ First words ｜ last words\n第一段\n@@ [c] | Figure 1. A loop.\n图 1", true);
    expect(blocks).toEqual([
      { kind: "heading", opens: "2 Methods", closes: "", text: "方法" },
      { kind: "text", opens: "First words", closes: "last words", text: "第一段" },
      { kind: "caption", opens: "Figure 1. A loop.", closes: "", text: "图 1" },
    ]);
  });

  it("shows an answer that keeps no form at all, paragraph by paragraph", () => {
    expect(parseTranslation("第一段。\n还是第一段。\n\n第二段。", true)).toEqual({
      same: false,
      blocks: [
        { kind: "text", opens: "", closes: "", text: "第一段。\n还是第一段。" },
        { kind: "text", opens: "", closes: "", text: "第二段。" },
      ],
    });
  });

  it("knows a page that is in the language already", () => {
    expect(parseTranslation("@@ same", true)).toEqual({ blocks: [], same: true });
    expect(parseTranslation("\n@@ SAME \n", true)).toEqual({ blocks: [], same: true });
    // A remark about it is not a translation.
    expect(parseTranslation("@@ same\nThis page is already in Chinese.", true)).toEqual({ blocks: [], same: true });
  });

  it("knows it too when the line came in the quotation marks it was told in, with a full stop, a bar or a number", () => {
    for (const line of ['"@@ same"', "“@@ same”", "@@ same.", "@@ same。", "@@ same |", "@@ Same!", "1. @@ same", "`@@ same`", "「@@ same」"]) expect(parseTranslation(line, true), line).toEqual({ blocks: [], same: true });
  });

  it("does not take the page for one in the language already when blocks came with that line", () => {
    const read = parseTranslation("@@ same\n@@ p | First words | last words\n第一段", true);
    expect(read.same).toBe(false);
    expect(read.blocks).toHaveLength(1);
  });

  describe("while it is still arriving", () => {
    const first = "@@ p | First words | last words\n第一段。\n";
    it("leaves a last line that may yet mark a block for later", () => {
      for (const tail of ["@", "@@", "@@ p | The comp", "**@@ h", "@@ same", "**", "2.", "2. @", '"@@ sa', "• @@ p | The", "“"]) {
        expect(parseTranslation(first + tail, false), tail).toEqual({ same: false, blocks: [{ kind: "text", opens: "First words", closes: "last words", text: "第一段。" }] });
      }
      expect(parseTranslation("@@ sa", false)).toEqual({ blocks: [], same: false });
    });
    it("shows the text of a block as far as it has come", () => {
      expect(parseTranslation(first + "@@ p | Second block | ends here\n第二段还没", false).blocks.map((b) => b.text)).toEqual(["第一段。", "第二段还没"]);
    });
    it("is read as it stands once it is whole", () => {
      expect(parseTranslation(first + "@", true).blocks[0]!.text).toBe("第一段。\n@");
      expect(parseTranslation("@@ same", true).same).toBe(true);
    });
  });
});

describe("the languages a page can be translated into", () => {
  it("each have the English name an AI is told", () => {
    for (const { value } of LANGUAGES) expect(NAMED[value], value).toMatch(/^[A-Z][A-Za-z ]+$/);
    expect(NAMED.zh).toBe("Simplified Chinese");
    expect(NAMED.pt).toBe("Brazilian Portuguese");
  });
});

describe("where a translated block lies on its page", () => {
  const P1 = "The compression step keeps only a tenth of what was read, and it throws away the rest of the original signal.";
  const P2 = "We then ask how much a reader can rebuild from that tenth, given nothing but the order of the pieces.";
  const P3 = "Across four corpora the answer is the same: most of the meaning survives, and little of the wording does.";
  const B1 = { opens: "The compression step keeps only", closes: "the rest of the original signal." };
  const B2 = { opens: "We then ask how much a reader", closes: "but the order of the pieces." };
  const B3 = { opens: "Across four corpora the answer is", closes: "and little of the wording does." };
  /** Where a passage's letters stand among a page's. */
  const where = (letters: string, passage: string, from = 0) => {
    const start = letters.indexOf(bare(passage), from);
    return { start, end: start + bare(passage).length };
  };

  it("looks through a text by its letters and digits alone, small, with what stands for several taken apart", () => {
    expect(bare("The com-\npression Step, 2nd!")).toBe("thecompressionstep2nd");
    expect(bare("ﬁrst oﬃcial déﬁnition x² ＡＢ")).toBe("firstofficialdefinitionx2ab");
    expect(bare("⻅到⻔")).toBe("见到门");
    expect(bare(" …—“”\n")).toBe("");
  });

  it("finds each paragraph by the words it begins and ends with", () => {
    const letters = bare([P1, P2, P3].join("\n"));
    const { spans, gaps } = linkBlocks(letters, [B1, B2, B3]);
    expect(spans).toEqual([where(letters, P1), where(letters, P2), where(letters, P3)]);
    expect(gaps).toEqual([]);
  });

  it("finds words that the page breaks at a line's end, or writes with other signs", () => {
    const page = "The com-\npression step keeps only a tenth of what was read, and it throws away the rest of the orig-\ninal signal.\nA ﬁnal déﬁnition of “eﬃciency” follows from it.";
    const letters = bare(page);
    const { spans } = linkBlocks(letters, [B1, { opens: "A final definition of \"efficiency\"", closes: "follows from it." }]);
    expect(spans[0]).toEqual({ start: 0, end: bare(page.split("\nA ")[0]!).length });
    expect(spans[1]).toEqual({ start: spans[0]!.end, end: letters.length });
  });

  it("takes the second of two passages that begin alike for the second block", () => {
    const first = "In this section we describe how the first model was fitted to the data.";
    const second = "In this section we describe how the second model was tested on it.";
    const letters = bare(first + "\n" + second);
    const { spans } = linkBlocks(letters, [
      { opens: "In this section we describe how", closes: "was fitted to the data." },
      { opens: "In this section we describe how", closes: "was tested on it." },
    ]);
    expect(spans).toEqual([where(letters, first), where(letters, second)]);
  });

  it("finds blocks that come in another order than the page has them", () => {
    const letters = bare([P1, P2, P3].join("\n"));
    expect(linkBlocks(letters, [B2, B1, B3]).spans).toEqual([where(letters, P2), where(letters, P1), where(letters, P3)]);
  });

  it("gives no place to a block whose words are not on the page, and leaves the others theirs", () => {
    const letters = bare([P1, P2, P3].join("\n"));
    const { spans } = linkBlocks(letters, [B1, { ...B2, closes: "words that stand nowhere here." }, { opens: "Nor do these words", closes: B3.closes }, { opens: "A", closes: "" }, { opens: "", closes: "" }, B3]);
    expect(spans).toEqual([where(letters, P1), null, null, null, null, where(letters, P3)]);
  });

  it("runs a passage to where its last words stand last, when they stand in it more than once", () => {
    const again = "We fit the model. Then we test the model on new data, and we report how well it does for the model.";
    const letters = bare(again + "\n" + P2);
    const { spans } = linkBlocks(letters, [{ opens: "We fit the model. Then we", closes: "the model." }, B2]);
    expect(spans).toEqual([where(letters, again), where(letters, P2)]);
  });

  it("leaves out what stands between two passages and belongs to neither", () => {
    const labels = "Encoder Decoder 0.1 0.5 1.0 Loss";
    const letters = bare([P1, labels, P2].join("\n"));
    const { spans } = linkBlocks(letters, [B1, B2]);
    expect(spans[0]!.end).toBe(bare(P1).length);
    expect(spans[1]!.start).toBe(bare(P1 + labels).length);
  });

  it("takes a short block to be the words it was given", () => {
    const letters = bare(["1 Introduction", P1].join("\n"));
    expect(linkBlocks(letters, [{ opens: "1 Introduction", closes: "" }, B1]).spans[0]).toEqual({ start: 0, end: bare("1 Introduction").length });
  });

  it("lets a passage hold another that the page puts in the middle of it", () => {
    const caption = "Figure 2. Loss against the share that is kept.";
    const [head, tail] = [P1.slice(0, 60), P1.slice(60)];
    const letters = bare([head, caption, tail, P2].join("\n"));
    const { spans } = linkBlocks(letters, [B1, { opens: "Figure 2. Loss against the share", closes: "the share that is kept." }, B2]);
    expect(spans[0]).toEqual({ start: 0, end: bare(head + caption + tail).length });
    expect(spans[1]).toEqual(where(letters, caption));
    expect(spans[2]).toEqual(where(letters, P2));
  });

  describe("for a block that came whole, in words the page has in more than one place", () => {
    const before = "We fitted each model on the first half of the data and kept the second half aside.";
    const after = "We found that the first model does better on every set we tried.";
    const B = { opens: "We fitted each model on the first half", closes: "kept the second half aside." };
    const A = { opens: "We found that the first model does better", closes: "on every set we tried." };
    const heading = { opens: "Results", closes: "" };
    /** Where words stand right before a passage. */
    const ahead = (letters: string, words: string, passage: string) => {
      const end = letters.indexOf(bare(passage));
      return { start: end - bare(words).length, end };
    };

    it("is where they stand right before the block after it, not in the head of a table that has no block", () => {
      const letters = bare([before, "Table 1. Comparison of the two models.", "Model Data Results A 1200 0.91 B 1200 0.87", "Results", after].join("\n"));
      const { spans } = linkBlocks(letters, [B, { opens: "Table 1. Comparison of the two models.", closes: "" }, heading, A]);
      expect(spans[2]).toEqual(ahead(letters, "Results", after));
      expect(letters.slice(spans[2]!.start - 3, spans[2]!.start)).toBe("087");
    });

    it("is so on a page written without spaces between the words", () => {
      const last = "第一个模型在我们试过的每个数据集上都更好。";
      const letters = bare(["我们用前一半数据训练每个模型，把后一半留作检验。", "表1 两个模型的比较。", "模型 数据 结果 甲 1200 0.91 乙 1200 0.87", "结果", last].join("\n"));
      const { spans } = linkBlocks(letters, [
        { opens: "我们用前一半数据训练每个模型", closes: "把后一半留作检验。" },
        { opens: "表1 两个模型的比较。", closes: "" },
        { opens: "结果", closes: "" },
        { opens: "第一个模型在我们试过的每个数据集", closes: "数据集上都更好。" },
      ]);
      expect(spans[2]).toEqual(ahead(letters, "结果", last));
    });

    it("is at the head of a column, past a footnote that has the words and is given last", () => {
      const note = "1 Results for the other three sets are in the supplement.";
      const letters = bare([before, note, "Results", after].join("\n"));
      const { spans } = linkBlocks(letters, [B, heading, A, { opens: "1 Results for the other three sets", closes: "are in the supplement." }]);
      expect(spans[1]).toEqual(ahead(letters, "Results", after));
      expect(spans[3]).toEqual(where(letters, note));
    });

    it("is past a caption that has the words and is given after the paragraphs", () => {
      const caption = "Figure 2. Methods compared by their loss on the held-out half.";
      const next = "Each model was trained for ten epochs on one machine.";
      const letters = bare([before, "0.0 0.5 1.0 Loss Epoch", caption, "Methods", next].join("\n"));
      const { spans } = linkBlocks(letters, [B, { opens: "Methods", closes: "" }, { opens: "Each model was trained for ten epochs", closes: "on one machine." }, { opens: "Figure 2. Methods compared by their loss", closes: "on the held-out half." }]);
      expect(spans[1]).toEqual(ahead(letters, "Methods", next));
      expect(spans[3]).toEqual(where(letters, caption));
    });

    it("is past a paragraph that holds a caption, and the words too", () => {
      const next = "We measured the rise in forty runs of the loop.";
      const letters = bare(["The compressor raises the pressure of the vapor", "Figure 1. The closed loop. Arrows show flow.", "and the results of that are seen in its temperature, which rises a lot.", "Results", next].join("\n"));
      const { spans } = linkBlocks(letters, [
        { opens: "The compressor raises the pressure of the", closes: "its temperature, which rises a lot." },
        { opens: "Figure 1. The closed loop.", closes: "Arrows show flow." },
        heading,
        { opens: "We measured the rise in forty runs", closes: "runs of the loop." },
      ]);
      expect(spans[2]).toEqual(ahead(letters, "Results", next));
    });

    it("is where they stand right after the block before it, when the one after it has no place", () => {
      const letters = bare([before, "Results", "The results we found were these and no others."].join("\n"));
      const { spans } = linkBlocks(letters, [B, heading, { opens: "The rezults we found", closes: "and no others." }]);
      expect(spans).toEqual([where(letters, before), { start: bare(before).length, end: bare(before).length + 7 }, null]);
    });

    it("is right after a paragraph whose last words stand in it twice, and that paragraph runs up to it", () => {
      const paragraph = "We compare the cells of the model. A longer discussion of the cells of the model.";
      const blocks = [{ opens: "We compare the cells", closes: "of the model." }, { opens: "Discussion", closes: "" }];
      const end = bare(paragraph).length;
      // At the foot of the page, and with a paragraph after it.
      expect(linkBlocks(bare([paragraph, "Discussion"].join("\n")), blocks).spans).toEqual([{ start: 0, end }, { start: end, end: end + 10 }]);
      const next = "The cells differ in three ways from one another.";
      expect(linkBlocks(bare([paragraph, "Discussion", next].join("\n")), [...blocks, { opens: "The cells differ in three ways", closes: "from one another." }]).spans.slice(0, 2)).toEqual([{ start: 0, end }, { start: end, end: end + 10 }]);
    });

    it("is found with others like it that stand in a row, each beside the next", () => {
      const labels = "0.5 1.0 Results per epoch, Data points";
      const next = "We found that the results hold on all the data we tried.";
      const letters = bare([before, labels, "Results", "Data", next].join("\n"));
      const { spans } = linkBlocks(letters, [B, heading, { opens: "Data", closes: "" }, { opens: "We found that the results hold", closes: "the data we tried." }]);
      const data = ahead(letters, "Data", next);
      expect(spans.slice(1, 3)).toEqual([{ start: data.start - 7, end: data.start }, data]);
      // And from the block before them, where the one after them has no place.
      const end = bare(before).length;
      expect(linkBlocks(bare([before, "Results", "Data", next].join("\n")), [B, heading, { opens: "Data", closes: "" }, { opens: "We fownd that the results hold", closes: "the data we tried." }]).spans).toEqual([{ start: 0, end }, { start: end, end: end + 7 }, { start: end + 7, end: end + 11 }, null]);
    });

    it("is nowhere when no place of them is beside the block before or the block after", () => {
      const letters = bare([before, "0.5 1.0 Results of run 2", "Results", "Loss Epoch", after].join("\n"));
      const { spans } = linkBlocks(letters, [B, heading, A]);
      expect(spans).toEqual([where(letters, before), null, where(letters, after)]);
    });

    it("is nowhere when the block before and the block after are beside different places of them", () => {
      const letters = bare([before, "Results of run 2: 0.5 1.0", "Results", after].join("\n"));
      const { spans } = linkBlocks(letters, [B, heading, A]);
      expect(spans).toEqual([where(letters, before), null, where(letters, after)]);
    });
  });

  describe("and what of the page no block covers", () => {
    const filler = (n: number) => "q".repeat(n);
    it("is told when it is more than 300 letters in a row", () => {
      const letters = bare([P1, filler(UNTRANSLATED + 1), P2].join("\n"));
      const { spans, gaps } = linkBlocks(letters, [B1, B2]);
      expect(gaps).toEqual([{ after: 0, start: spans[0]!.end, end: spans[1]!.start }]);
      expect(linkBlocks(bare([P1, filler(UNTRANSLATED), P2].join("\n")), [B1, B2]).gaps).toEqual([]);
    });
    it("is taken to be what a block without a place translates, when one stands there", () => {
      const letters = bare([P1, filler(400), P2].join("\n"));
      expect(linkBlocks(letters, [B1, { opens: "Words the page does not have", closes: "" }, B2]).gaps).toEqual([]);
    });
    it("is told at the top of the page and at its end too", () => {
      const letters = bare([filler(400), P1, P2, filler(500)].join("\n"));
      const { spans, gaps } = linkBlocks(letters, [B1, B2]);
      expect(gaps).toEqual([
        { after: -1, start: 0, end: spans[0]!.start },
        { after: 1, start: spans[1]!.end, end: letters.length },
      ]);
      // A block without a place before the first, or after the last, is taken to translate it.
      expect(linkBlocks(letters, [{ opens: "", closes: "" }, B1, B2, { opens: "", closes: "" }]).gaps).toEqual([]);
    });
    it("is not told when no block has a place: nothing is known then", () => {
      expect(linkBlocks(bare(filler(900)), [{ opens: "Nothing of this", closes: "is there." }])).toEqual({ spans: [null], gaps: [] });
    });
    it("is measured from the furthest a passage reaches, one that holds another included", () => {
      const caption = "Figure 2. Loss against the share that is kept.";
      const [head, tail] = [P1.slice(0, 60), P1.slice(60)];
      const letters = bare([head, caption, tail, filler(301), P2].join("\n"));
      const { spans, gaps } = linkBlocks(letters, [B1, { opens: "Figure 2. Loss against the share", closes: "the share that is kept." }, B2]);
      expect(gaps).toEqual([{ after: 0, start: spans[0]!.end, end: spans[2]!.start }]);
    });
  });
});
