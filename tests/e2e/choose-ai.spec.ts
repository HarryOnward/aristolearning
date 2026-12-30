import { expect, test, type ElectronApplication } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { LANGUAGES } from "../../src/shared/i18n";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication | undefined;
test.afterEach(async () => {
  await app?.close().catch(() => {});
  app = undefined;
});

test("which AI answers is chosen as the app opens, kept, and changed from the library", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  const outside = join(user, "opened.txt");
  const env = { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_OUTSIDE: outside };
  app = await launch(user, env);
  let win = await app.firstWindow();
  const card = win.getByRole("dialog", { name: "Who answers your questions?" });
  await expect(card).toBeVisible();
  // What lies behind it cannot be reached while it is asked.
  expect(await win.evaluate("document.querySelector('.library').closest('[inert]') !== null")).toBe(true);

  // However much there is to say of one, the names stay where they are.
  const stands = async () => (await card.getByRole("button", { name: "Claude" }).boundingBox())!.y;
  await expect(card.getByText("Ready on this computer.")).toBeVisible();
  const first = await stands();
  await card.getByRole("button", { name: "Kimi" }).click();
  await expect(card.getByRole("combobox", { name: "Account" })).toHaveValue("kimi.com");
  expect(await stands()).toBeCloseTo(first, 0); // it may still be settling as it comes in

  await card.getByRole("button", { name: "ChatGPT" }).click();
  await card.getByRole("button", { name: "Sign in" }).click();
  await expect(card.getByText("Continue in your browser.")).toBeVisible();
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-signing.png` });
  // Nothing more is asked of the reader: once they have, it goes on.
  await expect(card.getByRole("button", { name: "Start reading" })).toBeVisible();
  await card.getByRole("button", { name: "Gemini" }).click();
  await card.getByRole("link", { name: "How to install it" }).click();
  await expect.poll(() => readFile(outside, "utf8").catch(() => "")).toBe("https://example.org/");
  // One the app can have installed says what comes from where, and goes on to signing in.
  await card.getByRole("button", { name: "Grok" }).click();
  await expect(card.getByText("can be installed from x.ai, about 180 MB")).toBeVisible();
  await card.getByRole("button", { name: "Install" }).click();
  await expect(card.getByText("It is being installed in the window that has opened.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Sign in" })).toBeVisible();
  await card.getByRole("button", { name: "Claude" }).click();
  await card.getByRole("button", { name: "Start reading" }).click();
  await expect(card).toHaveCount(0);
  await expect(win.getByRole("button", { name: "Answers by Claude, change" })).toBeVisible();
  // It stands in its own corner and leaves the painting's name alone.
  const [answers, painting] = [(await win.locator(".answers-by").boundingBox())!, (await win.locator(".painting-name:not(.answers-by)").boundingBox())!];
  expect(answers.x + answers.width).toBeLessThan(painting.x);
  const note = (await win.getByRole("button", { name: "Background sound" }).boundingBox())!;
  expect(note.x + note.width).toBeLessThan(answers.x);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-corner.png` });
  // Nor do the two names meet in the smallest window, whichever painting it is.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(900, 600));
  await expect.poll(() => win.evaluate("innerWidth")).toBe(900);
  const [left, right] = [(await win.locator(".answers-by").boundingBox())!, (await win.locator(".painting-name:not(.answers-by)").boundingBox())!];
  expect(left.x + left.width).toBeLessThan(right.x);
  expect(right.y + right.height).toBeCloseTo(left.y + left.height, 0);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-corner-small.png` });

  // It answers.
  await win.getByRole("button", { name: "Add file" }).click();
  await win.getByRole("button", { name: /^two-pages/i }).first().click();
  await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").click({ clickCount: 3 });
  await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Ask" }).click();
  await win.getByRole("textbox").fill("What is this?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect.poll(async () => JSON.stringify(await win.evaluate("window.app.library.list().then((d) => window.app.doc.record(d[0].id))"))).toContain('"provider":"claude"');
  await app.close();

  app = await launch(user, env);
  win = await app.firstWindow();
  await expect(win.getByRole("button", { name: "Answers by Claude, change" })).toBeVisible();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await win.getByRole("button", { name: "Answers by Claude, change" }).click();
  if (process.env["SHOT"]) {
    await win.waitForTimeout(500);
    await win.screenshot({ path: `${process.env["SHOT"]}-change.png` });
  }
  await expect(win.getByRole("button", { name: "Use Claude" })).toBeVisible();
  await win.keyboard.press("Escape");
  await expect(win.getByRole("dialog")).toHaveCount(0);
});

test("which model answers is the AI's own choice until the reader makes one, which is kept", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  const env = { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes" };
  app = await launch(user, env);
  let win = await app.firstWindow();
  let model = win.getByRole("combobox", { name: "Model" });
  await expect(model.locator("option:checked")).toHaveText("Default (Quick)");
  await model.selectOption({ label: "Careful" });
  if (process.env["SHOT"]) {
    await win.waitForTimeout(500);
    await win.screenshot({ path: `${process.env["SHOT"]}-model.png` });
  }
  await win.getByRole("button", { name: "Start reading" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await app.close();

  app = await launch(user, env);
  win = await app.firstWindow();
  await win.getByRole("button", { name: "Answers by Claude, change" }).click();
  model = win.getByRole("combobox", { name: "Model" });
  await expect(model.locator("option:checked")).toHaveText("Careful");
});

test("a newer version is spoken of in the library's corner, and got from there", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  const outside = join(user, "opened.txt");
  app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes", READING_APP_OUTSIDE: outside, READING_APP_UPDATE: '{"version":"0.2.0","how":"download"}' });
  const win = await app.firstWindow();
  // Not while the reader is being asked something else.
  await expect(win.getByRole("dialog")).toBeVisible();
  await expect(win.getByText("Version 0.2.0 is out.")).toHaveCount(0);
  await win.getByRole("button", { name: "Start reading" }).click();
  await expect(win.getByText("Version 0.2.0 is out.")).toBeVisible();
  const [news, answers] = [(await win.locator(".new-version").boundingBox())!, (await win.locator(".answers-by").boundingBox())!];
  expect(news.y + news.height).toBeLessThan(answers.y);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-version.png` });
  await win.getByRole("button", { name: "Download" }).click();
  await expect.poll(() => readFile(outside, "utf8").catch(() => "")).toBe("https://aristolearning.app/#get");
});

test("put off as the app opens, it is chosen in the document, and the library knows", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  const card = win.getByRole("dialog", { name: "Who answers your questions?" });
  await card.getByRole("button", { name: "Not now" }).click();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.getByRole("button", { name: /^two-pages/i }).first().click();
  await expect(win.locator('[data-page="1"] .textLayer').getByText("Alpha page one")).toBeVisible();

  // Whoever only reads and marks is not asked again, and nothing lies on the page or on the notebook.
  const offer = win.getByRole("button", { name: "Choose an AI" });
  await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").click({ clickCount: 3 });
  await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Highlight" }).first().click();
  await win.keyboard.press("Escape");
  await win.getByRole("button", { name: /^Notebook/ }).click();
  await win.locator(".leaf").getByRole("button", { name: "Export" }).click({ timeout: 3000 });
  await expect(offer).toHaveCount(0);
  await win.keyboard.press("Escape");
  await win.getByRole("button", { name: /^Notebook/ }).click();
  await expect(win.locator(".leaf")).toHaveCount(0);
  // In Explain, where it is needed, it is said once.
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(win.getByText("No AI has been chosen yet.").filter({ visible: true })).toHaveCount(1);
  await win.getByRole("button", { name: "Read", exact: true }).click();

  await win.getByRole("button", { name: "Ask a question" }).click();
  await offer.click();
  // In the middle of the window, whatever it was opened from.
  const [box, size] = [(await card.boundingBox())!, (await win.evaluate("({ w: innerWidth, h: innerHeight })")) as { w: number; h: number }];
  expect(Math.abs(box.x + box.width / 2 - size.w / 2)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - size.h / 2)).toBeLessThan(2);
  await card.getByRole("button", { name: "Start reading" }).click();
  await expect(card).toHaveCount(0);
  await expect(offer).toHaveCount(0);

  await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").click({ clickCount: 3 });
  await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Ask" }).click();
  await win.getByRole("textbox").fill("What is this?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.getByText("Fake answer to: What is this?")).toBeVisible();
  await win.getByRole("button", { name: "Library" }).click();
  await expect(win.getByRole("button", { name: "Answers by Claude, change" })).toBeVisible();
});

test("asked on the map with no AI chosen, the question waits while one is chosen", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Not now" }).click();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.getByRole("button", { name: /^two-pages/i }).first().click();
  await win.getByRole("button", { name: "Question map" }).click();
  const box = win.getByPlaceholder("Ask about the text");
  await box.fill("What is this?");
  await win.getByRole("button", { name: "Send" }).click();
  await win.getByRole("button", { name: "Choose an AI" }).click();
  await win.getByRole("button", { name: "Start reading" }).click();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await expect(box).toHaveValue("What is this?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.getByRole("region", { name: "What is this?" }).getByText("Fake answer to: What is this?")).toBeVisible();
});

for (const { value, tag } of LANGUAGES)
  test(`says in ${value} what codex has to do with ChatGPT, all of it on the card in the smallest window`, async () => {
    const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
    app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fakes", READING_APP_LANGUAGE: tag });
    const win = await app.firstWindow();
    await win.locator(".chooser").waitFor();
    await app.evaluate(({ BrowserWindow, ipcMain }) => {
      ipcMain.removeHandler("providers:check");
      ipcMain.handle("providers:check", (_e, id) => ({ ok: true, value: id === "chatgpt" ? { state: "missing", home: "https://example.org/", install: { program: "codex", from: "chatgpt.com", megabytes: 210 } } : { state: "ready" } }));
      BrowserWindow.getAllWindows()[0]!.setContentSize(900, 600);
    });
    await win.reload(); // it has asked already as it opened
    // The first card asks for the language, where that is not known yet.
    const tongue = win.locator(".chooser:not(.of-ais) button").first();
    const card = win.locator(".chooser.of-ais");
    await expect(tongue.or(card)).toBeVisible();
    if (!(await card.isVisible())) await win.locator(`.chooser [lang="${tag}"]`).first().click();
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "ChatGPT" }).click();
    await expect(card.locator(".state b")).toHaveText("codex");
    await expect(card.locator(".state")).toContainText("chatgpt.com");
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-codex-${value}.png` });
    const box = (await card.boundingBox())!;
    if (process.env["SHOT"]) console.log(value, Math.round(box.y), Math.round(box.height));
    expect(box.y + box.height).toBeLessThanOrEqual(600);
  });
