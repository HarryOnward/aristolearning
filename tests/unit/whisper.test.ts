import { describe, expect, it, vi } from "vitest";
import { decoderStart, hearOnce, isStuck, mostTokens, pickLanguage, promptFor, recogniseLong, recogniseWith, scriptPrompts, stripPrompt, unstick, type Hearer } from "../../src/core/speech/whisper";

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

describe("a recording longer than the model hears at once", () => {
  const RATE = 16_000;
  /** Someone speaking for `seconds`, silent in the stretches given (from and to, in seconds). */
  const recording = (seconds: number, silent: readonly [number, number][] = []): Float32Array => Float32Array.from({ length: seconds * RATE }, (_, i) => (silent.some(([from, to]) => i >= from * RATE && i < to * RATE) ? 0 : 0.3 * Math.sin(i / 14)));
  /** Stands in for the model: says which piece it was given, and what it was told. */
  const model = (answer: (nth: number, told: readonly string[]) => string = (nth, told) => `Piece ${nth}, told ${told.length}.`) => {
    const given: Float32Array[] = [];
    const hear = vi.fn(async (piece: Float32Array, told: readonly string[]) => {
      if (!given.includes(piece)) given.push(piece);
      return answer(given.indexOf(piece) + 1, told);
    });
    return { hear, given };
  };

  it("is heard a piece at a time, each short enough for the model, and all that was said is kept in its order", async () => {
    const { hear, given } = model();
    const pauses: [number, number][] = [[12, 12.5], [26, 26.6], [40, 40.5], [55, 55.4]];
    expect(await recogniseLong(recording(80, pauses), hear, ["Cas9"])).toBe("Piece 1, told 1. Piece 2, told 1. Piece 3, told 1. Piece 4, told 1.");
    expect(given.every((piece) => piece.length <= 30 * RATE)).toBe(true);
    expect(given.reduce((sum, piece) => sum + piece.length, 0)).toBe(80 * RATE);
  });

  it("is heard in one go when it is short enough, as it always was", async () => {
    const { hear, given } = model();
    const samples = recording(30);
    expect(await recogniseLong(samples, hear, [])).toBe("Piece 1, told 0.");
    expect(given).toEqual([samples]);
  });

  it("does not put to the model a piece in which nothing is said, which it would answer with words nobody said", async () => {
    const { hear, given } = model();
    // Twenty seconds of speech, most of a minute of silence, and five seconds more.
    expect(await recogniseLong(recording(80, [[20, 75]]), hear, [])).toBe("Piece 1, told 0. Piece 2, told 0.");
    expect(given).toHaveLength(2);
    expect(await recogniseLong(recording(40, [[0, 40]]), hear, [])).toBe("");
  });

  it("asks again without the words for the piece the model got stuck in, and for no other", async () => {
    const { hear } = model((nth, told) => (nth === 2 && told.length ? "Cas9 ".repeat(8) : `Piece ${nth}.`));
    expect(await recogniseLong(recording(50, [[26, 26.6]]), hear, ["Cas9"])).toBe("Piece 1. Piece 2.");
    expect(hear.mock.calls.map(([, told]) => told.length)).toEqual([1, 1, 0]);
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

describe("a sound heard once", () => {
  type Sound = Parameters<NonNullable<Hearer["_prepare_encoder_decoder_kwargs_for_generation"]>>[0];
  /** A model that says how many sounds it has heard, as the library's does before it writes. */
  function model() {
    const heard: ArrayLike<number>[] = [];
    const whisper = {
      async _prepare_encoder_decoder_kwargs_for_generation({ inputs_tensor, model_inputs }: Sound): Promise<Record<string, unknown>> {
        heard.push(inputs_tensor.data);
        return { ...model_inputs, encoder_outputs: `sound ${heard.length}` };
      },
    };
    hearOnce(whisper);
    const of = (data: Float32Array, model_inputs: Record<string, unknown> = {}) => whisper._prepare_encoder_decoder_kwargs_for_generation({ inputs_tensor: { data }, model_inputs });
    return { heard, of, ask: (data: number[], model_inputs?: Record<string, unknown>) => of(Float32Array.from(data), model_inputs) };
  }

  it("is not heard again for the next thing asked about it: which language it is in, then what it says", async () => {
    const { heard, ask } = model();
    expect(await ask([0.1, 0.2, 0.3], { decoder_input_ids: [1] })).toEqual({ decoder_input_ids: [1], encoder_outputs: "sound 1" });
    expect(await ask([0.1, 0.2, 0.3], { decoder_input_ids: [1, 2, 3] })).toEqual({ decoder_input_ids: [1, 2, 3], encoder_outputs: "sound 1" });
    expect(heard).toHaveLength(1);
  });

  it("is heard when it is another sound, however alike", async () => {
    const { heard, ask } = model();
    await ask([0.1, 0.2, 0.3]);
    expect(await ask([0.1, 0.2, 0.4])).toEqual({ encoder_outputs: "sound 2" });
    expect(await ask([0.1, 0.2])).toEqual({ encoder_outputs: "sound 3" });
    // Only the last one is kept: the first is heard anew.
    expect(await ask([0.1, 0.2, 0.3])).toEqual({ encoder_outputs: "sound 4" });
    expect(heard).toHaveLength(4);
  });

  it("goes by the sound as it was, whatever is written into the array it came in afterwards", async () => {
    const { heard, of } = model();
    const data = Float32Array.from([0.1, 0.2, 0.3]);
    await of(data);
    data[0] = 0.9;
    expect(await of(data)).toEqual({ encoder_outputs: "sound 2" });
    expect(heard).toHaveLength(2);
  });

  it("hears a sound again after hearing it failed", async () => {
    let fail = true;
    const m = {
      async _prepare_encoder_decoder_kwargs_for_generation(_: Sound): Promise<Record<string, unknown>> {
        if (fail) throw new Error("out of memory");
        return { encoder_outputs: "heard" };
      },
    };
    hearOnce(m);
    const sound = { inputs_tensor: { data: Float32Array.from([0.5]) }, model_inputs: {} };
    await expect(m._prepare_encoder_decoder_kwargs_for_generation(sound)).rejects.toThrow("out of memory");
    fail = false;
    expect(await m._prepare_encoder_decoder_kwargs_for_generation(sound)).toEqual({ encoder_outputs: "heard" });
  });

  it("leaves alone a model that does not hear in the place this app knows of", () => {
    const other: Hearer & { generate(): string } = { generate: () => "words" };
    expect(() => hearOnce(other)).not.toThrow();
    expect(Object.keys(other)).toEqual(["generate"]);
  });
});
