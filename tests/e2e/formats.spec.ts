import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile, readdir, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { PNG, docx, epub } from "../unit/helpers/documents";
import { launch, tempDir } from "./helpers";

let app: ElectronApplication;
let win: Page;
let library: string;
let site: Server;
let at: string;
let asked: string[];

const SENTENCE = "The reader works through a long text, and the questions asked on the way are worth as much as the answers. ";
const ARTICLE = `<!doctype html><html lang="en"><head><title>On Margins - The Site</title><meta name="author" content="A. Writer"></head><body>
  <nav><a href="/">Home</a> <a href="/more">Menu thing</a></nav>
  <article><h1>On Margins</h1><p>${SENTENCE.repeat(3)}</p><p><img src="/dot.png" width="40" height="40" alt="A dot">${SENTENCE.repeat(2)}</p><h2>门口的马</h2><p>${SENTENCE}</p><p id="late"></p></article>
  <script>
    alert("nobody is here"); window.onbeforeunload = () => "stay"; Notification.requestPermission();
    document.getElementById("late").textContent = "This line was written by the page itself, and it knows " + typeof window.app + " and " + typeof require + ".";
  </script></body></html>`;

/** Three tall pictures one after the other, each with a caption, then the text: as an encyclopedia's page begins. */
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="440"><rect width="600" height="440" fill="teal"/></svg>';
const FIGURES = `<!doctype html><html lang="en"><head><title>On Plates</title></head><body><article><h1>On Plates</h1>
  ${["One", "Two", "Three"].map((n) => `<figure><img src="/plate.svg" width="600" height="440" alt="Plate"><figcaption>Plate ${n}.</figcaption></figure>`).join("")}
  ${Array.from({ length: 14 }, (_, i) => `<p>Paragraph ${i + 1}. ${SENTENCE.repeat(5)}</p>`).join("")}</article></body></html>`;

test.beforeEach(async () => {
  asked = [];
  site = createServer((req, res) => {
    asked.push(req.url!);
    const send = (type: string, body: string | Uint8Array, status = 200) => res.writeHead(status, { "content-type": type }).end(body);
    if (req.url === "/a") send("text/html; charset=utf-8", ARTICLE);
    else if (req.url === "/moved") send("text/html", '<script>location.replace("/a")</script>');
    else if (req.url === "/plates") send("text/html; charset=utf-8", FIGURES);
    else if (req.url === "/plate.svg") send("image/svg+xml", PICTURE);
    else if (req.url === "/dot.png") send("image/png", PNG);
    else if (req.url === "/pdf/2401.1") void readFile(resolve("tests/fixtures/two-pages.pdf")).then((b) => send("application/pdf", b));
    else if (req.url === "/closes") send("text/html", `<p>${SENTENCE}</p><script>window.close()</script>`);
    else if (req.url === "/sign-in") send("text/html", "<form>Sign in <input></form>");
    else send("text/html", "<p>Not here</p>", 404);
  });
  await new Promise<void>((r) => site.listen(0, "127.0.0.1", r));
  at = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  library = await tempDir("reading-lib-");
});
test.afterEach(async () => {
  await app.close();
  site.close();
});

async function start(pick?: string): Promise<void> {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fake", ...(pick ? { READING_APP_PICK: pick } : {}) });
  win = await app.firstWindow();
}
async function addLink(address: string): Promise<void> {
  if (!(await win.getByRole("textbox", { name: "Web address" }).isVisible())) await win.getByRole("button", { name: "Add link" }).click();
  await win.getByRole("textbox", { name: "Web address" }).fill(address);
  await win.getByRole("textbox", { name: "Web address" }).press("Enter");
}
const folder = async () => join(library, (await readdir(library))[0]!);

test("a web page is read as any document: its article, with its pictures, in pages that can be asked about", async () => {
  await start();
  await addLink(`${at}/moved`);
  await win.locator("button.doc", { hasText: "On Margins" }).click({ timeout: 20_000 });
  const text = win.locator('[data-page="1"] .textLayer');
  await text.getByText("On Margins").waitFor();
  await expect(win.locator(".textLayer").getByText("门口的马").first()).toBeVisible();

  const dir = await folder();
  const kept = await readFile(join(dir, "text.txt"), "utf8");
  expect(kept).toContain("A. Writer, 127.0.0.1");
  expect(kept.replace(/\s+/g, " ")).toContain("written by the page itself, and it knows undefined and undefined.");
  expect(kept).toContain("门口的马");
  expect(kept).not.toContain("Menu thing");
  expect(asked).toContain("/dot.png");
  expect(await readFile(join(dir, "original.html"), "utf8")).toContain("data:image/png;base64,");
  expect(JSON.parse(await readFile(join(dir, "record.json"), "utf8"))).toMatchObject({ title: "On Margins", url: `${at}/moved` });

  // What is selected on the page is what the AI is asked about, in the characters it was written in.
  // (Pressed where that character is: how wide its neighbours are is up to the system's fonts.)
  const horse = win.locator(".textLayer span", { hasText: "马" }).first();
  await horse.dblclick({
    position: await horse.evaluate((span) => {
      const text = span.firstChild!, at = text.textContent!.indexOf("马"), range = span.ownerDocument.createRange();
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      const c = range.getBoundingClientRect(), s = span.getBoundingClientRect();
      return { x: c.x + c.width / 2 - s.x, y: c.y + c.height / 2 - s.y };
    }),
  });
  await win.getByRole("button", { name: "Ask", exact: true }).click();
  await win.getByRole("textbox").fill("What does this say?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.getByText("Fake answer to: What does this say?")).toBeVisible();
  const anchor = JSON.parse(await readFile(join(dir, "record.json"), "utf8")).questions[0].anchor as { quote: string };
  expect(anchor.quote).toBe("马");
  // Only the app's own window is left.
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test("a picture that does not fit on a page leaves no empty page behind: the text after it fills the page first", async () => {
  await start();
  await addLink(`${at}/plates`);
  await win.locator("button.doc", { hasText: "On Plates" }).waitFor({ timeout: 20_000 });
  const dir = await folder();
  const pages = JSON.parse(await readFile(join(dir, "pages.json"), "utf8")) as string[];
  // Every page but the last has running text on it, and nothing is lost or said twice.
  for (const page of pages.slice(0, -1)) expect(page).toMatch(/questions|answers|Paragraph/);
  const all = pages.join(" ");
  expect([...all.matchAll(/Paragraph (\d+)\./g)].map((m) => Number(m[1]))).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  expect([...all.matchAll(/Plate (\w+)\./g)].map((m) => m[1])).toEqual(["One", "Two", "Three"]);
});

test("a link to a PDF adds the PDF, and one that leads nowhere says so and stays to be mended", async () => {
  await start();
  await addLink(`${at}/gone`);
  await expect(win.getByRole("alert")).toHaveText("There is no page at that address (127.0.0.1 answered 404).", { timeout: 20_000 });
  await addLink(`${at}/sign-in`);
  await expect(win.getByRole("alert")).toContainText("No article could be found at 127.0.0.1.", { timeout: 20_000 });
  expect(await readdir(library)).toEqual([]);
  await addLink(`${at}/closes`);
  await expect(win.getByRole("alert")).toHaveText(/stopped working|could not be reached/, { timeout: 8_000 });
  await addLink(`${at}/pdf/2401.1`);
  await win.locator("button.doc", { hasText: "2401.1" }).click();
  await win.locator('[data-page="1"] .textLayer').getByText("Alpha page one").waitFor();
});

for (const [name, data, words] of [
  ["notes.md", "# Notes on Salt\n\nSome **bold** words.\n\n![A dot](dot.png)", "Some bold words."],
  ["book.epub", epub(), "Chapter two."],
  ["study.docx", docx("", ["A paragraph from Word."]), "A paragraph from Word."],
] as const) {
  test(`${name} is set in pages and opens`, async () => {
    const dir = await tempDir("reading-file-");
    await writeFile(join(dir, name), data);
    await writeFile(join(dir, "dot.png"), PNG);
    await start(join(dir, name));
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click({ timeout: 20_000 });
    await expect(win.locator(".textLayer").getByText(words).first()).toBeVisible();
    expect(asked).toEqual([]);
  });
}
