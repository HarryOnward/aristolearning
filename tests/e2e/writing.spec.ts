import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, tempDir } from "./helpers";

test("the notebook follows the document's sections, is written in where the reader is and changed where it stands, and is all there again, also in what is copied", async () => {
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
  const jotted = (win: Page) => win.locator(".leaf li.jotted");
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

    // It is there to be read, with nothing to fill in, until the reader says that they will write.
    await expect(win.locator(".leaf").getByRole("textbox")).toHaveCount(0);
    await win.getByRole("button", { name: "Add note" }).click();
    await expect(win.getByRole("textbox", { name: "Your note" })).toBeFocused();
    await win.keyboard.type("First this.");
    await win.keyboard.press("Enter");
    await win.keyboard.type("Then that.");
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-add-note.png` });
    await win.getByRole("button", { name: "Save" }).click();
    // It stands under the section the reader was at, with nothing left open.
    await expect(jotted(win).locator(".words")).toHaveText("First this.\nThen that.");
    await expect(win.locator(".leaf").getByRole("textbox")).toHaveCount(0);
    const where = (await win.locator(".leaf .part", { has: win.locator("li.jotted") }).getAttribute("aria-label"))!;

    await win.getByRole("button", { name: "Edit" }).click();
    // The question, its answer in short, and a note on it.
    const asking = win.locator("li.question");
    await asking.getByRole("textbox", { name: "Question" }).fill("Why so fast?");
    await win.keyboard.press("Enter");
    await asking.getByRole("textbox", { name: "Answer in short" }).fill("Little is left over.");
    await win.keyboard.press("Enter");
    // Left by closing the app: it is kept all the same.
    await asking.getByRole("button", { name: "Add a note" }).click();
    await asking.getByRole("textbox", { name: "Your note" }).fill("For the talk.");
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-edit.png` });

    await app.close();
    app = await launch(user, env);
    win = await app.firstWindow();
    await notebook(win);
    await expect(win.getByRole("region", { name: where, exact: true }).locator("li.jotted .words")).toHaveText("First this.\nThen that.");
    const again = win.locator("li.question");
    await expect(again.getByRole("button", { name: "1 Why so fast?" })).toBeVisible();
    await expect(again.locator(".words")).toHaveText(["Little is left over.", "For the talk."]);

    await win.getByRole("button", { name: "Copy as Markdown" }).click();
    await expect(win.getByRole("button", { name: "Copied" })).toBeVisible();
    const copied = await readFile(clipboard, "utf8");
    expect(copied).toContain("- **Why so fast?** *In your own words:* Little is left over.\n    **Note:** For the talk.");
    expect(copied.slice(copied.indexOf(`## ${where}\n`)).split("\n## ")[0]).toContain("\n\nFirst this.\nThen that.\n");

    // Emptied, the question is as it was asked, and the reader's note is gone.
    await win.getByRole("button", { name: "Edit" }).click();
    await again.getByRole("textbox", { name: "Question" }).fill("");
    await win.keyboard.press("Enter");
    await jotted(win).getByRole("textbox", { name: "Your note" }).fill("");
    await win.keyboard.press("Escape");
    await expect(jotted(win)).toHaveCount(0);
    await win.getByRole("button", { name: "Done" }).click();
    await expect(again.getByRole("button", { name: "1 Why does it grow?" })).toBeVisible();
  } finally {
    await app.close();
  }
});

test("a longer note is set out by the AI, and is as the reader wrote it again when they ask", async () => {
  const from = await tempDir("reading-from-");
  await writeFile(join(from, "screens.md"), "# Screens\n\nAn essay.\n\n## Pooled\n\nOne tube holds many knockouts.\n");
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: join(from, "screens.md"), READING_APP_PROVIDER: "fake" });
  const said = "pooled is one tube with many knockouts; the sequencing tells which cell got which guide; need to check how they count guides";
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click();
    await expect(win.locator('[data-page="1"] .textLayer')).toContainText("One tube");
    await win.getByRole("button", { name: /^Notebook/ }).click();
    await win.getByRole("button", { name: "Add note" }).click();
    await expect(win.getByRole("checkbox", { name: "Tidy with AI" })).toBeChecked();
    await win.getByRole("textbox", { name: "Your note" }).fill(said);
    await win.getByRole("button", { name: "Save" }).click();

    const note = win.locator(".leaf .jotted");
    await expect(note.getByText("Set out by the AI.")).toBeVisible();
    await expect(note.locator(".words")).toHaveText("Pooled is one tube with many knockouts");
    await expect(note.locator("ul li")).toHaveText(["the sequencing tells which cell got which guide", "need to check how they count guides"]);
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-set-out.png` });

    await note.getByRole("button", { name: "Show as I wrote it" }).click();
    await expect(note.locator(".words")).toHaveText(said);
    await expect(note.getByText("Set out by the AI.")).toHaveCount(0);

    // One the reader would rather keep as it is: the AI is not asked, and that is remembered.
    await win.getByRole("button", { name: "Add note" }).click();
    await win.getByRole("checkbox", { name: "Tidy with AI" }).uncheck();
    await win.getByRole("textbox", { name: "Your note" }).fill(`again; ${said}`);
    await win.getByRole("button", { name: "Save" }).click();
    await expect(win.locator(".leaf .jotted .words")).toHaveText([said, `again; ${said}`]);
    await win.getByRole("button", { name: "Add note" }).click();
    await expect(win.getByRole("checkbox", { name: "Tidy with AI" })).not.toBeChecked();
  } finally {
    await app.close();
  }
});
