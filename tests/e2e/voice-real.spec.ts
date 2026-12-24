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
    const zh = await recognise(speak(dir, "mixed", "为什么 dropout 要放在 residual connection 之前？", "Tingting"), paper);
    expect(zh).toMatch(/为什么\s*dropout\s*要放在\s*residual connection\s*之前/i);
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
});
