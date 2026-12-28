import { _electron as electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import { copyFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The app as it was built, or as it was packed for readers: READING_E2E_APP=…/Resources/app.asar. */
export const BUILT = process.env["READING_E2E_APP"] ?? "out/main/index.js";

export const tempDir = (prefix: string) => mkdtemp(join(tmpdir(), prefix));

/** A library folder with one document of two pages for each title, listed in this order (the newest first). Written as the app keeps them: nothing is read or asked for it. */
export async function stock(titles: string[]): Promise<string> {
  const library = await tempDir("reading-lib-");
  for (const [i, title] of titles.entries()) {
    // The library lists by these numbers, the highest first.
    const id = `20261222-1000${10 + titles.length - 1 - i}`;
    const dir = join(library, id);
    await mkdir(dir);
    await copyFile("tests/fixtures/two-pages.pdf", join(dir, "source.pdf"));
    await writeFile(join(dir, "pages.json"), JSON.stringify(["Alpha page one", "Beta page two"]));
    await writeFile(join(dir, "text.txt"), "=== Page 1 ===\nAlpha page one\n=== Page 2 ===\nBeta page two\n");
    await writeFile(join(dir, "record.json"), JSON.stringify({ version: 1, id, title, titleSource: "pdf", file: `${i}.pdf`, added: new Date(Date.UTC(2026, 11, 20, 10) - i * 86_400_000).toISOString(), pages: 2, hasText: true, questions: [] }));
  }
  return library;
}

/** Where the line of the library's name, the find box and the lists stand: left, top and width, and of the first two their height. */
export const standing = (win: Page) =>
  win.evaluate(`Object.fromEntries([".library header", ".find .line", ".lists"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [s, [r.left, r.top, r.width, ...(s === ".lists" ? [] : [r.height])]]; }))`) as Promise<Record<string, number[]>>;

/** Fails unless they stand where they stood, to half a pixel. */
export async function unmoved(win: Page, was: Record<string, number[]>, when: string): Promise<void> {
  const now = await standing(win);
  for (const [what, box] of Object.entries(was)) for (const [i, at] of box.entries()) expect(Math.abs(now[what]![i]! - at), `${what} ${when}: ${now[what]} was ${box}`).toBeLessThanOrEqual(0.5);
}

/** Top and height of every row of the library's lists, and last the height of the library's sheet. A row's top is counted from the top of the lists, however far they are scrolled. */
export const rowsStanding = (win: Page) =>
  win.evaluate(`(() => {
    const lists = document.querySelector(".lists");
    const from = lists.getBoundingClientRect().top - lists.scrollTop;
    return [...[...lists.querySelectorAll("li")].map((li) => { const r = li.getBoundingClientRect(); return [r.top - from, r.height]; }), [0, document.querySelector("main.library").getBoundingClientRect().height]];
  })()`) as Promise<number[][]>;

/** Fails unless every row stands where it stood and is as tall, to half a pixel: nothing moved when something was asked in a row's place. */
export async function rowsUnmoved(win: Page, was: number[][], when: string): Promise<void> {
  const now = await rowsStanding(win);
  expect(now.length, when).toBe(was.length);
  for (const [n, [top, height]] of was.entries()) expect([Math.abs(now[n]![0]! - top!) <= 0.5, Math.abs(now[n]![1]! - height!) <= 0.5], `row ${n} ${when}: ${now[n]} was ${[top, height]}`).toEqual([true, true]);
}

/**
 * What cuts the ring drawn round the element that has the keyboard, by the keyboard: each element round it that clips what runs
 * over its edge and does not hold the whole ring. None when the ring is seen whole. Fails when it has no ring to see.
 */
export async function ringCutBy(win: Page, selector: string): Promise<string[]> {
  const cut = (await win.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const s = getComputedStyle(el);
    if (document.activeElement !== el || !el.matches(":focus-visible") || s.outlineStyle === "none") return null;
    const far = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
    const r = el.getBoundingClientRect();
    const by = [];
    for (let up = el.parentElement; up; up = up.parentElement) {
      const us = getComputedStyle(up);
      if (us.overflowX === "visible" && us.overflowY === "visible") continue;
      // What runs over is cut at the inner edge of the border.
      const b = up.getBoundingClientRect();
      const [left, top] = [b.left + up.clientLeft, b.top + up.clientTop];
      if (r.left - far < left - 0.5 || r.top - far < top - 0.5 || r.right + far > left + up.clientWidth + 0.5 || r.bottom + far > top + up.clientHeight + 0.5) by.push(up.tagName.toLowerCase() + (up.className ? "." + up.className : ""));
    }
    return by;
  })()`)) as string[] | null;
  expect(cut, `${selector} has the keyboard and a ring round it`).not.toBeNull();
  return cut!;
}

/** Draws a picture in the page, 3000 by 2000, and gives it as a file's bytes. */
export const drawn = async (win: Page) =>
  Buffer.from(
    await win.evaluate<string>(`(() => {
      const el = document.createElement("canvas");
      [el.width, el.height] = [3000, 2000];
      const pen = el.getContext("2d");
      const sky = pen.createLinearGradient(0, 0, 0, 2000);
      for (const [at, c] of [[0, "#1f4e79"], [0.5, "#e8a15a"], [0.55, "#8c3b2e"], [1, "#1d2a3a"]]) sky.addColorStop(at, c);
      pen.fillStyle = sky; pen.fillRect(0, 0, 3000, 2000);
      pen.fillStyle = "#fff3d0"; pen.beginPath(); pen.arc(2000, 800, 260, 0, 7); pen.fill();
      return el.toDataURL("image/png").split(",")[1];
    })()`),
    "base64",
  );

/**
 * Starts the built app with its own settings folder, so a test never reads or writes the reader's real one,
 * with a stand-in AI unless it brings its own, so that the programs of whoever is at the computer are left alone,
 * in English, as chosen by its reader, unless the test says what language the system is in,
 * and out of sight, so a test run does not take the screen or the keyboard from whoever is at the computer.
 */
export async function launch(userData: string, env: Record<string, string> = {}, switches: string[] = []): Promise<ElectronApplication> {
  const clean = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !e[0].startsWith("READING_APP_")));
  // Written only where nothing is yet: a second start finds what the first one kept.
  if (!env["READING_APP_LANGUAGE"]) await writeFile(join(userData, "settings.json"), JSON.stringify({ language: "en" }), { flag: "wx" }).catch(() => {});
  return electron.launch({ args: [BUILT, `--user-data-dir=${userData}`, ...switches], env: { ...clean, READING_APP_BACKGROUND: "1", ...(env["READING_APP_CLAUDE"] ? {} : { READING_APP_PROVIDER: "fake" }), ...env } });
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
