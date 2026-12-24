import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication;
let win: Page;
let library: string;

async function open(pdf: string): Promise<void> {
  library = await tempDir("reading-lib-");
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures", pdf), READING_APP_PROVIDER: "fake" });
  win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await expect(win.locator(".page").first()).toBeVisible();
}
test.afterEach(async () => {
  await app.close();
});

test("the pages are laid out once: they are not rebuilt, losing a selection, when the scrollbar arrives", async () => {
  await open("two-pages.pdf");
  await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").waitFor();
  // As text, run in the page: this file is compiled without the browser's types.
  const same = await win.evaluate<boolean>(`(async () => {
    const first = document.querySelector('[data-page="1"]');
    await new Promise((r) => setTimeout(r, 700));
    return document.querySelector('[data-page="1"]') === first;
  })()`);
  expect(same).toBe(true);
});

test("a selection finished outside the page is picked up, and removing it sticks", async () => {
  await open("two-pages.pdf");
  const line = win.locator('[data-page="1"] .textLayer').getByText("Alpha page one");
  await expect(line).toBeVisible();
  const from = (await line.boundingBox())!;
  const to = (await win.locator('[data-page="1"]').boundingBox())!;

  // Drag from the start of the line and let go in the margin beside the page.
  await win.mouse.move(from.x + 1, from.y + from.height / 2);
  await win.mouse.down();
  await win.mouse.move(to.x + to.width + 120, from.y + from.height / 2, { steps: 12 });
  await win.mouse.up();
  const bar = win.getByRole("toolbar", { name: "Selection" });
  await expect(bar).toBeVisible();
  // Going past the edge of the page must not pull in the rest of the document.
  expect(await win.evaluate<string>("getSelection().toString().trim()")).toBe("Alpha page one");

  // Letting go of it must not be undone by the click that did it, or by beginning a question.
  await win.mouse.click(to.x + to.width - 30, to.y + 30);
  await expect(bar).toHaveCount(0);
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByRole("textbox").click();
  await win.waitForTimeout(200);
  await expect(win.getByPlaceholder("Ask a question")).toBeVisible();
});

test("resizing the window keeps the reader's place", async () => {
  await open("two-pages.pdf");
  await expect(win.locator(".page")).toHaveCount(2);
  const pane = win.locator(".pdf");
  const widthBefore = (await win.locator(".page").first().boundingBox())!.width;
  await pane.evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1120, 860));
  await expect.poll(async () => (await win.locator(".page").first().boundingBox())?.width ?? widthBefore, { timeout: 5000 }).toBeLessThan(widthBefore - 50);
  await expect(win.locator(".page")).toHaveCount(2);
  // Read to the end before, and at the end still: as a share of the way down, for how far that is depends on the window.
  expect(await pane.evaluate((el) => el.scrollTop / (el.scrollHeight - el.clientHeight))).toBeGreaterThan(0.9);
});

test("an open question stays in sight, all of it, while the pages scroll, and goes back to where it stood", async () => {
  await open("two-pages.pdf");
  const pane = win.locator(".pdf");
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByPlaceholder("Ask a question").fill("What is on it?");
  await win.keyboard.press("Enter");
  const slip = win.locator("[data-flag][data-open]");
  await expect(slip.getByRole("textbox")).toBeVisible();
  await win.waitForTimeout(600);
  const whole = async () => {
    const [at, frame] = [(await slip.boundingBox())!, (await pane.boundingBox())!];
    return at.y >= frame.y && at.y + at.height <= frame.y + frame.height;
  };
  const stood = (await slip.boundingBox())!.y;
  await pane.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect.poll(whole).toBe(true);
  await pane.evaluate((el) => (el.scrollTop = 0));
  await expect.poll(whole).toBe(true);
  expect(Math.abs((await slip.boundingBox())!.y - stood)).toBeLessThan(2);
});

test("says which page is read, goes to another by its number, and offers the way back", async () => {
  await open("two-pages.pdf");
  const at = win.getByRole("button", { name: /^Page \d of 2/ });
  await expect(at).toHaveText("1 / 2");
  await at.click();
  await expect(win.getByRole("textbox", { name: "Go to page" })).toBeFocused();
  await win.keyboard.type("2");
  await win.keyboard.press("Enter");
  await expect(at).toHaveText("2 / 2");
  await win.getByRole("button", { name: "Back to page 1" }).click();
  await expect(at).toHaveText("1 / 2");
  await expect(win.getByRole("button", { name: "Back to page 1" })).toHaveCount(0);
});

test("the page is in the middle, moves over for what is opened beside it, and goes back", async () => {
  await open("two-pages.pdf");
  const page = async () => (await win.locator('[data-page="1"]').boundingBox())!;
  const pane = (await win.locator(".pdf").boundingBox())!;
  const middle = await page();
  // To within the scrollbar's room.
  expect(Math.abs(middle.x - pane.x - (pane.x + pane.width - middle.x - middle.width))).toBeLessThan(20);

  await win.getByRole("button", { name: "Ask a question" }).click();
  await expect.poll(async () => (await page()).x).toBeLessThan(middle.x - 60);
  await win.waitForTimeout(400);
  const draft = (await win.locator(".draft").boundingBox())!;
  expect(draft.x + draft.width).toBeLessThanOrEqual(pane.x + pane.width);
  expect((await page()).width).toBe(middle.width);

  await win.keyboard.press("Escape");
  await expect.poll(async () => (await page()).x).toBe(middle.x);
});

test("what is beside the page is given more room by dragging, the page growing smaller around the reader's place, and keeps it", async () => {
  await open("two-pages.pdf");
  await win.getByRole("button", { name: "Notebook" }).click();
  await win.waitForTimeout(400);
  const page = async () => (await win.locator('[data-page="1"]').boundingBox())!;
  const leaf = async () => (await win.locator(".leaf").boundingBox())!;
  const [before, sheet] = [await page(), await leaf()];
  await win.locator(".pdf").evaluate((el) => (el.scrollTop = 120));
  const top = (await page()).y;

  const line = (await win.getByRole("separator").boundingBox())!;
  // Clear of the flags, which are glued over the page's edge.
  expect(line.x + line.width).toBeLessThanOrEqual(before.x + before.width - 8);
  const at = { x: line.x + line.width / 2, y: line.y + line.height / 2 };
  await win.mouse.move(at.x, at.y);
  await win.mouse.down();
  await win.mouse.move(at.x - 120, at.y, { steps: 10 });
  // At once, and not only once the mouse is let go.
  const after = await page();
  expect(Math.round((await leaf()).width - sheet.width)).toBe(120);
  expect(after.width).toBeLessThan(before.width);
  expect(after.width / after.height).toBeCloseTo(before.width / before.height, 2);
  // The line at the top of the pane is the one that was there.
  const pane = (await win.locator(".pdf").boundingBox())!;
  expect((pane.y - after.y) / after.height).toBeCloseTo((pane.y - top) / before.height, 2);
  await win.mouse.up();
  expect(await win.evaluate<string>("getSelection().toString()")).toBe("");

  // Drawn anew for its new size, and its text lies over it still.
  const ratio = () => win.locator('[data-page="1"] canvas').evaluate((c) => (c as unknown as { width: number }).width / c.getBoundingClientRect().width);
  await expect.poll(ratio).toBeCloseTo(await win.evaluate<number>("Math.min(devicePixelRatio, 2)"), 1);
  await expect(win.locator('[data-page="1"] canvas')).toHaveCount(1);

  // Closed again, the page is as large as it was.
  await win.keyboard.press("Escape");
  await expect.poll(async () => Math.round((await page()).width)).toBe(Math.round(before.width));

  // The next document opened finds it so.
  await win.getByRole("button", { name: "Library" }).click();
  await win.locator("button.doc").first().click();
  await expect(win.locator(".page").first()).toBeVisible();
  await win.getByRole("button", { name: "Notebook" }).click();
  expect(Math.round((await leaf()).width - sheet.width)).toBe(120);
  await win.getByRole("separator").dblclick();
  await expect.poll(async () => Math.round((await leaf()).width)).toBe(Math.round(sheet.width));
});

test("a PDF with no text says so, and a question can still be asked", async () => {
  await open("no-text.pdf");
  await expect(win.getByText("This PDF has no selectable text. You can still ask questions about it.")).toBeVisible();
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByRole("textbox").fill("What is on this page?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.getByText("Fake answer to: What is on this page?")).toBeVisible();
  // The answer's text shows before its end is saved; Send returns only once the record has the finished turn.
  await expect(win.getByRole("button", { name: "Send" })).toBeVisible();
  const [folder] = await readdir(library);
  const record = JSON.parse(await readFile(join(library, folder!, "record.json"), "utf8"));
  expect(record).toMatchObject({ hasText: false, questions: [{ n: 1, anchor: null, turns: [{ status: "done" }] }] });
});

test("the pages answer to the keyboard as soon as they are there", async () => {
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click();
    await expect(win.getByRole("region", { name: "Pages" })).toBeFocused();
    await win.keyboard.press("End");
    await expect.poll(() => win.evaluate("document.querySelector('.pdf').scrollTop")).toBeGreaterThan(100);
  } finally {
    await app.close();
  }
});

test("what a mark in an answer led to is no longer marked once something is selected", async () => {
  await open("two-pages.pdf");
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByPlaceholder("Ask a question").fill('It says "Beta page two" [p. 2].');
  await win.keyboard.press("Enter");
  await win.locator("[data-flag][data-open] .thread").getByRole("button", { name: "Go to page 2" }).click();
  const led = win.locator('.page .asked[data-question="-1"]');
  await expect(led.first()).toBeVisible();
  await win.locator('[data-page="2"] .textLayer span', { hasText: "Beta" }).first().dblclick();
  await expect(win.getByRole("button", { name: "Highlight", exact: true })).toBeVisible();
  await expect(led).toHaveCount(0);
});
