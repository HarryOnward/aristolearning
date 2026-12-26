import { expect, test } from "@playwright/test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { launch, tempDir } from "./helpers";

/** A one-page PDF whose first page carries a title in large type, saved under a name that says nothing. */
async function titledPdf(dir: string): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText("Attention Is All You Need", { x: 72, y: 700, size: 24, font });
  page.drawText("The dominant sequence transduction models are based on recurrent networks.", { x: 72, y: 660, size: 10, font });
  const path = join(dir, "1706.03762v7.pdf");
  await writeFile(path, await doc.save());
  return path;
}

test("dropped files are added and named by their own titles, a document can be renamed, and the library is one list to search", async () => {
  const library = await tempDir("reading-lib-");
  const trash = await tempDir("reading-trash-");
  const titled = await titledPdf(await tempDir("reading-src-"));
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_TRASH: trash });
  try {
    const win = await app.firstWindow();
    await expect(win.getByText("Add a file or a web page to start reading.")).toBeVisible();

    // Real files, as a drop would carry them: chosen through a file input so that they have a place on disk,
    // then held over the window, beside the sheet and not on it, and let go there.
    await win.evaluate(`(() => { const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.id = "carried"; document.body.append(input); })()`);
    await win.locator("#carried").setInputFiles([titled, resolve("tests/fixtures/two-pages.pdf"), resolve("package.json")]);
    const sheet = win.locator("main.library");
    const lay = await sheet.boundingBox();
    await win.evaluate(`(() => {
      window.carried = new DataTransfer();
      for (const file of document.querySelector("#carried").files) window.carried.items.add(file);
      for (const type of ["dragenter", "dragover"]) document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: window.carried }));
    })()`);
    // The whole window says so, as far as its scrollbar, and nothing under it moves to make room for the words.
    const veil = win.locator(".drop-veil");
    await expect(veil).toHaveText("Drop here");
    expect(await veil.boundingBox()).toEqual({ x: 0, y: 0, ...(await win.evaluate<{ width: number; height: number }>("({ width: document.documentElement.clientWidth, height: innerHeight })")) });
    expect(await sheet.boundingBox()).toEqual(lay);
    await win.evaluate(`document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: window.carried }))`);
    await expect(veil).toHaveCount(0);

    await expect(win.locator("button.doc .title")).toHaveText(["two-pages", "Attention Is All You Need"]);
    await expect(win.getByRole("alert")).toHaveText('"package.json" is not a kind of file that can be read here. PDF, EPUB, Word (.docx), Markdown, text and HTML files can.');
    // Each entry keeps, under its name, the file it was made from, unless that is its name too.
    await expect(win.locator("button.doc .attached")).toHaveText(["1706.03762v7.pdf"]);
    expect((await readdir(library)).some((name) => name.endsWith("-Attention Is All You Need"))).toBe(true);

    const row = win.locator(".docs .row", { hasText: "two-pages" });
    await row.hover();
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-row.png` });
    await row.getByRole("button", { name: "Rename two-pages" }).click();
    await win.getByRole("textbox", { name: "Name" }).fill("Two pages, renamed");
    await win.keyboard.press("Enter");
    await expect(win.locator("button.doc .title")).toHaveText(["Two pages, renamed", "Attention Is All You Need"]);
    const folder = (await readdir(library)).find((name) => name.endsWith("-two-pages"))!;
    expect(JSON.parse(await readFile(join(library, folder, "record.json"), "utf8")).title).toBe("Two pages, renamed");

    // Found by a word in the text, with where it was found; then by a word in the title; then everything again.
    const find = win.getByRole("searchbox", { name: "Find" });
    await find.fill("beta");
    await expect(win.locator("button.doc .title")).toHaveText(["Two pages, renamed"]);
    await expect(win.locator("button.doc .found")).toContainText("p. 2");
    await expect(win.locator(".find .tally")).toHaveText("1 of 2");
    await find.fill("ATTENTION need");
    await expect(win.locator("button.doc .title")).toHaveText(["Attention Is All You Need"]);
    await find.fill("zebra");
    await expect(win.getByText("Nothing in the library matches “zebra”.")).toBeVisible();
    await find.press("Escape");
    await expect(win.locator("button.doc .title")).toHaveText(["Two pages, renamed", "Attention Is All You Need"]);

    // Deleted once confirmed: moved whole to the Trash, and the other document is left alone.
    await row.hover();
    await win.getByRole("button", { name: "Delete Two pages, renamed" }).click();
    if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-delete-doc.png` });
    await win.getByRole("button", { name: /^Move to (Trash|Recycle Bin)$/ }).click();
    await expect(win.locator("button.doc .title")).toHaveText(["Attention Is All You Need"]);
    expect(await readdir(trash)).toEqual([folder]);
    expect(await readdir(library)).not.toContain(folder);

    // The library is one list, found in by its search: there is no other way to see it.
    await expect(win.getByRole("group", { name: "View" })).toHaveCount(0);
    await win.getByRole("button", { name: /^Attention Is All You Need/ }).click();
    await expect(win.getByRole("heading", { name: "Attention Is All You Need" })).toBeVisible();
  } finally {
    await app.close();
  }
});
