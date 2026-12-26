import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launch, tempDir } from "./helpers";

// Real recognition: the real model, in the built app, reads speech made by the system's voice.
// Runs only where the model is already on disk (READING_APP_MODELS names the folder, or is "app" for the
// one that came with the packed app that READING_E2E_APP names) and on macOS, for `say`.
const MODELS = process.env["READING_APP_MODELS"];
test.skip(!MODELS || process.platform !== "darwin", "needs the speech model on disk (READING_APP_MODELS) and macOS");

/** Speaks `text` with the system's voice and returns it as the app takes speech: one channel at 16 kHz. */
function speak(dir: string, name: string, text: string, voice?: string): number[] {
  const aiff = join(dir, `${name}.aiff`);
  const wav = join(dir, `${name}.wav`);
  execFileSync("say", [...(voice ? ["-v", voice] : []), "-o", aiff, text]);
  execFileSync("afconvert", ["-f", "WAVE", "-d", "LEF32@16000", "-c", "1", aiff, wav]);
  const file = readFileSync(wav);
  const data = file.indexOf("data", 12);
  const bytes = file.readUInt32LE(data + 4);
  return Array.from(new Float32Array(file.buffer.slice(file.byteOffset + data + 8, file.byteOffset + data + 8 + bytes)));
}

/**
 * Hands speech to the built app's recognition as the interface would after a recording. (Chromium's switch
 * for playing a file as the microphone gives silence in this Electron, so the recording itself is covered by
 * voice.spec.ts, with the stand-in microphone's beeps.)
 */
async function recognise(samples: number[], document?: string): Promise<string> {
  const app = await launch(await tempDir("reading-user-"), { ...(MODELS === "app" ? {} : { READING_APP_MODELS: MODELS! }), ...(document ? { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: document, READING_APP_PROVIDER: "fake" } : {}) });
  try {
    const win = await app.firstWindow();
    type Page = { app: { speech: { status(): Promise<{ ready: boolean }>; transcribe(s: Float32Array): Promise<string> } } };
    expect(await win.evaluate(() => (globalThis as unknown as Page).app.speech.status().then((s) => s.ready))).toBe(true);
    if (document) {
      await win.getByRole("button", { name: "Add file" }).click();
      await expect(win.locator("button.doc")).toHaveCount(1);
      type WithLibrary = { app: { library: { list(): Promise<{ id: string }[]> }; speech: { transcribe(s: Float32Array, about: { id: string }): Promise<string> } } };
      return await win.evaluate(async (s) => {
        const { app } = globalThis as unknown as WithLibrary;
        return app.speech.transcribe(new Float32Array(s), { id: (await app.library.list())[0]!.id });
      }, samples);
    }
    return await win.evaluate((s) => (globalThis as unknown as Page).app.speech.transcribe(new Float32Array(s)), samples);
  } finally {
    await app.close();
  }
}

test.describe("real recognition", () => {
  test.setTimeout(180_000);
  let dir: string;
  test.beforeAll(async () => {
    dir = await tempDir("reading-speech-");
  });

  test("English speech comes out as English", async () => {
    const text = await recognise(speak(dir, "en", "Why does scaled dot product attention divide by the square root of the dimension?"));
    expect(text.toLowerCase()).toContain("divide by the square root of the dimension");
  });

  test("Chinese speech is recognised as Chinese, in simplified characters, without the prompt showing", async () => {
    const text = await recognise(speak(dir, "zh", "这个公式为什么要除以维度的平方根？它和 softmax 的梯度有什么关系？", "Tingting"));
    expect(text).toContain("为什么要除以维度的平方根");
    expect(text).toMatch(/softmax/i);
    expect(text).not.toMatch(/[這個為麼關係]/);
    expect(text).not.toContain("以下是");
  });

  test("the document's own words come out as it writes them, and what is said besides is left alone", async () => {
    const paper = join(dir, "paper.md");
    writeFileSync(paper, "# Attention\n\nVaswani uses label smoothing. Label smoothing hurts perplexity but improves BLEU.\n\nEach layer has dropout and a residual connection. Dropout comes before the residual connection. BLEU was measured by Vaswani.\n");
    // Not told the document's words, the model makes "Vezo 你为什么要用Dropout" of this voice saying it.
    const zh = await recognise(speak(dir, "mixed", "Vaswani 为什么要用 dropout？", "Tingting"), paper);
    expect(zh).toMatch(/Vaswani\s*为什么要用\s*dropout/);
    expect(zh).not.toContain("可能会说到");
    const en = await recognise(speak(dir, "other", "Can you tell me about the weather tomorrow?"), paper);
    expect(en.toLowerCase()).toContain("the weather tomorrow");
    expect(en).not.toMatch(/bleu|vaswani|may be said/i);
  });

  test("a recording longer than thirty seconds keeps what was said from start to end", async () => {
    const sentences = [
      "The first topic is the encoder, which reads the whole input sentence.",
      "The second topic is the decoder, which writes the output one word at a time.",
      "Third, attention lets every position look at every other position.",
      "Fourth, positional encodings tell the model the order of the words.",
      "Fifth, residual connections make deep networks easier to train.",
      "Sixth, layer normalization keeps the activations in a stable range.",
      "Seventh, the learning rate first warms up and then slowly decays.",
      "Finally, label smoothing makes the model a little less confident.",
    ];
    const clip = speak(dir, "long", sentences.join(" "));
    expect(clip.length / 16000).toBeGreaterThan(32);
    const text = (await recognise(clip)).toLowerCase();
    for (const word of ["encoder", "decoder", "attention", "positional", "residual", "normalization", "learning rate", "label smoothing"]) expect(text).toContain(word);
  });

  test("the model does not keep up with a speaker, so the app shows no words meanwhile; asked all the same, it makes out what is still being said, and gives way to a finished recording that is waited for", async () => {
    const long = speak(dir, "sofar-long", "The encoder reads the whole sentence at once. Each layer has two parts. The first part lets every word look at every other word. The second part is a small network applied to each word alone. The decoder then writes the answer one word at a time.");
    const short = speak(dir, "sofar-short", "Why does attention divide by the square root of the dimension?");
    const app = await launch(await tempDir("reading-user-"), MODELS === "app" ? {} : { READING_APP_MODELS: MODELS! });
    try {
      const win = await app.firstWindow();
      expect(await win.evaluate(() => (globalThis as unknown as { app: { speech: { status(): Promise<{ keepsUp: boolean }> } } }).app.speech.status().then((s) => s.keepsUp))).toBe(false);
      const heard = await win.evaluate(
        async ([long, short]) => {
          type Page = { app: { speech: { transcribe(s: Float32Array, about?: undefined, sofar?: boolean): Promise<string> } } };
          const { speech } = (globalThis as unknown as Page).app;
          const [a, b] = [new Float32Array(long!), new Float32Array(short!)];
          // Nothing yet, and nothing said, is no fault while a recording is still being made.
          const nothing = [await speech.transcribe(new Float32Array(1600), undefined, true), await speech.transcribe(new Float32Array(32000), undefined, true)];
          const alone = await speech.transcribe(a, undefined, true);
          const began = performance.now();
          const look = speech.transcribe(a, undefined, true).then((text) => ({ text, after: performance.now() - began }));
          await new Promise((resolve) => setTimeout(resolve, 400));
          const whole = await speech.transcribe(b).then((text) => ({ text, after: performance.now() - began }));
          return { nothing, alone, look: await look, whole };
        },
        [long, short],
      );
      expect(heard.nothing).toEqual(["", ""]);
      expect(heard.alone.toLowerCase()).toContain("the decoder then writes the answer one word at a time");
      // The look that was in the way ended early, with less than there was to make out, and the recording was then heard whole.
      expect(heard.look.text.length).toBeLessThan(heard.alone.length);
      expect(heard.look.after).toBeLessThan(heard.whole.after);
      expect(heard.whole.text.toLowerCase()).toContain("divide by the square root of the dimension");
    } finally {
      await app.close();
    }
  });

  test("a long recording keeps what was said from start to end when the model is told the document's words, and across a long pause", async () => {
    const paper = join(dir, "long-paper.md");
    writeFileSync(paper, "# Attention\n\nThe encoder reads the input and the decoder writes the output. Positional encodings give the encoder the order. Label smoothing and residual connections help the decoder.\n\nLayer normalization follows the residual connections. Positional encodings are added once. Label smoothing hurts perplexity.\n");
    const sentences = [
      "The first topic is the encoder, which reads the whole input sentence.",
      "The second topic is the decoder, which writes the output one word at a time.",
      "Third, attention lets every position look at every other position.",
      "Fourth, positional encodings tell the model the order of the words.",
      "Fifth, residual connections make deep networks easier to train.",
      "Sixth, layer normalization keeps the activations in a stable range.",
      "Seventh, the learning rate first warms up and then slowly decays.",
      "Finally, label smoothing makes the model a little less confident.",
    ];
    const clip = speak(dir, "long-told", sentences.join(" "));
    expect(clip.length / 16000).toBeGreaterThan(32);
    const text = (await recognise(clip, paper)).toLowerCase();
    for (const word of ["encoder", "decoder", "attention", "positional", "residual", "normalization", "learning rate", "label smoothing"]) expect(text, text).toContain(word);
    expect(text).not.toMatch(/may be said/);

    // Somebody who stops to think for most of a minute between two sentences.
    const paused = [...speak(dir, "before", sentences[0]!), ...new Array<number>(40 * 16000).fill(0), ...speak(dir, "after", sentences[7]!)];
    const both = (await recognise(paused, paper)).toLowerCase();
    expect(both, both).toContain("encoder");
    expect(both, both).toContain("label smoothing");
  });
});
