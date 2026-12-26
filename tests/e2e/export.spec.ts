import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { extractPages } from "../../src/core/pdf-text";
import { launch, tempDir } from "./helpers";

test("what the reader made of a document is saved as a PDF, or in short as Markdown", async () => {
  const to = await tempDir("reading-save-");
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PROVIDER: "fake", READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_SAVE: to });
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click();
    await win.getByRole("button", { name: "Ask a question" }).click();
    await win.getByRole("textbox").fill("What is it?");
    await win.keyboard.press("Enter");
    // Placed, so that there is a short form of the answer.
    await expect(win.getByRole("button", { name: "Why does answer 1 hold?" })).toBeVisible();
    await win.getByRole("button", { name: /^Notebook/ }).click();
    await win.getByRole("button", { name: "Add note" }).click();
    await win.getByRole("textbox", { name: "Your note" }).fill("Read for the layout.");
    await win.getByRole("button", { name: "Save" }).click();
    await expect(win.locator(".leaf .jotted .words")).toHaveText("Read for the layout.");

    await win.getByRole("button", { name: "Export" }).click();
    await win.getByRole("button", { name: "Save as PDF" }).click();
    await expect(win.getByText("Saved as “two-pages, notes.pdf”.")).toBeVisible();
    const pages = await extractPages(join(to, "two-pages, notes.pdf"));
    for (const words of ["two-pages", "Read for the layout.", "What is it?", "What the text says", "Fake answer to: What is it?"]) expect(pages.join("\n")).toContain(words);

    await win.getByRole("button", { name: "Summary" }).click();
    await win.getByRole("button", { name: "Markdown", exact: true }).click();
    await win.getByRole("button", { name: "Save as Markdown" }).click();
    await expect(win.getByText("Saved as “two-pages, summary.md”.")).toBeVisible();
    expect(await readFile(join(to, "two-pages, summary.md"), "utf8")).toBe("# two-pages\n\n*two-pages.pdf*\n\n## Questions, in short\n\n*The answers were written by an AI, except those in your own words. Check them against the text before you rely on them.*\n\n- **What is it?** In short, answer 1.\n\n## Your notes\n\nRead for the layout.\n");
    await expect(win.getByRole("button", { name: "Save as Markdown" })).toBeInViewport({ ratio: 1 });
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-export.png` });
  } finally {
    await app.close();
  }
});
