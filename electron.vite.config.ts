import { createReadStream } from "node:fs";
import { cp } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

/**
 * PDF.js reads character maps, the standard fonts, colour profiles and its image decoders at run time.
 * They ship in the package, not in its bundle, so they are served in development and copied on build,
 * and the interface never needs the network for them.
 */
function pdfjsData(): Plugin {
  const src = resolve("node_modules/pdfjs-dist");
  const dirs = ["cmaps", "standard_fonts", "wasm", "iccs"];
  return {
    name: "pdfjs-data",
    configureServer(server) {
      server.middlewares.use("/pdfjs", (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? "").split("?")[0] ?? "").replace(/^\/+/, "");
        const file = join(src, rel);
        if (!dirs.includes(rel.split("/")[0] ?? "") || !file.startsWith(src + sep)) return next();
        if (file.endsWith(".wasm")) res.setHeader("Content-Type", "application/wasm");
        createReadStream(file).on("error", () => next()).pipe(res);
      });
    },
    async closeBundle() {
      for (const dir of dirs) await cp(join(src, dir), resolve("out/renderer/pdfjs", dir), { recursive: true });
    },
  };
}

export default defineConfig({
  // Speech recognition runs in a process of its own, started from a second file beside the main one.
  main: {
    resolve: { alias: { sharp: resolve("src/main/no-pictures.ts") } },
    build: { rollupOptions: { input: { index: resolve("src/main/index.ts"), "speech-worker": resolve("src/main/speech-worker.ts") } } },
  },
  // A sandboxed preload script cannot be an ES module and can only require "electron",
  // so it is built as one self-contained CommonJS file.
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: {
        // Besides the interface's own preload script: what is run in the hidden windows that read web pages (see src/main/press.ts).
        input: { index: resolve("src/preload/index.ts"), extract: resolve("src/extract/index.ts") },
        external: ["electron"],
        output: { format: "cjs", entryFileNames: "[name].cjs" },
      },
    },
  },
  renderer: { plugins: [react(), pdfjsData()] },
});
