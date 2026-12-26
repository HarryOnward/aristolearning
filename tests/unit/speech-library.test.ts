import { describe, expect, it } from "vitest";

// The app has the recognition library hear each sound once (hearOnce, in src/core/speech/whisper.ts) by taking a place inside it
// that is not part of what the library promises. Should a newer version do without that place, recognition would still be right,
// and take nearly twice as long without a word: so it is looked for here.
describe("the recognition library", () => {
  it("still hears a sound, before it writes, in the place where the app has it heard once", async () => {
    const { WhisperForConditionalGeneration } = await import("@huggingface/transformers");
    const whisper = WhisperForConditionalGeneration.prototype as unknown as Record<string, unknown>;
    expect(typeof whisper["_prepare_encoder_decoder_kwargs_for_generation"]).toBe("function");
    expect(String(whisper["generate"])).toContain("super.generate");
  });
});
