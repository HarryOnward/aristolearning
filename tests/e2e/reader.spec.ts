import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication;
let win: Page;
let library: string;

/** Opens a document: in a window of the width given and with its pages made larger by `size`, where those are given. */
async function open(pdf: string, as?: { width: number; size: number }): Promise<void> {
  library = await tempDir("reading-lib-");
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures", pdf), READING_APP_PROVIDER: "fake" });
  win = await app.firstWindow();
  if (as) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 860), as.width);
    await expect.poll(() => win.evaluate<number>("innerWidth")).toBe(as.width);
    await win.evaluate(`localStorage.setItem("reading-app.text-size.pdf", "${as.size}")`);
  }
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

for (const [where, width, size] of [["over", 1293, 1.4], ["beside", 1440, 1]] as const) {
  test(`a question ${where} the page is put away by a click elsewhere, unless words that were not sent are written in it; a click on its passage opens it`, async () => {
    await open("two-pages.pdf", { width, size });
    await expect(win.locator(".pdf[data-narrow]")).toHaveCount(where === "over" ? 1 : 0);
    const line = win.locator('[data-page="1"] .textLayer').getByText("Alpha page one");
    /** An empty place on the page, clear of what is open. */
    const elsewhere = async () => {
      const page = (await win.locator('[data-page="1"]').boundingBox())!;
      await win.mouse.click(Math.max(page.x, 0) + 24, 600);
    };
    const ask = win.getByRole("button", { name: "Ask a question" });
    const draft = win.locator(".draft");

    // A new question nothing was written in: a press anywhere else puts it away, and so does the button that brought it.
    await ask.click();
    await expect(draft).toBeVisible();
    await elsewhere();
    await expect(draft).toHaveCount(0);
    await ask.click();
    await expect(draft).toBeVisible();
    await ask.click();
    await expect(draft).toHaveCount(0);

    // Words that were not sent keep it where it is.
    const words = (await line.boundingBox())!;
    await win.mouse.move(words.x + 1, words.y + words.height / 2);
    await win.mouse.down();
    await win.mouse.move(words.x + words.width * 0.6, words.y + words.height / 2, { steps: 8 });
    await win.mouse.up();
    await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Ask" }).click();
    await win.getByPlaceholder("Ask about the selection").fill("What is this?");
    await elsewhere();
    await win.waitForTimeout(400);
    await expect(draft).toBeVisible();

    // Asked, it is open with its answer. A press in it folds nothing; one elsewhere folds it.
    await win.getByRole("button", { name: "Send" }).click();
    const slip = win.locator("[data-flag][data-open]");
    await expect(slip.getByPlaceholder("Ask a follow-up")).toBeVisible();
    await win.waitForTimeout(600);
    const its = (await slip.locator(".thread").boundingBox())!;
    await win.mouse.click(its.x + its.width / 2, its.y + its.height / 2);
    await win.waitForTimeout(400);
    await expect(slip).toHaveCount(1);
    await elsewhere();
    await expect(slip).toHaveCount(0);
    await expect(win.locator('[data-flag="1"] > .flag')).toHaveAttribute("aria-expanded", "false");

    // The passage it is about opens it again, and that press is not one that puts it away.
    await win.waitForTimeout(400); // The page has gone back to the middle.
    const again = (await line.boundingBox())!;
    await win.mouse.click(again.x + 10, again.y + again.height / 2);
    await expect(slip).toHaveCount(1);
    await win.waitForTimeout(400);
    await expect(slip).toHaveCount(1);
  });
}

test("a question lying over the page is right under its passage, stands on it where there is no room below, and is read under it once it is sent", async () => {
  await open("two-pages.pdf", { width: 1293, size: 1.4 });
  const pane = win.locator(".pdf");
  const line = win.locator('[data-page="2"] .textLayer').getByText("Beta page two");
  /** The passage asked about, as it is marked on the page. */
  const passage = win.locator('[data-page="2"] .marks .asked').first();
  /** Where it is: its mark is drawn anew when its page is, and has no place for that moment. */
  const marked = async () => {
    await expect.poll(() => passage.boundingBox()).not.toBeNull();
    return (await passage.boundingBox())!;
  };
  const draft = win.locator(".draft");
  const within = (a: number, b: number) => Math.abs(a - b) <= 2;
  /** Has the pages scrolled so that the line ends this far above the foot of the window, and asks about it. */
  const askWith = async (below: number) => {
    await pane.evaluate((el, room) => {
      const at = el.querySelector('[data-page="2"] .textLayer span')!.getBoundingClientRect();
      el.scrollBy({ top: at.bottom - (el.ownerDocument.defaultView!.innerHeight - room), behavior: "instant" });
    }, below);
    const words = (await line.boundingBox())!;
    await win.mouse.move(words.x + 1, words.y + words.height / 2);
    await win.mouse.down();
    await win.mouse.move(words.x + words.width * 0.6, words.y + words.height / 2, { steps: 8 });
    await win.mouse.up();
    await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Ask" }).click();
    await expect(draft).toBeVisible();
    await win.waitForTimeout(400);
    return { words: await marked(), its: (await draft.boundingBox())! };
  };

  // Room below: it begins 8 under its passage, though there is more room above.
  const under = await askWith(420);
  expect(within(under.its.y, under.words.y + under.words.height + 8), JSON.stringify(under)).toBe(true);
  await win.keyboard.press("Escape");
  await expect(draft).toHaveCount(0);

  // None: it ends 8 above its passage, and what is written in it makes it taller upwards.
  const on = await askWith(120);
  expect(within(on.its.y + on.its.height, on.words.y - 8), JSON.stringify(on)).toBe(true);
  await win.getByPlaceholder("Ask about the selection").fill("One line,\nand another,\nand a third?");
  await expect.poll(async () => (await draft.boundingBox())!.height).toBeGreaterThan(on.its.height + 20);
  const taller = (await draft.boundingBox())!;
  expect(within(taller.y + taller.height, on.words.y - 8), JSON.stringify(taller)).toBe(true);

  // Sent, the passage is brought to the top of the window, or as near it as the pages go, and the answer is read under it.
  await win.keyboard.press("Enter");
  const slip = win.locator("[data-flag][data-open]");
  await expect(slip.getByPlaceholder("Ask a follow-up")).toBeVisible();
  const top = (await pane.boundingBox())!.y;
  const brought = async () => {
    const at = await passage.boundingBox();
    return (at !== null && Math.round(at.y - top) === 16) || (await pane.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop < 1));
  };
  await expect.poll(brought, { timeout: 5000 }).toBe(true);
  await win.waitForTimeout(300);
  const words = await marked();
  expect(words.y).toBeLessThan(on.words.y - 300);
  await expect.poll(async () => within((await slip.boundingBox())!.y, words.y + words.height + 8)).toBe(true);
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

for (const [where, width, size] of [["over", 1293, 1.4], ["beside", 1440, 1]] as const) {
  test(`an open question ${where} the page is made wider by taking hold of its own edge, and no wider than there is room for`, async () => {
    await open("two-pages.pdf", { width, size });
    await expect(win.locator(".pdf[data-narrow]")).toHaveCount(where === "over" ? 1 : 0);
    const words = (await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").boundingBox())!;
    await win.mouse.move(words.x + 1, words.y + words.height / 2);
    await win.mouse.down();
    await win.mouse.move(words.x + words.width * 0.6, words.y + words.height / 2, { steps: 8 });
    await win.mouse.up();
    await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Ask" }).click();
    await win.getByPlaceholder("Ask about the selection").fill("What is this?");
    await win.getByRole("button", { name: "Send" }).click();
    const slip = win.locator("[data-flag][data-open]");
    await expect(slip.getByPlaceholder("Ask a follow-up")).toBeVisible();
    await win.waitForTimeout(600);
    const box = async () => (await slip.boundingBox())!;
    const page = async () => (await win.locator('[data-page="1"]').boundingBox())!;
    const [was, sheet] = [await box(), await page()];

    // Its own left edge, a few pixels into it: the pointer says it can be dragged, and dragging it gives it that much more.
    const edge = slip.locator(".edge");
    await expect(edge).toHaveCSS("cursor", "col-resize");
    const at = { x: was.x + 5, y: was.y + was.height / 2 };
    await win.mouse.move(at.x, at.y);
    await win.mouse.down();
    await win.mouse.move(at.x - 100, at.y, { steps: 10 });
    const wider = await box();
    expect(Math.round(wider.width - was.width)).toBe(100);
    // What it grows over is at its left: its right edge stays where it was.
    expect(Math.round(wider.x + wider.width)).toBe(Math.round(was.x + was.width));
    // Lying over the page it takes nothing from the page; beside it, the page gives way.
    if (where === "over") expect(Math.round((await page()).width)).toBe(Math.round(sheet.width));
    else expect((await page()).width).toBeLessThan(sheet.width);

    // Dragged much further than there is room for, it stops inside the window, and it is still open when it is let go.
    await win.mouse.move(at.x - 1400, at.y, { steps: 10 });
    await win.mouse.up();
    const most = await box();
    // (Its 720 at most, and the 8 it is glued over the page's edge by.)
    expect(most.width).toBeLessThanOrEqual(728);
    expect(most.x).toBeGreaterThanOrEqual(16);
    expect(await win.evaluate<string>("getSelection().toString()")).toBe("");
    await win.waitForTimeout(400);
    await expect(slip).toHaveCount(1);

    // A double click gives back the usual width, and folded and opened again it has the one it was given.
    await edge.dblclick({ position: { x: 5, y: 60 } });
    await expect.poll(async () => Math.round((await box()).width)).toBe(Math.round(was.width));
    // (Beside the page, the page glides back to its place, and what is open with it.)
    await win.waitForTimeout(400);
    const again = await box();
    await win.mouse.move(again.x + 5, again.y + again.height / 2);
    await win.mouse.down();
    await win.mouse.move(again.x + 5 - 60, again.y + again.height / 2, { steps: 6 });
    await win.mouse.up();
    await win.keyboard.press("Escape");
    await expect(slip).toHaveCount(0);
    await win.locator('[data-flag="1"] > .flag').click();
    await expect.poll(async () => Math.round((await box()).width)).toBe(Math.round(was.width) + 60);
    // Where there is no line at the page's edge, the edge is that line for the keyboard too.
    await expect(win.getByRole("separator")).toHaveCount(1);
    await win.getByRole("separator").focus();
    await win.keyboard.press("ArrowLeft");
    await expect.poll(async () => Math.round((await box()).width)).toBe(Math.round(was.width) + 84);
  });
}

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

test("an answer's steps and items are lists: each mark stands apart, the words come back under themselves where they run on, and what is stressed is bold with no asterisk", async () => {
  await open("two-pages.pdf");
  await win.getByRole("button", { name: "Ask a question" }).click();
  // The stand-in AI says the question back, so what is asked here is what the answer is set from.
  const long = "which is said at such length that it cannot stay on one line of what is open beside the page, and so it runs on to a second line and to a third";
  await win.getByPlaceholder("Ask a question").fill(`The stages:\n1. **First stage.** A step ${long}.\n2. A second.\n\n- an item ${long}\n\nAnd a last word.`);
  await win.keyboard.press("Enter");
  const answer = win.locator("[data-flag][data-open] .answer");
  await expect(answer.locator("ol > li")).toHaveCount(2);
  await expect(answer.locator("ul > li")).toHaveCount(1);
  await expect(answer).not.toContainText("*");
  await expect(answer.locator("ol strong")).toHaveText("First stage.");
  await expect(answer.locator("ol strong")).toHaveCSS("font-weight", "600");
  // All of them at one moment: the page is still moving over for what was opened beside it.
  type Box = { x: number; y: number; height: number };
  const parts = ["ol > li:first-child > .list-mark", "ol > li:first-child > span:last-child", "ol > li:last-child > span:last-child", "ul .list-mark", "ul li > span:last-child", "p:first-child", "ol", "ul"];
  const [mark, words, next, dash, item, lead, steps, items] = await win.evaluate<[Box, Box, Box, Box, Box, Box, Box, Box]>(`${JSON.stringify(parts)}.map((of) => { const { x, y, height } = document.querySelector("[data-flag][data-open] .answer " + of).getBoundingClientRect(); return { x, y, height }; })`);
  // It runs on to more lines than the one the next step has, all of them to the right of its number, and the next step's words begin where its own do.
  expect(words.height).toBeGreaterThan(2.5 * next.height);
  expect(words.x).toBeGreaterThan(mark.x + 12);
  expect(next.x).toBe(words.x);
  expect(item.height).toBeGreaterThan(2.5 * next.height);
  expect(item.x).toBeGreaterThan(dash.x + 12);
  // The list stands closer under the line that leads to it than to what comes after it.
  expect(steps.y - (lead.y + lead.height)).toBeLessThan(items.y - (steps.y + steps.height));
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
