import { expect, test } from "@playwright/test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, stock, tempDir } from "./helpers";

test("the questions are written up when the reader asks for it: each statement names its questions, what was asked since is said, and it is kept and copied", async () => {
  const library = await tempDir("reading-lib-");
  const user = await tempDir("reading-user-");
  const clipboard = join(await tempDir("reading-clip-"), "copied.md");
  const env = { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_CLIPBOARD: clipboard };
  let app = await launch(user, env);
  let win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  const ask = async (question: string) => {
    await win.getByRole("button", { name: "Ask a question" }).click();
    await win.getByRole("textbox", { name: "Ask a question" }).fill(question);
    await win.keyboard.press("Enter");
    await expect(win.locator("[data-open] .slip")).toContainText(`Fake answer to: ${question}`);
  };
  await ask("What is it?");
  // One asked about the first answer, and one about something else.
  const further = win.getByRole("button", { name: "Why does answer 1 hold?" });
  await expect(further).toBeVisible();
  await win.waitForTimeout(700);
  await further.click();
  await expect(win.getByRole("button", { name: "Why does answer 1.1 hold?" })).toBeVisible();
  await ask("How big is it?");

  const book = win.getByRole("region", { name: "Notebook" });
  const open = async () => {
    await win.getByRole("button", { name: /^Notebook/ }).click();
    await expect(book).toBeVisible();
  };
  const text = book.locator(".wrap-up .text p");
  await open();
  await book.getByRole("button", { name: "Wrap-up" }).click();
  // Nothing is written until the reader asks for it.
  await expect(book.getByText("Your 3 questions and their answers, written up as one text.")).toBeVisible();
  await expect(text).toHaveCount(0);
  await book.getByRole("button", { name: "Generate" }).click();
  // What follows from an answer is read with it; each statement is followed by the number of its question.
  await expect(text).toHaveText(["Fake answer to: What is it?1 Fake answer to: Why does answer 1 hold?2", "Fake answer to: How big is it?3"]);
  await expect(book.getByText("Written from 3 questions.")).toBeVisible();
  await expect(book.getByRole("button", { name: "Refresh" })).toHaveCount(0);
  await expect(book.getByRole("button", { name: "Generate" })).toHaveCount(0);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-wrap-up.png` });

  // A number stays on the line of the words it follows, however wide the sheet is: no line begins with one.
  const apart = await win.evaluate(`(() => {
    const text = document.querySelector(".wrap-up .text"), out = [];
    for (let width = 150; width <= 400; width++) {
      text.style.width = width + "px";
      for (const number of text.querySelectorAll("button.on")) {
        // What stands before it: the last letter of the words, or the number before it.
        let before = number.previousSibling;
        while (before && before.nodeType !== 3 && before.lastChild && before.tagName !== "BUTTON") before = before.lastChild;
        const range = document.createRange();
        if (before.nodeType === 3) (range.setStart(before, before.length - 1), range.setEnd(before, before.length));
        else range.selectNode(before);
        const [a, b] = [range.getBoundingClientRect(), number.getBoundingClientRect()];
        if (Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) > 6) out.push(width + "px: " + number.textContent);
      }
    }
    text.style.width = "";
    return out;
  })()`);
  expect(apart).toEqual([]);

  // A press on a number goes to that question.
  const slip = (answer: string) => win.locator("li[data-open]").filter({ hasText: answer });
  await expect(slip("Fake answer to: What is it?")).toHaveCount(0);
  await book.getByRole("button", { name: "1 What is it?" }).click();
  await expect(slip("Fake answer to: What is it?")).toHaveCount(1);

  // One more is asked: the text stays as it was written, says so, and is written anew when the reader asks.
  await ask("Where is it?");
  if (!(await book.isVisible())) await open();
  await expect(text).toHaveCount(2);
  await expect(book.getByText("Written from 3 questions. 1 asked since.")).toBeVisible();
  await book.getByRole("button", { name: "Refresh" }).click();
  await expect(text).toHaveText(["Fake answer to: What is it?1 Fake answer to: Why does answer 1 hold?2", "Fake answer to: How big is it?3", "Fake answer to: Where is it?4"]);
  await expect(book.getByText("Written from 4 questions.")).toBeVisible();
  await expect(book.getByRole("button", { name: "Refresh" })).toHaveCount(0);

  // Copied as Markdown (into a file here, so the test leaves the real clipboard alone), it comes first.
  await book.getByRole("button", { name: "Copy as Markdown" }).click();
  await expect(book.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await readFile(clipboard, "utf8");
  expect(copied.slice(0, copied.indexOf("## Questions"))).toBe(
    "# two-pages\n\n*two-pages.pdf*\n\n## Wrap-up\n\n*Written by an AI from your questions and their answers.*\n\nFake answer to: What is it? Fake answer to: Why does answer 1 hold?\n\nFake answer to: How big is it?\n\nFake answer to: Where is it?\n\n",
  );

  // It is kept with the document, in the copy any editor can open too, and is there when the app is opened again.
  const [folder] = await readdir(library);
  expect(await readFile(join(library, folder!, "record.md"), "utf8")).toContain("## Wrap-up\n\nFake answer to: What is it? [1] Fake answer to: Why does answer 1 hold? [2]\n\nFake answer to: How big is it? [3]\n\nFake answer to: Where is it? [4]\n\n## 1. What is it?");
  await app.close();
  app = await launch(user, env);
  win = await app.firstWindow();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: /^Notebook/ }).click();
  await expect(win.getByRole("region", { name: "Notebook" }).locator(".wrap-up .text p")).toHaveCount(3);
  await expect(win.getByRole("region", { name: "Notebook" }).getByText("Written from 4 questions.")).toBeVisible();
  await app.close();
});

test("a text is shown as it is written, goes on while the document is left, and when it is called off the one there was is back", async () => {
  // Three questions, answered and in their places, of which two have been written up.
  const library = await stock(["On reading"]);
  const record = join(library, (await readdir(library))[0]!, "record.json");
  const kept = async () => JSON.parse(await readFile(record, "utf8")) as { wrapUp: { from: string[]; text: { says: string; on: string[] }[][] } };
  const asked = (n: number, question: string, answer: string) => ({ n, anchor: null, turns: [{ question, answer, status: "done", provider: "claude-code", asked: `2026-12-28T09:0${n}:00.000Z`, stands: { level: 0, under: null, by: "ai" } }] });
  const before = { text: [[{ says: "The first text, of two questions.", on: ["1", "2"] }]], from: ["1", "2"], provider: "claude-code", made: "2026-12-28T09:10:00.000Z" };
  await writeFile(record, JSON.stringify({ ...(await kept()), questions: [asked(1, "Why does one read twice?", "To see how the parts hang together."), asked(2, "What is lost at speed?", "The reasons."), asked(3, "Does it help to write?", "Yes: what cannot be written down was not understood.")], wrapUp: before }));
  const dir = await tempDir("reading-stand-in-");
  const said = async () => (await readFile(join(dir, "notes"), "utf8").catch(() => "")).split("\n").filter(Boolean);
  /** The AI may write so many of its paragraphs. */
  const go = (paragraphs: number) => writeFile(join(dir, "go"), String(paragraphs));
  // An AI that says something first, though it was told not to.
  const [one, two, three] = ["Whoever reads twice sees how the parts hang together, which the first time through is hidden behind the words. [1]", "What is lost at speed is the reasons, and with them the way back to a claim that is doubted later. [2]", "Writing shows what was not understood, as it cannot be written down. [3] So it does for slow reading what reading twice does for fast. [1, 3]"];
  await writeFile(join(dir, "reply"), ["Here is the text.", one, two, three].join("\n\n"));

  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_CLAUDE: resolve("tests/e2e/stand-in-writer.mjs"), STAND_IN_DIR: dir });
  const win = await app.firstWindow();
  const problems: string[] = [];
  win.on("pageerror", (e) => problems.push(e.message));
  const book = win.getByRole("region", { name: "Notebook" });
  const text = book.locator(".wrap-up .text p");
  const to_come = book.locator(".wrap-up .arriving > div");
  const button = (name: string) => book.locator(".wrap-up").getByRole("button", { name, exact: true });
  const open = async () => {
    await win.locator("button.doc", { hasText: "On reading" }).click();
    await win.getByRole("button", { name: /^Notebook/ }).click();
    await book.getByRole("button", { name: "Wrap-up" }).click();
    await win.waitForTimeout(500);
  };
  const shot = async (name: string) => void (process.env["SHOT"] && (await win.screenshot({ path: `${process.env["SHOT"]}-${name}.png` })));
  await open();
  await expect(text).toHaveText(["The first text, of two questions.12"]);
  const refresh = (await button("Refresh").boundingBox())!;
  const about = (await book.locator(".wrap-up .about").boundingBox())!;

  // Asked for again, the new one is waited for in the place of the one there was, and can be called off where it was asked for.
  await button("Refresh").click();
  await expect(book.getByRole("status")).toHaveText("Writing it up…");
  await expect(text).toHaveCount(0);
  await expect(to_come).toHaveCount(3);
  const cancel = (await button("Cancel").boundingBox())!;
  expect(cancel.x + cancel.width).toBeCloseTo(refresh.x + refresh.width, 0);
  expect(cancel.y).toBeCloseTo(refresh.y, 0);
  expect(await book.locator(".wrap-up .about").boundingBox()).toEqual(about);
  await expect.poll(said).toEqual(["began"]);

  // What the AI says first is not part of it. Its first paragraph is there once it is finished, and a number in it goes to its question.
  await go(1);
  await win.waitForTimeout(400);
  await expect(text).toHaveCount(0);
  await go(2);
  await expect(text).toHaveText([/^Whoever reads twice .* behind the words\.1$/]);
  await expect(to_come).toHaveCount(2);
  await expect(book.getByRole("status")).toHaveText("Writing it up…");
  await shot("wrap-up-arriving");
  expect((await kept()).wrapUp).toEqual(before);

  // The reader leaves the document: it is written on, and what there is of it is there when they are back. It was asked for once.
  await win.getByRole("button", { name: "Library" }).click();
  await expect(win.locator("button.doc")).toBeVisible();
  await go(3);
  await win.waitForTimeout(400);
  await open();
  await expect(text).toHaveCount(2);
  await expect(to_come).toHaveCount(1);
  expect(await said()).toEqual(["began"]);

  // Called off, the one there was is back, and nothing of the other is kept.
  await button("Cancel").click();
  await expect(text).toHaveText(["The first text, of two questions.12"]);
  await expect(book.getByRole("status")).toHaveCount(0);
  await expect(book.getByRole("alert")).toHaveCount(0);
  await expect.poll(said).toEqual(["began", "stopped"]);
  expect((await kept()).wrapUp).toEqual(before);

  // Asked for once more and left to come to its end, it is kept; the paragraphs that were there stay where they stood.
  await button("Refresh").click();
  await expect(text).toHaveCount(2);
  const stood = await text.first().boundingBox();
  await go(4);
  await expect(book.getByText("Written from 3 questions.", { exact: true })).toBeVisible();
  await expect(text).toHaveCount(3);
  await expect(to_come).toHaveCount(0);
  expect(await text.first().boundingBox()).toEqual(stood);
  await shot("wrap-up-written");
  await expect.poll(said).toEqual(["began", "stopped", "began", "done"]);
  const now = (await kept()).wrapUp;
  expect(now.from).toEqual(["1", "2", "3"]);
  expect(now.text.map((p) => p.map((s) => s.on))).toEqual([[["1"]], [["2"]], [["3"], ["1", "3"]]]);
  expect(problems).toEqual([]);
  await app.close();
});

test("the paragraphs that are there stay as they are set when the text grows longer than the sheet", async () => {
  const library = await stock(["On reading"]);
  const record = join(library, (await readdir(library))[0]!, "record.json");
  await writeFile(record, JSON.stringify({ ...JSON.parse(await readFile(record, "utf8")), questions: [{ n: 1, anchor: null, turns: [{ question: "Why does one read twice?", answer: "To see how the parts hang together.", status: "done", provider: "claude-code", asked: "2026-12-28T09:01:00.000Z", stands: { level: 0, under: null, by: "ai" } }] }] }));
  const dir = await tempDir("reading-stand-in-");
  const go = (paragraphs: number) => writeFile(join(dir, "go"), String(paragraphs));
  // Words of many lengths, so that a line a little narrower breaks elsewhere.
  const long = (n: number) => `Paragraph ${n}: ${"whoever reads a thing twice sees how its parts hang together, which at the first time is still hidden behind the words and the order they come in; ".repeat(3)}and so on. [1]`;
  await writeFile(join(dir, "reply"), Array.from({ length: 9 }, (_, i) => long(i + 1)).join("\n\n"));
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_CLAUDE: resolve("tests/e2e/stand-in-writer.mjs"), STAND_IN_DIR: dir });
  const win = await app.firstWindow();
  const book = win.getByRole("region", { name: "Notebook" });
  const text = book.locator(".wrap-up .text p");
  await win.locator("button.doc").click();
  await win.getByRole("button", { name: /^Notebook/ }).click();
  await book.getByRole("button", { name: "Wrap-up" }).click();
  await book.getByRole("button", { name: "Generate" }).click();
  await go(1);
  await expect(text).toHaveCount(1);
  await win.waitForTimeout(400);
  /** Where each line of the first paragraph ends, and whether there is more than the sheet can show. */
  const set = () => win.evaluate<{ ends: number[][]; more: boolean }>(`(() => {
    const p = document.querySelector(".wrap-up .text p"), words = document.createRange();
    words.selectNodeContents(p);
    let pane = p;
    while (pane && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement;
    return { ends: [...words.getClientRects()].map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round)), more: pane.scrollHeight > pane.clientHeight };
  })()`);
  const before = await set();
  expect(before.more).toBe(false);
  await go(9);
  await expect(book.getByText("Written from 1 question.", { exact: true })).toBeVisible();
  await win.waitForTimeout(400);
  expect(await set()).toEqual({ ...before, more: true });
  await app.close();
});
