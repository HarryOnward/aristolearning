import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

test.describe.configure({ mode: "parallel" });

let app: ElectronApplication;
let win: Page;

/** A document whose pages the reader has made larger, in a window of this width. */
async function open(width: number, size = 1): Promise<void> {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  win = await app.firstWindow();
  await resize(width);
  await win.getByRole("button", { name: "Add file" }).click();
  await win.evaluate(`localStorage.setItem("reading-app.text-size.pdf", "${size}")`);
  await win.locator("button.doc").first().click();
  await expect(line()).toBeVisible();
}
test.afterEach(async () => {
  await app.close();
});

const resize = async (width: number) => {
  await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 860), width);
  await expect.poll(() => win.evaluate<number>("innerWidth")).toBe(width);
};
const line = () => win.locator('[data-page="1"] .textLayer').getByText("Alpha page one");
const button = () => win.getByRole("button", { name: /^Notebook/ });
const leaf = () => win.locator(".leaf");
const openNotebook = async () => {
  await button().click();
  await expect(leaf()).toBeVisible();
  await win.waitForTimeout(400); // It and the page have come to rest.
};
/** An empty place on the page, clear of the notebook. */
const elsewhere = async () => {
  const page = (await win.locator('[data-page="1"]').boundingBox())!;
  return { x: Math.max(page.x, 0) + 24, y: 500 };
};

for (const [where, width, size] of [["over", 1293, 1.4], ["beside", 1440, 1]] as const) {
  test(`the notebook ${where} the page is put away by a click elsewhere, and not by one in it or by selecting`, async () => {
    await open(width, size);
    await expect(win.locator(".pdf[data-narrow]")).toHaveCount(where === "over" ? 1 : 0);
    await openNotebook();

    // In it: a field to write in, and nothing at all.
    await win.getByRole("button", { name: "Add note" }).click();
    await expect(win.getByRole("textbox", { name: "Your note" })).toBeFocused();
    await win.keyboard.type("Kept.");
    const its = (await leaf().boundingBox())!;
    await win.mouse.click(its.x + 12, its.y + its.height - 24);
    await win.waitForTimeout(400);
    await expect(leaf()).toBeVisible();

    // Words that are selected may be on their way into it.
    const words = (await line().boundingBox())!;
    await win.mouse.move(words.x + 1, words.y + words.height / 2);
    await win.mouse.down();
    await win.mouse.move(words.x + words.width * 0.6, words.y + words.height / 2, { steps: 8 });
    await win.mouse.up();
    await expect(win.getByRole("toolbar", { name: "Selection" })).toBeVisible();
    // A word taken by two presses is one too.
    await win.mouse.dblclick(words.x + 10, words.y + words.height / 2);
    await win.waitForTimeout(400);
    expect(await win.evaluate<string>("getSelection().toString().trim()")).toBe("Alpha");
    if (where === "beside") await expect(leaf()).toBeVisible();
    else if ((await leaf().count()) === 0) await openNotebook();

    const at = await elsewhere();
    await win.mouse.click(at.x, at.y);
    await expect(leaf()).toHaveCount(0);
    await expect(button()).toHaveAttribute("aria-expanded", "false");

    await openNotebook();
    await expect(leaf()).toContainText("Kept.");
  });
}

test("opened from the map, and put away by a click on the page, it leaves the reader on the page", async () => {
  await open(1293);
  await win.getByRole("button", { name: "Question map" }).click();
  await openNotebook();
  const at = await elsewhere();
  await win.mouse.click(at.x, at.y);
  await expect(leaf()).toHaveCount(0);
  await expect(win.getByRole("button", { name: "Read", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("what is beside enlarged pages is enlarged with them only as far as the window carries it", async () => {
  await open(1293, 1.4);
  await openNotebook();
  await win.getByRole("button", { name: "Add note" }).click();
  const type = () => leaf().getByRole("textbox").first().evaluate((el) => parseFloat((el.ownerDocument as unknown as { defaultView: { getComputedStyle(e: unknown): { fontSize: string } } }).defaultView.getComputedStyle(el).fontSize));
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-notebook-1293.png` });
  expect(await type()).toBeLessThanOrEqual(17);
  await resize(900);
  expect(await type()).toBe(16);
  await resize(1800);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-notebook-1800.png` });
  expect(await type()).toBeCloseTo(22.4, 1);
});

test("the reader stays at their line when they begin to edit, are done, and make the notebook large or small", async () => {
  const from = await tempDir("reading-from-");
  const parts = Array.from({ length: 30 }, (_, i) => `## Part ${i + 1}\n\nWhat part ${i + 1} says.\n`);
  await writeFile(join(from, "parts.md"), `# Parts\n\n${parts.join("\n")}`);
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: join(from, "parts.md") });
  win = await app.firstWindow();
  await resize(1440);
  await win.getByRole("button", { name: "Add file" }).click();
  await expect(win.locator("button.doc")).toHaveCount(1);
  // Notes written all down the document, each long enough to be fewer lines in a wider sheet.
  await win.evaluate(async () => {
    const app = (globalThis as unknown as { app: { library: { list(): Promise<{ id: string }[]> }; doc: { addNote(id: string, note: object): Promise<unknown> } } }).app;
    const [doc] = await app.library.list();
    for (let page = 1; page <= 3; page++) for (let i = 0; i < 12; i++) await app.doc.addNote(doc!.id, { anchor: null, boxes: [], at: { page, y: (i + 0.5) / 12 }, text: `What I make of this, ${page}.${i}. `.repeat(12) });
  });
  await win.locator("button.doc").first().click();
  await expect(win.locator('[data-page="1"] .textLayer')).toContainText("What part 1 says.");
  const by = (name: string) => win.getByRole("button", { name, exact: true });
  await openNotebook();
  const held = win.locator(".leaf .part");
  await expect.poll(() => held.count()).toBeGreaterThan(8);
  const middle = (await held.nth(Math.floor((await held.count()) / 2)).getAttribute("aria-label"))!;
  const eighth = win.locator(".leaf").getByRole("button", { name: middle, exact: true });
  await win.locator(".leaves").evaluate((el, name) => {
    const its = el as unknown as { scrollTop: number; getBoundingClientRect(): { top: number }; querySelector(q: string): { getBoundingClientRect(): { top: number } } };
    its.scrollTop += its.querySelector(`[aria-label="${name}"] h3`).getBoundingClientRect().top - its.getBoundingClientRect().top - 20;
  }, middle);
  const top = async () => (await eighth.boundingBox())!.y - (await win.locator(".leaves").boundingBox())!.y;
  const was = await top();
  const shot = async (name: string) => void (process.env["SHOT"] && (await win.waitForTimeout(300), await win.screenshot({ path: `${process.env["SHOT"]}-${name}.png` })));
  await shot("still-read");
  for (const name of ["Edit", "Enlarge the notebook", "Done", "Back beside the page"]) {
    await by(name).click();
    expect(Math.abs((await top()) - was), name).toBeLessThanOrEqual(1);
    await shot(`still-${name.split(" ")[0]!.toLowerCase()}`);
  }
  // Large, it lies over all of the pages; Escape has it beside them again, and once more puts it away.
  await by("Enlarge the notebook").click();
  expect((await leaf().boundingBox())!.width).toBe(1440 - 32);
  await expect(line().or(win.locator('[data-page="1"]')).first()).toBeHidden();
  await win.keyboard.press("Escape");
  await expect(win.locator('[data-page="1"]')).toBeVisible();
  expect(Math.abs((await top()) - was)).toBeLessThanOrEqual(1);
  await win.keyboard.press("Escape");
  await expect(leaf()).toHaveCount(0);
});
