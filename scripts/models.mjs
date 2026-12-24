// Puts the model the app comes with, which it understands speech with, in build/models. A reader then needs nothing more
// from the network, which matters where huggingface.co cannot be reached. What is there already is checked, not fetched
// again. Behind a company's own certificate, set NODE_USE_SYSTEM_CA=1.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

export const MODELS_DIR = "build/models";
const { WHISPER_SMALL, downloadModel, modelDir } = (await runnerImport("./src/core/speech/model.ts", { configFile: false, logLevel: "error" })).module;
const MODELS = [WHISPER_SMALL];
/** Every file there is to be, by its path in build/models, with its size. */
export const MODEL_FILES = new Map(MODELS.flatMap((m) => m.files.map((f) => [`${m.id}/${f.path}`, f.bytes])));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const m of MODELS) {
    for (const f of m.files) {
      const path = join(modelDir(MODELS_DIR, m), f.path);
      const hash = createHash("sha256");
      const whole = await (async () => {
        for await (const chunk of createReadStream(path)) hash.update(chunk);
        return hash.digest("hex") === f.sha256;
      })().catch(() => false);
      if (!whole) await rm(path, { force: true });
    }
    let told = -1;
    await downloadModel(MODELS_DIR, m, fetch, (received, total) => {
      const tenth = Math.floor((received / total) * 10);
      if (tenth !== told) console.log(`${m.name}: ${(told = tenth) * 10}%`);
    });
  }
  console.log(`The models are in ${MODELS_DIR}`);
}
