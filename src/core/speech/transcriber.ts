/** Speech recognition, whatever does it. The samples are one channel at 16 kHz; `words` are names and terms likely to be said. */
export interface Transcriber {
  transcribe(samples: Float32Array, words?: readonly string[]): Promise<string>;
}

export const SAMPLE_RATE = 16_000;

export const loudest = (samples: Float32Array): number => samples.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0);

/** Stands in for recognition in tests: says how much sound it was given, how loud and, if `tells`, which words it was told to expect, instead of what was said. */
export const createFakeTranscriber = (tells = false): Transcriber => ({
  transcribe: async (samples, words = []) => `Heard ${(samples.length / SAMPLE_RATE).toFixed(1)} seconds of sound, loudest ${loudest(samples).toFixed(2)}.${tells ? ` Expected ${words.join(", ")}.` : ""}`,
});
