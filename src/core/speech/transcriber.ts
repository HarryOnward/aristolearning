import { SAMPLE_RATE, SILENCE, loudest } from "../../shared/speech";

export { SAMPLE_RATE, SILENCE, loudest };

/**
 * Speech recognition, whatever does it. The samples are one channel at 16 kHz; `words` are names and terms likely to be said.
 * `sofar` says the recording is still being made: its words are only shown meanwhile, and give way to what a reader waits for.
 */
export interface Transcriber {
  /** Whether it keeps up with someone speaking: asked about a recording still being made, it answers while the words are fresh. Only then are they shown as they are said. */
  readonly keepsUp?: boolean;
  transcribe(samples: Float32Array, words?: readonly string[], sofar?: boolean): Promise<string>;
}

/** Stands in for recognition in tests: says how much sound it was given, how loud and, if `tells`, which words it was told to expect, instead of what was said. */
export const createFakeTranscriber = (tells = false): Transcriber => ({
  keepsUp: true,
  transcribe: async (samples, words = []) => `Heard ${(samples.length / SAMPLE_RATE).toFixed(1)} seconds of sound, loudest ${loudest(samples).toFixed(2)}.${tells ? ` Expected ${words.join(", ")}.` : ""}`,
});
