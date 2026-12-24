import { expect, test } from "@playwright/test";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, tempDir } from "./helpers";
import { DAILY, onDay } from "../../src/shared/daily";
import { day } from "../../src/shared/day";

const named = ".painting-name:not(.answers-by) a";

test("the day's painting comes from its museum by itself, without its frame, takes its place on the ground, and is there the next time with no network", async () => {
  const [user, from] = [await tempDir("reading-user-"), await tempDir("reading-src-")];
  const env = { READING_APP_LIBRARY: await tempDir("reading-lib-") };
  const today = onDay(day(Date.now()));
  // What the museum gives: a red picture in a green frame as wide as what is left out of this painting, and more.
  let app = await launch(user, env);
  let win = await app.firstWindow();
  await expect(win.locator(named)).toBeVisible();
  const before = await win.locator(named).textContent();
  const [l, t, r, b] = today.cut as [number, number, number, number];
  const picture = await win.evaluate<string>(`(() => {
    const el = document.createElement("canvas");
    [el.width, el.height] = [3600, 2400];
    const pen = el.getContext("2d");
    pen.fillStyle = "#0a0"; pen.fillRect(0, 0, 3600, 2400);
    pen.fillStyle = "#c22"; pen.fillRect(3600 * ${l} - 1, 2400 * ${t} - 1, 3600 * ${1 - l - r} + 2, 2400 * ${1 - t - b} + 2);
    return el.toDataURL("image/jpeg", 0.95).split(",")[1];
  })()`);
  await app.close();
  const museum = join(from, "museum.jpg");
  await writeFile(museum, Buffer.from(picture, "base64"));

  app = await launch(user, { ...env, READING_APP_MUSEUM: museum });
  try {
    win = await app.firstWindow();
    await expect(win.locator(named)).toHaveText(before!);
    await expect(win.locator(named)).toHaveText(today.title, { timeout: 20_000 });
    await expect.poll(async () => (await readdir(join(user, "paintings"))).sort()).toEqual([today, onDay(day(Date.now()) + 1)].map((p) => `${p.key}.jpg`).sort());
    // Held up, it is the painting to its edges: nothing of the frame.
    await win.waitForTimeout(2500);
    await win.mouse.move(20, 300);
    await win.mouse.down();
    await win.waitForTimeout(900);
    const edges = await win.evaluate<number[][]>(`(() => {
      const c = document.querySelector("canvas.painting"), ctx = c.getContext("2d");
      return [[2, c.height / 2], [c.width - 3, c.height / 2], [c.width / 2, 2], [c.width / 2, c.height - 3]].map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
    })()`);
    await win.mouse.up();
    for (const [red, green] of edges) expect(red! - green!).toBeGreaterThan(100);
  } finally {
    await app.close();
  }

  app = await launch(user, env);
  try {
    win = await app.firstWindow();
    await expect(win.locator(named)).toHaveText(today.title);
  } finally {
    await app.close();
  }
});

test("a year of days goes by with no more than thirty paintings kept, and a file that is not whole is no painting", async () => {
  const user = await tempDir("reading-user-");
  await mkdir(join(user, "paintings"));
  await writeFile(join(user, "paintings", `${DAILY[5]!.key}.jpg.part`), "half");
  const app = await launch(user, { READING_APP_LIBRARY: await tempDir("reading-lib-") });
  try {
    const win = await app.firstWindow();
    await expect(win.locator(named)).toBeVisible();
    expect(await win.evaluate("window.app.paintings.kept()")).toEqual([]);
    const keys = JSON.stringify(DAILY.slice(0, 40).map((p) => p.key));
    expect(await win.evaluate(`(async () => { for (const key of ${keys}) await window.app.paintings.keep(key, new Uint8Array([0xff, 0xd8, 0xff, 0xe0])); return (await window.app.paintings.kept()).length; })()`)).toBeLessThanOrEqual(31);
    await expect(win.evaluate(`window.app.paintings.bring("https://example.com/a.jpg")`)).rejects.toThrow("There is no such painting.");
  } finally {
    await app.close();
  }
});

test("the longest name there is stays on its one line and clear of what stands at the left, in the smallest window", async () => {
  const user = await tempDir("reading-user-");
  const long = [...DAILY].sort((a, b) => (b.title + b.artist).length - (a.title + a.artist).length)[0]!;
  await mkdir(join(user, "paintings"));
  await writeFile(join(user, "paintings", `${long.key}.jpg`), new Uint8Array([0xff, 0xd8, 0xff]));
  await writeFile(join(user, "settings.json"), JSON.stringify({ language: "de", provider: "chatgpt" }));
  const app = await launch(user, { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PROVIDER: "fakes" });
  try {
    const win = await app.firstWindow();
    await win.evaluate(`localStorage.setItem("painting.sample", "0")`);
    await win.reload();
    await expect(win.locator(named)).toHaveText(long.title);
    for (const width of [1300, 900, 720]) {
      await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 600), width);
      await win.waitForTimeout(300);
      if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-long-${width}.png` });
      const label = (await win.locator(".painting-name:not(.answers-by)").boundingBox())!;
      const left = (await win.locator(".sound-button, .answers-by").evaluateAll((all) => all.map((el) => (el as unknown as { getBoundingClientRect(): { right: number } }).getBoundingClientRect().right)));
      expect(left.length).toBeGreaterThan(1);
      expect(Math.max(...left)).toBeLessThan(label.x);
      expect(label.height).toBeLessThan(34);
    }
  } finally {
    await app.close();
  }
});
