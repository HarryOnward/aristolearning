import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile, readdir, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { INK, LINK_INK } from "../../src/shared/sheet";
import { PNG, docx, epub, plate } from "../unit/helpers/documents";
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

async function start(pick?: string, env: Record<string, string> = {}): Promise<void> {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library, READING_APP_PROVIDER: "fake", ...(pick ? { READING_APP_PICK: pick } : {}), ...env });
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

test("a link in a Markdown file is seen as one on the page, and a click on it opens its address in the reader's own browser", async () => {
  const dir = await tempDir("reading-file-");
  const [address, pictured] = ["https://example.org/salt/#:~:text=Salt%20keeps", "https://example.org/plate"];
  await writeFile(join(dir, "linked.md"), `# Notes on Salt\n\nAs [the old account](${address}) has it, salt can cure a ham.\n\n[![A plate](plate.png)](${pictured})\n\n${SENTENCE.repeat(3)}\n`);
  await writeFile(join(dir, "plate.png"), plate(60, 20));
  const outside = join(await tempDir("reading-out-"), "opened.txt");
  await start(join(dir, "linked.md"), { READING_APP_OUTSIDE: outside });
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click({ timeout: 20_000 });
  const sheet = win.locator('[data-page="1"]');
  await expect(sheet.locator(".textLayer").getByText("the old account").first()).toBeVisible();

  /** Where words stand in the window. (As text, run in the page: this file is compiled without the browser's types.) */
  const boxOf = (words: string) =>
    win.evaluate(`(() => {
      for (const span of document.querySelectorAll('[data-page="1"] .textLayer span')) {
        const text = span.firstChild;
        const at = text && text.nodeType === 3 ? text.data.indexOf(${JSON.stringify(words)}) : -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + ${words.length});
        const r = range.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }
      return null;
    })()`) as Promise<{ x: number; y: number; width: number; height: number } | null>;
  /** The page's picture, read where it stands in the window. (As text too.) */
  const READ = `const canvas = document.querySelector('[data-page="1"] canvas'); const c = canvas.getBoundingClientRect(); const k = canvas.width / c.width;`;
  /** The ink of words: the darkest place of the page's picture where they stand, as its red, green and blue. */
  const inkOf = (box: { x: number; y: number; width: number; height: number }) =>
    win.evaluate(`(() => {
      ${READ}
      const [left, top, wide, high] = [${box.x} - c.x, ${box.y} - c.y, ${box.width}, ${box.height}].map((n) => Math.round(n * k));
      const { data } = canvas.getContext("2d").getImageData(left, top, wide, high);
      let ink = [255, 255, 255];
      for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] < ink[0] + ink[1] + ink[2]) ink = [data[i], data[i + 1], data[i + 2]];
      return ink;
    })()`) as Promise<number[]>;
  /** Where on the page's picture there is the colour of links, or what is as dark as the plate for further across than any letter is: the box that holds every such place, in the window. */
  const where = (what: "the colour of links" | "the plate") =>
    win.evaluate(`(() => {
      ${READ}
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let [x1, y1, x2, y2] = [Infinity, Infinity, -1, -1];
      for (let y = 0; y < canvas.height; y++) {
        let dark = 0;
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4;
          const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
          dark = r + g + b < 120 ? dark + 1 : 0;
          if (${what === "the plate"} ? dark >= 30 * k : b - r > 70) [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
        }
      }
      return x2 < 0 ? null : { x: c.x + x1 / k, y: c.y + y1 / k, width: (x2 - x1 + 1) / k, height: (y2 - y1 + 1) / k };
    })()`) as Promise<{ x: number; y: number; width: number; height: number } | null>;
  const levels = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
  /**
   * How far a colour is from an ink, in levels, at its worst. A letter narrower than a dot of the screen leaves the
   * ink thinned by the paper there, so the ink thinned as much is what it is held against; where there is hardly
   * any ink at all, it is as far off as can be.
   */
  const farFrom = (seen: number[], ink: number[]) => {
    const share = (255 - seen[0]!) / (255 - ink[0]!);
    return share < 0.5 ? Infinity : Math.max(...seen.map((n, i) => Math.abs(n - (255 - share * (255 - ink[i]!)))));
  };
  const [link, plain] = [(await boxOf("the old account"))!, (await boxOf("salt can cure"))!];
  // The words of the link are in the colour of links, and the words beside them in the ink of the page. (Its picture is drawn a moment after its words are laid over it.)
  await expect.poll(async () => farFrom(await inkOf(link), levels(LINK_INK))).toBeLessThan(8);
  expect(farFrom(await inkOf(link), levels(INK))).toBeGreaterThan(40);
  expect(farFrom(await inkOf(plain), levels(INK))).toBeLessThan(8);
  // Nothing else on the page has that colour: not the picture that is a link too, which is as dark as it was made.
  const coloured = (await where("the colour of links"))!;
  expect(coloured.x).toBeGreaterThan(link.x - 6);
  expect(coloured.y).toBeGreaterThan(link.y - 6);
  expect(coloured.x + coloured.width).toBeLessThan(link.x + link.width + 6);
  expect(coloured.y + coloured.height).toBeLessThan(link.y + link.height + 6);
  const picture = (await where("the plate"))!;
  expect(picture).not.toBeNull();
  await win.mouse.move(picture.x + picture.width / 2, picture.y + picture.height / 2);
  await expect(sheet).toHaveAttribute("title", pictured);

  // Pointed at, it shows that it can be pressed and where it leads; the words beside it are words.
  const [on, off] = [{ x: link.x + link.width / 2, y: link.y + link.height / 2 }, { x: plain.x + plain.width / 2, y: plain.y + plain.height / 2 }];
  const cursorAt = (at: { x: number; y: number }) => win.evaluate(`getComputedStyle(document.elementFromPoint(${at.x}, ${at.y})).cursor`) as Promise<string>;
  await win.mouse.move(on.x, on.y);
  await expect.poll(() => cursorAt(on)).toBe("pointer");
  await expect(sheet).toHaveAttribute("title", address);
  await win.mouse.move(off.x, off.y);
  await expect.poll(() => cursorAt(off)).toBe("text");
  await expect(sheet).not.toHaveAttribute("title");

  // A second press takes the word, as anywhere on a page, and opens nothing.
  const word = (await boxOf("old"))!;
  await win.mouse.dblclick(word.x + word.width / 2, word.y + word.height / 2);
  await expect.poll(() => win.evaluate("getSelection().toString()")).toBe("old");
  await win.waitForTimeout(600);
  expect(await readFile(outside, "utf8").catch(() => null)).toBeNull();
  // A press beside it lets the word go, and opens nothing either.
  await win.mouse.click(off.x, off.y);
  await win.waitForTimeout(600);
  expect(await readFile(outside, "utf8").catch(() => null)).toBeNull();

  // Nor does a press of another button than the first, which follows a link nowhere.
  for (const button of ["middle", "right"] as const) {
    await win.mouse.click(on.x, on.y, { button });
    await win.waitForTimeout(600);
    expect(await readFile(outside, "utf8").catch(() => null), button).toBeNull();
  }

  await win.mouse.click(on.x, on.y);
  await expect.poll(() => readFile(outside, "utf8").catch(() => null)).toBe(address);
  // Nothing else of the window has changed: the app is where it was, and no other window was opened in it.
  await expect(sheet.locator(".textLayer").getByText("the old account").first()).toBeVisible();
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});
