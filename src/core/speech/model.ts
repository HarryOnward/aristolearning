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
 * Whisper "small", multilingual, 8-bit weights. Sizes and checksums are those the repository lists for this
 * revision; a revision never changes, so they stay true for as long as the revision is the one named here.
 */
export const WHISPER_SMALL: SpeechModel = {
  id: "onnx-community/whisper-small",
  name: "Whisper small",
  source: "huggingface.co",
  revision: "36050c46d777d46dc4b5f43f6d90574fc38f8732",
  files: [
    { path: "config.json", bytes: 2227, sha256: "457854d452f17661e197d74aee12b8e74fb75ba30ebfaa7426d0d61ea1e08a18" },
    { path: "generation_config.json", bytes: 3893, sha256: "f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0" },
    { path: "preprocessor_config.json", bytes: 339, sha256: "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d" },
    { path: "tokenizer.json", bytes: 2_480_466, sha256: "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566" },
    { path: "tokenizer_config.json", bytes: 282_683, sha256: "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce" },
    { path: "onnx/encoder_model_quantized.onnx", bytes: 92_326_160, sha256: "a43a83f3c5361cd591cfa7c36f14b43cf7cb22f47a415cc14a8d557be800fa92" },
    { path: "onnx/decoder_model_merged_quantized.onnx", bytes: 156_750_845, sha256: "ec07c3cbb64172c39791e26ee870a65ac22b458c36722bfe2776b3dbf741e0c9" },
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
