import { _electron as electron, type ElectronApplication } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The app as it was built, or as it was packed for readers: READING_E2E_APP=…/Resources/app.asar. */
export const BUILT = process.env["READING_E2E_APP"] ?? "out/main/index.js";

export const tempDir = (prefix: string) => mkdtemp(join(tmpdir(), prefix));

/**
 * Starts the built app with its own settings folder, so a test never reads or writes the reader's real one,
 * with a stand-in AI unless it brings its own, so that the programs of whoever is at the computer are left alone,
 * with no museum to ask for the day's painting, unless the test gives a picture to stand for it (READING_APP_MUSEUM),
 * in English, as chosen by its reader, unless the test says what language the system is in,
 * and out of sight, so a test run does not take the screen or the keyboard from whoever is at the computer.
 */
export async function launch(userData: string, env: Record<string, string> = {}, switches: string[] = []): Promise<ElectronApplication> {
  const clean = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !e[0].startsWith("READING_APP_")));
  // Written only where nothing is yet: a second start finds what the first one kept.
  if (!env["READING_APP_LANGUAGE"]) await writeFile(join(userData, "settings.json"), JSON.stringify({ language: "en" }), { flag: "wx" }).catch(() => {});
  return electron.launch({ args: [BUILT, `--user-data-dir=${userData}`, ...switches], env: { ...clean, READING_APP_BACKGROUND: "1", READING_APP_MUSEUM: "/no museum", ...(env["READING_APP_CLAUDE"] ? {} : { READING_APP_PROVIDER: "fake" }), ...env } });
}

/**
 * The test is the reader's voice: in place of a microphone, a tone the test turns on and off. Nothing makes a sound.
 * (As text, run in the page: this file is compiled without the browser's types.)
 */
export const standInForSound = `(() => {
  const context = new AudioContext();
  const tone = context.createOscillator();
  const level = context.createGain();
  const out = context.createMediaStreamDestination();
  level.gain.value = 0;
  tone.frequency.value = 220;
  tone.connect(level).connect(out);
  tone.start();
  navigator.mediaDevices.getUserMedia = async () => out.stream.clone();
  window.talk = (ms) => { level.gain.value = 0.5; setTimeout(() => { level.gain.value = 0; }, ms); };
})()`;
