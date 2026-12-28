import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { drawn, launch, stock, tempDir } from "./helpers";

let app: ElectronApplication | undefined;
test.afterEach(async () => {
  await app?.close().catch(() => {});
  app = undefined;
});

const shot = async (win: Page, name: string) => {
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-gallery-${name}.png` });
};
/** The paintings the app comes with, in their order. */
const paintings = async () => JSON.parse(await readFile(resolve("src/shared/paintings.json"), "utf8")) as { key: string; title: string; page: string }[];
const label = (win: Page) => win.locator(".painting-name:not(.answers-by)");
const held = (win: Page) => win.evaluate("document.documentElement.classList.contains('painting-shown')") as Promise<boolean>;
/** A picture's tile on the card. */
const tileOf = (key: string) => `.gallery [data-picture="${key}"]`;
/** How wide and how high the picture in an element is; nothing where it has none yet. */
const pictureIn = (win: Page, selector: string) =>
  win.evaluate(`(() => { const img = document.querySelector(${JSON.stringify(selector)}); return img && img.complete ? [img.naturalWidth, img.naturalHeight] : null; })()`) as Promise<[number, number] | null>;
const longest = async (win: Page, selector: string) => Math.max(0, ...((await pictureIn(win, selector)) ?? []));
/** Opens the card of all pictures from the painting's label. */
const open = async (win: Page) => {
  await win.getByRole("button", { name: "All pictures" }).click();
  const card = win.getByRole("dialog", { name: "All pictures" });
  await expect(card).toBeVisible();
  return card;
};

test("all the pictures are on a card on the ground: one is opened large, put on the ground, and is still there the next time", async () => {
  const list = await paintings();
  const [first, third, last] = [list[0]!, list[2]!, list.at(-1)!];
  const user = await tempDir("reading-user-");
  const opened = join(await tempDir("reading-out-"), "opened.txt");
  const env = { READING_APP_LIBRARY: await stock(["On reading"]), READING_APP_OUTSIDE: opened };
  app = await launch(user, env);
  let win = await app.firstWindow();
  // The first day has the first painting of the list.
  await expect(label(win)).toContainText(first.title);
  let card = await open(win);

  // The card is in the middle of the window, and the library's sheet is out of sight under it.
  const [box, [width, height]] = [(await card.boundingBox())!, (await win.evaluate("[innerWidth, innerHeight]")) as [number, number]];
  expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1);
  expect(Math.abs(box.y + box.height / 2 - height / 2)).toBeLessThan(1);
  await expect.poll(() => win.evaluate("getComputedStyle(document.querySelector('.library.sheet')).opacity")).toBe("0");

  // The pictures near what is seen are there, and the one on the ground is marked. Those far down are not read
  // until they are come to, and their places are kept for them: one without its picture is as large as one with it.
  await expect.poll(() => longest(win, `${tileOf(first.key)} img`)).toBeGreaterThan(0);
  await expect(win.locator(tileOf(first.key))).toHaveAttribute("aria-current", "true");
  await win.waitForTimeout(500);
  expect(await pictureIn(win, `${tileOf(last.key)} img`)).toBeNull();
  const sizeOf = async (key: string) => (({ width, height }) => [width, height])((await win.locator(tileOf(key)).boundingBox())!);
  expect(await sizeOf(last.key)).toEqual(await sizeOf(first.key));
  await shot(win, "all");
  await win.locator(tileOf(last.key)).scrollIntoViewIfNeeded();
  await expect.poll(() => longest(win, `${tileOf(last.key)} img`)).toBeGreaterThan(0);

  // One of them, large: the picture the app keeps for looking at comes in place of the small one, whole on the card.
  await win.locator(tileOf(third.key)).click();
  const large = card.getByRole("img", { name: third.title });
  await expect(large).toBeVisible();
  await expect.poll(() => longest(win, ".gallery-one img")).toBeGreaterThan(1000);
  const [picture, on] = [(await large.boundingBox())!, (await card.boundingBox())!];
  expect([picture.x >= on.x, picture.y >= on.y, picture.x + picture.width <= on.x + on.width, picture.y + picture.height <= on.y + on.height]).toEqual([true, true, true, true]);
  await win.waitForTimeout(500);
  await shot(win, "one");
  // Its name leads to its museum's page in the reader's own browser: the window stays where it is.
  await card.getByRole("link", { name: third.title }).click();
  await expect.poll(() => readFile(opened, "utf8").catch(() => "")).toBe(third.page);
  await expect(card).toBeVisible();

  await card.getByRole("button", { name: "Use as background" }).click();
  await expect(card).toHaveCount(0);
  await expect(label(win)).toContainText(third.title);
  await expect.poll(() => win.evaluate("getComputedStyle(document.querySelector('.library.sheet')).opacity")).toBe("1");
  expect(await held(win)).toBe(false);

  // It is the one that is marked now, and no painting comes in its place day by day. Escape puts the card away,
  // and the keyboard is back where the card was opened from.
  card = await open(win);
  await expect(card.getByRole("switch", { name: "A new painting every day" })).toHaveAttribute("aria-checked", "false");
  await expect(win.locator(tileOf(third.key))).toHaveAttribute("aria-current", "true");
  await win.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  expect(await win.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("All pictures");

  // Still there after the app was closed. With a new painting every day again, the day's own is back.
  await app.close();
  app = await launch(user, env);
  win = await app.firstWindow();
  await expect(label(win)).toContainText(third.title);
  card = await open(win);
  await card.getByRole("switch", { name: "A new painting every day" }).click();
  await expect(card.getByRole("switch", { name: "A new painting every day" })).toHaveAttribute("aria-checked", "true");
  await expect(label(win)).toContainText(first.title);
  await expect(card).toBeVisible();
});

test("a press beside the card puts it away and does not bring the painting up, and one that only ends there does nothing", async () => {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await stock(["On reading"]) });
  const win = await app.firstWindow();
  await expect(label(win)).toBeVisible();
  const card = await open(win);
  const box = (await card.boundingBox())!;
  const beside = [20, 300] as const;
  expect(beside[0]).toBeLessThan(box.x);

  // Begun on the card and let go of beside it.
  await win.mouse.move(box.x + box.width / 2, box.y + 28);
  await win.mouse.down();
  await win.mouse.move(...beside, { steps: 4 });
  await win.mouse.up();
  await expect(card).toBeVisible();
  expect(await held(win)).toBe(false);

  // What lies under the card is out of reach of the keyboard too: it never leaves the card.
  for (let n = 0; n < 8; n++) {
    await win.keyboard.press("Tab");
    expect(await win.evaluate("[document.activeElement.closest('#root') === null, document.activeElement.closest('.gallery') !== null]")).toEqual([true, true]);
  }

  // A press beside it: the card goes, and the ground was not pressed.
  await win.mouse.move(...beside);
  await win.mouse.down();
  expect(await held(win)).toBe(false);
  await win.mouse.up();
  await expect(card).toHaveCount(0);
  await win.waitForTimeout(400);
  expect(await held(win)).toBe(false);

  // With the card gone, the ground is pressed as ever.
  await expect(win.locator(".library.sheet")).toBeVisible();
  await win.mouse.down();
  await expect.poll(() => held(win)).toBe(true);
  await win.mouse.up();
});

test("the reader's own pictures are added from the card, are there at once, and are removed there", async () => {
  const list = await paintings();
  const [user, trash, from] = [await tempDir("reading-user-"), await tempDir("reading-trash-"), await tempDir("reading-src-")];
  app = await launch(user, { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_TRASH: trash });
  const win = await app.firstWindow();
  await expect(label(win)).toContainText(list[0]!.title);
  const sunset = join(from, "Sunset over the bay.png");
  await writeFile(sunset, await drawn(win));
  const card = await open(win);

  // The tile asks for files as the menu does: its press reaches the place they are chosen from, though the window
  // under the card is out of reach. The asking is stopped there, so that no window comes up before whoever is at
  // the computer.
  await win.evaluate(`(() => { window.asked = 0; document.querySelector("input[type=file]").addEventListener("click", (e) => { window.asked++; e.preventDefault(); }); })()`);
  await card.getByRole("button", { name: "Add your own pictures" }).click();
  expect(await win.evaluate("window.asked")).toBe(1);

  await win.locator("input[type=file]").setInputFiles([sunset]);
  const tile = card.getByRole("button", { name: "Sunset over the bay" });
  await expect(tile).toBeVisible();
  await expect(tile).toHaveAttribute("aria-current", "true");
  await expect(label(win)).toContainText("Sunset over the bay");
  await expect(card).toBeVisible();
  // Among the others it is a small picture, made once from the one that is kept.
  const own = (await readdir(join(user, "pictures")))[0]!.replace(/\.jpg$/, "");
  await expect.poll(() => longest(win, `${tileOf(own)} img`)).toBe(480);
  await win.waitForTimeout(500);
  await shot(win, "own");

  // Opened, it is whole and as large as it is kept. It is in use already; removed, it gives its place back to the
  // day's painting, and the others are shown again.
  await tile.click();
  await expect(card.getByRole("img", { name: "Sunset over the bay" })).toBeVisible();
  await expect.poll(() => longest(win, ".gallery-one img")).toBe(2560);
  await expect(card.getByRole("button", { name: "In use" })).toBeDisabled();
  await expect(card.getByRole("link")).toHaveCount(0);
  await win.waitForTimeout(500);
  await shot(win, "own-one");
  await card.getByRole("button", { name: "Remove" }).click();
  await expect(win.locator(tileOf(list[0]!.key))).toBeVisible();
  await expect(tile).toHaveCount(0);
  await expect(card.getByRole("region")).toHaveCount(0);
  await expect(label(win)).toContainText(list[0]!.title);
  expect(await readdir(trash)).toEqual([expect.stringContaining("Sunset over the bay.jpg")]);
  expect(await readdir(from)).toContain("Sunset over the bay.png");
});
