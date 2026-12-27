import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, tempDir } from "./helpers";

test("the whole app is made larger, from the library too, and is so when it is opened again", async () => {
  const [library, user] = [await tempDir("reading-lib-"), await tempDir("reading-user-")];
  let app = await launch(user, { READING_APP_LIBRARY: library });
  let win = await app.firstWindow();
  const add = () => win.getByRole("button", { name: "Add file" });
  await expect(add()).toBeVisible();
  const inside = () => win.evaluate<number>("innerWidth");
  const usual = await inside();
  await win.keyboard.press("ControlOrMeta+=");
  await expect.poll(inside).toBe(Math.round(usual / 1.15));
  await app.close();

  app = await launch(user, { READING_APP_LIBRARY: library });
  win = await app.firstWindow();
  await expect(add()).toBeVisible();
  await expect.poll(inside).toBe(Math.round(usual / 1.15));
  await win.keyboard.press("ControlOrMeta+0");
  await expect.poll(inside).toBe(usual);
  await app.close();
});

test("the text of a page the app has set is made smaller, and what is marked on it stays with its words", async () => {
  const [library, from] = [await tempDir("reading-lib-"), await tempDir("reading-src-")];
  const file = join(from, "essay.md");
  await writeFile(file, `# On reading\n\n${Array.from({ length: 60 }, (_, n) => `Paragraph ${n + 1} says that a reader who asks better questions remembers more of what was read, and for longer.`).join("\n\n")}\n`);
  const user = await tempDir("reading-user-");
  let app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PICK: file });
  let win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  const words = win.locator(".textLayer span", { hasText: "Paragraph 3 says" }).first();
  await expect(words).toBeVisible({ timeout: 20_000 });

  await words.click({ clickCount: 3 });
  // The key acts on the bar, which is there a few milliseconds after the button is let go: sooner than a hand, later than a test.
  await expect(win.getByRole("button", { name: "Highlight", exact: true })).toBeVisible();
  await win.keyboard.press("h");
  const mark = win.locator(".marks .mark").first();
  await expect(mark).toBeVisible();
  const width = async () => (await win.locator('[data-page="1"]').boundingBox())!.width;
  /** How far the mark is from the words it was made on, as a share of the page. */
  const apart = async () => {
    const [m, w] = [(await mark.boundingBox())!, (await words.boundingBox())!];
    return Math.max(Math.abs(m.x - w.x), Math.abs(m.y - w.y)) / (await width());
  };
  const [usual, before] = [await width(), await apart()];
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-size-usual.png` });

  await win.getByRole("button", { name: "Text size" }).click();
  for (let n = 0; n < 3; n++) await win.getByRole("button", { name: "Smaller" }).click();
  await expect.poll(async () => Math.abs((await width()) / usual - 0.7) < 0.01).toBe(true);
  await win.waitForTimeout(600); // The pages are drawn anew once their width has settled.
  expect(Math.abs((await apart()) - before)).toBeLessThan(0.004);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-size-small.png` });

  for (let n = 0; n < 12 && (await win.getByRole("button", { name: "Larger" }).isEnabled()); n++) await win.getByRole("button", { name: "Larger" }).click();
  const room = await win.evaluate<number>("document.querySelector('.pdf').clientWidth");
  expect(await width()).toBeLessThan(room);
  await expect(win.locator(".text-size .now")).toHaveText("150%");
  expect(Math.abs((await width()) / usual - 1.5)).toBeLessThan(0.01);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-size-large.png` });
  await win.getByRole("button", { name: /back to 100%/ }).click();
  await expect.poll(width).toBeCloseTo(usual, 0);
  await win.getByRole("button", { name: "Smaller" }).click();
  await app.close();

  app = await launch(user, { READING_APP_LIBRARY: library });
  win = await app.firstWindow();
  await win.locator("button.doc").first().click();
  await expect.poll(async () => Math.abs((await width()) / usual - 0.9) < 0.01).toBe(true);
  await app.close();
});

test("the print of a page the app has set is of the size an article is read in, however wide the window is", async () => {
  const [library, from] = [await tempDir("reading-lib-"), await tempDir("reading-src-")];
  const file = join(from, "essay.md");
  await writeFile(file, `# On reading\n\n${Array.from({ length: 12 }, (_, n) => `Paragraph ${n + 1} says that a reader who asks better questions remembers more of what was read, and for longer.`).join("\n\n")}\n`);
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_PICK: file });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  const words = win.locator(".textLayer span", { hasText: "Paragraph 3 says" }).first();
  await expect(words).toBeVisible({ timeout: 20_000 });
  /** The size the words are laid over the page in, which is the size they are drawn in. (As text, run in the page: this file is compiled without the browser's types.) */
  const print = () => win.evaluate(`parseFloat(getComputedStyle([...document.querySelectorAll(".textLayer span")].find((span) => span.textContent.includes("Paragraph 3 says"))).fontSize)`) as Promise<number>;
  const wide = () => win.evaluate<number>("innerWidth");
  const resize = (width: number) => app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]!.setContentSize(to, 860), width);

  // As the window opens, and with room to spare: as wide as the screen the test runs on lets it be.
  expect(await wide()).toBeGreaterThanOrEqual(1200);
  expect(Math.abs((await print()) - 18)).toBeLessThan(0.5);
  await resize(1700);
  await win.waitForTimeout(600); // The pages are drawn anew once their width has settled.
  expect(await wide()).toBeGreaterThanOrEqual(1200);
  expect(Math.abs((await print()) - 18)).toBeLessThan(0.5);
  // In the narrowest window there is, the page has less than that, and its print is smaller with it, as on any page.
  await resize(720);
  await expect.poll(wide).toBe(720);
  await win.waitForTimeout(600);
  const less = await print();
  expect(less).toBeLessThan(17.6);
  expect(less).toBeGreaterThan(16.5);
  await app.close();
});
