import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WHISPER_TURBO, bringModel, downloadModel, modelBytes, modelDir, modelReady, type FetchFile, type SpeechModel } from "../../src/core/speech/model";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const tiny: SpeechModel = {
  id: "some-org/tiny",
  name: "Tiny",
  source: "example.org",
  revision: "abc123",
  files: [
    { path: "config.json", bytes: 5 },
    { path: "onnx/weights.bin", bytes: 8, sha256: sha("12345678") },
  ],
};
const content: Record<string, string> = { "config.json": "{}\n\n\n", "onnx/weights.bin": "12345678" };

/** Serves `content` in two pieces per file, as a network would. */
const serve = (over: Record<string, string> = {}) =>
  vi.fn<FetchFile>(async (url) => {
    const path = url.split("/resolve/abc123/")[1]!;
    const text = over[path] ?? content[path]!;
    const half = Math.ceil(text.length / 2);
    return {
      ok: true,
      status: 200,
      body: (async function* () {
        yield Buffer.from(text.slice(0, half));
        yield Buffer.from(text.slice(half));
      })(),
    };
  });

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "speech-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("the speech model on disk", () => {
  it("is not ready before it is downloaded", async () => {
    expect(await modelReady(root, tiny)).toBe(false);
  });

  it("is downloaded file by file from the pinned revision, reporting progress up to the total", async () => {
    const fetchFile = serve();
    const progress: [number, number][] = [];
    await downloadModel(root, tiny, fetchFile, (received, total) => progress.push([received, total]));
    expect(fetchFile.mock.calls.map((c) => c[0])).toEqual(["https://huggingface.co/some-org/tiny/resolve/abc123/config.json", "https://huggingface.co/some-org/tiny/resolve/abc123/onnx/weights.bin"]);
    expect(await readFile(join(modelDir(root, tiny), "onnx", "weights.bin"), "utf8")).toBe("12345678");
    expect(progress.at(-1)).toEqual([13, 13]);
    expect(progress.map((p) => p[0])).toEqual([...progress.map((p) => p[0])].sort((a, b) => a - b));
    expect(await modelReady(root, tiny)).toBe(true);
  });

  it("is not ready when a file has the wrong size", async () => {
    await downloadModel(root, tiny, serve(), () => {});
    await writeFile(join(modelDir(root, tiny), "config.json"), "{}");
    expect(await modelReady(root, tiny)).toBe(false);
  });

  it("fetches only the files that are missing", async () => {
    await mkdir(modelDir(root, tiny), { recursive: true });
    await writeFile(join(modelDir(root, tiny), "config.json"), content["config.json"]!);
    const fetchFile = serve();
    const progress: number[] = [];
    await downloadModel(root, tiny, fetchFile, (received) => progress.push(received));
    expect(fetchFile).toHaveBeenCalledOnce();
    expect(progress[0]).toBeGreaterThanOrEqual(5);
    expect(await modelReady(root, tiny)).toBe(true);
  });

  it("refuses a file whose checksum is wrong and leaves nothing of it behind", async () => {
    await expect(downloadModel(root, tiny, serve({ "onnx/weights.bin": "1234567X" }), () => {})).rejects.toThrow("The speech model arrived damaged (onnx/weights.bin). Try again.");
    expect(await readdir(join(modelDir(root, tiny), "onnx"))).toEqual([]);
    expect(await modelReady(root, tiny)).toBe(false);
  });

  it("refuses a file of the wrong length", async () => {
    await expect(downloadModel(root, tiny, serve({ "config.json": "{}" }), () => {})).rejects.toThrow("The speech model arrived damaged (config.json). Try again.");
    expect(await readdir(modelDir(root, tiny))).toEqual([]);
  });

  it("says so when the server refuses or cannot be reached", async () => {
    await expect(downloadModel(root, tiny, async () => ({ ok: false, status: 404, body: null }), () => {})).rejects.toThrow("The speech model could not be downloaded (the server answered 404 for config.json).");
    const offline: FetchFile = async () => {
      throw new Error("net::ERR_INTERNET_DISCONNECTED");
    };
    await expect(downloadModel(root, tiny, offline, () => {})).rejects.toThrow("The speech model could not be downloaded: net::ERR_INTERNET_DISCONNECTED");
  });
});

describe("the model this app uses", () => {
  it("is Whisper large-v3-turbo, pinned to one revision, with the size and a checksum of every file", () => {
    expect(WHISPER_TURBO.id).toBe("onnx-community/whisper-large-v3-turbo");
    expect(WHISPER_TURBO.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(WHISPER_TURBO.files.map((f) => f.path).filter((path) => path.endsWith(".onnx"))).toEqual(["onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"]);
    for (const f of WHISPER_TURBO.files) expect(f.sha256, f.path).toMatch(/^[0-9a-f]{64}$/);
    expect(modelBytes(WHISPER_TURBO)).toBe(1_087_527_940);
  });
});

describe("a model that came with the app", () => {
  let came: string;
  const lay = async (at: string, files: Record<string, string> = content) => {
    for (const [path, text] of Object.entries(files)) {
      const to = join(modelDir(at, tiny), ...path.split("/"));
      await mkdir(join(to, ".."), { recursive: true });
      await writeFile(to, text);
    }
  };
  beforeEach(async () => {
    came = await mkdtemp(join(tmpdir(), "came-"));
  });
  afterEach(() => rm(came, { recursive: true, force: true }));

  it("is ready without a download, and stays when a newer app comes without it", async () => {
    await lay(came);
    await bringModel(came, root, tiny);
    await rm(came, { recursive: true });
    expect(await modelReady(root, tiny)).toBe(true);
    expect(await readFile(join(modelDir(root, tiny), "onnx", "weights.bin"), "utf8")).toBe("12345678");
    expect((await readdir(modelDir(root, tiny), { recursive: true })).filter((f) => f.endsWith(".part"))).toEqual([]);
  });

  it("leaves alone what is here already, and brings what is missing or cut short", async () => {
    await lay(came);
    await lay(root, { "config.json": "[]\n\n\n", "onnx/weights.bin": "123" });
    await bringModel(came, root, tiny);
    expect(await readFile(join(modelDir(root, tiny), "config.json"), "utf8")).toBe("[]\n\n\n");
    expect((await stat(join(modelDir(root, tiny), "onnx", "weights.bin"))).size).toBe(8);
  });

  it("does nothing in an app that came without it, or with a damaged one", async () => {
    await bringModel(came, root, tiny);
    expect(await modelReady(root, tiny)).toBe(false);
    await lay(came, { "config.json": "{}\n\n\n", "onnx/weights.bin": "123" });
    await bringModel(came, root, tiny);
    expect(await modelReady(root, tiny)).toBe(false);
  });
});
