import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { launch, tempDir } from "./helpers";

// Nothing the reader wrote, and no place they had got to, may be lost by what people do without thinking.

let app: ElectronApplication;
let win: Page;
let site: Server;

const SENTENCE = "The reader works through a long text, and the questions asked on the way are worth as much as the answers. ";
// Formulas as Wikipedia has them: the formula itself hidden, and a place for a script to draw it in.
const LONG = `<!doctype html><html lang="en"><head><title>On Length</title></head><body><article><h1>On Length</h1>
  <p>With 23 people there are <span class="mwe-math-mathml-a11y" style="display: none;"><math><mn>253</mn></math></span><mjx-container><mjx-lazy></mjx-lazy></mjx-container> pairs to consider.</p>
  ${Array.from({ length: 40 }, (_, i) => `<p>Paragraph number ${i + 1} begins.</p><p>${SENTENCE.repeat(5)}</p>`).join("")}</article></body></html>`;

test.beforeEach(async () => {
  site = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(LONG));
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PROVIDER: "fake" });
  win = await app.firstWindow();
  await size(1440, 900);
  await win.getByRole("button", { name: "Add link" }).click();
  await win.getByRole("textbox", { name: "Web address" }).fill(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`);
  await win.keyboard.press("Enter");
  await win.locator("button.doc").click();
  await expect(win.locator('[data-page="1"] .textLayer')).toContainText("On Length");
});
test.afterEach(async () => {
  await app.close();
  site.close();
});

const size = (width: number, height: number) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [width, height]);
const line = (text: string) => win.locator(".textLayer").getByText(text, { exact: true });
async function select(text: string) {
  const box = (await line(text).boundingBox())!;
  await win.mouse.move(box.x + 1, box.y + box.height / 2);
  await win.mouse.down();
  await win.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
  await win.mouse.up();
}
/** Turns the wheel, and waits until the pages have moved: Windows draws a window that is out of sight about once a second. */
async function wheel(by: number) {
  const top = () => win.locator(".pdf").evaluate((pane) => pane.scrollTop);
  const was = await top();
  await win.mouse.wheel(0, by);
  await expect.poll(top, { intervals: [30] }).not.toBe(was);
}
/** Scrolls on until the paragraph is in the upper part of the window; back again, where a slow computer set its page only after it had gone by. */
async function readTo(text: string) {
  await win.mouse.move(600, 500);
  await expect(async () => {
    const y = (await line(text).count()) ? (await line(text).boundingBox())?.y : undefined;
    if (y === undefined || y > 500) await wheel(800);
    else if (y < 60) await wheel(-200);
    expect(y).toBeGreaterThanOrEqual(60);
    expect(y).toBeLessThanOrEqual(500);
  }).toPass({ intervals: [60], timeout: 30_000 });
}

test("a formula that a page hides is in the text", async () => {
  await expect(win.locator('[data-page="1"] .textLayer')).toContainText(/there are\s*253\s*pairs/);
});

test("a note half written is kept by Escape; a highlight removed with its note can be put back", async () => {
  await select("Paragraph number 1 begins.");
  await win.getByRole("button", { name: "Note", exact: true }).click();
  const field = win.getByRole("textbox", { name: "Your note" });
  await expect(field).toBeFocused();
  await win.keyboard.type("my own words");
  await win.keyboard.press("Escape");
  await expect(win.getByRole("dialog", { name: "Highlight" })).toHaveCount(0);
  const mark = (await win.locator(".mark").boundingBox())!;
  await win.mouse.click(mark.x + 20, mark.y + mark.height / 2);
  await expect(field).toHaveValue("my own words");

  await win.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(win.locator(".mark")).toHaveCount(0);
  await win.getByRole("button", { name: "Undo" }).click();
  await expect(win.locator(".mark")).toHaveCount(1);
  await win.mouse.click(mark.x + 20, mark.y + mark.height / 2);
  await expect(field).toHaveValue("my own words");
});

test("a document opens where the reader left it", async () => {
  await readTo("Paragraph number 20 begins.");
  // The wheel has stopped.
  await win.waitForTimeout(400);
  const y = (await line("Paragraph number 20 begins.").boundingBox())!.y;
  await win.getByRole("button", { name: "Library" }).click();
  await win.locator("button.doc").click();
  await expect.poll(async () => Math.abs(((await line("Paragraph number 20 begins.").boundingBox())?.y ?? 9999) - y)).toBeLessThan(6);
});

test("an open answer stays beside its passage when the window is made narrow, and then wide", async () => {
  await readTo("Paragraph number 20 begins.");
  await win.waitForTimeout(400);
  await select("Paragraph number 20 begins.");
  await win.getByRole("button", { name: "Ask", exact: true }).click();
  await win.keyboard.type("Why?");
  await win.keyboard.press("Enter");
  await expect(win.locator("[data-open] .slip")).toContainText("Fake answer to: Why?");
  for (const [w, h] of [[900, 700], [1900, 1000], [900, 700], [1440, 900]] as const) {
    await size(w, h);
    await expect.poll(() => win.evaluate<number>("innerWidth")).toBe(w);
    const apart = async () => {
      const [slip, passage] = [await win.locator("li[data-open]").boundingBox(), await win.locator('.asked[data-open="true"]').first().boundingBox()];
      return slip && passage && passage.y > 0 && slip.y > 40 && slip.y < h - 100 ? Math.abs(slip.y - passage.y) : 9999;
    };
    await expect.poll(apart, { message: `${w} x ${h}` }).toBeLessThan(260);
  }
});

test("in a narrow window, an answer opened from the notebook is whole, clear of its passage", async () => {
  await size(900, 700);
  await readTo("Paragraph number 20 begins.");
  await win.waitForTimeout(400);
  // It is asked about high up, where its answer has room under it: asked lower down, the pages bring the passage to the top as the question is sent, and what follows here would be done while they move.
  const high = async () => (await line("Paragraph number 20 begins.").boundingBox())!.y;
  if (Math.abs((await high()) - 180) >= 1) await wheel((await high()) - 180);
  await expect.poll(async () => Math.round(await high())).toBe(180);
  await select("Paragraph number 20 begins.");
  await win.getByRole("button", { name: "Ask", exact: true }).click();
  await win.keyboard.type("Why?");
  await win.keyboard.press("Enter");
  await expect(win.locator("[data-open] .slip")).toContainText("Fake answer to: Why?");
  const passage = async () => (await win.locator('.asked[data-open="true"]').first().boundingBox())!;
  // Read on a little, so that the passage is in sight, low down: going to it then moves the pages.
  await win.mouse.move(300, 650);
  await wheel((await passage()).y - 420);
  await expect.poll(async () => Math.round((await passage()).y)).toBe(420);
  await win.getByRole("button", { name: /^Notebook/ }).click();
  await win.getByRole("region", { name: "Notebook" }).getByRole("button", { name: "1 Why?" }).click();
  await expect.poll(async () => (await passage()).y).toBeLessThan(400);
  // It is seen to move there.
  await expect(async () => {
    const slip = (await win.locator("li[data-open]").boundingBox())!;
    const at = await passage();
    expect(slip.y).toBeGreaterThan(52);
    expect(slip.y + slip.height).toBeLessThanOrEqual(700);
    expect(slip.y >= at.y + at.height || slip.y + slip.height <= at.y).toBe(true);
  }).toPass({ timeout: 3000 });
  // The wheel over what lies on the pages does not move the pages under it.
  const before = (await passage()).y;
  const slip = (await win.locator("li[data-open]").boundingBox())!;
  for (const y of [slip.y + 20, slip.y + slip.height / 2, slip.y + slip.height - 20]) {
    await win.mouse.move(slip.x + slip.width / 2, y);
    await win.mouse.wheel(0, 300);
    await win.waitForTimeout(150);
  }
  expect((await passage()).y).toBe(before);
});

test("a note half written when the app is closed is there when it is opened again", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  const env = { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") };
  let app = await launch(user, env);
  let win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Notebook" }).click();
  await win.getByRole("button", { name: "Add note" }).click();
  await win.getByRole("textbox", { name: "Your note" }).fill("A long thought, and then");
  await app.close();
  app = await launch(user, env);
  try {
    win = await app.firstWindow();
    await win.locator("button.doc").first().click();
    await win.getByRole("button", { name: "Notebook" }).click();
    await expect(win.locator(".leaf .words")).toHaveText("A long thought, and then");
  } finally {
    await app.close();
  }
});
