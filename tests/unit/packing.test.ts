import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** What the packer is given, loaded as the packer loads it: in a process of its own, from the project's folder, with nothing in the environment that would sign. */
function packing(): { publish: unknown } {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CSC_|APPLE_|PACK_)/.test(name)));
  const said = execFileSync(process.execPath, ["-e", 'import("./electron-builder.config.mjs").then((m) => console.log(JSON.stringify({ publish: m.default.publish })))'], { cwd: root, env, encoding: "utf8" });
  return JSON.parse(said.trim().split("\n").at(-1)!) as { publish: unknown };
}

describe("how the app is packed", () => {
  it("has every version look for the next one where the app is published, and names no other account", () => {
    expect(packing().publish).toEqual({ provider: "github", owner: "HarryOnward", repo: "aristolearning" });
  }, 30_000);
});
