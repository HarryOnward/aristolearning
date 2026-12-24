// Packs the app twice: whole, with its speech model, for whoever downloads it; and without it, for the app to fetch as its next
// version, which would otherwise be 240 MB larger every time. `node scripts/pack.mjs --mac` or `--win`, and `--out <folder>`.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { mac: { type: "boolean" }, win: { type: "boolean" }, out: { type: "string", default: "dist" } } });
if (Boolean(values.mac) === Boolean(values.win)) throw new Error("Say which to pack: --mac or --win");
const update = join(values.out, "update");
const run = (args, env = {}) => execFileSync(process.execPath, args, { stdio: "inherit", env: { ...process.env, ...env } });
const pack = (out, env) => run(["node_modules/electron-builder/cli.js", "--config", "electron-builder.config.mjs", "--publish", "never", values.mac ? "--mac" : "--win", `-c.directories.output=${out}`], env);

run(["scripts/models.mjs"]);
run(["scripts/third-party.mjs"]);
run(["node_modules/electron-vite/bin/electron-vite.js", "build"]);
rmSync(update, { recursive: true, force: true });
mkdirSync(values.out, { recursive: true });
pack(values.out, { PACK_UPDATE: "" });
pack(update, { PACK_UPDATE: "1" });
// What tells the apps that are out of a new version has to lead to the small one: it is put in the place of the other's.
for (const f of readdirSync(update).filter((f) => /^(Aristolearning-.*|latest.*\.yml)$/.test(f))) renameSync(join(update, f), join(values.out, f));
