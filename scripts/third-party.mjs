// Writes THIRD-PARTY-LICENCES.txt: the licence of every package whose code the app carries, as those licences ask.
// Electron's and Chromium's own come with Electron.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** What the app is made from (not what builds or tests it). What each of these needs is found from its own package.json. */
const USED = ["@fontsource/ibm-plex-sans", "@huggingface/transformers", "@mozilla/readability", "electron-updater", "fflate", "mammoth", "marked", "motion", "onnxruntime-node", "pdfjs-dist", "react", "react-dom"];
/** Needed by one of them, and left out of the app. */
const LEFT_OUT = new Set(["sharp", "adm-zip", "global-agent", "@napi-rs/canvas"]);

const place = (name, from) => {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, "node_modules", name);
    if (existsSync(join(at, "package.json"))) return at;
    if (dir === dirname(dir)) return null;
  }
};
const found = new Map();
const missing = [];
const visit = (name, from, optional = false) => {
  if (LEFT_OUT.has(name)) return;
  const at = place(name, from);
  if (!at) return void (optional || missing.push(name));
  if (found.has(at)) return;
  const about = JSON.parse(readFileSync(join(at, "package.json"), "utf8"));
  const texts = readdirSync(at).filter((f) => /^(licen[cs]e|copying|notice|ofl)/i.test(f)).sort();
  found.set(at, { name: `${name} ${about.version}`, licence: typeof about.license === "string" ? about.license : (about.license?.type ?? about.licenses?.map((l) => l.type).join(" or ")), source: typeof about.repository === "string" ? about.repository : about.repository?.url, text: texts.map((f) => readFileSync(join(at, f), "utf8").trim()).join("\n\n") });
  for (const next of Object.keys(about.dependencies ?? {})) visit(next, at);
  for (const next of Object.keys(about.optionalDependencies ?? {})) visit(next, at, true);
};
for (const name of USED) visit(name, process.cwd());
if (missing.length) throw new Error(`Not installed: ${missing.join(", ")}`);
// Not a package: the model the app comes with (scripts/models.mjs).
const apache = found.get(place("@huggingface/transformers", process.cwd())).text;
if (!/Apache License\s+Version 2\.0/.test(apache)) throw new Error("The text of the Apache licence is not where it was");
found.set("whisper", { name: "Whisper small (the speech model, by OpenAI, converted by the ONNX community)", licence: "Apache-2.0", source: "https://huggingface.co/onnx-community/whisper-small", text: apache });
const all = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
const unnamed = all.filter((p) => !p.licence && !p.text);
if (unnamed.length) throw new Error(`No licence found for ${unnamed.map((p) => p.name).join(", ")}`);
const rule = "-".repeat(78);
writeFileSync("THIRD-PARTY-LICENCES.txt", `Aristolearning carries the work of others, under these licences.\n\n${all.map((p) => [rule, p.name, `Licence: ${p.licence ?? "see below"}`, ...(p.source ? [p.source] : []), "", p.text || "(The package has no licence text of its own.)", ""].join("\n")).join("\n")}`);
console.log(`${all.length} packages: ${[...new Set(all.map((p) => p.licence))].join(", ")}`);
