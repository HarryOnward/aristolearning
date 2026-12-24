import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, tempDir } from "./helpers";

test("the notebook follows the document's sections, is written in and changed where it stands, and is all there again, also in what is copied", async () => {
  const from = await tempDir("reading-from-");
  await writeFile(join(from, "queues.md"), "# Queues\n\nAn essay.\n\n## What a queue is\n\nTwo customers come together.\n\n## Why it grows\n\nThe curve is nearly a wall.\n\n## What to do\n\nLeave some hours empty.\n");
  const user = await tempDir("reading-user-");
  const clipboard = join(from, "clipboard.txt");
  const env = { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: join(from, "queues.md"), READING_APP_PROVIDER: "fake", READING_APP_CLIPBOARD: clipboard };
  let app = await launch(user, env);
  const notebook = async (win: Page) => {
    await win.locator("button.doc").first().click();
    await expect(win.locator('[data-page="1"] .textLayer')).toContainText("Two customers");
    await win.getByRole("button", { name: /^Notebook/ }).click();
    await win.waitForTimeout(400);
  };
  const part = (win: Page, name: string) => win.getByRole("region", { name, exact: true });
  const about = { name: "About this section" };
  try {
    let win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await expect(win.locator("button.doc")).toHaveCount(1);
    await win.locator("button.doc").first().click();
    await win.getByRole("button", { name: "Ask a question" }).click();
    await win.getByRole("textbox").fill("Why does it grow?");
    await win.keyboard.press("Enter");
    await expect(win.locator("[data-open] .slip")).toContainText("Fake answer to: Why does it grow?");
    await win.keyboard.press("Escape");
    await win.getByRole("button", { name: "Library" }).click();
    await notebook(win);

    // Sections with nothing in them wait to be asked for.
    await expect(part(win, "What to do")).toHaveCount(0);
    await win.getByRole("button", { name: "Write about another section" }).click();
    await part(win, "What to do").getByRole("textbox", about).click();
    await win.keyboard.type("First this.");
    await win.keyboard.press("Enter");
    await win.keyboard.type("Then that.");
    await win.keyboard.press("Escape");
    await expect(part(win, "What to do").getByRole("textbox", about)).toHaveValue("First this.\nThen that.");

    // The question, its answer in short, and a note on it.
    const asking = win.locator("li.question");
    await asking.hover();
    await asking.getByRole("button", { name: "Edit" }).click();
    await win.keyboard.press("ControlOrMeta+a");
    await win.keyboard.type("Why so fast?");
    await win.keyboard.press("Enter");
    await expect(asking.getByRole("button", { name: "1 Why so fast?" })).toBeVisible();
    await asking.getByRole("textbox", { name: "Answer in short" }).fill("Little is left over.");
    await win.keyboard.press("Enter");
    // Left by closing the app: it is kept all the same.
    await asking.getByRole("textbox", { name: "Your note" }).fill("For the talk.");

    await app.close();
    app = await launch(user, env);
    win = await app.firstWindow();
    await notebook(win);
    await expect(part(win, "What to do").getByRole("textbox", about)).toHaveValue("First this.\nThen that.");
    const again = win.locator("li.question");
    await expect(again.getByRole("button", { name: "1 Why so fast?" })).toBeVisible();
    await expect(again.getByRole("textbox", { name: "Answer in short" })).toHaveValue("Little is left over.");
    await expect(again.getByRole("textbox", { name: "Your note" })).toHaveValue("For the talk.");

    await win.getByRole("button", { name: "Copy as Markdown" }).click();
    await expect(win.getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await readFile(clipboard, "utf8");
    expect(copied).toContain("- **Why so fast?** *In your own words:* Little is left over.\n    **Note:** For the talk.");
    expect(copied).toContain("## What to do\n\nFirst this.\nThen that.\n");

    // Emptied, the question is as it was asked, and the note on the section is gone.
    await again.hover();
    await again.getByRole("button", { name: "Edit" }).click();
    await win.keyboard.press("ControlOrMeta+a");
    await win.keyboard.press("Backspace");
    await win.keyboard.press("Enter");
    await expect(again.getByRole("button", { name: "1 Why does it grow?" })).toBeVisible();
    await part(win, "What to do").getByRole("textbox", about).fill("");
    await win.keyboard.press("Escape");
    await expect(part(win, "What to do")).toHaveCount(0);
  } finally {
    await app.close();
  }
});
