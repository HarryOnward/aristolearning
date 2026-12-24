import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { resolve } from "node:path";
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
    await win.getByRole("textbox", { name: "Document note" }).click();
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
  const type = () => leaf().getByRole("textbox").first().evaluate((el) => parseFloat((el.ownerDocument as unknown as { defaultView: { getComputedStyle(e: unknown): { fontSize: string } } }).defaultView.getComputedStyle(el).fontSize));
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-notebook-1293.png` });
  expect(await type()).toBeLessThanOrEqual(17);
  await resize(900);
  expect(await type()).toBe(16);
  await resize(1800);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-notebook-1800.png` });
  expect(await type()).toBeCloseTo(22.4, 1);
});
