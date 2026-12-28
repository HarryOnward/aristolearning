import { expect, test, type ElectronApplication } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication | undefined;
test.afterEach(async () => {
  await app?.close().catch(() => {});
  app = undefined;
});

/** How much of its colour lies on the squares, 0 to 1, over the whole ground. (As text, run in the page.) */
const LIES = `(() => {
  const c = document.querySelector("canvas.painting"), step = 24 * devicePixelRatio;
  const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  let [sum, n] = [0, 0];
  for (let y = step / 2; y < c.height; y += step) for (let x = step / 2; x < c.width; x += step, n++) sum += data[4 * (Math.floor(y) * c.width + Math.floor(x)) + 3];
  return sum / n / 255;
})()`;

test("the ground keeps its colour under the pointer, however long the pointer was on the library's card before", async () => {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  const lies = () => win.evaluate(LIES) as Promise<number>;
  await expect.poll(lies).toBeGreaterThan(0.05);
  expect(await lies()).toBeLessThan(0.3);
  // A frame's own time is that of its beginning, and so is a little before the time at which the pointer was
  // heard of in it. Here it is a good deal before, so that a few seconds stand for minutes.
  await win.evaluate(`(async () => {
    const now = performance.now.bind(performance);
    performance.now = () => now() + 400;
    const card = document.querySelector(".library.sheet"), { left, top, width } = card.getBoundingClientRect();
    for (let i = 0; i < 420; i++) {
      await new Promise(requestAnimationFrame);
      card.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: left + 20 + ((i * 90) % (width - 40)), clientY: top + 20 }));
    }
    performance.now = now;
  })()`);
  await win.mouse.move(40, 400);
  await win.mouse.move(60, 420);
  await win.waitForTimeout(200);
  expect(await lies()).toBeLessThan(0.3);
});

/** How far the painting that is held up is from the picture it is of, square by square, 0 to 255, how much of the picture's contrast it has, how much lighter its darkest places are, how much of the ground is seen through it, and how much there is of the picture's finest detail, from one pixel of the screen to the next. (As text, run in the page.) */
const beside = (picture: string) => `(async () => {
  const light = (d, k) => 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
  const sheet = (w, h) => new OffscreenCanvas(w, h).getContext("2d");
  const [cols, rows] = [Math.floor(innerWidth / 24), Math.floor(innerHeight / 24)];
  const c = document.querySelector("canvas.painting"), on = sheet(c.width, c.height);
  on.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--ground");
  on.fillRect(0, 0, c.width, c.height);
  on.drawImage(c, 0, 0);
  const img = await createImageBitmap(new Blob([Uint8Array.from(atob("${picture}"), (x) => x.charCodeAt(0))]));
  const [W, H] = [Math.ceil(innerWidth / 24) * 24, Math.ceil(innerHeight / 24) * 24], fill = Math.max(W / img.width, H / img.height), was = sheet(W, H);
  was.drawImage(img, (W - img.width * fill) / 2, (H - img.height * fill) / 2, img.width * fill, img.height * fill);
  const squares = (ctx, side) => {
    const all = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const { data } = ctx.getImageData(x * side, y * side, side, side);
      let sum = 0;
      for (let k = 0; k < data.length; k += 4) sum += light(data, k);
      all.push(sum / (data.length / 4));
    }
    return all;
  };
  const [is, should] = [squares(on, (24 * c.width) / innerWidth), squares(was, 24)];
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const spread = (v) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)));
  const every = (ctx) => {
    const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height), all = new Float32Array(data.length / 4);
    for (let k = 0; k < all.length; k++) all[k] = light(data, 4 * k);
    return all.sort();
  };
  const darkest = (ctx) => { const all = every(ctx); return all[Math.floor(all.length / 50)]; };
  // The picture as large as the window, in the screen's own pixels, in the middle of the window.
  const own = sheet(c.width, c.height), to = c.width / innerWidth;
  own.imageSmoothingQuality = "high";
  own.drawImage(img, (W - img.width * fill) / 2 * to, (H - img.height * fill) / 2 * to, img.width * fill * to, img.height * fill * to);
  const steps = (ctx) => {
    const n = 400, { data } = ctx.getImageData(Math.floor(c.width / 2) - 200, Math.floor(c.height / 2) - 200, n, n), all = [];
    for (let y = 0; y < n; y++) for (let x = 1; x < n; x++) all.push(light(data, 4 * (y * n + x)) - light(data, 4 * (y * n + x - 1)));
    return all;
  };
  const [a, b] = [steps(on), steps(own)];
  const fine = a.reduce((sum, v, k) => sum + v * b[k], 0) / b.reduce((sum, v) => sum + v * v, 0);
  const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  let bare = 0;
  for (let k = 3; k < data.length; k += 4) if (data[k] < 255) bare++;
  return { bare: bare / (data.length / 4), lighter: darkest(on) - darkest(was), off: mean(is.map((v, k) => Math.abs(v - should[k]))), contrast: spread(is) / spread(should), fine, sharp: c.width / innerWidth };
})()`;

// One and a quarter is what many a Windows laptop has.
for (const scale of [1, 1.25, 2])
  test(`the painting that is held up is as deep and as clear as the picture itself, down to its brushwork, with nothing of the ground in it, on a screen of ${scale} pixels a point`, async () => {
    app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-") }, [`--force-device-scale-factor=${scale}`]);
    const win = await app.firstWindow();
    const list = JSON.parse(await readFile(resolve("src/shared/paintings.json"), "utf8")) as { key: string }[];
    // A light one and a dark one.
    for (const key of ["met-45434", "met-436575"]) {
      const which = list.findIndex((painting) => painting.key === key);
      expect(which).toBeGreaterThanOrEqual(0);
      await win.evaluate(`localStorage.setItem("painting.sample", "${which}")`);
      await win.reload();
      await expect(win.locator(".painting-name:not(.answers-by)")).toBeVisible();
      const picture = (await readFile(resolve("paintings/large", `${key}.webp`))).toString("base64");
      await win.mouse.move(20, 300);
      await win.mouse.down();
      await win.waitForTimeout(900);
      const seen = (await win.evaluate(beside(picture))) as { bare: number; lighter: number; off: number; contrast: number; fine: number; sharp: number };
      await win.mouse.up();
      expect(seen.sharp).toBeCloseTo(scale, 2);
      expect(seen.bare).toBe(0);
      expect(Math.abs(seen.lighter)).toBeLessThan(4);
      expect(seen.contrast).toBeGreaterThan(0.97);
      expect(seen.off).toBeLessThan(4);
      // Its brushwork is there, and a little of the mosaic with it.
      expect(seen.fine).toBeGreaterThan(0.65);
      expect(seen.fine).toBeLessThan(0.9);
    }
  });

test("the ground's ruled lines are gone from wherever the painting has come to, while it is still coming", async () => {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-") }, ["--force-device-scale-factor=1"]);
  const win = await app.firstWindow();
  await expect(win.locator(".painting-name:not(.answers-by)")).toBeVisible();
  await win.mouse.move(20, 300);
  await win.mouse.down();
  // Where it is pressed the painting is all there early on. A ruled line there is as any other line between tiles.
  const lines = (await win.evaluate(`(async () => {
    const c = document.querySelector("canvas.painting"), ctx = c.getContext("2d"), seen = [];
    const from = performance.now();
    while (performance.now() - from < 700) {
      await new Promise(requestAnimationFrame);
      const { data } = ctx.getImageData(0, 240, 49, 96), at = (x) => { let sum = 0; for (let y = 2; y < 96; y += 4) sum += data[4 * (y * 49 + x) + 3]; return sum / 24; };
      if (at(26) > 250) seen.push([at(24), at(28)]);
    }
    return seen;
  })()`)) as [number, number][];
  await win.mouse.up();
  expect(lines.length).toBeGreaterThan(5);
  // The other has a little of the mosaic behind it still, which never lies on a ruled one.
  for (const [ruled, other] of lines) expect(Math.abs(ruled - other)).toBeLessThan(60);
});

test("the ground is drawn again, in the screen's own pixels, when the window goes over to another screen", async () => {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-") }, ["--force-device-scale-factor=1"]);
  const win = await app.firstWindow();
  const sharp = () => win.evaluate("document.querySelector('canvas.painting').width / innerWidth");
  await expect(win.locator(".painting-name:not(.answers-by)")).toBeVisible();
  await expect.poll(sharp).toBe(1);
  const [width, height] = (await win.evaluate("[innerWidth, innerHeight]")) as [number, number];
  const page = await win.context().newCDPSession(win);
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  expect(await win.evaluate("devicePixelRatio")).toBe(2);
  await expect.poll(sharp).toBe(2);
});
