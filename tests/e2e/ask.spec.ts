import { expect, test } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

test("add a PDF, select a passage, ask, and find it recorded after a restart", async () => {
  const library = await tempDir("reading-lib-");
  const userData = await tempDir("reading-user-");
  const env = { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake" };

  let app = await launch(userData, env);
  let win = await app.firstWindow();
  const problems: string[] = [];
  win.on("pageerror", (e) => problems.push(e.message));
  win.on("console", (m) => m.type() === "error" && problems.push(m.text()));

  await win.getByRole("button", { name: "Add file" }).click();
  await win.getByRole("button", { name: /^two-pages/ }).click();
  await expect(win.getByRole("heading", { name: "two-pages" })).toBeVisible();

  const line = win.locator('[data-page="1"] .textLayer').getByText("Alpha page one");
  await expect(line).toBeVisible();
  await line.click({ clickCount: 3 });
  await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Ask" }).click();
  await expect(win.getByPlaceholder("Ask about the selection")).toBeFocused();
  // A third click selects up to the start of the next page, which is no part of the passage.
  await expect(win.locator(".asked")).toHaveCount(1);
  // The passage is marked while the question is written, and its flag stands beside it.
  const marked = (await win.locator('[data-page="1"] .asked').boundingBox())!;
  const flag = (await win.locator(".draft").boundingBox())!;
  expect(Math.abs(flag.y - marked.y)).toBeLessThan(12);

  await win.getByRole("textbox").fill("What is this?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.getByText("Fake answer to: What is this?")).toBeVisible();
  await expect(win.getByRole("button", { name: "Send" })).toBeVisible();

  const [folder] = await readdir(library);
  const dir = join(library, folder!);
  const record = JSON.parse(await readFile(join(dir, "record.json"), "utf8"));
  expect(record.questions).toHaveLength(1);
  expect(record.questions[0]).toMatchObject({
    n: 1,
    anchor: { page: 1, quote: "Alpha page one" },
    boxes: [{ page: 1 }],
    turns: [{ question: "What is this?", answer: "Fake answer to: What is this?", status: "done", provider: "fake" }],
  });
  expect(await readFile(join(dir, "record.md"), "utf8")).toContain("## 1. What is this?");
  expect(problems).toEqual([]);
  await app.close();

  app = await launch(userData, env);
  win = await app.firstWindow();
  await expect(win.getByRole("button", { name: /^two-pages/ })).toContainText("1 question");
  await win.getByRole("button", { name: /^two-pages/ }).click();
  await win.getByRole("button", { name: /What is this\?/ }).click();
  await expect(win.getByText("Fake answer to: What is this?")).toBeVisible();
  // Folded by Escape, and opened again from the passage itself.
  await win.keyboard.press("Escape");
  await expect(win.getByText("Fake answer to: What is this?")).toHaveCount(0);
  await win.mouse.move(5, 300); // off the flag, whose passage is lit while it is pointed at
  await expect(win.locator('[data-page="1"] .asked[data-open="false"]')).toBeVisible();
  const passage = (await win.locator('[data-page="1"] .asked').boundingBox())!;
  await win.mouse.click(passage.x + passage.width / 2, passage.y + passage.height / 2);
  await expect(win.getByText("Fake answer to: What is this?")).toBeVisible();
  await app.close();
});
