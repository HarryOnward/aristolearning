import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { LANGUAGES, tIn } from "../../src/shared/i18n";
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

/** The size of the print of what the notebook and the bar hold. */
const print = () =>
  win.evaluate<Record<string, number | null>>(`(() => {
    const px = (q) => { const el = document.querySelector(q); return el ? parseFloat(getComputedStyle(el).fontSize) : null; };
    return { name: px(".leaf header .name"), tab: px(".leaf header .views button"), button: px(".leaf .does .btn"), field: px(".leaf textarea"), words: px(".leaf .words"), bar: px(".bar .views button") };
  })()`);

test("the notebook is set in the interface's own sizes, however large the reader has the pages and however wide the window", async () => {
  await open(1800, 1.4);
  await openNotebook();
  await win.getByRole("button", { name: "Add note" }).click();
  await leaf().getByRole("textbox").first().fill("Kept.");
  const own = { name: 17, tab: 14, button: 14, field: 16, words: null, bar: 14 };
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-notebook-1800.png` });
  expect(await print()).toEqual(own);
  await resize(900);
  expect(await print()).toEqual(own);
  // What is read there is as large as what is written there.
  await win.getByRole("button", { name: "Save" }).click();
  await expect(leaf().locator(".jotted .words")).toHaveText("Kept.");
  expect(await print()).toEqual({ ...own, field: null, words: 16 });
  await resize(1800);
  expect(await print()).toEqual({ ...own, field: null, words: 16 });
});

/** What of the notebook's head and foot is not wholly on the sheet, or takes more than one line. */
const cramped = () =>
  win.evaluate<string[]>(`(() => {
    const sheet = document.querySelector(".leaf").getBoundingClientRect();
    const out = [];
    for (const el of document.querySelectorAll(".leaf header button, .leaf .foot button")) {
      const box = el.getBoundingClientRect(), says = (el.getAttribute("aria-label") || el.textContent).trim();
      if (box.left < sheet.left + 8 - 0.5 || box.right > sheet.right - 8 + 0.5) out.push(says + ": from " + Math.round(box.left - sheet.left) + " to " + Math.round(box.right - sheet.left) + " on a sheet of " + Math.round(sheet.width));
      if (box.height > 40) out.push(says + ": " + Math.round(box.height) + "px high");
      if (el.scrollWidth > el.clientWidth + 1) out.push(says + ": cut off");
    }
    // Close is at the sheet's upper right, whatever else is there.
    const close = document.querySelector(".leaf header .close").getBoundingClientRect();
    if (Math.abs(sheet.right - close.right - 12) > 1 || close.top - sheet.top > 16) out.push("Close: " + Math.round(sheet.right - close.right) + "px from the right, " + Math.round(close.top - sheet.top) + "px from the top");
    // The name is there whole or not at all, and the head is no higher for it.
    const name = document.querySelector(".leaf header .name"), box = name.getBoundingClientRect(), head = document.querySelector(".leaf header").getBoundingClientRect();
    const seen = name.checkVisibility() && box.bottom <= close.bottom + 1;
    if (seen && (box.left < sheet.left + 8 || name.scrollWidth > name.clientWidth + 1)) out.push("the name: cut off");
    // Its letters, not its box, which may be as high as the line: they stand level with the buttons.
    const letters = document.createRange();
    letters.selectNodeContents(name);
    const off = (({ top, bottom }) => (top + bottom - close.top - close.bottom) / 2)(letters.getBoundingClientRect());
    if (seen && Math.abs(off) > 1.5) out.push("the name: " + Math.round(off * 10) / 10 + "px off the line its buttons are on");
    if (head.height > 104) out.push("the head: " + Math.round(head.height) + "px high");
    // A button's words stand 14px from its edges, as the bar's do, and nearer (never under 6px) only where its line has no room left.
    const words = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let left = Infinity, right = -Infinity;
      for (let node; (node = walker.nextNode()); ) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const at = range.getBoundingClientRect();
        if (at.width > 0) (left = Math.min(left, at.left), right = Math.max(right, at.right));
      }
      return { left, right };
    };
    const does = [...document.querySelectorAll(".leaf header .does .btn:not(.icon)")], kinds = [...document.querySelectorAll(".leaf header .views button")];
    const first = does[0].getBoundingClientRect(), strip = document.querySelector(".leaf header .views").getBoundingClientRect();
    const large = document.querySelector(".leaf").hasAttribute("data-large");
    const unused = {
      does: seen ? first.left - box.right - 12 : first.left - head.left - 24,
      kinds: large ? Math.min(strip.left - box.right, first.left - strip.right) - 12 : head.right - 12 - strip.right,
    };
    for (const [which, all] of [["does", does], ["kinds", kinds]]) {
      const from = all.map((el) => (({ left, right }, at) => Math.min(left - at.left, at.right - right))(words(el), el.getBoundingClientRect()));
      const least = Math.min(...from), most = Math.max(...from), said = from.map((n) => Math.round(n * 10) / 10).join(", ");
      if (least < 6 - 0.6 || most > 14 + 0.6 || most - least > 1) out.push("the words of " + which + ": " + said + "px from their buttons' edges");
      else if (least < 14 - 0.6 && unused[which] > 1.5) out.push("the words of " + which + ": " + said + "px from their buttons' edges, with " + Math.round(unused[which]) + "px of the line unused");
    }
    return [...out, seen ? "(named)" : "(not named)", document.querySelector(".leaf header .views .count")?.checkVisibility() ? "(counted)" : "(not counted)"];
  })()`);

/** The notebook open beside pages made larger, in a window wide enough for them to come first, with what is beside them `beside` wide. */
const beside = async (to: Parameters<typeof tIn>[0], width: number) => {
  await win.evaluate(`(localStorage.setItem("reading-app.text-size.pdf", "1.3"), localStorage.setItem("reading-app.beside-width", "${width}"))`);
  await win.reload();
  await win.locator("button.doc").first().click();
  await expect(line()).toBeVisible();
  await win.locator(".bar").getByRole("button", { name: new RegExp(`^${tIn(to, "Notebook")}`) }).click();
  await expect(leaf()).toBeVisible();
  await win.waitForTimeout(400);
};

/** Both kinds that are counted, counted as `text`: more questions and highlights than a test has time to make. */
const counts = (text: string) =>
  win.evaluate(`(() => {
    const kinds = [...document.querySelectorAll(".leaf header .views button")];
    if (!kinds[2].querySelector(".count")) kinds[2].append(kinds[1].querySelector(".count").cloneNode(true));
    for (const count of document.querySelectorAll(".leaf header .views .count")) count.textContent = ${JSON.stringify(text)};
  })()`);

for (const { value: to } of LANGUAGES) {
  test(`the notebook's head and foot hold all they have on one line each, on the sheet, where it is narrowest, as usual and large (${to})`, async () => {
    const user = await tempDir("reading-user-");
    await writeFile(join(user, "settings.json"), JSON.stringify({ language: to }));
    app = await launch(user, { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
    win = await app.firstWindow();
    // Pages made larger come first where there is room beside them, and the reader has given what is beside them its least.
    await resize(1728);
    await win.getByRole("button", { name: tIn(to, "Add file") }).click();
    await win.evaluate(`(localStorage.setItem("reading-app.text-size.pdf", "1.3"), localStorage.setItem("reading-app.beside-width", "340"))`);
    await win.locator("button.doc").first().click();
    await expect(line()).toBeVisible();
    // Asked, so that a kind is counted in the head.
    await win.getByRole("button", { name: tIn(to, "Ask a question") }).click();
    await win.getByRole("textbox").fill("What is it?");
    await win.keyboard.press("Enter");
    await expect(win.getByRole("button", { name: "Why does answer 1 hold?" })).toBeVisible();
    await win.locator(".bar").getByRole("button", { name: new RegExp(`^${tIn(to, "Notebook")}`) }).click();
    await expect(leaf()).toBeVisible();
    await win.waitForTimeout(400);
    const edit = () => leaf().getByRole("button", { name: tIn(to, "Edit"), exact: true });
    const done = () => leaf().getByRole("button", { name: tIn(to, "Done"), exact: true });
    const fits = async (where: string, counted: boolean, named?: boolean) => {
      const width = (await leaf().boundingBox())!.width;
      if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-notebook-${to}-${where}.png` });
      const read = await cramped();
      // While it is edited one of its buttons says another thing: nothing in the head is elsewhere than it was.
      const places = () => leaf().locator("header button").evaluateAll((all) => all.map((el) => (({ x, width }) => [x, width])((el as unknown as { getBoundingClientRect(): { x: number; width: number } }).getBoundingClientRect())));
      const stood = await places();
      await edit().click();
      await expect(done()).toBeVisible();
      const edited = await cramped();
      expect.soft(await places(), `${where}: where the head's buttons are while it is edited`).toEqual(stood);
      await done().click();
      await expect(edit()).toBeVisible();
      const whole = [(named ?? read.includes("(named)")) ? "(named)" : "(not named)", counted ? "(counted)" : "(not counted)"];
      expect.soft({ read, edited }, `${where}, in a sheet of ${width}px`).toEqual({ read: whole, edited: whole });
      return width;
    };
    // In the narrowest sheets how many there are of each kind is not said: the kinds have the line to themselves.
    expect(await fits("narrowest", false)).toBe(320);
    // Where it is said again, in a sheet of 392px, there is room for it when each kind has a hundred and more.
    await resize(1796);
    await beside(to, 412);
    await counts("888");
    expect(await fits("counted", true)).toBe(392);
    // A little narrower it is not said, and the four kinds have room.
    await beside(to, 408);
    expect(await fits("not yet counted", false)).toBe(388);
    await win.evaluate(`(localStorage.setItem("reading-app.text-size.pdf", "1"), localStorage.removeItem("reading-app.beside-width"))`);
    await win.reload();
    await win.locator("button.doc").first().click();
    await expect(line()).toBeVisible();
    await resize(1440);
    await win.locator(".bar").getByRole("button", { name: new RegExp(`^${tIn(to, "Notebook")}`) }).click();
    await expect(leaf()).toBeVisible();
    await win.waitForTimeout(400);
    // Where it has its usual room it is named, in every language, and each kind may have a hundred and more.
    await counts("888");
    expect(await fits("usual", true, true)).toBe(420);
    await leaf().getByRole("button", { name: tIn(to, "Enlarge the notebook") }).click();
    await win.waitForTimeout(400);
    expect(await fits("large", true, true)).toBeGreaterThan(1300);
  });
}

test("what is longer than the notebook's head has room for is cut short where it is, and nothing leaves the sheet", async () => {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  win = await app.firstWindow();
  await resize(1728);
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await expect(line()).toBeVisible();
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByRole("textbox").fill("What is it?");
  await win.keyboard.press("Enter");
  await expect(win.getByRole("button", { name: "Why does answer 1 hold?" })).toBeVisible();
  await resize(1760);
  await beside("en", 376);
  expect((await leaf().boundingBox())!.width).toBe(356);
  const held = () =>
    win.evaluate(`(() => {
      const sheet = document.querySelector(".leaf").getBoundingClientRect(), head = document.querySelector(".leaf header").getBoundingClientRect();
      const strip = document.querySelector(".leaf header .views").getBoundingClientRect(), close = document.querySelector(".leaf header .close").getBoundingClientRect();
      const on = (all, within) => [...document.querySelectorAll(all)].map((el) => el.getBoundingClientRect()).every((at) => at.left >= within.left - 0.5 && at.right <= within.right + 0.5);
      return {
        kinds: strip.right <= head.right - 12 + 0.5 && on(".leaf header .views button", strip),
        does: on(".leaf header .does button", { left: head.left + 24, right: head.right - 12 }),
        close: Math.round(sheet.right - close.right),
        high: Math.round(head.height),
      };
    })()`);
  const usual = await held();
  expect(usual).toMatchObject({ kinds: true, does: true, close: 12 });
  // More questions and highlights than any notebook has.
  await counts("8888888");
  expect(await held()).toEqual(usual);
  // And a language whose word for adding a note is longer than any of the eight's.
  await leaf().locator(".does .btn.primary").evaluate((el) => (el.textContent = "Write down a note of my own about this place in it"));
  expect(await held()).toEqual(usual);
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
