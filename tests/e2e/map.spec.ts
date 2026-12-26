import { expect, test } from "@playwright/test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

test("the question map: questions are placed as they are answered, go deeper from the map, can be moved, and are kept", async () => {
  const library = await tempDir("reading-lib-");
  const user = await tempDir("reading-user-");
  const env = { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fake", READING_APP_SPEECH: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") };
  // A tone in place of a microphone.
  const microphone = ["--use-fake-device-for-media-stream"];
  let app = await launch(user, env, microphone);
  let win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByRole("textbox").fill("What is it?");
  await win.keyboard.press("Enter");

  // Beside the page, the question that goes one level deeper is offered. One press asks it, under the first.
  // A press as it appears was on its way to something else, and is not taken for one on it.
  const further = win.getByRole("button", { name: "Why does answer 1 hold?" });
  await further.click();
  await expect(win.locator(".follow-up")).toHaveCount(0);
  await win.waitForTimeout(700);
  await further.click();
  await expect(win.getByRole("button", { name: "Why does answer 1.1 hold?" })).toBeVisible();

  await win.getByRole("button", { name: "Question map" }).click();
  const points = win.getByRole("list", { name: "Questions, each with its depth" }).getByRole("button");
  const flag = (question: string) => points.filter({ hasText: question });
  const at = async (question: string) => (await flag(question).locator(".mark").boundingBox())!;
  await expect(points).toHaveCount(2);
  await expect(win.locator(".page").first()).toBeHidden();
  const [first, second] = [await at("What is it?"), await at("Why does answer 1 hold?")];
  expect(second.y).toBe(first.y);
  expect(second.x).toBeGreaterThan(first.x + 100);

  // Down to basic facts, where nothing further is offered. Each is asked at one press and opened.
  await flag("Why does answer 1 hold?").click();
  for (const n of ["1.1", "1.2"]) await win.getByRole("list", { name: "Questions that could be asked next" }).getByRole("button", { name: `Ask this: Why does answer ${n} hold?` }).click();
  await expect(points).toHaveCount(4);
  await expect(flag("Why does answer 1.2 hold?")).toHaveAccessibleName("Why does answer 1.2 hold? Basic facts, asked about: Why does answer 1.1 hold?");
  const open = win.getByRole("region", { name: "Why does answer 1.2 hold?" });
  await expect(open).toContainText("Fake answer to: Why does answer 1.2 hold?");
  await expect(win.getByRole("button", { name: /^Ask this/ })).toHaveCount(0);

  // The reader says it in their own words, partly aloud, and sees what the answer rests on.
  await open.getByRole("button", { name: "In your own words" }).click();
  const words = open.getByRole("textbox", { name: "Say it in your own words" });
  await words.fill("Because of the rule,");
  // The field and what goes with it are in sight, however long the answer is.
  await expect(open.getByRole("button", { name: "Speak" })).toBeInViewport({ ratio: 1 });
  await open.getByRole("button", { name: "Speak" }).click();
  await expect(open.getByRole("button", { name: "Finish recording" })).toBeInViewport({ ratio: 1 });
  await win.waitForTimeout(1300);
  await open.getByRole("button", { name: "Finish recording" }).click();
  await expect(words).toHaveValue(/^Because of the rule, \S/);
  await open.getByRole("button", { name: "Compare with the answer" }).click();
  await expect(open.getByRole("list", { name: "What the answer rests on" }).getByRole("listitem")).toHaveText(["The first thing answer 1.3 rests on", "The second"]);
  await expect(open.locator(".remark")).toHaveText("This agrees with the answer.");
  await win.getByRole("button", { name: "Short answers" }).click();
  await expect(flag("Because of the rule,")).toHaveCount(1);
  await expect(flag("In short, answer 1.")).not.toHaveCount(0);
  await win.getByRole("button", { name: "Questions", exact: true }).click();

  // The reader puts the last one elsewhere: it forks off, and the line above ends where it was left.
  await win.getByRole("button", { name: "Change its place on the map" }).click();
  await win.getByRole("combobox", { name: "Asked about" }).selectOption("1");
  await expect(flag("Why does answer 1.2 hold?")).toHaveAccessibleName(/Basic facts, asked about: What is it\?$/);
  // What would go deeper from there has been asked already, so it is not offered again.
  await expect(win.getByRole("button", { name: /^Ask this/ })).toHaveCount(0);
  // It moves there, so that the reader sees where it went.
  await expect.poll(async () => (await at("Why does answer 1.2 hold?")).y).toBeGreaterThan(first.y + 40);

  // To the page and back, the same question is open.
  await win.getByRole("button", { name: "Read it on the page" }).click();
  await expect(win.locator(".page").first()).toBeVisible();
  await win.getByRole("button", { name: "Question map" }).click();
  await expect(open).toBeVisible();

  // A question of the reader's own is begun here, without being taken off the map.
  await win.getByRole("button", { name: "Ask a question" }).click();
  await expect(win.getByRole("textbox", { name: "Ask your own question" })).toBeFocused();
  await expect(win.locator(".page").first()).toBeHidden();
  await app.close();
  const dir = join(library, (await readdir(library)).find((d) => d.includes("two-pages"))!);
  const kept = await readFile(join(dir, "record.md"), "utf8");
  expect(kept).toContain("*Basic facts, asked about the answer to 1.*");
  expect(kept).toContain("**In your own words:** Because of the rule,");

  app = await launch(user, env);
  win = await app.firstWindow();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Question map" }).click();
  await expect(win.getByRole("button", { name: "Why does answer 1.2 hold? Basic facts, asked about: What is it?" })).toHaveAttribute("data-said", "true");
  await app.close();
});

test("a collection's question map: placed and asked from as a document's is, and going back from a source leads to the same question on it", async () => {
  const library = await tempDir("reading-lib-");
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  for (const n of [1, 2]) {
    await win.getByRole("button", { name: "Add file" }).click();
    await expect(win.locator("button.doc")).toHaveCount(n);
  }
  await win.getByRole("button", { name: "Select" }).click();
  for (const box of await win.getByRole("checkbox").all()) await box.check();
  await win.getByRole("button", { name: "Ask these together" }).click();
  await win.getByPlaceholder("Ask these documents").fill("How do they differ?");
  await win.keyboard.press("Enter");
  await expect(win.getByText("One level deeper")).toBeVisible();

  await win.getByRole("button", { name: "Question map" }).click();
  await expect(win.getByRole("list", { name: "Documents" })).toBeHidden();
  await win.getByRole("button", { name: "Questions", exact: true }).click();
  await win.getByRole("region", { name: "Where you left off" }).getByRole("button", { name: "Ask this: Why does answer 1 hold?" }).click();
  const point = win.getByRole("button", { name: "Why does answer 1 hold? How it works, asked about: How do they differ?" });
  await expect(point).toBeVisible();
  const open = win.getByRole("region", { name: "Why does answer 1 hold?" });
  await open.getByRole("button", { name: "two-pages, page 2" }).click();
  await expect(win.locator('[data-page="2"]')).toBeInViewport();

  await win.getByRole("button", { name: "Back to the answer" }).click();
  await expect(open).toContainText("Fake answer to: Why does answer 1 hold?");
  await expect(point).toHaveAttribute("aria-pressed", "true");
  await open.getByRole("button", { name: "Read it in the list" }).click();
  await expect(win.getByRole("list", { name: "Documents" })).toBeVisible();
  await expect(win.locator(".questions > li").first()).toContainText("Fake answer to: How do they differ?");
  await app.close();

  const [col] = await readdir(join(library, "collections"));
  expect(await readFile(join(library, "collections", col!, "record.md"), "utf8")).toContain("*What the texts say.*");
});

test("a question as long as what one says aloud takes no more room on the map than three lines", async () => {
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PROVIDER: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click();
    await win.getByRole("button", { name: "Ask a question" }).click();
    const long = `So let me say it again. ${"The one thing rests on the other, and that rests on a third. ".repeat(6)}Is that right?`;
    await win.getByRole("textbox").fill(long);
    await win.keyboard.press("Enter");
    await win.getByRole("button", { name: "Question map" }).click();
    const words = win.getByRole("list", { name: "Questions, each with its depth" }).locator(".words");
    await expect(words).toHaveCount(1);
    await expect.poll(async () => (await words.boundingBox())?.height ?? Infinity).toBeLessThanOrEqual(3 * 22.4 + 1);
    // All of it is where the question is open.
    await words.click();
    await expect(win.getByRole("region", { name: "So let me say it again." }).getByRole("heading", { level: 2 })).toHaveText(long);
  } finally {
    await app.close();
  }
});

test("the words on the map are of one size that goes with its width, whole at any size of window and of print", async () => {
  const library = await tempDir("reading-lib-");
  const folder = await tempDir("reading-doc-");
  const file = join(folder, "Networks.md");
  const said = "The first and the last of a hundred measurements were taken by the same person with the same instrument. ".repeat(12);
  await writeFile(file, ["Introduction", "Results", "Discussion", "STAR★Methods", "Acknowledgements"].reduce((all, h) => `${all}\n\n## ${h}\n\n${said}`, "# Networks"));
  const user = await tempDir("reading-user-");
  const env = { READING_APP_LIBRARY: library, READING_APP_PICK: file };
  let app = await launch(user, env);
  let win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().waitFor();
  await app.close();
  const record = join(library, (await readdir(library)).find((d) => /^\d{8}/.test(d))!, "record.json");
  const turn = (question: string, i: number, level: number, under: string | null) => ({ question, answer: "It is so.", status: "done", provider: "fake", asked: `2026-12-22T10:0${i}:00.000Z`, stands: { level, under, by: "ai" }, core: { gist: "It is so.", rests: [] } });
  const turns = [turn("How does what it learned decide which of them acts on which?", 0, 1, null), turn("Why does a linear model do here, when nothing else is linear?", 1, 2, "1"), ...["Then what is it that the third step holds back?", "So if two of them always rise together, which one is it?", "I see, so linear means only that they are added up?", "Actually, I do not see why that is the same thing."].map((q, i) => turn(q, 2 + i, 3, i === 0 ? "1.1" : `1.${i + 1}`))];
  await writeFile(record, JSON.stringify({ ...JSON.parse(await readFile(record, "utf8")), questions: [{ n: 1, anchor: null, at: { page: 1, y: 0.2 }, turns }] }));

  app = await launch(user, env);
  win = await app.firstWindow();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Text size" }).click();
  for (let i = 0; i < 3; i++) await win.getByRole("button", { name: "Larger" }).click();
  await win.keyboard.press("Escape");
  await win.getByRole("button", { name: "Question map" }).click();
  const sizes: number[] = [];
  for (const [w, h] of [[1700, 1000], [1300, 820], [1090, 760], [760, 640]] as const) {
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, h), [w, h] as const);
    await expect.poll(() => win.evaluate("innerWidth")).toBe(w);
    await win.waitForTimeout(700);
    const seen = await win.evaluate<{ sizes: string[]; cut: string[]; broken: string[]; words: string[]; keys: string; bar: string }>(`(() => {
      const all = (s) => [...document.querySelectorAll(s)];
      const head = document.querySelector(".depths").getBoundingClientRect();
      // Where a line ends inside a word, the letters on both sides of the end stand at different heights.
      const broken = (el) => {
        const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        const top = (i) => { const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1); return Math.round(r.getBoundingClientRect().top); };
        for (let i = 1; i < node.data.length; i++) if (/[a-z★]/i.test(node.data[i - 1]) && /[a-z★]/i.test(node.data[i]) && Math.abs(top(i) - top(i - 1)) > 4) return true;
        return false;
      };
      return {
        sizes: [...new Set(all(".depths span, .part, .q .words").map((el) => getComputedStyle(el).fontSize))],
        cut: all(".depths span").filter((el) => { const r = el.getBoundingClientRect(); return r.top < head.top + 4 || r.bottom > head.bottom || el.scrollWidth > el.clientWidth + 1; }).map((el) => el.textContent),
        broken: all(".depths span, .part").filter(broken).map((el) => el.textContent),
        words: all(".q[data-brief] .words").filter((el) => el.clientHeight < 1.8 * parseFloat(getComputedStyle(el).lineHeight)).map((el) => el.textContent),
        keys: getComputedStyle(document.querySelector(".map .keys")).fontSize,
        bar: getComputedStyle(document.querySelector(".bar .views button")).fontSize,
      };
    })()`);
    expect({ w, sizes: seen.sizes.length, cut: seen.cut, broken: seen.broken, words: seen.words }).toEqual({ w, sizes: 1, cut: [], broken: [], words: [] });
    expect(seen.keys).toBe(seen.bar);
    sizes.push(Number.parseFloat(seen.sizes[0]!));
  }
  // Larger print is seen on a large window, and gives way on a small one.
  expect(sizes[0]).toBeGreaterThan(sizes[1]!);
  expect(sizes[1]).toBeGreaterThan(sizes[2]!);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(13);
  await app.close();
});
