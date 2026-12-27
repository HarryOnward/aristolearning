import { expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

/** An essay of several pages, each paragraph with a number of its own to be found by. */
const essay = (title: string) => `# ${title}\n\n${Array.from({ length: 90 }, (_, n) => `Paragraph ${n + 1} says that a reader who asks better questions remembers more of what was read, and for longer.`).join("\n\n")}\n`;

interface Opened {
  app: ElectronApplication;
  win: Page;
  user: string;
  library: string;
  /** Sets the window's size, as a reader who drags its corner. */
  size(width: number, height?: number): Promise<void>;
}

/**
 * An essay, open in the app, with what the reader chose before in `settings`: into which language translations are
 * made, if any. Given the folders of an earlier start, it is the same reader opening the app again: the essay they
 * have, or with `another` one they add now.
 */
async function open({ settings = { translateTo: "zh" }, again, another, env = {} }: { settings?: Record<string, unknown>; again?: Pick<Opened, "user" | "library">; another?: string; env?: Record<string, string> } = {}): Promise<Opened> {
  const [library, user] = [again?.library ?? (await tempDir("reading-lib-")), again?.user ?? (await tempDir("reading-user-"))];
  const title = another ?? "On reading";
  const file = join(await tempDir("reading-src-"), "essay.md");
  await writeFile(file, essay(title));
  await writeFile(join(user, "settings.json"), JSON.stringify({ language: "en", ...settings }), { flag: "wx" }).catch(() => {});
  const app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PICK: file, ...env });
  const win = await app.firstWindow();
  if (!again || another) await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc", { hasText: title }).first().click();
  await expect(win.locator(".textLayer span", { hasText: "Paragraph 3 says" }).first()).toBeVisible({ timeout: 20_000 });
  const size = (width: number, height = 860) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), [width, height]);
  return { app, win, user, library, size };
}

const shot = async (win: Page, name: string) => {
  if (!process.env["SHOT"]) return;
  // What is still arriving has arrived.
  await win.waitForTimeout(500);
  await win.screenshot({ path: `${process.env["SHOT"]}-${name}.png` });
};
/** How wide the column is in a window that wide, as the design has it: 29% of it, from 440 to 600, the pages keeping 660. */
const column = (window: number) => Math.max(340, Math.min(Math.round(Math.min(600, Math.max(440, window * 0.29))), window - 660));
const pane = (win: Page) => win.evaluate<number>("document.querySelector('.pdf').clientWidth");
/**
 * The reader makes the pages larger. A page the app has set is, at its usual size, hardly taller than the window opens:
 * made larger, the last passage of the essay's first page is further down than the window shows.
 */
const enlarge = async (win: Page) => {
  const was = await pageWidth(win);
  await win.getByRole("button", { name: "Text size" }).click();
  for (let n = 0; n < 2; n++) await win.getByRole("button", { name: "Larger" }).click();
  await expect(win.locator(".text-size .now")).toHaveText("120%");
  await win.keyboard.press("Escape");
  await expect.poll(async () => (await pageWidth(win)) > was).toBe(true);
  await win.waitForTimeout(600); // The pages are drawn anew once their width has settled.
};
const pageWidth = async (win: Page) => (await win.locator('[data-page="1"]').boundingBox())!.width;
/** The pages kept of the library's documents in a language, each file as it is written. */
const keptIn = async (library: string, language: string): Promise<string[]> => {
  const files = (await readdir(library, { recursive: true })).filter((f) => f.endsWith(`translation.${language}.json`));
  return Promise.all(files.map((f) => readFile(join(library, f), "utf8")));
};
const pagesOf = (file: string | undefined): Record<string, { blocks: { text: string }[] }> => (file ? (JSON.parse(file) as { pages: Record<string, { blocks: { text: string }[] }> }).pages : {});
/** The essay's pages, by their numbers as a file of kept pages names them. */
const ALL = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
/** The pages are brought to the top of one, as by a reader who scrolls there. */
const scrollTo = (win: Page, page: number) => win.locator(`[data-page="${page}"]`).evaluate((el) => el.scrollIntoView({ block: "start" }));
/** The size of its print, and how far apart its lines are. */
const print = (of: Locator) =>
  of.evaluate((el) => {
    const { fontSize, lineHeight } = (el.ownerDocument as unknown as { defaultView: { getComputedStyle(e: unknown): { fontSize: string; lineHeight: string } } }).defaultView.getComputedStyle(el);
    return [parseFloat(fontSize), parseFloat(lineHeight)];
  });

test("Translate opens a column beside the pages, which keep their place, and closes it again", async () => {
  const { app, win, size } = await open();
  const translate = win.getByRole("button", { name: "Translate", exact: true });
  const sheet = win.locator("aside.translation");
  const [whole, usual] = [await pane(win), await pageWidth(win)];
  const inside = await win.evaluate<number>("innerWidth");
  // Some way into the document, so that there is a place to keep.
  const words = win.locator(".textLayer span", { hasText: "Paragraph 9 says" }).first();
  await words.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await win.waitForTimeout(100);
  const top = async () => (await words.boundingBox())!.y;
  const before = await top();
  await expect(translate).toHaveAttribute("aria-pressed", "false");

  await translate.click();
  await expect(translate).toHaveAttribute("aria-pressed", "true");
  await expect(sheet).toBeVisible();
  await expect.poll(() => pane(win)).toBe(whole - column(inside));
  // The sheet stands in its column: 16 pixels from the window's edge, and 8 from the pages' pane.
  // (Once it has arrived: it comes the last 12 pixels from the right.)
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.x + (await sheet.boundingBox())!.width)).toBe(inside - 16);
  const box = (await sheet.boundingBox())!;
  expect(Math.round(box.width)).toBe(column(inside) - 24);
  expect(Math.round(box.y)).toBe(60);
  // The pages are those of a window that much narrower, and the line the reader was at is where it was.
  await expect.poll(async () => (await pageWidth(win)) <= usual).toBe(true);
  await win.waitForTimeout(700);
  expect(Math.abs((await top()) - before)).toBeLessThan(4);
  await shot(win, "column-1280");

  for (const width of [1728, 1920, 900]) {
    await size(width);
    await expect.poll(async () => Math.round((await sheet.boundingBox())!.width)).toBe(column(width) - 24);
    await win.waitForTimeout(700);
    await shot(win, `column-${width}`);
  }
  await size(1280);

  await translate.click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => pane(win)).toBe(whole);
  await expect.poll(async () => Math.round(await pageWidth(win))).toBe(Math.round(usual));
  await win.waitForTimeout(700);
  expect(Math.abs((await top()) - before)).toBeLessThan(4);
  await app.close();
});

test("the page being read arrives in the reader's language, and is there at once when the app is opened again", async () => {
  const first = await open();
  await first.win.getByRole("button", { name: "Translate", exact: true }).click();
  let sheet = first.win.locator("aside.translation");
  await expect(sheet.locator("header .page")).toHaveText("Page 1");
  await expect(sheet.getByRole("button", { name: "Translate into 中文, change" })).toHaveText("中文");
  const blocks = sheet.locator(".blocks > *");
  await expect(blocks.first()).toHaveText(/^\[Simplified Chinese\] /, { timeout: 15_000 });
  // Whole: nothing more is to come, and what a whole page ends with is there.
  await expect(sheet.getByRole("button", { name: "Next page" })).toBeVisible();
  await expect(sheet.locator(".arriving")).toHaveCount(0);
  await expect(sheet.getByRole("status")).toHaveText("");
  await expect(sheet.locator(".blocks")).toHaveAttribute("lang", "zh-Hans");
  const count = await blocks.count();
  expect(count).toBeGreaterThan(3);
  await shot(first.win, "page-1");

  // Its words are those of what is beside the page, a size larger once the sheet is 500 wide, in lines as far apart as Chinese wants them.
  expect(await print(blocks.first())).toEqual([16, 28]);
  await first.size(1920);
  await expect.poll(() => print(blocks.first())).toEqual([17, 29.75]);
  await shot(first.win, "page-1-1920");
  await first.size(1280);

  // Kept beside the document, and with it the pages after, which were translated before the reader came to them: all nine, the last being within ten of the first.
  await expect.poll(async () => Object.keys(pagesOf((await keptIn(first.library, "zh"))[0]))).toEqual(ALL);
  // Once none is being translated any more the column no longer says how far it is.
  await expect(sheet.locator("header .far")).toHaveText("");
  const kept = (await keptIn(first.library, "zh"))[0]!;
  expect(pagesOf(kept)["1"]!.blocks).toHaveLength(count);
  await first.app.close();

  const again = await open({ again: first });
  sheet = again.win.locator("aside.translation");
  await expect(again.win.getByRole("button", { name: "Translate", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.locator(".blocks > *")).toHaveCount(count);
  await expect(sheet.locator(".blocks > *").first()).toHaveText(/^\[Simplified Chinese\] /);
  await expect(sheet.locator(".arriving")).toHaveCount(0);
  // Nothing was asked for anew: what is kept is what was kept.
  await again.win.waitForTimeout(600);
  expect((await keptIn(again.library, "zh"))[0]).toBe(kept);
  await again.app.close();
});

test("the column follows the page being read, and reads on with Next page", async () => {
  const { app, win } = await open();
  await win.getByRole("button", { name: "Translate", exact: true }).click();
  const sheet = win.locator("aside.translation");
  const label = sheet.locator("header .page");
  const words = sheet.locator(".words");
  await expect(sheet.locator(".blocks > *", { hasText: "Paragraph 1 says" })).toBeVisible({ timeout: 15_000 });

  await scrollTo(win, 2);
  await expect(label).toHaveText("Page 2");
  // What is on the second page, and nothing of the first.
  const second = (await win.locator('[data-page="2"] .textLayer span', { hasText: /Paragraph \d+ says/ }).first().textContent())!.match(/Paragraph \d+ says/)![0];
  await expect(sheet.locator(".blocks > *", { hasText: second }).first()).toBeVisible({ timeout: 15_000 });
  await expect(sheet.locator(".blocks > *", { hasText: "Paragraph 1 says" })).toHaveCount(0);

  const next = sheet.getByRole("button", { name: "Next page" });
  await next.scrollIntoViewIfNeeded();
  const was = await words.evaluate((el) => el.scrollTop);
  expect(was).toBeGreaterThan(0);
  await next.click();
  // At once, and at its top; the pages are brought to the top of that page.
  await expect(label).toHaveText("Page 3", { timeout: 300 });
  expect(await words.evaluate((el) => el.scrollTop)).toBe(0);
  await expect(win.getByRole("button", { name: "Page 3 of 9: contents" })).toBeVisible();
  const pane = (await win.locator(".pdf").boundingBox())!;
  await expect.poll(async () => Math.abs((await win.locator('[data-page="3"]').boundingBox())!.y - pane.y)).toBeLessThan(2);
  const third = (await win.locator('[data-page="3"] .textLayer span', { hasText: /Paragraph \d+ says/ }).first().textContent())!.match(/Paragraph \d+ says/)![0];
  await expect(sheet.locator(".blocks > *", { hasText: third }).first()).toBeVisible({ timeout: 15_000 });
  await shot(win, "page-3");

  // Back at the page before, the reader is where they left it.
  await scrollTo(win, 2);
  await expect(label).toHaveText("Page 2");
  await expect.poll(() => words.evaluate((el) => el.scrollTop)).toBe(was);

  // The last page has none after it.
  await scrollTo(win, 9);
  await expect(label).toHaveText("Page 9");
  await expect(sheet.getByRole("button", { name: "Translate this page again" })).toBeVisible({ timeout: 15_000 });
  await expect(sheet.getByRole("button", { name: "Next page" })).toHaveCount(0);
  await app.close();
});

test("a block and the passage it translates show each other, and bring each other before the reader", async () => {
  const { app, win } = await open();
  await enlarge(win);
  await win.getByRole("button", { name: "Translate", exact: true }).click();
  const sheet = win.locator("aside.translation");
  const words = sheet.locator(".words");
  await expect(sheet.getByRole("button", { name: "Next page" })).toBeVisible({ timeout: 15_000 });
  const block = (n: number) => sheet.locator(".blocks > *", { hasText: `Paragraph ${n} says` });
  const passage = (n: number) => win.locator('[data-page="1"] .textLayer span', { hasText: `Paragraph ${n} says` }).first();
  const twins = win.locator(".pdf .page .twin");
  const tinted = sheet.locator(".blocks > [data-twin]");
  /** Somewhere that is neither a block nor a page. */
  const away = () => sheet.locator("header .page").hover();
  const colour = (of: Locator) => of.evaluate((el) => (el.ownerDocument as unknown as { defaultView: { getComputedStyle(e: unknown, part?: string): { backgroundColor: string } } }).defaultView.getComputedStyle(el, el.classList.contains("twin") ? undefined : "::before").backgroundColor);

  // The pointer resting on a block: the block is tinted, and on the page the line it is of.
  await block(2).hover();
  await expect(twins).toHaveCount(1);
  await expect(tinted).toHaveText(/Paragraph 2 says/);
  const [line, tint] = [(await passage(2).boundingBox())!, (await twins.boundingBox())!];
  expect(Math.abs(tint.y - line.y)).toBeLessThan(line.height);
  expect(Math.abs(tint.x - line.x)).toBeLessThan(8);
  expect(tint.width).toBeGreaterThan(200);
  // The same grey on both, and nothing yellow.
  expect(await colour(twins)).toBe("rgba(27, 28, 32, 0.08)");
  expect(await colour(tinted)).toBe("rgba(27, 28, 32, 0.08)");
  await shot(win, "twin");
  await away();
  await expect(twins).toHaveCount(0, { timeout: 300 });
  await expect(tinted).toHaveCount(0);

  // The other way round: resting on a passage of the page.
  await passage(3).hover();
  await expect(tinted).toHaveText(/Paragraph 3 says/);
  await expect(twins).toHaveCount(1);
  await away();
  await expect(tinted).toHaveCount(0, { timeout: 300 });
  await expect(twins).toHaveCount(0);

  // While words are being selected on the page nothing is tinted.
  const from = (await passage(4).boundingBox())!;
  await win.mouse.move(from.x + 4, from.y + from.height / 2);
  await win.mouse.down();
  await win.mouse.move(from.x + 180, from.y + from.height / 2, { steps: 6 });
  await win.waitForTimeout(300);
  await expect(twins).toHaveCount(0);
  await expect(tinted).toHaveCount(0);
  await win.mouse.up();
  await win.keyboard.press("Escape");
  await away();

  // A click on a block whose passage is before the reader moves nothing, wherever in the window the passage is.
  const pane = win.locator(".pdf");
  const top = () => pane.evaluate((el) => el.scrollTop);
  await pane.evaluate((el) => (el.scrollTop = 150));
  await expect(passage(5)).toBeInViewport();
  await block(5).click();
  await win.waitForTimeout(200);
  expect(await top()).toBe(150);
  await pane.evaluate((el) => (el.scrollTop = 0));
  // One whose passage is further down the page than the window shows brings it there, and the page stays the one being read.
  const last = (await win.locator('[data-page="1"] .textLayer span', { hasText: /Paragraph \d+ says/ }).last().textContent())!.match(/Paragraph (\d+) says/)![1]!;
  const far = Number(last);
  const frame = (await pane.boundingBox())!;
  expect((await passage(far).boundingBox())!.y).toBeGreaterThan(frame.y + frame.height);
  await block(far).click();
  await expect.poll(async () => (await passage(far).boundingBox())!.y).toBeLessThan(frame.y + frame.height / 2);
  expect((await passage(far).boundingBox())!.y).toBeGreaterThan(frame.y);
  await win.waitForTimeout(600);
  await expect(sheet.locator("header .page")).toHaveText("Page 1");
  await expect(win.getByRole("button", { name: "Page 1 of 9: contents" })).toBeVisible();

  // A click on a passage, selecting nothing, brings its block into the sheet's view.
  await words.evaluate((el) => (el.scrollTop = 0));
  await expect(block(far)).not.toBeInViewport();
  const at = (await passage(far).boundingBox())!;
  await win.mouse.click(at.x + 30, at.y + at.height / 2);
  await expect(block(far)).toBeInViewport();
  expect(await words.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);

  // With the keys: the blocks are one stop, and the arrows go through them.
  await words.evaluate((el) => (el.scrollTop = 0));
  await sheet.locator(".blocks").focus();
  await win.keyboard.press("ArrowDown");
  await win.keyboard.press("ArrowDown");
  await expect(tinted).toHaveText(/Paragraph 1 says/);
  await expect(twins).toHaveCount(1);
  await win.keyboard.press("Enter");
  await expect.poll(top).toBe(0);
  await expect.poll(async () => (await passage(1).boundingBox())!.y).toBeGreaterThan(frame.y);
  await app.close();
});

test("words selected in the translation are asked about as the passage they translate, which is brought before the reader", async () => {
  const { app, win, size } = await open();
  await enlarge(win);
  const problems: string[] = [];
  win.on("pageerror", (e) => problems.push(e.message));
  await win.getByRole("button", { name: "Translate", exact: true }).click();
  const sheet = win.locator("aside.translation");
  const words = sheet.locator(".words");
  await expect(sheet.getByRole("button", { name: "Next page" })).toBeVisible({ timeout: 15_000 });
  const block = (n: number) => sheet.locator(".blocks > *", { hasText: `Paragraph ${n} says` });
  const passage = (n: number) => win.locator('[data-page="1"] .textLayer span', { hasText: `Paragraph ${n} says` }).first();
  const bar = sheet.getByRole("toolbar", { name: "Selection" });
  const selected = () => win.evaluate<string>("window.getSelection().toString()");
  /** Whether what is selected lies in the translation's blocks, all of it. */
  const within = () => win.evaluate<boolean>("(() => { const s = window.getSelection(); return s.rangeCount > 0 && document.querySelector('.translation .blocks').contains(s.getRangeAt(0).commonAncestorContainer); })()");
  const selectable = (of: Locator) => of.evaluate((el) => (el.ownerDocument as unknown as { defaultView: { getComputedStyle(e: unknown): { userSelect: string } } }).defaultView.getComputedStyle(el).userSelect);
  const pane = win.locator(".pdf");
  const top = () => pane.evaluate((el) => el.scrollTop);
  const field = win.getByPlaceholder("Ask about the selection");

  // A selection dragged out of a block stays in the translation, wherever the pointer goes: here over the pages, where it is let go.
  const third = (await block(3).boundingBox())!;
  const line = third.y + 14;
  await win.mouse.move(third.x + 120, line);
  await win.mouse.down();
  expect(await selectable(passage(3))).toBe("none");
  expect(await selectable(sheet.locator("header .page"))).toBe("none");
  expect(await selectable(block(3))).not.toBe("none");
  await win.mouse.move(third.x + 60, line, { steps: 4 });
  const over = (await passage(3).boundingBox())!;
  await win.mouse.move(over.x + 80, over.y + over.height / 2, { steps: 6 });
  await win.waitForTimeout(200);
  // Nothing is offered for it while it is being dragged out.
  await expect(bar).toHaveCount(0);
  await win.mouse.up();
  expect(await selectable(passage(3))).toBe("text");
  expect(await selected()).not.toBe("");
  expect(await within()).toBe(true);
  await expect(bar).toBeVisible();
  // And the other way: while one is dragged out of the pages, the translation cannot be selected.
  const from = (await passage(4).boundingBox())!;
  await win.mouse.move(from.x + 4, from.y + from.height / 2);
  await win.mouse.down();
  await expect(bar).toHaveCount(0);
  expect(await selectable(block(3))).toBe("none");
  await win.mouse.move(from.x + 90, from.y + from.height / 2, { steps: 4 });
  await win.mouse.up();
  await win.keyboard.press("Escape");

  // Some words of one line of a block.
  await win.mouse.move(third.x + 60, line);
  await win.mouse.down();
  await win.mouse.move(third.x + 300, line, { steps: 8 });
  await win.mouse.up();
  const chosen = (await selected()).trim();
  expect(chosen.length).toBeGreaterThan(8);
  expect(await block(3).textContent()).toContain(chosen);
  await expect(bar).toBeVisible();
  // The bar of the pages, with what can be done with a translation: asking. It hangs from the words, inside the sheet.
  await expect(bar.getByRole("button")).toHaveText(["Ask"]);
  // What is selected shows in ink: nothing in the translation is yellow.
  expect(await block(3).evaluate((el) => (el.ownerDocument as unknown as { defaultView: { getComputedStyle(e: unknown, pseudo: string): { backgroundColor: string } } }).defaultView.getComputedStyle(el, "::selection").backgroundColor)).toBe("rgba(27, 28, 32, 0.18)");
  const [hung, frame] = [(await bar.boundingBox())!, (await sheet.boundingBox())!];
  expect(hung.y).toBeGreaterThan(line);
  expect(hung.y).toBeLessThan(line + 40);
  expect(hung.x).toBeGreaterThan(frame.x);
  expect(hung.x + hung.width).toBeLessThan(frame.x + frame.width);
  await shot(win, "ask-bar");

  // Asked about: a question beside the passage on the page, which is marked, begun with the words in quotation marks.
  expect(await top()).toBe(0);
  await bar.getByRole("button", { name: "Ask" }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(`“${chosen}” `);
  await expect(bar).toHaveCount(0);
  expect(await selected()).toBe("");
  const marked = win.locator('.pdf [data-page="1"] .asked[data-question="0"]');
  await expect(marked).toHaveCount(1);
  const [mark, its] = [(await marked.boundingBox())!, (await passage(3).boundingBox())!];
  expect(Math.abs(mark.y - its.y)).toBeLessThan(its.height);
  // Nothing is marked on the translation.
  await expect(sheet.locator(".asked, mark")).toHaveCount(0);
  await shot(win, "ask-draft");
  await win.keyboard.type("what is meant?");
  await win.keyboard.press("Enter");
  await expect(win.getByText(`Fake answer to: “${chosen}” what is meant?`)).toBeVisible();
  await expect(win.locator("[data-flag][data-open]")).toBeVisible();
  await expect(win.locator('.pdf [data-page="1"] .asked[data-question="1"]')).toHaveCount(1);
  // The passage was before the reader: the pages have not moved.
  expect(await top()).toBe(0);
  await expect(win.getByRole("button", { name: "Send" })).toBeVisible();
  await win.keyboard.press("Escape");

  // A word, taken with two presses: its meaning can be asked for, and is with M, at once.
  const fifth = (await block(5).boundingBox())!;
  await win.mouse.dblclick(fifth.x + 215, fifth.y + 14);
  const word = (await selected()).trim();
  expect(word).toMatch(/^\w+$/);
  await expect(bar.getByRole("button")).toHaveText(["Ask", "Meaning"]);
  await win.keyboard.press("m");
  await expect(win.getByText(`Fake answer to: What does “${word}” mean here?`)).toBeVisible();
  await expect(win.locator('.pdf [data-page="1"] .asked[data-question="2"]')).toHaveCount(1);
  await expect(win.getByRole("button", { name: "Send" })).toBeVisible();
  await win.keyboard.press("Escape");

  // All of a block, taken with three presses, is the passage and no more: the question begins with nothing written.
  const second = (await block(2).boundingBox())!;
  await win.mouse.click(second.x + 4, second.y + 14, { clickCount: 3 });
  await expect(bar).toBeVisible();
  await win.keyboard.press("a");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await win.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  expect(await top()).toBe(0);

  /** Words of one line of a block, taken by dragging over them: no click on the block comes of that. */
  const dragOver = async (of: Locator, from = 60, to = 300) => {
    const at = (await of.boundingBox())!;
    await win.mouse.move(at.x + from, at.y + 14);
    await win.mouse.down();
    await win.mouse.move(at.x + to, at.y + 14, { steps: 8 });
    await win.mouse.up();
    await expect(bar).toBeVisible();
    return (await selected()).trim();
  };
  // A block whose passage is further down the page than the window shows. Selecting in it moves nothing; asked about, the passage is brought before the reader, and the question stands by it.
  const last = (await win.locator('[data-page="1"] .textLayer span', { hasText: /Paragraph \d+ says/ }).last().textContent())!.match(/Paragraph (\d+) says/)![1]!;
  const far = Number(last);
  const view = (await pane.boundingBox())!;
  expect((await passage(far).boundingBox())!.y).toBeGreaterThan(view.y + view.height);
  await block(far).evaluate((el) => el.scrollIntoView({ block: "center" }));
  // What a few letters there mean is asked at once, and the passage is brought with that too.
  const term = await dragOver(block(far), 60, 130);
  await expect(bar.getByRole("button")).toHaveText(["Ask", "Meaning"]);
  expect(await top()).toBe(0);
  await bar.getByRole("button", { name: "Meaning" }).click();
  await expect(win.getByText(`Fake answer to: What does “${term}” mean here?`)).toBeVisible();
  await expect(win.getByRole("button", { name: "Send" })).toBeVisible();
  const meant = (await passage(far).boundingBox())!;
  expect(meant.y).toBeGreaterThan(view.y);
  expect(meant.y + meant.height).toBeLessThan(view.y + view.height);
  const answered = (await win.locator("[data-flag][data-open]").boundingBox())!;
  expect(answered.y).toBeGreaterThan(view.y - 1);
  expect(answered.y + answered.height).toBeLessThan(view.y + view.height + 1);
  await shot(win, "meaning-far");
  await win.keyboard.press("Escape");
  await pane.evaluate((el) => (el.scrollTop = 0));
  const some = await dragOver(block(far));
  expect(await top()).toBe(0);
  await bar.getByRole("button", { name: "Ask" }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(`“${some}” `);
  const there = (await passage(far).boundingBox())!;
  expect(there.y).toBeGreaterThan(view.y);
  expect(there.y + there.height).toBeLessThan(view.y + view.height);
  const draft = (await win.locator(".draft").boundingBox())!;
  expect(draft.y).toBeGreaterThan(view.y - 1);
  expect(draft.y + draft.height).toBeLessThan(view.y + view.height + 1);
  await expect(win.locator('.pdf .asked[data-question="0"]').first()).toBeInViewport();
  // The sheet stays at the page it is on, and where the reader was in it.
  await expect(sheet.locator("header .page")).toHaveText("Page 1");
  expect(await words.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await shot(win, "ask-far");

  // In a window with room for all three, the question stands beside the page: there too the passage is brought before the reader first, and the question is level with it.
  await field.fill("");
  await win.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await size(1800);
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.width)).toBe(column(1800) - 24);
  await win.waitForTimeout(700);
  await pane.evaluate((el) => (el.scrollTop = 0));
  const roomy = (await pane.boundingBox())!;
  expect((await passage(far).boundingBox())!.y).toBeGreaterThan(roomy.y + roomy.height);
  await block(far).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await dragOver(block(far));
  expect(await top()).toBe(0);
  await bar.getByRole("button", { name: "Ask" }).click();
  await expect(field).toBeFocused();
  const asked = win.locator('.pdf .asked[data-question="0"]').first();
  await expect(asked).toBeInViewport();
  // Once the page has moved over for it.
  await win.waitForTimeout(700);
  const [lies, flag, sheetAt, pageAt] = [(await asked.boundingBox())!, (await win.locator(".draft").boundingBox())!, (await sheet.boundingBox())!, (await win.locator('[data-page="1"]').boundingBox())!];
  expect(lies.y).toBeGreaterThan(roomy.y);
  expect(lies.y + lies.height).toBeLessThan(roomy.y + roomy.height);
  expect(Math.abs(flag.y - lies.y)).toBeLessThan(12);
  // Beside the page and clear of the translation.
  expect(flag.x).toBeGreaterThan(pageAt.x + pageAt.width - 12);
  expect(flag.x + flag.width).toBeLessThan(sheetAt.x);
  await shot(win, "ask-far-wide");

  // And what a few letters mean, asked from there: the answer stands beside the page with its passage in sight.
  await win.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await pane.evaluate((el) => (el.scrollTop = 0));
  await block(far).evaluate((el) => el.scrollIntoView({ block: "center" }));
  const few = await dragOver(block(far), 140, 210);
  expect(await top()).toBe(0);
  await bar.getByRole("button", { name: "Meaning" }).click();
  await expect(win.getByText(`Fake answer to: What does “${few}” mean here?`)).toBeVisible();
  await win.waitForTimeout(700);
  const [meantWide, slipWide] = [(await passage(far).boundingBox())!, (await win.locator("[data-flag][data-open]").boundingBox())!];
  expect(meantWide.y).toBeGreaterThan(roomy.y);
  expect(meantWide.y + meantWide.height).toBeLessThan(roomy.y + roomy.height);
  expect(slipWide.y).toBeGreaterThan(roomy.y - 1);
  expect(slipWide.y + slipWide.height).toBeLessThan(roomy.y + roomy.height + 1);
  expect(slipWide.x).toBeGreaterThan(pageAt.x + pageAt.width - 12);
  expect(slipWide.x + slipWide.width).toBeLessThan(sheetAt.x);
  await shot(win, "meaning-far-wide");
  expect(problems).toEqual([]);
  await app.close();
});

/** An AI that is slow: a program in place of `claude` that gives three blocks of a page and waits to be told to go on. */
async function slow() {
  const notes = await tempDir("reading-stand-in-");
  const opened = await open({ env: { READING_APP_CLAUDE: resolve("tests/e2e/stand-in-translator.mjs"), STAND_IN_DIR: notes } });
  const problems: string[] = [];
  opened.win.on("pageerror", (e) => problems.push(e.message));
  /** What the program was asked for and how each asking ended: in order, or with a word only the lines that begin with it, sorted (pages asked for together begin in any order). */
  const said = async (only?: "began" | "stopped" | "done") => {
    const lines = (await readFile(join(notes, "notes"), "utf8").catch(() => "")).split("\n").filter(Boolean).map((l) => Object.entries(JSON.parse(l) as Record<string, string | number>).flat().join(" "));
    return only ? lines.filter((l) => l.startsWith(only)).sort() : lines;
  };
  const sheet = opened.win.locator("aside.translation");
  const blocks = sheet.locator(".blocks > *");
  /** The three blocks that came before the program waited are of that page in that language, and no line of the form shows, though every marker came cut in two. */
  const three = async (of: string) => {
    await expect(blocks).toHaveCount(3, { timeout: 20_000 });
    for (const text of await blocks.allInnerTexts()) expect(text).toMatch(new RegExp(`^\\[${of}\\] `));
    expect(await sheet.locator(".words").innerText()).not.toContain("@@");
  };
  return { ...opened, problems, said, sheet, blocks, three, translate: opened.win.getByRole("button", { name: "Translate", exact: true }), go: () => writeFile(join(notes, "go"), "") };
}
const ZH = "language Simplified Chinese";

test("pages that are arriving go on when the reader reads on, closes the column or looks at another view: none is stopped, each is asked for once, and all are kept", async () => {
  const { app, win, library, problems, said, sheet, blocks, three, translate, go } = await slow();
  await translate.click();
  await three("Simplified Chinese, page 1");
  // With the first words of the page being read, the three pages after it are begun: four at once.
  await expect.poll(() => said("began")).toEqual([1, 2, 3, 4].map((n) => `began ${n} ${ZH}`));

  // The reader reads on to the second page: what there is of it is before them, with none of the first page's blocks.
  await scrollTo(win, 2);
  await expect(sheet.locator("header .page")).toHaveText("Page 2");
  await three("Simplified Chinese, page 2");
  // Back at the first, that one is as they left it.
  await scrollTo(win, 1);
  await expect(sheet.locator("header .page")).toHaveText("Page 1");
  await three("Simplified Chinese, page 1");

  // The column is closed, and the reader looks at the map of their questions.
  await translate.click();
  await expect(sheet).toHaveCount(0);
  await win.getByRole("button", { name: "Question map" }).click();
  await win.waitForTimeout(700);
  expect(await said()).toHaveLength(4);

  // Let go on while they are there, the pages come whole and are kept, and so do the ones after them.
  await go();
  await expect.poll(async () => Object.keys(pagesOf((await keptIn(library, "zh"))[0])), { timeout: 20_000 }).toEqual(ALL);
  expect(await said("stopped")).toEqual([]);
  expect(await said("began")).toEqual(ALL.map((n) => `began ${n} ${ZH}`));

  // Back at the pages, the column has the page whole at once.
  await win.getByRole("button", { name: "Read", exact: true }).click();
  await translate.click();
  await expect(sheet.getByRole("button", { name: "Next page" })).toBeVisible();
  expect(await blocks.count()).toBeGreaterThan(3);
  for (const text of await blocks.allInnerTexts()) expect(text).toMatch(/^\[Simplified Chinese, page 1\] /);
  await expect(sheet.locator(".arriving")).toHaveCount(0);
  await win.waitForTimeout(400);
  expect(await said("began")).toHaveLength(9);
  expect(problems).toEqual([]);
  await app.close();
});

test("another language chosen while pages arrive stops them: they are asked for in that language, and kept under neither name until they are whole in it", async () => {
  const { app, library, problems, said, sheet, blocks, three, translate, go } = await slow();
  await translate.click();
  await three("Simplified Chinese, page 1");
  await expect.poll(() => said("began")).toHaveLength(4);

  await sheet.getByRole("button", { name: "Translate into 中文, change" }).click();
  await sheet.getByRole("menu").getByRole("menuitemradio", { name: "Español" }).click();
  await expect.poll(() => said("stopped")).toEqual([1, 2, 3, 4].map((n) => `stopped ${n} ${ZH}`));
  await three("Spanish, page 1");
  await expect.poll(async () => (await said("began")).filter((l) => l.endsWith("Spanish"))).toEqual([1, 2, 3, 4].map((n) => `began ${n} language Spanish`));
  expect((await keptIn(library, "zh")).flatMap((f) => Object.keys(pagesOf(f)))).toEqual([]);
  expect((await keptIn(library, "es")).flatMap((f) => Object.keys(pagesOf(f)))).toEqual([]);

  await go();
  await expect(sheet.getByRole("button", { name: "Next page" })).toBeVisible({ timeout: 20_000 });
  expect(await blocks.count()).toBeGreaterThan(3);
  for (const text of await blocks.allInnerTexts()) expect(text).toMatch(/^\[Spanish, page 1\] /);
  await expect.poll(async () => Object.keys(pagesOf((await keptIn(library, "es"))[0])), { timeout: 20_000 }).toEqual(ALL);
  expect((await keptIn(library, "zh")).flatMap((f) => Object.keys(pagesOf(f)))).toEqual([]);
  expect(problems).toEqual([]);
  await app.close();
});

test("while pages are being translated the column says in its head how many are ready, and nothing in it moves when that comes and goes", async () => {
  const { app, win, problems, sheet, three, translate, go } = await slow();
  await translate.click();
  const far = sheet.locator("header .far");
  /** Where the head's other things and the words are, from the sheet's own corner: the sheet itself comes its last pixels from the right. */
  const places = () =>
    win.evaluate<number[]>(
      "(() => { const o = document.querySelector('aside.translation').getBoundingClientRect(); return ['.translation > header .page', '.translation > header .into', '.translation > header .close', '.translation .words'].flatMap((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.height].map((n) => Math.round(n * 100) / 100); }); })()",
    );
  await three("Simplified Chinese, page 1");
  await expect(far).toHaveText("0 of 9 translated");
  const while_ = await places();
  await shot(win, "far");

  await go();
  // It counts up as the pages come whole, and is gone when none is being translated any more.
  await expect(far).toHaveText(/^[1-8] of 9 translated$/, { timeout: 20_000 });
  await expect(far).toHaveText("", { timeout: 20_000 });
  await expect(sheet.getByRole("button", { name: "Next page" })).toBeVisible();
  expect(await places()).toEqual(while_);
  // It is not read out with every page: what a reader who cannot see the column hears is that the page is being translated, and then the page.
  await expect(far).not.toHaveAttribute("role", /.*/);
  expect(problems).toEqual([]);
  await app.close();
});

test("the language is the interface's until another is chosen in the column, and that one is kept for every document", async () => {
  const first = await open({ settings: {} });
  await first.win.getByRole("button", { name: "Translate", exact: true }).click();
  let sheet = first.win.locator("aside.translation");
  const into = (name: string) => sheet.getByRole("button", { name: `Translate into ${name}, change` });
  await expect(sheet.getByText("This page is already in English.")).toBeVisible({ timeout: 15_000 });
  await expect(sheet.locator(".blocks > *")).toHaveCount(0);
  await shot(first.win, "same");

  await into("English").click();
  const menu = sheet.getByRole("menu");
  await expect(menu.getByRole("menuitemradio")).toHaveText(["English", "中文", "Español", "Français", "Deutsch", "Português", "日本語", "한국어"]);
  await expect(menu.getByRole("menuitemradio", { name: "English" })).toHaveAttribute("aria-checked", "true");
  await shot(first.win, "menu");
  // A press elsewhere, Escape and a second press each close it.
  await first.win.locator(".bar").click({ position: { x: 300, y: 10 } });
  await expect(menu).toHaveCount(0);
  await into("English").click();
  await first.win.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await into("English").click();
  await into("English").click();
  await expect(menu).toHaveCount(0);

  await into("English").click();
  await menu.getByRole("menuitemradio", { name: "中文" }).click();
  await expect(menu).toHaveCount(0);
  await expect(into("中文")).toHaveText("中文");
  await expect(sheet.locator(".blocks > *").first()).toHaveText(/^\[Simplified Chinese\] /, { timeout: 15_000 });

  // Another language while the page after this one is still being made: nothing of the one before is kept under its name.
  await into("中文").click();
  await menu.getByRole("menuitemradio", { name: "Español" }).click();
  await expect(sheet.locator(".blocks > *").first()).toHaveText(/^\[Spanish\] /, { timeout: 15_000 });
  await expect(sheet.locator(".blocks")).toHaveAttribute("lang", "es");
  expect(await print(sheet.locator(".blocks > *").first())).toEqual([16, 25.6]);
  await expect.poll(async () => Object.keys(pagesOf((await keptIn(first.library, "es"))[0]))).toEqual(ALL);
  for (const page of Object.values(pagesOf((await keptIn(first.library, "es"))[0]))) for (const block of page.blocks) expect(block.text).toMatch(/^\[Spanish\] /);
  for (const page of Object.values(pagesOf((await keptIn(first.library, "zh"))[0]))) for (const block of page.blocks) expect(block.text).toMatch(/^\[Simplified Chinese\] /);

  // Back in the one before, its page is there as it was kept.
  await into("Español").click();
  await menu.getByRole("menuitemradio", { name: "中文" }).click();
  await expect(sheet.locator(".blocks > *").first()).toHaveText(/^\[Simplified Chinese\] /);
  expect(JSON.parse(await readFile(join(first.user, "settings.json"), "utf8"))).toMatchObject({ language: "en", translateTo: "zh" });
  await first.app.close();

  // Another document, another day: the same language, without being asked.
  const again = await open({ settings: {}, again: first, another: "On asking" });
  await again.win.getByRole("button", { name: "Translate", exact: true }).click();
  sheet = again.win.locator("aside.translation");
  await expect(into("中文")).toHaveText("中文");
  await expect(sheet.locator(".blocks > *").first()).toHaveText(/^\[Simplified Chinese\] /, { timeout: 15_000 });
  await again.app.close();
});

test("in the smallest window nothing in the bar is covered, and a question is opened and folded over the page as before", async () => {
  const { app, win, size } = await open();
  const problems: string[] = [];
  win.on("pageerror", (e) => problems.push(e.message));
  await size(900, 600);
  const sheet = win.locator("aside.translation");
  await win.getByRole("button", { name: "Translate", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Next page" })).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.width)).toBe(column(900) - 24);
  await win.waitForTimeout(700);

  // What the bar holds stands side by side, all of it in the window, and the sheet begins under the bar.
  const held = await win.evaluate<{ name: string; left: number; right: number; bottom: number }[]>(`[...document.querySelector("header.bar").children]
    .map((el) => ({ el, box: el.getBoundingClientRect() }))
    .filter(({ el, box }) => box.width > 0 && getComputedStyle(el).visibility !== "hidden")
    .map(({ el, box }) => ({ name: el.getAttribute("aria-label") || el.textContent.trim().slice(0, 24) || el.className, left: box.left, right: box.right, bottom: box.bottom }))
    .sort((a, b) => a.left - b.left)`);
  expect(held.map((h) => h.name)).toEqual(expect.arrayContaining(["Translate", "Ask a question"]));
  held.slice(1).forEach((next, i) => expect(`${held[i]!.name} ends at ${Math.round(held[i]!.right)}, ${next.name} begins at ${Math.round(next.left)}: ${held[i]!.right <= next.left + 0.5}`).toMatch(/true$/));
  expect(held.at(-1)!.right).toBeLessThanOrEqual(900);
  // The document's title is not what gives way to the new button: the bar's own words are said shorter first, and it
  // keeps room enough to tell which document this is.
  expect(Math.round((await win.locator("header.bar h1").boundingBox())!.width)).toBeGreaterThanOrEqual(56);
  await expect(win.locator("header.bar .primary .in-short")).toBeVisible();
  const [at, pane] = [(await sheet.boundingBox())!, (await win.locator(".pdf").boundingBox())!];
  expect(at.y).toBeGreaterThanOrEqual(Math.max(...held.map((h) => h.bottom)));
  expect(Math.round(at.x + at.width)).toBe(900 - 16);
  expect(Math.round(pane.width)).toBe(900 - column(900));
  await shot(win, "small-window");

  // A question is asked, lies over the page and not over the translation, is folded and opened again.
  await win.getByRole("button", { name: "Ask a question" }).click();
  const field = win.getByRole("textbox");
  await expect(field).toBeFocused();
  await field.fill("What is this about?");
  await win.keyboard.press("Enter");
  await expect(win.getByText("Fake answer to: What is this about?")).toBeVisible();
  await expect(win.getByRole("button", { name: "Send" })).toBeVisible();
  const open1 = win.locator("[data-flag][data-open]");
  await win.waitForTimeout(500);
  const slip = (await open1.boundingBox())!;
  expect(slip.x + slip.width).toBeLessThanOrEqual(at.x);
  expect(slip.x).toBeGreaterThanOrEqual(pane.x);
  await shot(win, "small-window-question");
  await open1.getByRole("button", { name: "Fold" }).click();
  await expect(open1).toHaveCount(0);
  const flag = win.locator('[data-flag="1"] > button.flag');
  await expect(flag).toHaveAttribute("aria-expanded", "false");
  await flag.click();
  await expect(open1).toHaveCount(1);
  await expect(win.getByText("Fake answer to: What is this about?")).toBeVisible();
  await win.keyboard.press("Escape");
  await expect(open1).toHaveCount(0);
  // The translation is as it was through all that.
  await expect(sheet.locator("header .page")).toHaveText("Page 1");
  expect(await sheet.locator(".blocks > *").count()).toBeGreaterThan(3);
  expect(problems).toEqual([]);
  await app.close();
});

test("a PDF that has no text has no Translate button", async () => {
  const [library, user] = [await tempDir("reading-lib-"), await tempDir("reading-user-")];
  await writeFile(join(user, "settings.json"), JSON.stringify({ language: "en", translateTo: "zh" }));
  const app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures", "no-text.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await expect(win.getByText("This PDF has no selectable text. You can still ask questions about it.")).toBeVisible();
  // The rest of the bar is there, and the pages have the whole window.
  await expect(win.getByRole("button", { name: "Notebook" })).toBeVisible();
  await expect(win.getByRole("button", { name: "Ask a question" })).toBeVisible();
  await expect(win.getByRole("button", { name: "Translate", exact: true })).toHaveCount(0);
  await expect(win.locator("aside.translation")).toHaveCount(0);
  expect(await win.evaluate<number>("document.querySelector('.pdf').offsetWidth")).toBe(await win.evaluate<number>("document.querySelector('.reader').clientWidth"));
  await app.close();
});

test("the sheet comes its last 12 pixels from the right, and is simply there for a reader who wants less motion", async () => {
  const { app, win } = await open();
  const translate = win.getByRole("button", { name: "Translate", exact: true });
  const sheet = win.locator("aside.translation");
  /** How the sheet is drawn the first time it is: watched for from before Translate is pressed. */
  const first = async () => {
    await win.evaluate(`(() => {
      window.firstDrawn = new Promise((done) => {
        const seen = new MutationObserver(() => {
          const sheet = document.querySelector("aside.translation");
          if (!sheet) return;
          seen.disconnect();
          const { translate, opacity, transitionDuration } = getComputedStyle(sheet);
          done({ translate, opacity: Number(opacity), transitionDuration, right: Math.round(sheet.getBoundingClientRect().right), inside: innerWidth });
        });
        seen.observe(document.querySelector(".reader"), { childList: true });
      });
    })()`);
    await translate.click();
    return win.evaluate<{ translate: string; opacity: number; transitionDuration: string; right: number; inside: number }>("window.firstDrawn");
  };

  // As it is for most readers: it begins 12 pixels to the right of its place, and clear.
  const moving = await first();
  expect(parseFloat(moving.translate)).toBe(12);
  expect(moving.opacity).toBe(0);
  expect(moving.right).toBe(moving.inside - 16 + 12);
  await expect.poll(async () => Math.round((await sheet.boundingBox())!.x + (await sheet.boundingBox())!.width)).toBe(moving.inside - 16);
  await translate.click();
  await expect(sheet).toHaveCount(0);

  // For one who has asked their computer for less motion it is in its place at once.
  await win.emulateMedia({ reducedMotion: "reduce" });
  const still = await first();
  expect(still.transitionDuration).toBe("0s");
  expect(still.translate).toBe("none");
  expect(still.opacity).toBe(1);
  expect(still.right).toBe(still.inside - 16);
  await app.close();
});

test("the sheet has a Close button in its corner, where the notebook has its own, and is put away by it as by Translate", async () => {
  const { app, win } = await open();
  const translate = win.getByRole("button", { name: "Translate", exact: true });
  const sheet = win.locator("aside.translation");
  const whole = await pane(win);
  /** How far a sheet's Close button is from the sheet's top and right edges, and how large it is, once the sheet has arrived. */
  const corner = async (of: Locator) => {
    const close = of.getByRole("button", { name: "Close", exact: true });
    await expect(close).toBeVisible();
    await win.waitForTimeout(400);
    const [around, its] = [(await of.boundingBox())!, (await close.boundingBox())!];
    return { top: Math.round(its.y - around.y), right: Math.round(around.x + around.width - (its.x + its.width)), width: Math.round(its.width), height: Math.round(its.height) };
  };

  // The notebook's, to go by.
  const notebook = win.getByRole("button", { name: "Notebook", exact: true });
  await notebook.click();
  const leaf = win.locator("aside.leaf");
  const theirs = await corner(leaf);
  await leaf.getByRole("button", { name: "Close", exact: true }).click();
  await expect(leaf).toHaveCount(0);

  await translate.click();
  expect(await corner(sheet)).toEqual(theirs);
  // The language is chosen to its left, and the page's number is at the other end.
  const close = sheet.getByRole("button", { name: "Close", exact: true });
  const [into, its] = [(await sheet.getByRole("button", { name: /^Translate into/ }).boundingBox())!, (await close.boundingBox())!];
  expect(into.x + into.width).toBeLessThanOrEqual(its.x);
  await shot(win, "close");

  await close.click();
  await expect(sheet).toHaveCount(0);
  await expect(translate).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => pane(win)).toBe(whole);
  // The keyboard is where the column is turned on again, and puts it away as the pointer does.
  await expect(translate).toBeFocused();
  await win.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  await close.focus();
  await win.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(translate).toHaveAttribute("aria-pressed", "false");
  await app.close();
});

/** What a frame shows of the pages: whether the sheet is there, where the pane they scroll in ends, where the first page and the line at the top of the pane are drawn. */
interface Frame {
  sheet: boolean;
  pane: number;
  left: number;
  right: number;
  width: number;
  line: number;
}
/** Looks at every frame from now on, and gives them all when asked to stop: begun before something is pressed. */
const watch = async (win: Page): Promise<() => Promise<Frame[]>> => {
  await win.evaluate(`(() => {
    const seen = [];
    let on = true;
    const line = [...document.querySelectorAll(".textLayer span")].find((s) => s.textContent.includes("Paragraph 9 says"));
    const look = () => {
      const [pane, page] = [document.querySelector(".pdf").getBoundingClientRect(), document.querySelector('[data-page="1"]').getBoundingClientRect()];
      seen.push({ sheet: document.querySelector("aside.translation") !== null, pane: pane.right, left: page.left, right: page.right, width: page.width, line: line.getBoundingClientRect().top });
      if (on) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    window.stopWatching = () => {
      on = false;
      return seen;
    };
  })()`);
  return () => win.evaluate<Frame[]>("window.stopWatching()");
};
/** How the pages are going from one place to another just now: for how long, and how they slow. */
const going = (win: Page) =>
  win.evaluate<{ duration: number; easing: string }[]>(`document.querySelector(".pdf .pages").getAnimations().map((a) => {
    const timing = a.effect.getTiming();
    return { duration: timing.duration, easing: timing.easing !== "linear" ? timing.easing : a.effect.getKeyframes()[0].easing };
  })`);

/** A window in which the column leaves the essay's pages less than their own width. */
const NARROWER = 1100;

test("the pages go over to their new place when the column comes and goes, as they do for the notebook, and are simply there for a reader who wants less motion", async () => {
  const { app, win, size } = await open();
  // Wide enough for the notebook to move the pages over.
  await size(1512, 945);
  await expect.poll(() => win.evaluate<number>("innerWidth")).toBe(1512);
  const translate = win.getByRole("button", { name: "Translate", exact: true });
  const sheet = win.locator("aside.translation");
  const notebook = win.getByRole("button", { name: "Notebook", exact: true });
  // Some way into the document, so that there is a place to keep.
  await win.locator(".textLayer span", { hasText: "Paragraph 9 says" }).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
  await win.waitForTimeout(600);

  // How they go when the notebook is opened over their margin: what the column is to be like.
  await notebook.click();
  const forNotebook = await going(win);
  expect(forNotebook).toHaveLength(1);
  await notebook.click();
  await expect(win.locator("aside.leaf")).toHaveCount(0);
  // And narrow enough for the pages to be both moved and made narrower by the column: a page the app has set keeps its width wherever there is room for it.
  await size(NARROWER, 945);
  await expect.poll(() => win.evaluate<number>("innerWidth")).toBe(NARROWER);
  await win.waitForTimeout(600);

  /** The frames from the one in which the sheet came or went: the one before it, that one, the last, and those in which the page is on its way. */
  const told = (frames: Frame[], there: boolean) => {
    const from = frames.findIndex((f) => f.sheet === there);
    expect(from).toBeGreaterThan(0);
    const [before, first, last, rest] = [frames[from - 1]!, frames[from]!, frames.at(-1)!, frames.slice(from)];
    return { before, first, last, rest, onTheWay: rest.filter((f) => Math.abs(f.left - before.left) > 1 && Math.abs(f.left - last.left) > 1) };
  };
  const press = async (button: Locator, wait = 800) => {
    const stop = await watch(win);
    await win.waitForTimeout(80);
    await button.click();
    const how = await going(win);
    await win.waitForTimeout(wait);
    return { frames: await stop(), how };
  };

  // The column comes.
  const coming = await press(translate);
  const came = told(coming.frames, true);
  expect(came.before.left - came.last.left).toBeGreaterThan(100);
  expect(came.before.width - came.last.width).toBeGreaterThan(50);
  // In the frame the sheet is first in, the page is still where it was, all of it.
  expect(Math.abs(came.first.left - came.before.left)).toBeLessThan(2);
  expect(Math.abs(came.first.width - came.before.width)).toBeLessThan(2);
  // It is never cut off by the pane it scrolls in, and goes one way only, through the places between.
  for (const f of came.rest) expect(f.right).toBeLessThanOrEqual(f.pane + 0.5);
  expect(came.onTheWay.length).toBeGreaterThanOrEqual(4);
  came.rest.reduce((was, f) => (expect(f.left).toBeLessThanOrEqual(was.left + 0.5), f));
  // The line the reader was at stays at its height all the while.
  for (const f of came.rest) expect(Math.abs(f.line - came.before.line)).toBeLessThan(4);
  // For as long as for the notebook, and slowing as there.
  expect(coming.how).toEqual(forNotebook);
  await expect.poll(() => pane(win)).toBe(await win.evaluate<number>("document.querySelector('.reader').clientWidth - 10") - column(NARROWER));

  // And goes, by the button in its corner.
  const leaving = await press(sheet.getByRole("button", { name: "Close", exact: true }));
  const left = told(leaving.frames, false);
  expect(left.last.left - left.before.left).toBeGreaterThan(100);
  expect(Math.abs(left.first.left - left.before.left)).toBeLessThan(2);
  expect(Math.abs(left.first.width - left.before.width)).toBeLessThan(2);
  for (const f of left.rest) expect(f.right).toBeLessThanOrEqual(f.pane + 0.5);
  expect(left.onTheWay.length).toBeGreaterThanOrEqual(4);
  left.rest.reduce((was, f) => (expect(f.left).toBeGreaterThanOrEqual(was.left - 0.5), f));
  for (const f of left.rest) expect(Math.abs(f.line - left.before.line)).toBeLessThan(4);
  expect(leaving.how).toEqual(forNotebook);
  // The pages are as they were before the column came.
  expect(Math.abs(left.last.left - came.before.left)).toBeLessThan(1);
  expect(Math.abs(left.last.width - came.before.width)).toBeLessThan(1);

  // Pressed again while they are still on their way, they turn round from where they are. Seen with the going made
  // slow, which also shows whose it is: as long as the one for the notebook is made, so long is this one.
  await win.evaluate(`document.head.insertAdjacentHTML("beforeend", "<style id='slow'>.pdf :is(.pages, .margin) { transition-duration: 3s !important; }</style>")`);
  const stop = await watch(win);
  await win.waitForTimeout(80);
  await translate.click();
  expect((await going(win)).map((g) => g.duration)).toEqual([3000]);
  await win.waitForTimeout(500);
  await translate.click();
  await win.waitForTimeout(3400);
  const turned = await stop();
  const back = turned.findIndex((f, n) => n > 0 && !f.sheet && turned[n - 1]!.sheet);
  expect(back).toBeGreaterThan(0);
  // On its way, sent to neither end by the second press, and from there back the one way.
  expect(turned[back]!.left).toBeGreaterThan(came.last.left + 20);
  expect(turned[back]!.left).toBeLessThan(came.before.left - 20);
  expect(Math.abs(turned[back]!.left - turned[back - 1]!.left)).toBeLessThan(25);
  turned.slice(back).reduce((was, f) => (expect(f.left).toBeGreaterThanOrEqual(was.left - 0.5), f));
  expect(Math.abs(turned.at(-1)!.left - came.before.left)).toBeLessThan(1);
  await win.evaluate("document.getElementById('slow').remove()");

  // For one who has asked their computer for less motion the pages are in their new place at once, and whole.
  await win.emulateMedia({ reducedMotion: "reduce" });
  const still = await press(translate, 400);
  const there = told(still.frames, true);
  expect(still.how).toEqual([]);
  expect(Math.abs(there.first.left - there.last.left)).toBeLessThan(1);
  expect(Math.abs(there.first.width - there.last.width)).toBeLessThan(1);
  expect(Math.abs(there.last.left - came.last.left)).toBeLessThan(1);
  for (const f of there.rest) expect(f.right).toBeLessThanOrEqual(f.pane + 0.5);
  await app.close();
});

/** What a frame shows of a question beside the pages: whether the sheet is there, where the page its passage is on ends, where the passage begins, and where the question is drawn, with how tall its flag is. */
interface Beside {
  sheet: boolean;
  edge: number;
  line: number;
  left: number;
  top: number;
  tall: number;
}
/** Looks at the first question in every frame from now on, and gives the frames when asked to stop. */
const watchBeside = async (win: Page, words: string): Promise<() => Promise<Beside[]>> => {
  await win.evaluate(`(() => {
    const seen = [];
    let on = true;
    let line = null;
    const look = () => {
      if (!line || !line.isConnected) line = [...document.querySelectorAll(".textLayer span")].find((s) => s.textContent.includes(${JSON.stringify(words)}));
      const item = document.querySelector('.margin [data-flag="1"]');
      const [page, at, flag] = [line.closest("[data-page]").getBoundingClientRect(), item.getBoundingClientRect(), item.querySelector(".flag").getBoundingClientRect()];
      seen.push({ sheet: document.querySelector("aside.translation") !== null, edge: page.right, line: line.getBoundingClientRect().top, left: at.left, top: at.top, tall: flag.height });
      if (on) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    window.stopWatching = () => {
      on = false;
      return seen;
    };
  })()`);
  return () => win.evaluate<Beside[]>("window.stopWatching()");
};

test("what stands beside the pages goes with them when the column comes and goes: a flag stays by its passage, the size it is, and an open question goes from where it was to where it is read", async () => {
  const { app, win, size } = await open();
  const problems: string[] = [];
  win.on("pageerror", (e) => problems.push(e.message));
  await size(1512, 945);
  await expect.poll(() => win.evaluate<number>("innerWidth")).toBe(1512);
  const translate = win.getByRole("button", { name: "Translate", exact: true });
  const close = win.locator("aside.translation").getByRole("button", { name: "Close", exact: true });

  // A question about a passage far down the document: what stands beside the pages there has the furthest to go.
  const words = "Paragraph 40 says";
  const line = win.locator(".textLayer span", { hasText: words }).first();
  for (let n = 0; n < 40 && (await line.count()) === 0; n++) {
    await win.locator(".pdf").evaluate((el) => el.scrollBy(0, 700));
    await win.waitForTimeout(150);
  }
  await line.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await win.waitForTimeout(600);
  await line.click({ clickCount: 3 });
  await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Ask" }).click();
  await win.getByRole("textbox").fill("What is this?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.getByText("Fake answer to: What is this?")).toBeVisible();
  await expect(win.getByRole("button", { name: "Send" })).toBeVisible();
  const item = win.locator('.margin [data-flag="1"]');
  const open1 = win.locator(".margin [data-flag][data-open]");
  await item.getByRole("button", { name: "Fold" }).click();
  await expect(open1).toHaveCount(0);
  await win.waitForTimeout(700);

  /** The frames from the one in which the sheet came or went, and the one before it. */
  const press = async (button: Locator, there: boolean) => {
    const stop = await watchBeside(win, words);
    await win.waitForTimeout(80);
    await button.click();
    await win.waitForTimeout(800);
    const frames = await stop();
    const from = frames.findIndex((f) => f.sheet === there);
    expect(from).toBeGreaterThan(0);
    return { before: frames[from - 1]!, rest: frames.slice(from), last: frames.at(-1)! };
  };

  // Folded, the question is a flag at the edge of its page, beside its passage. The pages go somewhere else, and are
  // made larger or smaller: it is at their edge and by its passage all the way, and never other than its own size.
  for (const [button, there] of [[translate, true], [close, false]] as const) {
    const { before, rest, last } = await press(button, there);
    expect(Math.abs(last.edge - before.edge)).toBeGreaterThan(100);
    for (const f of rest) {
      expect(Math.abs(f.left - f.edge - (before.left - before.edge))).toBeLessThan(2);
      expect(Math.abs(f.top - f.line - (before.top - before.line))).toBeLessThan(4);
      expect(Math.abs(f.tall - before.tall)).toBeLessThan(0.5);
    }
    await win.waitForTimeout(300);
  }

  // Pressed again while the pages are still on their way, it turns round with them from where it is. Seen with the
  // going made slow.
  await win.evaluate(`document.head.insertAdjacentHTML("beforeend", "<style id='slow'>.pdf :is(.pages, .margin) { transition-duration: 3s !important; }</style>")`);
  const stop = await watchBeside(win, words);
  await win.waitForTimeout(80);
  await translate.click();
  await win.waitForTimeout(500);
  await translate.click();
  await win.waitForTimeout(3400);
  const turned = await stop();
  const [first, final] = [turned[0]!, turned.at(-1)!];
  expect(Math.min(...turned.map((f) => f.edge))).toBeLessThan(first.edge - 20);
  expect(Math.abs(final.edge - first.edge)).toBeLessThan(1);
  for (const f of turned) {
    expect(Math.abs(f.left - f.edge - (first.left - first.edge))).toBeLessThan(2);
    expect(Math.abs(f.top - f.line - (first.top - first.line))).toBeLessThan(4);
    expect(Math.abs(f.tall - first.tall)).toBeLessThan(0.5);
  }
  await win.evaluate("document.getElementById('slow').remove()");
  await win.waitForTimeout(300);

  // Open, it is beside the pages where there is room for it, and lies over them where the column leaves none. In the
  // frame the sheet comes or goes in it is still where it was, and it goes to its new place by the places between.
  await item.locator("button.flag").click();
  await expect(open1).toHaveCount(1);
  await win.waitForTimeout(900);
  for (const [button, there] of [[translate, true], [close, false]] as const) {
    const { before, rest, last } = await press(button, there);
    expect(Math.abs(last.left - before.left)).toBeGreaterThan(100);
    // It was not put away for lying over the page: the reader did not make the page larger.
    await expect(open1).toHaveCount(1);
    expect(Math.abs(rest[0]!.left - before.left)).toBeLessThan(2);
    expect(Math.abs(rest[0]!.top - before.top)).toBeLessThan(2);
    for (const f of rest) {
      expect(f.left).toBeGreaterThanOrEqual(Math.min(before.left, last.left) - 2);
      expect(f.left).toBeLessThanOrEqual(Math.max(before.left, last.left) + 2);
      expect(f.top).toBeGreaterThanOrEqual(Math.min(before.top, last.top) - 2);
      expect(f.top).toBeLessThanOrEqual(Math.max(before.top, last.top) + 2);
    }
    await win.waitForTimeout(300);
  }
  expect(problems).toEqual([]);
  await app.close();
});
