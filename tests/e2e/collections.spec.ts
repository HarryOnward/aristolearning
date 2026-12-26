import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication;
let win: Page;

test.afterEach(async () => {
  await app.close();
});

test("a collection: made from documents ticked in the library, asked as one, each statement leading to its page, kept on disk", async () => {
  const userData = await tempDir("reading-user-");
  const library = await tempDir("reading-lib-");
  const env = { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake" };
  app = await launch(userData, env);
  win = await app.firstWindow();

  // Two documents; the newer is given a name of its own, so the two can be told apart.
  await win.getByRole("button", { name: "Add file" }).click();
  await expect(win.locator("button.doc")).toHaveCount(1);
  // One document is nothing to ask together.
  await expect(win.getByRole("button", { name: "Select" })).toHaveCount(0);
  await win.getByRole("button", { name: "Add file" }).click();
  await expect(win.locator("button.doc")).toHaveCount(2);
  await win.locator(".docs .row").first().hover();
  await win.getByRole("button", { name: "Rename two-pages" }).first().click();
  await win.getByRole("textbox", { name: "Name" }).fill("Second copy");
  await win.getByRole("button", { name: "Save" }).click();
  await expect(win.locator("button.doc").first()).toContainText("Second copy");

  // Ticked in the library; nothing is made until they are asked together.
  await win.getByRole("button", { name: "Select" }).click();
  const ask = win.getByRole("button", { name: "Ask these together" });
  await expect(ask).toBeDisabled();
  await win.getByRole("checkbox", { name: "two-pages" }).check();
  await expect(ask).toBeDisabled();
  await win.getByRole("checkbox", { name: "Second copy" }).check();
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-picking.png` });
  await ask.click();

  // The collection opens: named after its first document, its documents numbered.
  await expect(win.getByRole("heading", { name: "Second copy and 1 more" })).toBeVisible();
  const sources = win.getByRole("list", { name: "Documents" }).getByRole("listitem");
  await expect(sources).toHaveCount(2);
  await expect(sources.nth(0)).toContainText("Second copy");
  await expect(sources.nth(0)).toContainText("2 pages");
  await expect(sources.nth(1)).toContainText("two-pages");

  // Asked as one. The answer's source markers are ways to the pages, not text.
  const box = win.getByPlaceholder("Ask these documents");
  await expect(box).toBeEnabled();
  await box.fill("How do they differ?");
  await win.getByRole("button", { name: "Send" }).click();
  const first = win.locator(".questions > li").first();
  await expect(first).toContainText("Fake answer to: How do they differ?");
  await expect(first.locator("button.cite")).toHaveText(["1, p. 1", "2, p. 2"]);
  await expect(first).not.toContainText("[1, p. 1]");
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-asked.png` });

  // A marker opens its document at its page; going back leads to the collection, as it was.
  await first.getByRole("button", { name: "two-pages, page 2", exact: true }).click();
  await expect(win.locator(".reader .bar h1")).toHaveText("two-pages");
  await win.locator('[data-page="2"] .textLayer').getByText("Beta page two").waitFor();
  await expect
    .poll(() => win.evaluate<number>(`(() => { const p = document.querySelector('[data-page="2"]').getBoundingClientRect(); return p.top < window.innerHeight / 2 && p.bottom > window.innerHeight / 2 ? 1 : 0; })()`))
    .toBe(1);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-page.png` });
  await win.getByRole("button", { name: "Back to the answer" }).click();
  await expect(win.getByRole("heading", { name: "Second copy and 1 more" })).toBeVisible();
  await expect(win.locator(".questions > li")).toHaveCount(1);

  // A document's name in the list opens it at the top; back again.
  await sources.nth(0).getByRole("button", { name: "Second copy", exact: true }).click();
  await expect(win.locator(".reader .bar h1")).toHaveText("Second copy");
  await win.getByRole("button", { name: "Collection" }).click();

  // On disk: in the library's "collections" folder, with the documents by number; the documents' own records untouched.
  const [folder] = await readdir(join(library, "collections"));
  const record = JSON.parse(await readFile(join(library, "collections", folder!, "record.json"), "utf8"));
  expect(record.sources.map((s: { n: number; title: string }) => [s.n, s.title])).toEqual([[1, "Second copy"], [2, "two-pages"]]);
  expect(record.questions[0].turns[0]).toMatchObject({ question: "How do they differ?", answer: "Fake answer to: How do they differ? [1, p. 1] [2, p. 2]", status: "done" });
  // Where the question stands is written once it has been placed, a moment after its answer.
  await expect.poll(() => readFile(join(library, "collections", folder!, "record.md"), "utf8")).toBe(
    "# Second copy and 1 more\n\nDocuments:\n\n1. Second copy\n2. two-pages\n\n## 1. How do they differ?\n\n*What the texts say.*\n\nFake answer to: How do they differ? [1, p. 1] [2, p. 2]\n",
  );
  for (const doc of (await readdir(library)).filter((f) => f !== "collections" && !f.startsWith("."))) {
    expect(JSON.parse(await readFile(join(library, doc, "record.json"), "utf8")).questions).toEqual([]);
  }

  // Renamed, and listed in the library above the documents; the library still has its two documents.
  await win.getByRole("button", { name: "Rename" }).click();
  await win.getByRole("textbox", { name: "Name" }).fill("The pair");
  await win.getByRole("button", { name: "Save" }).click();
  await expect(win.getByRole("heading", { name: "The pair" })).toBeVisible();
  await win.getByRole("button", { name: "Library" }).click();
  const listed = win.getByRole("list", { name: "Collections" });
  await expect(listed).toContainText("The pair");
  await expect(listed).toContainText("2 documents, 1 question");
  await expect(win.locator("ul.docs[aria-label=Documents] button.doc")).toHaveCount(2);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-library.png` });

  // Started again: it is there as kept, with its question.
  await app.close();
  app = await launch(userData, env);
  win = await app.firstWindow();
  await win.getByRole("list", { name: "Collections" }).getByRole("button", { name: /^The pair/ }).click();
  await expect(win.locator(".questions > li")).toHaveCount(1);
  await win.locator(".questions > li .flag").click();
  await expect(win.locator("button.cite")).toHaveText(["1, p. 1", "2, p. 2"]);

  // A document taken out is no longer asked about; what was already answered still leads to it.
  await win.getByRole("list", { name: "Documents" }).getByRole("listitem").nth(1).hover();
  await win.getByRole("button", { name: "Remove two-pages from this collection" }).click();
  await expect(win.getByRole("list", { name: "Documents" }).getByRole("listitem")).toHaveCount(1);
  await expect(win.getByRole("button", { name: "two-pages, page 2", exact: true })).toBeVisible();
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByPlaceholder("Ask these documents").fill("And now?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.locator(".questions > li").nth(1)).toContainText("Fake answer to: And now?");
  await expect(win.locator(".questions > li").nth(1).locator("button.cite")).toHaveText(["1, p. 1"]);
});

test("a collection can suggest questions, and be deleted without touching its documents", async () => {
  const library = await tempDir("reading-lib-");
  const trash = await tempDir("reading-trash-");
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake", READING_APP_SPEECH: "fake", READING_APP_TRASH: trash });
  win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await expect(win.locator("button.doc")).toHaveCount(1);
  await win.getByRole("button", { name: "Add file" }).click();
  await expect(win.locator("button.doc")).toHaveCount(2);
  await win.getByRole("button", { name: "Select" }).click();
  for (const box of await win.getByRole("checkbox").all()) await box.check();
  await win.getByRole("button", { name: "Ask these together" }).click();

  // Suggested when asked for; one that is chosen is asked at that press.
  await win.getByRole("button", { name: "Suggest questions" }).click();
  await win.getByRole("button", { name: "What is its main claim?" }).click();
  await expect(win.locator(".questions > li").first()).toContainText("Fake answer to: What is its main claim?");
  await win.getByRole("button", { name: "Ask a question" }).click();

  // Deleted once confirmed: moved whole, and the library is as it was without it.
  const [folder] = await readdir(join(library, "collections"));
  await win.getByRole("button", { name: "Delete" }).click();
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-delete.png` });
  await win.getByRole("button", { name: /^Move to (Trash|Recycle Bin)$/ }).click();
  await expect(win.getByRole("heading", { name: "Library" })).toBeVisible();
  await expect(win.locator("button.doc")).toHaveCount(2);
  await expect(win.getByRole("list", { name: "Collections" })).toHaveCount(0);
  expect(await readdir(trash)).toEqual([folder]);
  expect((await readdir(join(trash, folder!))).sort()).toEqual(["record.json", "record.md"]);
  expect(await readdir(join(library, "collections"))).toEqual([]);
});
