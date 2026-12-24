import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { dayOf } from "../../src/shared/readings";
import { launch, tempDir } from "./helpers";

/** A PDF whose pages hold so many words each. */
async function pdfOf(folder: string, ...words: number[]): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const count of words) {
    const page = doc.addPage([612, 792]);
    for (let n = 0, line = 0; n < count; n += 8, line++) page.drawText(Array.from({ length: Math.min(8, count - n) }, () => "reading").join(" "), { x: 72, y: 720 - line * 20, size: 12, font });
  }
  const file = join(folder, "Counted.pdf");
  await writeFile(file, await doc.save());
  return file;
}

/** What the library keeps of the pages that were read. */
const keptIn = (lib: string) => async (): Promise<{ days: Record<string, Record<string, number[]>>; pages: Record<string, Record<string, number[]>> }> =>
  JSON.parse(await readFile(join(lib, "reading.json"), "utf8").catch(() => '{"days":{},"pages":{}}'));
const TODAY = `(() => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"); })()`;

test("pages that stay before the reader are kept as read, and one that was only passed is not", async () => {
  const lib = await tempDir("reading-lib-");
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: lib, READING_APP_PICK: await pdfOf(await tempDir("reading-pdf-"), 136, 136, 48) });
  try {
    const win = await app.firstWindow();
    // A page counts once it has been there for half a second, so that the test need not wait as a reader reads.
    await win.evaluate("localStorage.setItem('reading-app.dwell', '0.5')");
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click();
    const kept = keptIn(lib);
    await expect.poll(async () => Object.values((await kept()).pages)).toEqual([{ 1: [136, 0] }]);
    // To the end at once: the second page is passed and never stays.
    await win.locator(".pdf").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect.poll(async () => Object.values((await kept()).pages)).toEqual([{ 1: [136, 0], 3: [48, 0] }]);
    const today = await win.evaluate(TODAY);
    expect(Object.entries((await kept()).days).map(([day, docs]) => [day, Object.values(docs)])).toEqual([[today, [[1, 3]]]]);
  } finally {
    await app.close();
  }
});

test("the card in the library's corner tells what was read, and is saved as a picture", async () => {
  const [lib, to] = [await tempDir("reading-lib-"), await tempDir("reading-save-")];
  const now = new Date();
  const [today, before] = [dayOf(now), dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12))];
  await writeFile(join(lib, "reading.json"), JSON.stringify({ version: 1, days: { [before]: { d1: [1] }, [today]: { d1: [2, 3] } }, pages: { d1: { 1: [250, 0], 2: [300, 0], 3: [300, 0] } } }));
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: lib, READING_APP_SAVE: to });
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Your reading" }).click();
    const card = win.getByRole("dialog", { name: "Your reading" });
    await expect(card).toContainText("You have read about 850 words");
    await expect(card).toContainText("1 document read.");
    // What it comes to is written along the days' lower edge, no farther from them than a day is high, in letters
    // as large as a day's square.
    expect(
      await win.evaluate(
        `(() => { const as = document.querySelector(".your-reading .as"), days = document.querySelector(".your-reading .days"), day = days.querySelector("i"), under = as.offsetTop - days.offsetTop - days.offsetHeight; return [parseFloat(getComputedStyle(as).fontSize) === day.clientWidth, under > 0 && under <= day.offsetHeight]; })()`,
      ),
    ).toEqual([true, true]);
    // The two days read on are the two that have a colour, and the one more was read on is the deeper.
    expect(await win.evaluate(`[...document.querySelectorAll(".your-reading [data-level]")].map((d) => [d.dataset.day, d.dataset.level, getComputedStyle(d).backgroundColor !== "rgba(0, 0, 0, 0)"])`)).toEqual([[before, "2", true], [today, "4", true]]);
    // The sheet of documents gives way to it.
    await expect(win.locator(".library.sheet")).toBeHidden();

    await card.getByRole("button", { name: "Save as a picture" }).click();
    await expect(card.getByRole("status")).toHaveText(`Saved as “Aristolearning, ${today}.png”.`);
    const png = await readFile(join(to, `Aristolearning, ${today}.png`));
    // A PNG: the card, as wide as its twenty-six weeks, with some of the ground around it, at twice the screen's points.
    expect(png.subarray(0, 8).toString("latin1")).toBe("\x89PNG\r\n\x1a\n");
    expect(png.readUInt32BE(16)).toBe(2 * (26 * 18 + 1 + 2 * 30 + 2 * 44));
    expect(png.readUInt32BE(20)).toBeGreaterThan(800);
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-your-reading.png` });

    // A press of the ground puts the card away and does no more; the next one holds the painting up, as ever.
    const painting = () => win.evaluate("document.documentElement.classList.contains('painting-shown')");
    await win.mouse.move(30, 300);
    await win.mouse.down();
    await expect(card).toBeHidden();
    expect(await painting()).toBe(false);
    await win.mouse.up();
    await expect(win.locator(".library.sheet")).toBeVisible();
    await win.mouse.down();
    expect(await painting()).toBe(true);
    await win.mouse.up();

    // In the lowest window, made so much higher that it fits but not from where it first lay, it moves up when the
    // line that it was saved comes under it, and keeps clear of the corner's buttons.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(720, 600));
    await win.addStyleTag({ content: ".your-reading .sum { padding-bottom: 70px }" });
    await win.getByRole("button", { name: "Your reading" }).click();
    await card.getByRole("button", { name: "Save as a picture" }).click();
    await expect(card.getByRole("status")).toBeVisible();
    expect(await win.evaluate(`(() => { const card = document.querySelector(".your-reading").getBoundingClientRect(), corner = document.querySelector(".reading-button").getBoundingClientRect(); return [card.top >= 12, card.bottom <= corner.top - 12]; })()`)).toEqual([true, true]);
  } finally {
    await app.close();
  }
});

/**
 * In the page: how wide the ink is in a band of a PNG, from its first point to its last, in the screen's points. What
 * is written is far darker than anything it is written on.
 */
const INK = `async (png, band, scale) => {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }));
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  const [x, y, w, h] = [band.x, band.y, band.width, band.height].map(Math.round);
  const { data } = ctx.getImageData(x, y, w, h);
  let [first, last] = [w, -1];
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      const at = 4 * (row * w + col);
      if (0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2] < 110) [first, last] = [Math.min(first, col), Math.max(last, col)];
    }
  return (last - first + 1) / scale;
}`;

test("the picture sets what it says as the card does: in the letters of the reader's language, and with its marks as close", async () => {
  const [lib, to, user] = [await tempDir("reading-lib-"), await tempDir("reading-save-"), await tempDir("reading-user-")];
  const today = dayOf(new Date());
  await writeFile(join(lib, "reading.json"), JSON.stringify({ version: 1, days: { [today]: { d1: [1] } }, pages: { d1: { 1: [30_000, 0] } } }));
  await writeFile(join(user, "settings.json"), JSON.stringify({ language: "zh" }));
  const app = await launch(user, { READING_APP_LIBRARY: lib, READING_APP_SAVE: to });
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "你的阅读" }).click();
    const card = win.getByRole("dialog", { name: "你的阅读" });
    // Two sentences with nothing between them, as Chinese has nothing there, and both on the one line; at its end a
    // mark that closes right before another, which a page sets close.
    await expect(card.locator(".as")).toHaveText("读过的文字约 3 万词，相当于读了一遍《动物农场》。");
    expect(new Set(await win.evaluate<number[]>(`[...document.querySelectorAll(".your-reading .as span")].map((span) => span.offsetTop)`)).size).toBe(1);
    await win.evaluate(`Promise.all(document.querySelector(".your-reading").getAnimations().map((a) => a.finished)).then(() => null)`);
    const at: { x: number; y: number; width: number; height: number; dx: number; dy: number } = JSON.parse(
      await win.evaluate(`JSON.stringify((() => { const card = document.querySelector(".your-reading").getBoundingClientRect(), as = document.querySelector(".your-reading .as").getBoundingClientRect(); return { x: as.left, y: as.top, width: as.width, height: as.height, dx: as.left - card.left, dy: as.top - card.top }; })())`),
    );
    const shot = await win.screenshot({ clip: { x: at.x, y: at.y, width: at.width, height: at.height } });
    await card.getByRole("button", { name: "保存图片" }).click();
    await expect(card.getByRole("status")).toBeVisible();
    const picture = await readFile(join(to, `Aristolearning, ${today}.png`));

    const ink = (png: Buffer, band: { x: number; y: number; width: number; height: number }, scale: number): Promise<number> =>
      win.evaluate(`(${INK})(${JSON.stringify(png.toString("base64"))}, ${JSON.stringify(band)}, ${scale})`);
    // The photograph of the card has as many points as it was taken with, which its own size tells.
    const [across, down] = [shot.readUInt32BE(16), shot.readUInt32BE(20)];
    const onCard = await ink(shot, { x: 0, y: 0, width: across, height: down }, across / at.width);
    // In the picture the card lies 44 points in, and has twice the screen's points.
    const inPicture = await ink(picture, { x: 2 * (44 + at.dx), y: 2 * (44 + at.dy), width: 2 * at.width, height: 2 * at.height }, 2);
    expect(onCard > 300 && onCard < at.width, `on the card ${onCard}, photographed ${across} by ${down} for ${at.width} by ${at.height}`).toBe(true);
    expect(Math.abs(inPicture - onCard), `on the card ${onCard}, in the picture ${inPicture}`).toBeLessThan(1.5);
  } finally {
    await app.close();
  }
});
