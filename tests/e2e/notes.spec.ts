import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication;
let win: Page;

test.afterEach(async () => {
  await app.close();
});

/** Drags across a line of a page's text, as a reader selecting it. The bar of things to do with it appears there. */
async function select(page: number, text: string) {
  const line = win.locator(`[data-page="${page}"] .textLayer`).getByText(text);
  await line.scrollIntoViewIfNeeded();
  const box = (await line.boundingBox())!;
  await win.mouse.move(box.x + 1, box.y + box.height / 2);
  await win.mouse.down();
  await win.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
  await win.mouse.up();
  await expect(bar()).toBeVisible();
  return box;
}
const bar = () => win.getByRole("toolbar", { name: "Selection" });
const card = () => win.getByRole("dialog", { name: "Highlight" });
const marks = (page: number) => win.locator(`[data-page="${page}"] .mark`);
const flags = (page: number) => win.locator(`[data-page="${page}"] .note-flag`);
/** Clicks the middle of a highlight, as a reader opening it. */
/** Clicks a highlight once the pages are still: a document that has just been opened goes to where it was left. */
async function clickMark(page: number) {
  let box = { x: 0, y: -1, width: 0, height: 0 };
  await expect(async () => {
    await marks(page).first().scrollIntoViewIfNeeded();
    const was = box;
    box = (await marks(page).first().boundingBox())!;
    expect(box).toEqual(was);
  }).toPass({ intervals: [200] });
  await win.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test("highlights and notes: made where the selection is, opened on the page, listed in the notebook, kept with the document", async () => {
  const library = await tempDir("reading-lib-");
  const userData = await tempDir("reading-user-");
  const clipboard = join(await tempDir("reading-clip-"), "copied.md");
  const env = { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake", READING_APP_CLIPBOARD: clipboard };
  app = await launch(userData, env);
  win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();

  // The bar is at the selection: just below the line, clear of what leads up to it, and within it from side to side.
  const line = await select(1, "Alpha page one");
  const at = (await bar().boundingBox())!;
  expect(at.y).toBeGreaterThanOrEqual(line.y + line.height - 1);
  expect(at.y - (line.y + line.height)).toBeLessThan(40);
  expect(at.x + at.width / 2).toBeGreaterThan(line.x);
  expect(at.x + at.width / 2).toBeLessThan(line.x + line.width);

  // A bare highlight, in a colour picked at the bar. It lies where the line is; the bar and the selection are let go.
  await bar().getByRole("button", { name: "Highlight in teal" }).click();
  await expect(marks(1)).toHaveCount(1);
  await expect(marks(1)).toHaveAttribute("data-color", "teal");
  const drawn = (await marks(1).boundingBox())!;
  expect(Math.abs(drawn.x - line.x)).toBeLessThan(4);
  // In height it is what the browser showed as selected, which is not exactly the box of the line's text: its middle is on the line.
  expect(drawn.y + drawn.height / 2).toBeGreaterThan(line.y);
  expect(drawn.y + drawn.height / 2).toBeLessThan(line.y + line.height);
  expect(Math.abs(drawn.width - line.width)).toBeLessThan(8);
  await expect(bar()).toHaveCount(0);
  await expect(win.getByRole("button", { name: /^Notebook/ })).toHaveText("Notebook1");

  // A highlight with a note, written where the highlight is. Nothing is asked.
  await select(2, "Beta page two");
  await bar().getByRole("button", { name: "Note" }).click();
  await expect(marks(2)).toHaveCount(1);
  // It is in the colour used last.
  await expect(marks(2)).toHaveAttribute("data-color", "teal");
  await expect(card().getByRole("textbox", { name: "Your note" })).toBeFocused();
  const opened = (await card().boundingBox())!;
  const under = (await marks(2).boundingBox())!;
  expect(opened.y).toBeGreaterThanOrEqual(under.y + under.height);
  expect(opened.y - (under.y + under.height)).toBeLessThan(24);
  await win.keyboard.type("My own remark.");
  // The card stays inside the pane, and its colour can be changed there.
  await card().getByRole("button", { name: "Blue" }).click();
  await expect(marks(2)).toHaveAttribute("data-color", "blue");
  await expect(card().getByRole("textbox", { name: "Your note" })).toHaveValue("My own remark.");
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-card.png` });
  // Save keeps the note and closes the card.
  await card().getByRole("button", { name: "Save" }).click();
  await expect(card()).toHaveCount(0);
  await expect(flags(2)).toHaveCount(1);
  await expect(flags(1)).toHaveCount(0);
  // Opened again and written on further: Enter keeps and closes too.
  await clickMark(2);
  await expect(card().getByRole("textbox", { name: "Your note" })).toHaveValue("My own remark.");
  await win.keyboard.press("Escape");
  await expect(card()).toHaveCount(0);

  // A highlight is opened by clicking it; from there it can be removed.
  await win.locator(".pdf").evaluate((el) => (el.scrollTop = 0));
  await clickMark(1);
  await expect(card().getByRole("textbox", { name: "Your note" })).toHaveValue("");
  await card().getByRole("button", { name: "Remove" }).click();
  await expect(marks(1)).toHaveCount(0);
  await expect(card()).toHaveCount(0);

  // H highlights what is selected. In the question box it is a letter like any other.
  await select(1, "Alpha page one");
  await bar().getByRole("button", { name: "Ask" }).click();
  await win.keyboard.type("h");
  await expect(win.getByPlaceholder("Ask about the selection")).toHaveValue("h");
  await expect(marks(1)).toHaveCount(0);
  await win.getByPlaceholder("Ask about the selection").fill("");
  await win.getByRole("group", { name: "New question" }).getByRole("button", { name: "Close" }).click();
  await select(1, "Alpha page one");
  await win.keyboard.press("h");
  await expect(marks(1)).toHaveCount(1);
  await expect(bar()).toHaveCount(0);

  // Ask, at a selection, puts the reader in the question box with the passage as what is asked about.
  await win.getByRole("button", { name: /^Notebook/ }).click();
  await select(1, "Alpha page one");
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-bar.png` });
  await bar().getByRole("button", { name: "Ask" }).click();
  await expect(win.getByPlaceholder("Ask about the selection")).toBeFocused();
  await expect(bar()).toHaveCount(0);
  // The notebook, which lay over the margin, has made way for the question.
  await expect(win.locator(".leaf")).toHaveCount(0);
  await win.keyboard.press("Escape");
  await expect(win.locator(".draft")).toHaveCount(0);

  // The notebook: the highlights as they lie in the document, each with its note, which can be written there too.
  await win.getByRole("button", { name: /^Notebook/ }).click();
  const rows = win.locator("li.marked");
  await expect(rows.locator(".quote")).toHaveText(["Alpha page one", "Beta page two"]);
  await expect(rows.locator(".words")).toHaveText(["My own remark."]);
  await win.getByRole("button", { name: "Edit" }).click();
  // Where there is no note yet, none waits to be filled in: it is asked for.
  await expect(rows.nth(0).getByRole("textbox")).toHaveCount(0);
  await rows.nth(0).getByRole("button", { name: "Add a note" }).click();
  await expect(rows.nth(1).getByRole("textbox", { name: "Your note" })).toHaveValue("My own remark.");
  await rows.nth(0).getByRole("textbox", { name: "Your note" }).fill("The first line.");
  await win.keyboard.press("Escape");
  await expect(flags(1)).toHaveCount(1);
  await win.getByRole("button", { name: "Done" }).click();
  // A note of the reader's own, written where they are in the document.
  await win.getByRole("button", { name: "Add note" }).click();
  await win.getByRole("textbox", { name: "Your note" }).fill("Read for the layout.");
  await win.getByRole("button", { name: "Save" }).click();
  await expect(win.locator(".leaf li.jotted .words")).toHaveText("Read for the layout.");
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-notebook.png` });
  await win.getByRole("button", { name: /Beta page two/ }).click();
  await expect(marks(2)).toBeInViewport();

  // Copied as Markdown (into a file here, so the test leaves the real clipboard alone).
  await win.getByRole("button", { name: "Copy as Markdown" }).click();
  await expect(win.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await readFile(clipboard, "utf8")).toBe('# two-pages\n\n*two-pages.pdf*\n\n## Highlights\n\n> p. 1: "Alpha page one" (teal)\n\n**Note:** The first line.\n\nRead for the layout.\n\n> p. 2: "Beta page two" (blue)\n\n**Note:** My own remark.\n');

  const [folder] = await readdir(library);
  const record = JSON.parse(await readFile(join(library, folder!, "record.json"), "utf8"));
  expect(record.notes.map((n: { anchor: { page: number; quote: string } | null; text: string; color?: string }) => [n.anchor?.page ?? null, n.anchor?.quote ?? null, n.text, n.color ?? null])).toEqual([
    [2, "Beta page two", "My own remark.", "blue"],
    // Made with H, after the colour of another highlight was changed: in the colour last highlighted in, not that one.
    [1, "Alpha page one", "The first line.", "teal"],
    [null, null, "Read for the layout.", null],
  ]);
  expect(record.questions).toEqual([]);
  expect(await readFile(join(library, folder!, "record.md"), "utf8")).toContain('> p. 2: "Beta page two"\n\nMy own remark.');

  // Closed and opened again: the highlights and their notes are on the pages.
  await app.close();
  app = await launch(userData, env);
  win = await app.firstWindow();
  await win.locator("button.doc").first().click();
  await expect(marks(1)).toHaveCount(1);
  await expect(marks(1)).toHaveAttribute("data-color", "teal");
  await expect(flags(1)).toHaveCount(1);
  await expect(marks(2)).toHaveAttribute("data-color", "blue");
  // The document goes to where it was left, on page 2, once its pages are set; the mark is on page 1.
  await expect(async () => {
    await win.locator(".pdf").evaluate((el) => (el.scrollTop = 0));
    await clickMark(1);
    await expect(card().getByRole("textbox", { name: "Your note" })).toHaveValue("The first line.", { timeout: 1000 });
  }).toPass({ timeout: 10_000 });

  // Ask, on a highlight, makes its passage what the next question is about. Clicking the page elsewhere closes it.
  await card().getByRole("button", { name: "Ask" }).click();
  await expect(card()).toHaveCount(0);
  await expect(win.getByPlaceholder("Ask about the selection")).toBeFocused();
  await expect(win.locator('[data-page="1"] .asked')).toHaveCount(1);
  await clickMark(1);
  await expect(card()).toBeVisible();
  const page = (await win.locator('[data-page="1"]').boundingBox())!;
  await win.mouse.click(page.x + page.width - 30, page.y + 30);
  await expect(card()).toHaveCount(0);
});
