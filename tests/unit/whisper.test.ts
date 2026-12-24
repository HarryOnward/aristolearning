import { describe, expect, it, vi } from "vitest";
import { decoderStart, isStuck, mostTokens, pickLanguage, promptFor, recogniseWith, scriptPrompts, stripPrompt, unstick } from "../../src/core/speech/whisper";

const langs = { "<|en|>": 2, "<|zh|>": 3, "<|ja|>": 5 };

describe("which language was spoken", () => {
  it("is the language token the model scores highest, whatever else scores higher", () => {
    //            0   1    2    3    4   5
    const row = [99, 50, 24.3, 30.8, 77, 21.4];
    expect(pickLanguage(row, langs)).toBe("<|zh|>");
    expect(pickLanguage([0, 0, 9, 1, 0, 1], langs)).toBe("<|en|>");
  });
});

describe("the written form of Chinese", () => {
  it("is simplified unless the reader's system asks for traditional", () => {
    expect(scriptPrompts(["en-AU", "zh-Hans-AU"])).toEqual({ "<|zh|>": "以下是普通话的句子。" });
    expect(scriptPrompts(["en-US"])).toEqual({ "<|zh|>": "以下是普通话的句子。" });
    expect(scriptPrompts([])).toEqual({ "<|zh|>": "以下是普通话的句子。" });
    expect(scriptPrompts(["zh-Hant-TW", "en-US"])).toEqual({ "<|zh|>": "以下是國語的句子。" });
    expect(scriptPrompts(["zh-TW"])).toEqual({ "<|zh|>": "以下是國語的句子。" });
    expect(scriptPrompts(["zh-HK"])).toEqual({ "<|zh|>": "以下是國語的句子。" });
    expect(scriptPrompts(["zh-CN", "zh-TW"])).toEqual({ "<|zh|>": "以下是普通话的句子。" });
  });
});

describe("what the recognition starts from", () => {
  const tokens = { start: 50258, previous: 50361, transcribe: 50359, noTimestamps: 50363 };
  it("names the language and the task", () => {
    expect(decoderStart(tokens, 50260, [])).toEqual([50258, 50260, 50359, 50363]);
  });
  it("puts a prompt, when there is one, before the start as earlier text", () => {
    expect(decoderStart(tokens, 50260, [7, 8, 9])).toEqual([50361, 7, 8, 9, 50258, 50260, 50359, 50363]);
  });
});

describe("the prompt", () => {
  it("is taken out of the text again, wherever a piece of the recording began with it", () => {
    expect(stripPrompt(" 以下是普通话的句子。这个公式为什么要除以维度的平方根?", "以下是普通话的句子。")).toBe("这个公式为什么要除以维度的平方根?");
    expect(stripPrompt(" 以下是普通话的句子。第一段。 以下是普通话的句子。第二段。", "以下是普通话的句子。")).toBe("第一段。 第二段。");
  });
  it("leaves text alone when there was no prompt", () => {
    expect(stripPrompt(" Why does it divide? ", null)).toBe("Why does it divide?");
  });
});

describe("telling the model what the reader is reading about", () => {
  const base = scriptPrompts(["zh-CN"]);
  it("names the document's words, in the language that was spoken", () => {
    expect(promptFor("<|en|>", base, ["encoder", "BLEU"])).toBe("The words encoder, BLEU may be said.");
    expect(promptFor("<|zh|>", base, ["encoder", "冷凝器"])).toBe("以下是普通话的句子，可能会说到encoder、冷凝器。");
    expect(promptFor("<|zh|>", scriptPrompts(["zh-TW"]), ["encoder"])).toBe("以下是國語的句子，可能會說到encoder。");
    expect(promptFor("<|fr|>", base, ["encoder", "BLEU"])).toBe("encoder, BLEU.");
  });
  it("says only which script to write when there are no words", () => {
    expect(promptFor("<|en|>", base, [])).toBe(null);
    expect(promptFor("<|zh|>", base, [])).toBe("以下是普通话的句子。");
  });
});

describe("a model that has got stuck", () => {
  it("is known by saying one thing over and over", () => {
    expect(isStuck("为什么在零下二十度还能够够够够够够够够够够够够")).toBe(true);
    expect(isStuck("the encoder the encoder the encoder the encoder the encoder the encoder the encoder")).toBe(true);
  });
  it("is not taken for a person who repeats a word, reads out a number or trails off", () => {
    for (const said of ["No, no, no, that is wrong.", "哈哈哈哈，不对不对。", "It is 1000000 times larger.", "So the answer is......", "Very very very good."]) expect(isStuck(said)).toBe(false);
  });
  it("is cut short: what was repeated is kept once", () => {
    expect(unstick("还能够够够够够够够够够够够够")).toBe("还能够");
    expect(unstick("Why the encoder the encoder the encoder the encoder the encoder the encoder the encoder")).toBe("Why the encoder");
    expect(unstick("Why is it scaled?")).toBe("Why is it scaled?");
  });
});

describe("listening with the document's words in mind", () => {
  /** A model that writes `told` when it is told the words, and `untold` when it is not. */
  const model = (told: string, untold = "") => vi.fn(async (words: readonly string[]) => (words.length ? told : untold));
  const words = ["BLEU", "label smoothing"];

  it("hears once when nothing is wrong", async () => {
    const hear = model("Why does BLEU fall?");
    expect(await recogniseWith(hear, words)).toBe("Why does BLEU fall?");
    expect(hear.mock.calls).toEqual([[words]]);
  });
  it("hears again without the words when the model got stuck on them", async () => {
    const stuck = "还能够够够够够够够够够够够够";
    expect(await recogniseWith(model(stuck, "还能沸腾?"), words)).toBe("还能沸腾?");
    expect(await recogniseWith(model(stuck, stuck), words)).toBe("还能够");
  });
  it("does not take a noise for one of the words", async () => {
    expect(await recogniseWith(model("BLEU,", "ლლლლლლლლლლ"), words)).toBe("");
    expect(await recogniseWith(model("BLEU,", " ."), words)).toBe("");
    expect(await recogniseWith(model("Label smoothing.", "Labels moving."), words)).toBe("Label smoothing.");
  });
  it("says nothing was heard when there is not a word in it", async () => {
    for (const noise of [".", " ... ", "ლლლლლლლლლლ"]) expect(await recogniseWith(model("", noise), [])).toBe("");
    expect(await recogniseWith(model("", "It is 7."), [])).toBe("It is 7.");
  });
});

describe("how long an answer the model may give", () => {
  it("grows with the recording, up to what thirty seconds can hold", () => {
    expect(mostTokens(16_000 * 2)).toBeLessThan(60);
    expect(mostTokens(16_000 * 2)).toBeGreaterThan(25);
    expect(mostTokens(16_000 * 90)).toBe(mostTokens(16_000 * 30));
    expect(mostTokens(16_000 * 30)).toBeLessThanOrEqual(224);
  });
});
