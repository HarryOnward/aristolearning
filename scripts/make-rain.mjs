// Makes the rain the app plays, src/renderer/src/sound/loops/rain.m4a, out of the recording it is taken from.
// Needs ffmpeg with Apple's encoder (`aac_at`), so a Mac.
//   node scripts/make-rain.mjs <the recording>
// The recording is "Rain_Loop.wav" by Snoopy20111, freesound.org/people/Snoopy20111/sounds/399072, who has given up
// every right in it (CC0). The file that is here was made from the copy of it that Freesound lets anyone hear
// (399072_3710957-hq.mp3); made from the recording itself it would be a little truer.
// How long the loop is, and how much of itself stands before and after it in the file, the app says (LOOPS in
// src/renderer/src/sound/synth.js): change it there and run this again. A test holds the file to it.
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOOPS, RATE } from "../src/renderer/src/sound/synth.js";

/** Where in the recording the loop begins, in seconds. The first minute is what was listened to when it was chosen; from here it is at its most even. */
const FROM = 7;
/** This long a stretch from after the loop's end is laid over its beginning, so that it comes round without a seam. */
const OVER = 3;
/** Where the loudest drop stands in the file. The app brings the rain to its own loudness; this is only for the encoder, which hears too little in a faint file. */
const HIGHEST = 0.9;
const BITRATE = "192k";

const [source] = process.argv.slice(2);
if (!source) throw new Error("Which recording? node scripts/make-rain.mjs <the recording>");
const to = fileURLToPath(new URL("../src/renderer/src/sound/loops/rain.m4a", import.meta.url));
const { lead, seconds } = LOOPS.rain;
const ffmpeg = (args, input) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", ...args], { input, maxBuffer: 2 ** 31 - 1 });
/** A file's two sides, at the rate the sounds are made at. */
function sides(file) {
  const all = ffmpeg(["-i", file, "-map", "0:a:0", "-ac", "2", "-ar", String(RATE), "-f", "f32le", "-"]);
  const x = new Float32Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength));
  return [0, 1].map((side) => Float32Array.from({ length: x.length / 2 }, (_, i) => x[2 * i + side]));
}

const n = Math.round(seconds * RATE), over = Math.round(OVER * RATE), from = Math.round(FROM * RATE), pad = Math.round(lead * RATE);
const recording = sides(source);
if (recording[0].length < from + n + over) throw new Error(`The recording is too short: ${(recording[0].length / RATE).toFixed(1)} s, and ${FROM + seconds + OVER} s are needed.`);

// The loop: the recording from FROM on, but for its beginning, into which what follows its end goes over. The two are
// different rain, so that their powers add: one comes as the sine and the other goes as the cosine.
const loop = recording.map((x) => Float32Array.from({ length: n }, (_, i) => {
  if (i >= over) return x[from + i];
  const g = (i / over) * (Math.PI / 2);
  return x[from + i] * Math.sin(g) + x[from + n + i] * Math.cos(g);
}));
let highest = 0;
for (const x of loop) for (const v of x) highest = Math.max(highest, Math.abs(v));
for (const x of loop) for (let i = 0; i < n; i++) x[i] *= HIGHEST / highest;

// The file: the loop's end, the loop, the loop's beginning.
const file = new Float32Array(2 * (pad + n + pad));
for (let i = 0; i < pad + n + pad; i++) for (const side of [0, 1]) file[2 * i + side] = loop[side][(((i - pad) % n) + n) % n];
// It is made beside where it goes, and goes there only once it has been found good.
const trial = to.replace(/\.m4a$/, ".trial.m4a");
mkdirSync(new URL(".", `file://${to}`), { recursive: true });
ffmpeg(["-f", "f32le", "-ar", String(RATE), "-ac", "2", "-i", "-", "-c:a", "aac_at", "-b:a", BITRATE, "-map_metadata", "-1", "-movflags", "+faststart", "-y", trial], Buffer.from(file.buffer));

// What was made is read again, as the app will read it, and has to come round. Two things are looked at. A minute on
// it must be the same rain again: an encoder changes noise freely, so the two never agree to the sample, but rain of
// another moment would differ by twice its own power (+3 dB). And from the loop's last sample to its first there must
// be no more of a step than there is from sample to sample anywhere in it. Failing either, the app would play a click
// or a gap once a minute.
const made = sides(trial), size = statSync(trial).size;
const no = (why) => { rmSync(trial); throw new Error(`${why} Nothing was written.`); };
if (made[0].length < pad + n) no(`What was made is too short: ${made[0].length} samples, and ${pad + n} are needed.`);
const after = Math.min(pad, made[0].length - pad - n) - Math.round(0.05 * RATE);
let same = 0, other = 0, kept = 0, was = 0, steps = 0, seam = 0;
for (const [side, x] of made.entries()) {
  for (let i = 0; i < n; i++) { kept += x[pad + i] ** 2; was += loop[side][i] ** 2; steps += (x[pad + i + 1] - x[pad + i]) ** 2; }
  for (let i = 0; i < after; i++) { same += x[pad + i] ** 2; other += (x[pad + n + i] - x[pad + i]) ** 2; }
  seam = Math.max(seam, Math.abs(x[pad] - x[pad + n - 1]) / Math.sqrt(steps / ((side + 1) * n)));
}
const off = 10 * Math.log10(other / same), level = 10 * Math.log10(kept / was);
console.log(`${to}\n${(size / 1e6).toFixed(2)} MB; decoded ${(made[0].length / RATE).toFixed(3)} s for ${lead} + ${seconds} + ${lead} s; a minute on it differs by ${off.toFixed(1)} dB of itself; the step where it comes round is ${seam.toFixed(2)} of the usual one; its level is ${level >= 0 ? "+" : ""}${level.toFixed(2)} dB against what went in`);
if (!(after > 0) || off > -6 || seam > 3 || Math.abs(level) > 0.5) no("It does not come round as it should, or is not as loud as what went in.");
renameSync(trial, to);
