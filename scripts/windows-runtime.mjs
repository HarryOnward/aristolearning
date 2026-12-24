// Puts Microsoft's C++ runtime in build/windows-runtime, to be packed with the app. Speech recognition needs it, and a
// Windows that has never been given it, as many a new one, has none: recognition then stops the moment it starts.
// Visual Studio brings the files to be passed on in this way. On any other system they have to be put there by hand.
import { copyFileSync, existsSync, globSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const RUNTIME = ["msvcp140.dll", "msvcp140_1.dll", "msvcp140_atomic_wait.dll", "vcruntime140.dll", "vcruntime140_1.dll"];
export const RUNTIME_DIR = "build/windows-runtime";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const missing = RUNTIME.filter((f) => !existsSync(join(RUNTIME_DIR, f)));
  if (missing.length) {
    const [found] = process.platform === "win32" ? globSync("C:/Program Files*/Microsoft Visual Studio/*/*/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT/msvcp140.dll").sort().reverse() : [];
    if (!found) throw new Error(`Not in ${RUNTIME_DIR}: ${missing.join(", ")}. They come with Visual Studio, in VC/Redist/MSVC/…/x64/Microsoft.VC….CRT, or with Microsoft's vc_redist.x64.exe.`);
    mkdirSync(RUNTIME_DIR, { recursive: true });
    for (const f of RUNTIME) copyFileSync(join(dirname(found), f), join(RUNTIME_DIR, f));
  }
  console.log(`The C++ runtime is in ${RUNTIME_DIR}: ${RUNTIME.map((f) => basename(f, ".dll")).join(", ")}`);
}
