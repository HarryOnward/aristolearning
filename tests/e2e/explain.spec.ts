import { expect, test } from "@playwright/test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, standInForSound, tempDir } from "./helpers";

const CORE = /^Fake|\?$/;

test("explaining a document: typed, checked against its pages, and what is missing becomes a question there", async () => {
  const library = await tempDir("reading-lib-");
  const user = await tempDir("reading-user-");
  const env = { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") };
  let app = await launch(user, env);
  let win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  // The pages are closed while the reader explains them.
  await expect(win.locator(".page").first()).toBeHidden();
  await win.getByRole("button", { name: "Type" }).click();
  const heading = win.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText(CORE);
  const box = win.getByRole("textbox", { name: "Your explanation" });
  await expect(box).toBeFocused();
  await box.fill("It has two names.");
  await win.keyboard.press("Enter");
  await expect(win.locator(".asks")).toHaveText("Why is that so?");
  await box.fill("Because each page has one. The second is Gamma.");
  await win.keyboard.press("Enter");
  await win.getByRole("button", { name: "Next" }).click();
  await box.fill("It just is.");
  await win.getByRole("button", { name: "Finish" }).click();

  const differs = win.getByRole("region", { name: "What the second page is called" });
  await expect(differs).toContainText("“The second is Gamma”");
  await differs.getByRole("button", { name: "Open page 2" }).click();
  // The passage is marked where it stands, until the reader clicks elsewhere.
  await expect(win.locator('[data-page="2"] .asked')).toBeInViewport();
  await win.locator('[data-page="2"]').click({ position: { x: 20, y: 20 } });
  await expect(win.locator(".pages .asked")).toHaveCount(0);

  await win.getByRole("button", { name: "Explain", exact: true }).click();
  const gap = win.getByRole("region", { name: "You said what, not why" });
  await gap.getByRole("button", { name: /^Why is it so/ }).click();
  await expect(win.locator(".questions > li")).toHaveCount(1);
  await expect(win.locator(".questions .answer").first()).toContainText("Fake answer to: Why is it so");
  await expect(win.locator('[data-page="1"] .asked')).toHaveCount(1);
  // It stands beside its passage.
  await expect(async () => {
    const [flag, passage] = [(await win.locator("[data-open] .flag").boundingBox())!, (await win.locator('[data-page="1"] .asked').boundingBox())!];
    expect(Math.abs(flag.y - passage.y)).toBeLessThan(60);
  }).toPass({ timeout: 3000 });
  await app.close();

  const dir = join(library, (await readdir(library)).find((d) => d.includes("two-pages"))!);
  expect(await readFile(join(dir, "record.md"), "utf8")).toContain("## In your own words");
  app = await launch(user, env);
  win = await app.firstWindow();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(win.getByRole("region", { name: "What the second page is called" })).toBeVisible();
  await app.close();
});

test("explaining aloud: what is said is written down, the listener's question is shown, nothing is said aloud, and the next question is heard too", async () => {
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PROVIDER: "fake", READING_APP_SPEECH: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await win.evaluate(standInForSound);
  await win.evaluate("window.said = 0; speechSynthesis.speak = () => { window.said++; };");
  await win.getByRole("button", { name: "Speak" }).click();
  const state = win.getByRole("status");
  await expect(state).toHaveText("Listening");
  await win.evaluate("window.talk(900)");
  await expect(state).toHaveText("Hearing you");
  await expect(win.locator(".mine")).toHaveText(/^Heard \d/, { timeout: 15_000 });
  await expect(win.locator(".asks")).toHaveText("Why is that so?");
  await expect(state).toHaveText("Listening");
  expect(await win.evaluate("window.said")).toBe(0);

  await win.getByRole("button", { name: "Next" }).click();
  await expect(win.locator(".mine")).toHaveCount(0);
  await win.evaluate("window.talk(900)");
  await expect(state).toHaveText("Hearing you");
  await win.waitForTimeout(400);
  // Finished in the middle of it: what was said so far is kept and checked.
  await win.getByRole("button", { name: "Finish" }).click();
  await expect(win.getByRole("region", { name: "You said what, not why" })).toHaveCount(2, { timeout: 15_000 });
  await app.close();
});

test("a reader who goes to the pages in the middle of explaining finds the question, their words and what they had half typed as they left them", async () => {
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PROVIDER: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await win.getByRole("button", { name: "Type" }).click();
  const heading = win.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText(CORE);
  const question = await heading.textContent();
  const box = win.getByRole("textbox", { name: "Your explanation" });
  await box.fill("It has two names.");
  await win.keyboard.press("Enter");
  await expect(win.locator(".asks")).toHaveText("Why is that so?");
  await box.fill("Because each");

  await win.getByRole("button", { name: "Read", exact: true }).click();
  await expect(win.locator(".page").first()).toBeVisible();
  // Nothing of the explaining shows over the pages.
  await expect(win.locator(".explain")).toBeHidden();

  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(win.locator(".page").first()).toBeHidden();
  await expect(heading).toHaveText(question!);
  await expect(win.locator(".mine")).toHaveText("It has two names.");
  await expect(win.locator(".asks")).toHaveText("Why is that so?");
  await expect(box).toHaveValue("Because each");
  await expect(box).toBeFocused();
  await app.close();
});

test("a check that was going on when the reader went to the pages goes on, and shows what it found once they are back, without being asked for again", async () => {
  const dir = await tempDir("reading-stand-in-");
  const notes = async () => (await readFile(join(dir, "notes"), "utf8").catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as { began?: string; done?: string; stopped?: string });
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_CLAUDE: resolve("tests/e2e/stand-in-listener.mjs"), STAND_IN_DIR: dir, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await win.getByRole("button", { name: "Type" }).click();
  const heading = win.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("What is it about?", { timeout: 15_000 });
  await win.getByRole("textbox", { name: "Your explanation" }).fill("It is about two pages, because it has two.");
  await win.keyboard.press("Enter");
  await expect(win.locator(".mine")).toHaveText("It is about two pages, because it has two.");
  await win.getByRole("button", { name: "Finish" }).first().click();
  await expect(heading).toHaveText("Comparing your words with the document…");
  await expect.poll(async () => (await notes()).filter((n) => n.began === "checking").length).toBe(1);

  await win.getByRole("button", { name: "Read", exact: true }).click();
  await expect(win.locator(".page").first()).toBeVisible();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  // It is still being compared, and says so.
  await expect(heading).toHaveText("Comparing your words with the document…");

  await win.getByRole("button", { name: "Read", exact: true }).click();
  await writeFile(join(dir, "go"), "");
  await expect.poll(async () => (await notes()).filter((n) => n.done === "checking").length).toBe(1);
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(heading).toHaveText("You explained one of the three core ideas.");
  // Compared once: nothing stopped it, and it was not begun again.
  expect((await notes()).filter((n) => n.began === "checking" || n.stopped === "checking")).toEqual([{ began: "checking" }]);
  await app.close();
});

test("a check that was going on when the reader left the document is waited for again when they open it: it says that it is comparing, shows what was found, and was asked for once", async () => {
  const dir = await tempDir("reading-stand-in-");
  const notes = async () => (await readFile(join(dir, "notes"), "utf8").catch(() => "")).split("\n").filter(Boolean).map((l) => JSON.parse(l) as { began?: string; done?: string; stopped?: string });
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_CLAUDE: resolve("tests/e2e/stand-in-listener.mjs"), STAND_IN_DIR: dir, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await win.getByRole("button", { name: "Type" }).click();
  const heading = win.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("What is it about?", { timeout: 15_000 });
  await win.getByRole("textbox", { name: "Your explanation" }).fill("It is about two pages, because it has two.");
  await win.keyboard.press("Enter");
  await expect(win.locator(".mine")).toHaveText("It is about two pages, because it has two.");
  await win.getByRole("button", { name: "Finish" }).first().click();
  await expect(heading).toHaveText("Comparing your words with the document…");
  await expect.poll(async () => (await notes()).filter((n) => n.began === "checking").length).toBe(1);

  await win.getByRole("button", { name: "Library" }).click();
  await expect(win.locator("button.doc").first()).toBeVisible();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  // It is still being compared, and says so to the reader who has come back.
  await expect(heading).toHaveText("Comparing your words with the document…");
  await expect(win.getByRole("button", { name: "Go on where you stopped" })).toHaveCount(0);

  await writeFile(join(dir, "go"), "");
  await expect(heading).toHaveText("You explained one of the three core ideas.");
  expect((await notes()).filter((n) => n.began === "checking" || n.stopped === "checking")).toEqual([{ began: "checking" }]);
  await app.close();
});

test("explaining aloud, the microphone is let go when the reader goes to the pages, and what they had said is kept", async () => {
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PROVIDER: "fake", READING_APP_SPEECH: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf") });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await win.evaluate(standInForSound);
  // Every microphone that is handed out is kept, to see whether it is still open.
  await win.evaluate("(() => { const give = navigator.mediaDevices.getUserMedia; window.given = []; navigator.mediaDevices.getUserMedia = async () => { const s = await give(); window.given.push(s); return s; }; })()");
  const open = () => win.evaluate<number>("window.given.filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length");
  await win.getByRole("button", { name: "Speak" }).click();
  const state = win.getByRole("status");
  await expect(state).toHaveText("Listening");
  expect(await open()).toBe(1);
  await win.evaluate("window.talk(900)");
  await expect(win.locator(".mine")).toHaveText(/^Heard \d/, { timeout: 15_000 });

  await win.getByRole("button", { name: "Read", exact: true }).click();
  await expect(win.locator(".page").first()).toBeVisible();
  await expect.poll(open).toBe(0);

  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(win.locator(".mine")).toHaveText(/^Heard \d/);
  // Nothing is heard until they say so: the words are typed, or spoken again with the button.
  await expect(win.getByRole("textbox", { name: "Your explanation" })).toBeFocused();
  await expect(win.getByRole("button", { name: "Speak instead" })).toBeVisible();
  expect(await open()).toBe(0);
  await app.close();
});
