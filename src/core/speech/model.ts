import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, mkdir, open, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { putInPlace } from "../files";

export interface ModelFile {
  /** Path inside the model's repository, with forward slashes. */
  path: string;
  bytes: number;
  sha256?: string;
}

/** A speech-recognition model as published: which files, from where, and at which fixed revision. */
export interface SpeechModel {
  id: string;
  name: string;
  /** Where it is downloaded from, as shown to the reader. */
  source: string;
  revision: string;
  files: ModelFile[];
}

/**
 * Whisper "large-v3-turbo", multilingual, 8-bit weights: the large model's hearing with a short decoder, which gets names and terms
 * right far more often than the smaller models do. Sizes are those the repository lists for this revision, and so are the checksums
 * of the two weight files; those of the small files are of the files as they came, each of which had the id git gives it there.
 * A revision never changes, so all of it stays true for as long as the revision is the one named here.
 */
export const WHISPER_TURBO: SpeechModel = {
  id: "onnx-community/whisper-large-v3-turbo",
  name: "Whisper large-v3-turbo",
  source: "huggingface.co",
  revision: "360ebcde2559d60bb474678be3c1de9ef347d01a",
  files: [
    { path: "config.json", bytes: 1332, sha256: "35cd83669f75bc2867f3b3a4461850392d5e308cd6ea951c3700539883c28df1" },
    { path: "generation_config.json", bytes: 3897, sha256: "16f95291d2f47c944d3c2b19390bba7965666555c1ea2a0bdc850d1fab45612f" },
    { path: "preprocessor_config.json", bytes: 340, sha256: "7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711" },
    { path: "tokenizer.json", bytes: 2_480_617, sha256: "6d8cbd7cd0d8d5815e478dac67b85a26bbe77c1f5e0c6d76d1ce2abc0e5f21ca" },
    { path: "tokenizer_config.json", bytes: 282_843, sha256: "844b642c73a91359722f47b35705f7174686df33d252695d8572cf9ac03a6389" },
    { path: "onnx/encoder_model_quantized.onnx", bytes: 644_822_195, sha256: "d2f853dc3254fdc0079f55dd4433ea716ac98ec5574d3b475f288f2a77cebba9" },
    { path: "onnx/decoder_model_merged_quantized.onnx", bytes: 439_936_716, sha256: "61481bd3be3a445d5a4b9070e8f8b2c6cc4fbbbbdc9f0e7ed048a132b8b84e0d" },
  ],
};

export const modelBytes = (m: SpeechModel): number => m.files.reduce((sum, f) => sum + f.bytes, 0);

/** The model's folder under `root`, laid out as the recognition library expects: `<root>/<org>/<name>/…`. */
export const modelDir = (root: string, m: SpeechModel): string => join(root, ...m.id.split("/"));

const filePath = (root: string, m: SpeechModel, f: ModelFile) => join(modelDir(root, m), ...f.path.split("/"));

const present = async (path: string, bytes: number) =>
  stat(path).then(
    (s) => s.isFile() && s.size === bytes,
    () => false,
  );

/** True when every file is there at its full size. A file gets its final name only after it has been checked. */
export async function modelReady(root: string, m: SpeechModel): Promise<boolean> {
  for (const f of m.files) if (!(await present(filePath(root, m, f), f.bytes))) return false;
  return true;
}

/**
 * Gives the app a model it came with, from its own folder `came` to the one models are kept in. There it stays: a newer
 * version of the app, which comes without it to be small, takes the place of the whole of the app's own folder.
 * The two share the space on the disk where the system lets them. A file that is here already is left as it is.
 */
export async function bringModel(came: string, root: string, m: SpeechModel): Promise<void> {
  for (const f of m.files) {
    const [from, to] = [filePath(came, m, f), filePath(root, m, f)];
    if ((await present(to, f.bytes)) || !(await present(from, f.bytes))) continue;
    await mkdir(dirname(to), { recursive: true });
    const part = `${to}.part`;
    // First, because copying over what is left of a link would empty the file it leads to.
    await rm(part, { force: true });
    // A Mac shares the space between copies of a file; Windows only between two names of one.
    const copy = () => copyFile(from, part, constants.COPYFILE_FICLONE);
    await (process.platform === "win32" ? link(from, part).catch(copy) : copy());
    await putInPlace(part, to);
  }
}

/** Fetches one URL. Injected so the app can use the system's network settings and tests need no network. */
export type FetchFile = (url: string) => Promise<{ ok: boolean; status: number; body: AsyncIterable<Uint8Array> | null }>;

/**
 * Downloads the files that are missing. Each is written under a temporary name, checked for length and,
 * where the model gives one, checksum, and only then given its real name; a damaged file is removed.
 */
export async function downloadModel(root: string, m: SpeechModel, fetchFile: FetchFile, onProgress: (received: number, total: number) => void): Promise<void> {
  const total = modelBytes(m);
  let received = 0;
  for (const f of m.files) {
    const path = filePath(root, m, f);
    if (await present(path, f.bytes)) {
      received += f.bytes;
      onProgress(received, total);
      continue;
    }
    await mkdir(dirname(path), { recursive: true });
    const part = `${path}.part`;
    const before = received;
    try {
      let response: Awaited<ReturnType<FetchFile>>;
      try {
        response = await fetchFile(`https://huggingface.co/${m.id}/resolve/${m.revision}/${f.path}`);
      } catch (e) {
        throw new Error(`The speech model could not be downloaded: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!response.ok || !response.body) throw new Error(`The speech model could not be downloaded (the server answered ${response.status} for ${f.path}).`);

      const hash = createHash("sha256");
      const out = await open(part, "w");
      try {
        for await (const chunk of response.body) {
          await out.write(chunk);
          hash.update(chunk);
          received += chunk.byteLength;
          onProgress(Math.min(received, total), total);
        }
      } catch (e) {
        throw new Error(`The speech model could not be downloaded: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        await out.close();
      }
      if (received - before !== f.bytes || (f.sha256 && hash.digest("hex") !== f.sha256)) throw new Error(`The speech model arrived damaged (${f.path}). Try again.`);
      await putInPlace(part, path);
    } catch (e) {
      received = before;
      await rm(part, { force: true });
      throw e;
    }
  }
}
