import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { LANGUAGES, tagOf, tIn, WORDS, type Language } from "../../src/shared/i18n";
import { launch, rowsStanding, standing, stock, tempDir, unmoved } from "./helpers";

let app: ElectronApplication | undefined;
// Each has a window and a library of its own.
test.describe.configure({ mode: "parallel" });
test.afterEach(async () => app?.close());

const shot = async (win: Page, name: string) => {
  if (!process.env["SHOT"]) return;
  await win.waitForTimeout(600);
  await win.screenshot({ path: `${process.env["SHOT"]}-${name}.png` });
};
/** What is in English on the page, or said of it: not the document, what was asked and answered, names, or the painting's. */
const english = (win: Page) =>
  win.evaluate(`(() => {
    const theirs = ".textLayer, .painting-name:not(.answers-by) a, .painting-name a, .painting-name .artist, [lang=en], .turn, .answer, .title, .q .words, .panel h2, textarea, .doc, .passage, mark, .path, code, .sound-panel .name";
    const names = /In short, answer|(What|Why)\\b[^?]*\\?|Claude|ChatGPT|Gemini|Grok|DeepSeek|Kimi|Aristolearning|English|Markdown|PDF|EPUB|Word|HTML|TXT|AI|Esc|Shift|Ctrl|Alpha|two-pages|Beta|Hugging Face|MB|Whisper|fake|Quick|Careful|\\b[A-Z]\\b/gi;
    const out = new Set();
    const note = (text, el) => { if (text && /[A-Za-z]{2}/.test(text.replace(names, "")) && !el.closest(theirs)) out.add(text.trim().slice(0, 120)); };
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === 3) { if (!/^(STYLE|SCRIPT)$/.test(n.parentElement.tagName)) note(n.data, n.parentElement); }
      else for (const a of ["aria-label", "title", "placeholder"]) if (!n.matches(".painting-name a, .doc, .q")) note(n.getAttribute(a), n);
    }
    return [...out];
  })()`);

test.setTimeout(40_000);
test("the language is chosen as the app first opens, kept, and changed from the library's corner", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  const env = { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes", READING_APP_LANGUAGE: "en-AU", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") };
  app = await launch(user, env);
  let win = await app.firstWindow();
  win.setDefaultTimeout(8000);
  await expect(win.getByRole("dialog", { name: "Language" })).toBeVisible();
  await shot(win, "first");
  await win.getByRole("button", { name: "中文" }).click();

  // It goes on with who answers, in that language.
  const card = win.getByRole("dialog", { name: "由谁来回答你的问题？" });
  await expect(card).toBeVisible();
  expect(await win.evaluate("document.documentElement.lang")).toBe("zh-Hans");
  await shot(win, "ai");
  expect(await english(win)).toEqual([]);
  await card.getByRole("button", { name: "开始阅读" }).click();
  await win.getByRole("button", { name: "添加文件" }).click();
  await expect(win.getByRole("button", { name: /^two-pages(?! 的颜色)/i }).first()).toBeVisible();
  await shot(win, "library");
  expect(await english(win)).toEqual([]);

  // Whatever is opened from there is in it too.
  await win.getByRole("button", { name: /^two-pages(?! 的颜色)/i }).first().click();
  await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").click({ clickCount: 3 });
  await win.getByRole("toolbar", { name: "选中的文字" }).getByRole("button", { name: "提问" }).click();
  await win.getByRole("textbox").fill("这是什么？");
  await win.getByRole("button", { name: "发送" }).click();
  await expect(win.getByRole("button", { name: "复制问题和回答" })).toBeVisible();
  await shot(win, "reader");
  expect(await english(win)).toEqual([]);
  await win.getByRole("button", { name: /^笔记本/ }).click();
  await shot(win, "notebook");
  expect(await english(win)).toEqual([]);
  await win.getByRole("button", { name: "添加笔记" }).click();
  await expect(win.getByRole("checkbox", { name: "让 AI 整理排版" })).toBeVisible();
  await shot(win, "notebook-add");
  expect(await english(win)).toEqual([]);
  await win.getByRole("button", { name: "取消" }).click();
  await win.getByRole("button", { name: "编辑" }).click();
  await expect(win.getByRole("button", { name: "完成" })).toBeVisible();
  await shot(win, "notebook-edit");
  expect(await english(win)).toEqual([]);
  await win.getByRole("button", { name: "问题地图" }).click();
  await expect(win.getByRole("region", { name: "你的问题地图" }).or(win.locator(".map")).first()).toBeVisible();
  await shot(win, "map");
  expect(await english(win)).toEqual([]);
  await win.getByRole("button", { name: "讲解", exact: true }).click();
  await expect(win.getByRole("heading", { name: "用自己的话讲一遍" })).toBeVisible();
  await shot(win, "explain");
  expect(await english(win)).toEqual([]);
  expect((await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items.map((i) => i.label))).join()).toContain("编辑");
  await app.close();

  app = await launch(user, env);
  win = await app.firstWindow();
  await expect(win.getByRole("button", { name: "由 Claude 回答，更换" })).toBeVisible();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await win.getByRole("button", { name: "语言：中文，更换" }).click();
  await shot(win, "change");
  await win.getByRole("button", { name: "English" }).click();
  await expect(win.getByRole("button", { name: "Language: English, change" })).toBeVisible();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await shot(win, "corner");
  expect(JSON.parse(await readFile(join(user, "settings.json"), "utf8"))).toMatchObject({ language: "en", provider: "claude" });
});

/** What a page in `to` still says in English: a text that is one of the interface's own, and has other words in that language. */
const leftInEnglish = async (win: Page, to: keyof typeof WORDS) => {
  const said = (await win.evaluate(`(() => {
    const theirs = ".textLayer, .painting-name:not(.answers-by) a, .turn, .answer, .title, .q .words, .panel h2, textarea, .doc, .passage, mark, .path, code, .ways [lang]";
    const out = new Set();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === 3) { if (!/^(STYLE|SCRIPT)$/.test(n.parentElement.tagName) && !n.parentElement.closest(theirs)) out.add(n.data.trim()); }
      else if (!n.closest(theirs)) for (const a of ["aria-label", "title", "placeholder"]) out.add((n.getAttribute(a) ?? "").trim());
    }
    return [...out].filter(Boolean);
  })()`)) as string[];
  const ours = Object.entries(WORDS[to].interface)
    .filter(([key, theirs]) => key !== theirs && /[A-Za-z]{2}/.test(key.replace(/\{\d\}/g, "")))
    .map(([key]) => new RegExp(`^${key.trim().replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, ".+")}$`));
  const known = new Set(Object.values(WORDS[to].interface));
  return said.filter((s) => !known.has(s) && ours.some((o) => o.test(s)));
};
/** The buttons and labels whose words do not fit in them, and whatever makes the window scroll sideways. */
const cutOff = (win: Page) =>
  win.evaluate(`(() => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push("the page is wider than the window");
    for (const el of document.querySelectorAll("button, label, summary, [role=tab], h2, h3, .column-name")) {
      const box = el.getBoundingClientRect();
      if (!box.width || !el.innerText?.trim() || el.closest(".doc, .q, .title, .textLayer, [inert]") || getComputedStyle(el).visibility === "hidden") continue;
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline") out.push("cut: " + el.innerText.trim().slice(0, 60));
      if (box.right > innerWidth + 1 && !el.closest(".map")) out.push("outside: " + el.innerText.trim().slice(0, 60));
    }
    return out;
  })()`);

for (const { value: to, label, tag } of LANGUAGES.filter((l): l is typeof l & { value: Exclude<Language, "en" | "zh"> } => l.value !== "en" && l.value !== "zh"))
  test(`reads, asks and shows the map in ${label}, with nothing left in English or cut off`, async () => {
    const w = (text: string) => {
      if (!(text in WORDS[to].interface)) throw new Error(`the interface has no text "${text}"`);
      return tIn(to, text);
    };
    const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
    app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes", READING_APP_LANGUAGE: tag, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
    const win = await app.firstWindow();
    win.setDefaultTimeout(8000);
    const right = async (name: string) => {
      await shot(win, `${to}-${name}`);
      expect.soft(await leftInEnglish(win, to), name).toEqual([]);
      expect.soft(await cutOff(win), name).toEqual([]);
    };
    // The card is in the system's language before anything is chosen.
    await expect(win.getByRole("dialog", { name: w("Language") })).toBeVisible();
    await right("first");
    await win.getByRole("button", { name: label }).click();
    const card = win.getByRole("dialog", { name: w("Who answers your questions?") });
    await expect(card).toBeVisible();
    expect(await win.evaluate("document.documentElement.lang")).toBe(tag);
    await right("ai");
    await card.getByRole("button", { name: w("Start reading") }).click();
    await win.getByRole("button", { name: w("Add file") }).click();
    const book = win.locator(".doc").getByText("two-pages", { exact: true });
    await expect(book).toBeVisible();
    await right("library");
    await book.click();
    await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").click({ clickCount: 3 });
    await right("selection");
    await win.getByRole("toolbar", { name: w("Selection") }).getByRole("button", { name: w("Ask"), exact: true }).click();
    await win.getByRole("textbox").fill("Alpha?");
    await win.getByRole("button", { name: w("Send"), exact: true }).click();
    await expect(win.getByRole("button", { name: w("Copy question and answer") })).toBeVisible();
    await right("reader");
    await win.getByRole("button", { name: w("Question map"), exact: true }).click();
    await expect(win.locator(".map").first()).toBeVisible();
    await right("map");
    await win.getByRole("button", { name: w("Explain"), exact: true }).click();
    await expect(win.getByRole("heading", { name: w("Explain it in your own words") })).toBeVisible();
    await right("explain");
  });

for (const { value: to, label } of LANGUAGES)
  test(`keeps every button of the bar in the narrowest window, in ${label}`, async () => {
    const w = (text: string, ...args: (string | number)[]) => {
      if (!(text in WORDS.zh.interface)) throw new Error(`the interface has no text "${text}"`);
      return tIn(to, text, ...args);
    };
    const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
    await writeFile(join(user, "settings.json"), JSON.stringify({ language: to }));
    app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_LANGUAGE: tagOf(to), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
    const win = await app.firstWindow();
    win.setDefaultTimeout(8000);
    const [narrowest, height] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getMinimumSize());
    const width = (to: number) => app!.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0]!.setContentSize(a!, b!), [to, height!]);
    const book = win.locator(".doc").getByText("two-pages", { exact: true });
    const right = async (name: string) => {
      await shot(win, `${to}-narrow-${name}`);
      await expect.poll(() => cutOff(win), { message: name, timeout: 2000 }).toEqual([]);
    };
    for (const n of [1, 2]) {
      await win.getByRole("button", { name: w("Add file") }).click();
      await expect(book).toHaveCount(n);
    }
    await win.evaluate(`window.app.library.list().then((all) => window.app.collection.create("Both", all.map((d) => d.id)))`);
    await width(narrowest!);
    await win.reload();
    await right("library");
    await win.getByRole("button", { name: w("Background sound"), exact: true }).click();
    const panel = win.getByRole("dialog", { name: w("Background sound") });
    await expect(panel).toBeVisible();
    await shot(win, `${to}-narrow-sound`);
    // A name longer than its column lies over the slider beside it, and a heading too long pushes the buttons out.
    expect.soft(await win.evaluate(`[document.querySelector(".sound"), ...document.querySelectorAll(".sound-row > span, .sound-top > *, .sound-foot > *")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText.slice(0, 40))`), "sound").toEqual([]);
    await win.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);

    // The most there is ever in it: a document of some pages, with a way back to the one the reader came from.
    await book.first().click();
    await win.getByRole("button", { name: w("Page {0} of {1}: contents", 1, 2) }).click();
    await win.getByLabel(w("Go to page")).fill("2");
    await win.keyboard.press("Enter");
    const wayBack = win.getByRole("button", { name: w("Back to page {0}", 1) });
    await expect(wayBack).toBeVisible();
    await right("reader");
    // What was left out can still be told by its name, and is there again as soon as there is room.
    await expect(win.getByRole("button", { name: w("Library"), exact: true })).toBeVisible();
    await expect(win.getByRole("button", { name: w("Question map"), exact: true })).toBeVisible();
    await width(1500);
    for (const whole of [w("Library"), w("Question map"), w("Back to page {0}", 1), w("Ask a question")]) await expect(win.locator(".bar").getByText(whole, { exact: true }).first()).toBeVisible();
    await width(narrowest!);
    await win.getByRole("button", { name: w("Library"), exact: true }).click();

    await win.getByText("Both", { exact: true }).click();
    await expect(win.getByRole("button", { name: w("Rename"), exact: true })).toBeVisible();
    await right("collection");
  });

/** Sixty letters, the most a folder's name has: more than any line of the narrowest window has room for beside what else stands in it. */
const LONG = "A folder with a name of sixty letters, to see where it goes!";
const WORDY = "A document whose title is long enough to reach the end of its row and to go on from there";

/** Where everything read in the rows stands, within its row: none of it may move when a row is pointed at. */
const rowsAsRead = (win: Page) =>
  win.evaluate(`[...document.querySelectorAll(".docs .row")].map((row) => {
    const at = row.getBoundingClientRect();
    return [row.offsetTop, row.offsetHeight, ...[...row.querySelectorAll(".title, .name, .attached, .count:not(.none-yet), .run i:first-child")].flatMap((el) => {
      const b = el.getBoundingClientRect();
      return [Math.round((b.left - at.left) * 10), Math.round((b.top - at.top) * 10), Math.round(b.width * 10)];
    })].join(",");
  })`) as Promise<string[]>;

/** What is wrong with the row pointed at: its actions may not leave it, lie over its name, what is said under it or its books, or be out of a press's reach. */
const rowFaults = (win: Page, n: number) =>
  win.evaluate(`(() => {
    const row = document.querySelectorAll(".docs .row")[${n}];
    const doings = row.querySelector(":scope > .doings");
    const [r, d] = [row.getBoundingClientRect(), doings.getBoundingClientRect()];
    const out = [];
    if (getComputedStyle(doings).opacity !== "1") out.push("its actions are not shown");
    if (row.scrollWidth > row.clientWidth) out.push("it is wider than its room");
    if (d.right > r.right + 0.5 || d.left < r.left - 0.5) out.push("its actions leave it");
    for (const part of [".title", ".what", ".name", ".run"]) {
      const el = row.querySelector(part);
      if (el && el.getBoundingClientRect().right > d.left + 0.5) out.push(part + " runs under its actions");
    }
    for (const b of doings.querySelectorAll("button")) {
      const at = b.getBoundingClientRect();
      if (!b.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2))) out.push("a press would not reach: " + (b.getAttribute("aria-label") ?? b.innerText));
    }
    return out;
  })()`) as Promise<string[]>;

/** What is wrong with the rows while documents are ticked: a row's box, name, books and arrow stand one after another within it. */
const tickFaults = (win: Page) =>
  win.evaluate(`(() => {
    const out = [];
    [...document.querySelectorAll(".lists .row")].forEach((row, i) => {
      if (row.scrollWidth > row.clientWidth + 1) out.push("row " + i + " is wider than its room");
      const parts = row.classList.contains("group") ? ["input[type=checkbox]", ".name", ".run", ".topic svg"] : ["input[type=checkbox]", ".book", ".title"];
      const boxes = parts.map((part) => row.querySelector(part)?.getBoundingClientRect());
      boxes.forEach((b, j) => {
        if (!b) out.push("row " + i + " has no " + parts[j]);
        else if (j && boxes[j - 1] && b.left < boxes[j - 1].right - 0.5) out.push("row " + i + ": " + parts[j] + " lies over " + parts[j - 1]);
      });
      if (boxes.at(-1) && boxes.at(-1).right > row.getBoundingClientRect().right + 0.5) out.push("row " + i + ": " + parts.at(-1) + " leaves the row");
    });
    return out;
  })()`) as Promise<string[]>;

/** What is wrong with the line of the library's name: what stands at its end may not leave it, lie over the name or be cut, and the way back stays in sight. */
const lineFaults = (win: Page) =>
  win.evaluate(`(() => {
    const out = [];
    const line = document.querySelector(".library header");
    const [l, name, tools] = [line.getBoundingClientRect(), line.querySelector("h1").getBoundingClientRect(), line.querySelector(".tools")];
    if (line.scrollWidth > line.clientWidth + 1) out.push("the line is wider than its room");
    if (name.right > tools.getBoundingClientRect().left + 0.5) out.push("the name runs under what stands at the line's end");
    if (tools.getBoundingClientRect().right > l.right + 0.5) out.push("what stands at the line's end runs out of it");
    let last = null;
    for (const el of tools.children) {
      const b = el.getBoundingClientRect();
      const said = (el.innerText || el.placeholder || el.tagName).trim().slice(0, 40);
      if (el.scrollWidth > el.clientWidth + 1 && !el.matches("select, input")) out.push("cut: " + said);
      if (last && b.left < last.right - 0.5) out.push("lies over what is before it: " + said);
      if (b.top < l.top - 0.5 || b.bottom > l.bottom + 0.5) out.push("taller than the line: " + said);
      last = b;
    }
    const up = line.querySelector("h1 .up");
    if (up && up.getBoundingClientRect().width < 20) out.push("the way back is out of sight");
    return out;
  })()`) as Promise<string[]>;

/** The words a field shows before anything is typed or chosen in it (its hint, or the first of its list), if they are longer than the field has room for: written out in the field's own letters, and measured. */
const fieldFaults = (win: Page, field: string) =>
  win.evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(field)});
    const words = field.placeholder ?? field.selectedOptions[0].textContent;
    const style = getComputedStyle(field);
    const written = document.createElement("span");
    written.textContent = words;
    written.style.cssText = "position: absolute; visibility: hidden; white-space: pre; font: " + style.font + "; letter-spacing: " + style.letterSpacing;
    document.body.append(written);
    const needs = written.getBoundingClientRect().width;
    written.remove();
    const has = field.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    return needs > has ? ["“" + words + "” needs " + Math.round(needs) + "px and has " + Math.round(has) + "px"] : [];
  })()`) as Promise<string[]>;

/** What is wrong with the find box's hint: it says all that it looks through wherever there is room for that, and only that it finds where there is not. Measured as fieldFaults does. */
const hintFaults = (win: Page, all: string, least: string) =>
  win.evaluate(`(() => {
    const field = document.querySelector(".find .line");
    const style = getComputedStyle(field);
    const written = document.createElement("span");
    written.textContent = ${JSON.stringify(all)};
    written.style.cssText = "position: absolute; visibility: hidden; white-space: pre; font: " + style.font + "; letter-spacing: " + style.letterSpacing;
    document.body.append(written);
    const needs = written.getBoundingClientRect().width;
    written.remove();
    const has = field.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    const right = needs <= has ? ${JSON.stringify(all)} : ${JSON.stringify(least)};
    return field.placeholder === right ? [] : ["it says “" + field.placeholder + "”, and “" + ${JSON.stringify(all)} + "” needs " + Math.round(needs) + "px and has " + Math.round(has) + "px"];
  })()`) as Promise<string[]>;

/** What is wrong with the line of the find box: what stands beside the box may not leave the line, lie over what is before it or be cut. */
const findFaults = (win: Page) =>
  win.evaluate(`(() => {
    const out = [];
    const line = document.querySelector(".library .find");
    const l = line.getBoundingClientRect();
    if (line.scrollWidth > line.clientWidth + 1) out.push("the line is wider than its room");
    let last = null;
    for (const el of line.querySelectorAll(":scope > input, :scope > span, :scope > button")) {
      const b = el.getBoundingClientRect();
      const said = (el.innerText || el.placeholder || el.tagName).trim().slice(0, 40);
      if (b.right > l.right + 0.5) out.push("leaves the line: " + said);
      if (last && b.left < last.right - 0.5) out.push("lies over what is before it: " + said);
      if (el.matches("button") && el.scrollWidth > el.clientWidth + 1) out.push("cut: " + said);
      last = b;
    }
    return out;
  })()`) as Promise<string[]>;

/** What is wrong with a question asked in a row's place: it keeps to the row, its parts stand one after another, and of its sentence only the name is cut. */
const askedFaults = (win: Page) =>
  win.evaluate(`(() => {
    const out = [];
    const form = document.querySelector(".docs .naming");
    const row = form.closest(".row").getBoundingClientRect();
    if (form.scrollWidth > form.clientWidth + 1) out.push("the question is wider than its row");
    let last = null;
    for (const el of form.children) {
      const b = el.getBoundingClientRect();
      const said = (el.innerText || el.placeholder || el.tagName).trim().slice(0, 40);
      if (b.right > row.right + 0.5) out.push("leaves the row: " + said);
      if (last && b.left < last.right - 0.5) out.push("lies over what is before it: " + said);
      if (el.matches("button") && el.scrollWidth > el.clientWidth + 1) out.push("cut: " + said);
      last = b;
    }
    const sentence = form.querySelector(".asked .said");
    if (sentence && sentence.scrollWidth > sentence.clientWidth + 1) out.push("the sentence runs out of its room");
    return out;
  })()`) as Promise<string[]>;

for (const { value: to, label } of LANGUAGES)
  test(`keeps the library's rows, New folder, Select and its question in their places in the narrowest window, in ${label}`, async () => {
    const w = (text: string, ...args: (string | number)[]) => {
      if (!(text in WORDS.zh.interface)) throw new Error(`the interface has no text "${text}"`);
      return tIn(to, text, ...args);
    };
    const [user, library] = [await tempDir("reading-user-"), await stock([WORDY, "Gates", "Towers", "Bridges", "Walls"])];
    await writeFile(join(user, "settings.json"), JSON.stringify({ language: to }));
    app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_LANGUAGE: tagOf(to) });
    const win = await app.firstWindow();
    win.setDefaultTimeout(8000);
    const [narrowest, height] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getMinimumSize());
    await app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0]!.setContentSize(a!, b!), [narrowest, height]);
    const right = async (name: string) => {
      await shot(win, `${to}-narrow-${name}`);
      await expect.poll(() => cutOff(win), { message: name, timeout: 2000 }).toEqual([]);
    };
    const settled = (faults: () => Promise<string[]>, when: string) => expect.poll(faults, { message: when, timeout: 2000 }).toEqual([]);
    // A folder of the reader's own with the longest name there is, a collection with a long one, and a document with one.
    await expect(win.locator("button.doc")).toHaveCount(5);
    await win.evaluate(`window.app.library.list().then((all) => Promise.all([window.app.topics.move([all[1].id, all[2].id], { name: ${JSON.stringify(LONG)} }), window.app.collection.create("A collection whose name is long enough to reach the end of its row and further", [all[3].id, all[4].id])]))`);
    await win.reload();
    await expect(win.locator(".topics .row")).toHaveCount(1);
    await expect(win.locator(".topics .name")).toHaveText(LONG);
    await right("folders");
    // Beside New folder and Select, the find box says all that it looks through where there is room for that, and otherwise only that it finds: its hint is never cut.
    const hint = () => win.getByRole("searchbox", { name: w("Find") }).getAttribute("placeholder");
    const all = w("Find in folders, titles, texts and your questions");
    await settled(() => fieldFaults(win, ".find .line"), "the find box's hint");
    await settled(() => hintFaults(win, all, w("Find")), "what the find box's hint says");
    await settled(() => findFaults(win), "the line of the find box");
    // In a window as wide as the app opens the first time there is room for all of it in most languages, English and Chinese among them.
    await app.evaluate(({ BrowserWindow }, b) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, b!), height);
    await settled(() => hintFaults(win, all, w("Find")), "what the find box's hint says in a wide window");
    await settled(() => fieldFaults(win, ".find .line"), "the find box's hint in a wide window");
    if (to === "en" || to === "zh") expect(await hint(), "the find box's hint in a wide window").toBe(all);
    await app.evaluate(({ BrowserWindow }, [a, b]) => BrowserWindow.getAllWindows()[0]!.setContentSize(a!, b!), [narrowest, height]);
    await settled(() => hintFaults(win, all, w("Find")), "what the find box's hint says, back in the narrowest window");
    await settled(() => fieldFaults(win, ".find .line"), "the find box's hint, back in the narrowest window");

    // Each row pointed at in turn: what can be done with it comes at its end, over nothing that is read, and nothing moves.
    const rows = win.locator(".docs .row");
    const read = await rowsAsRead(win);
    expect(read).toHaveLength(5);
    for (let n = 0; n < read.length; n++) {
      await rows.nth(n).hover();
      await settled(() => rowFaults(win, n), `row ${n} pointed at`);
      expect(await rowsAsRead(win), `rows with row ${n} pointed at`).toEqual(read);
      if (n === 1) await shot(win, `${to}-narrow-folder-row`);
    }
    await win.mouse.move(1, 1);

    // Each thing that can be done with a row, asked in its place: the row keeps the height it had and nothing under it moves.
    // A sentence that needs more lines than the row had has them, and what is under it is lower by just as much.
    const rest = await rowsStanding(win);
    const sheet = rest.length - 1;
    for (let n = 0; n < read.length; n++) {
      const actions = await rows.nth(n).locator(".doings button.quiet").count();
      expect(actions, `what can be done with row ${n}`).toBeGreaterThan(1);
      for (let i = 0; i < actions; i++) {
        await rows.nth(n).hover();
        await rows.nth(n).locator(".doings button.quiet").nth(i).click();
        const asked = rows.nth(n).locator(":scope > .naming, :scope > .leaving");
        await expect(asked).toBeVisible();
        const needs = (await asked.boundingBox())!.height;
        const now = await rowsStanding(win);
        const more = Math.max(0, needs - rest[n]![1]!);
        // The sheet grows with its lists only as far as the window lets it.
        const grown = now[sheet]![1]! - rest[sheet]![1]!;
        const fault = (k: number) => (k === sheet ? Math.max(0, -grown, grown - more) : Math.abs(now[k]![0]! - rest[k]![0]! - (k > n ? more : 0)) + Math.abs(now[k]![1]! - rest[k]![1]! - (k === n ? more : 0)));
        expect(rest.map((_, k) => (fault(k) > 0.5 ? `row ${k}: ${now[k]} was ${rest[k]}` : null)).filter(Boolean), `row ${n}, action ${i} asked in its place (it needs ${needs}px, the row had ${rest[n]![1]}px)`).toEqual([]);
        // A field and its buttons are one line, and no row here is shorter than that.
        if (await rows.nth(n).locator(":scope > .naming").count()) expect(more, `row ${n}, action ${i}: a line of fields in a row of ${rest[n]![1]}px`).toBe(0);
        await win.keyboard.press("Escape");
        await expect(asked).toHaveCount(0);
      }
    }
    expect(await rowsStanding(win), "the rows once nothing is asked").toEqual(rest);
    await win.mouse.move(1, 1);

    // Asked in a document's own row where it is to go: the question keeps to the row, and the list says whole what it is for.
    await rows.nth(2).hover();
    await rows.nth(2).getByRole("button", { name: w("Move {0}", WORDY), exact: true }).click();
    const asked = win.locator(".docs .naming");
    await expect(asked).toBeVisible();
    await settled(() => askedFaults(win), "the question in a row");
    await settled(() => fieldFaults(win, ".docs .naming select"), "the folder list in a row");
    await shot(win, `${to}-narrow-asked`);
    // Untouched, it is put away by a press elsewhere.
    await win.locator(".library h1").click();
    await expect(asked).toHaveCount(0);

    // How many were found is said between the find box and Select: Select stays where it is, and nothing is pushed out of the window.
    const selectAt = () => win.evaluate(`(() => { const r = document.querySelector(".find .sel").getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10)); })()`);
    const stood = await selectAt();
    const find = win.getByRole("searchbox", { name: w("Find") });
    await find.fill("Gates");
    await expect(win.locator(".find .tally")).toHaveText(w("{0} of {1}", 1, 5));
    expect(await selectAt(), "Select beside the count of what was found").toEqual(stood);
    await settled(() => findFaults(win), "the line of the find box with the count");
    await right("found");
    await find.fill("");
    await expect(win.locator(".find .tally")).toHaveCount(0);

    // A new folder is named in the first row of the folders: the lines above do not move, the field says whole what to type, and its buttons are whole.
    const above = await standing(win);
    await win.getByRole("button", { name: w("New folder"), exact: true }).click();
    const named = win.locator(".topics .naming");
    await expect(named).toBeVisible();
    await unmoved(win, above, "while a new folder is named");
    await settled(() => askedFaults(win), "the new folder's name asked");
    await settled(() => fieldFaults(win, ".topics .naming input"), "the hint for the new folder's name");
    await right("naming");
    await win.keyboard.press("Escape");
    await expect(named).toHaveCount(0);

    // Select is pressed: nothing moves, and what stands in the line of the library's name fits there.
    const before = await standing(win);
    const select = win.getByRole("button", { name: w("Select"), exact: true });
    expect(await win.evaluate(`Math.abs(document.querySelector(".find .sel").getBoundingClientRect().right - [...document.querySelectorAll(".library header .tools > *")].at(-1).getBoundingClientRect().right)`), "Select ends where the buttons above it end").toBeLessThanOrEqual(0.5);
    await select.click();
    await expect(win.locator(".library header[data-selecting]")).toBeVisible();
    await unmoved(win, before, "once Select is pressed");
    await settled(() => lineFaults(win), "the line once Select is pressed");
    await settled(() => tickFaults(win), "the rows with their boxes");
    // The folder opened out where it stands, and one of the others ticked.
    await win.locator(".row.group .topic").click();
    await expect(win.locator(".row.inside")).toHaveCount(2);
    await win.locator(".lists .row:not(.group):not(.inside) input[type=checkbox]").first().check();
    await unmoved(win, before, "with one ticked");
    await settled(() => lineFaults(win), "the line with one ticked");
    await settled(() => tickFaults(win), "the rows with a folder opened out");
    // While documents are ticked the button says Cancel, where it said Select.
    expect(await selectAt(), "Cancel where Select stood").toEqual(stood);
    await settled(() => findFaults(win), "the line of the find box while documents are ticked");
    await right("select");
    // Asked where it is to go.
    await win.locator(".library header .tools").getByRole("button", { name: w("Move"), exact: true }).click();
    const where = win.locator(".library header form.tools");
    await expect(where).toBeVisible();
    await unmoved(win, before, "asked where");
    await settled(() => lineFaults(win), "the line asked where");
    await settled(() => fieldFaults(win, ".library header form.tools select"), "the folder list in the line");
    await right("moving");
    // Given up one after the other: the question first, then the ticking.
    await win.keyboard.press("Escape");
    await expect(where).toHaveCount(0);
    await expect(win.locator(".library header[data-selecting]")).toBeVisible();
    await win.keyboard.press("Escape");
    await expect(win.locator(".library header[data-selecting]")).toHaveCount(0);
    await expect(select).toBeFocused();
    await unmoved(win, before, "once Select is left");

    // In the folder itself its name takes two lines; while its documents are ticked it is cut to one, and the line stays as tall.
    await win.locator(".topics .topic").click({ position: { x: 24, y: 12 } });
    await expect(win.locator(".library h1 .up")).toBeVisible();
    const inside = await standing(win);
    await select.click();
    await expect(win.locator(".library header[data-selecting]")).toBeVisible();
    await unmoved(win, inside, "in the folder, once Select is pressed");
    await settled(() => lineFaults(win), "the line in the folder");
    await win.locator(".lists input[type=checkbox]").first().check();
    await win.locator(".library header .tools").getByRole("button", { name: w("Move"), exact: true }).click();
    await expect(where).toBeVisible();
    await unmoved(win, inside, "in the folder, asked where");
    await settled(() => lineFaults(win), "the line in the folder, asked where");
    await settled(() => fieldFaults(win, ".library header form.tools select"), "the folder list in the line, in the folder");
    await right("folder-moving");
  });
