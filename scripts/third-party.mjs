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
// Not a package: the model the app comes with (scripts/models.mjs). OpenAI gives it under the MIT licence, with this notice
// (LICENSE in github.com/openai/whisper); the ONNX community, whose conversion it is, names no licence of its own.
const mit = `MIT License

Copyright (c) 2022 OpenAI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
found.set("whisper", { name: "Whisper large-v3-turbo (the speech model, by OpenAI, converted by the ONNX community)", licence: "MIT", source: "https://huggingface.co/onnx-community/whisper-large-v3-turbo", text: mit });
const all = [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
const unnamed = all.filter((p) => !p.licence && !p.text);
if (unnamed.length) throw new Error(`No licence found for ${unnamed.map((p) => p.name).join(", ")}`);
const rule = "-".repeat(78);
writeFileSync("THIRD-PARTY-LICENCES.txt", `Aristolearning carries the work of others, under these licences.\n\n${all.map((p) => [rule, p.name, `Licence: ${p.licence ?? "see below"}`, ...(p.source ? [p.source] : []), "", p.text || "(The package has no licence text of its own.)", ""].join("\n")).join("\n")}`);
console.log(`${all.length} packages: ${[...new Set(all.map((p) => p.licence))].join(", ")}`);
