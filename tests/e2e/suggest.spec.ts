import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication;
let win: Page;

test.afterEach(async () => {
  await app.close();
});

test("suggested questions: made when asked for, chosen by the reader, marked in the record, kept with the document", async () => {
  const userData = await tempDir("reading-user-");
  const library = await tempDir("reading-lib-");
  const env = { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake" };
  app = await launch(userData, env);
  win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();

  // Nothing is suggested until the reader asks for it.
  const suggested = win.getByRole("group", { name: "Suggested questions" });
  await expect(suggested).toHaveCount(0);
  await win.getByRole("button", { name: "Suggest questions" }).click();
  await expect(suggested.getByRole("button")).toHaveText(["What is this document about?", "What is its main claim?", "What does the claim rest on?"]);
  await expect(win.locator(".questions > li")).toHaveCount(0);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-offered.png` });

  // One that is chosen is asked at that one press.
  await suggested.getByRole("button", { name: "What is its main claim?" }).click();
  const first = win.locator(".questions > li").first();
  await expect(first).toContainText("Fake answer to: What is its main claim?");
  await expect(first.locator(".from")).toHaveText("Suggested by the app");
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-marked.png` });

  // The ones left wait under one line; a question of the reader's own carries no mark.
  await expect(suggested).toHaveCount(0);
  const more = win.getByRole("button", { name: "2 suggested questions" });
  await win.getByRole("button", { name: "Ask a question" }).click();
  await expect(more).toBeVisible();
  await win.getByPlaceholder("Ask a question").fill("And what is on page two?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.locator(".questions > li").nth(1)).toContainText("Fake answer to: And what is on page two?");
  await expect(win.locator(".questions > li").nth(1).locator(".from")).toHaveCount(0);
  await win.getByRole("button", { name: "Ask a question" }).click();
  await more.click();
  await expect(suggested.getByRole("button")).toHaveText(["What is this document about?", "What does the claim rest on?"]);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-asked.png` });

  // In the record: the suggestions, and which question was one of them.
  const folder = (await readdir(library)).find((f) => !f.startsWith("."));
  const record = JSON.parse(await readFile(join(library, folder!, "record.json"), "utf8"));
  expect(record.starters).toMatchObject({ questions: ["What is this document about?", "What is its main claim?", "What does the claim rest on?"], provider: "fake" });
  expect(record.questions.map((q: { suggested?: boolean; turns: { question: string }[] }) => [q.turns[0]!.question, q.suggested ?? false])).toEqual([
    ["What is its main claim?", true],
    ["And what is on page two?", false],
  ]);
  // Where it stands on the map is written in shortly after its answer.
  await expect.poll(() => readFile(join(library, folder!, "record.md"), "utf8")).toContain("## 1. What is its main claim?\n\n*Suggested by the app.*\n\n*What the text says.*\n\nFake answer to: What is its main claim?");

  // Started again: they are there as kept, and are not made a second time.
  await app.close();
  app = await launch(userData, env);
  win = await app.firstWindow();
  await win.locator("button.doc").first().click();
  await win.locator(".questions .flag").first().click();
  await expect(win.locator(".questions > li").first().locator(".from")).toHaveText("Suggested by the app");
  await win.getByRole("button", { name: "Ask a question" }).click();
  await expect(win.getByRole("button", { name: "Suggest questions" })).toHaveCount(0);
  await win.getByRole("button", { name: "2 suggested questions" }).click();
  await expect(win.getByRole("group", { name: "Suggested questions" }).getByRole("button")).toHaveCount(2);
});
