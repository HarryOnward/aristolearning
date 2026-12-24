import { expect, test } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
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
