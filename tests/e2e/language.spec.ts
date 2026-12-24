import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { LANGUAGES, tagOf, tIn, WORDS, type Language } from "../../src/shared/i18n";
import { launch, tempDir } from "./helpers";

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
  await win.getByRole("button", { name: "编辑" }).click();
  await expect(win.getByText("整篇笔记")).toBeVisible();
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
