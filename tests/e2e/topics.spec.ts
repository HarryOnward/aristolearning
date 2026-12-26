import { expect, test } from "@playwright/test";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, tempDir } from "./helpers";

/** Sixteen documents on two subjects, by the first word of their titles, which is what the stand-in AI sorts by. */
async function stocked(): Promise<string> {
  const library = await tempDir("reading-lib-");
  for (let i = 0; i < 16; i++) {
    const id = `20261222-1000${10 + i}`;
    const dir = join(library, id);
    await mkdir(dir);
    await copyFile("tests/fixtures/two-pages.pdf", join(dir, "source.pdf"));
    await writeFile(join(dir, "pages.json"), JSON.stringify(["Alpha page one", "Beta page two"]));
    await writeFile(join(dir, "text.txt"), "=== Page 1 ===\nAlpha page one\n=== Page 2 ===\nBeta page two\n");
    await writeFile(join(dir, "record.json"), JSON.stringify({ version: 1, id, title: `${i % 4 ? "Money" : "Cities"} ${i % 2 ? "today" : "before"} ${i}`, titleSource: "pdf", file: `${i}.pdf`, added: "2026-12-01T10:00:00.000Z", pages: 2, hasText: true, questions: [] }));
  }
  return library;
}

test("a library is sorted once the reader allows it, changed by hand, and as they left it the next time", async () => {
  const library = await stocked();
  const user = await tempDir("reading-user-");
  let app = await launch(user, { READING_APP_LIBRARY: library });
  try {
    let win = await app.firstWindow();
    const topics = () => win.locator(".topics .topic .name");
    await expect(win.getByRole("group", { name: "Let the AI sort" })).toContainText("Fake reads the title and the first lines of each document");
    await win.getByRole("group", { name: "Let the AI sort" }).getByRole("button", { name: "Let the AI sort" }).click();
    await expect(topics()).toHaveText(["About Cities", "About Money", "All documents"]);
    // Recent, folders and all: none of it runs out of the sheet.
    expect(await win.evaluate("(() => { const l = document.querySelector('.lists'); return l.scrollWidth - l.clientWidth; })()")).toBeLessThanOrEqual(0);

    // The reader makes a folder of their own beside the AI's, and moves a document to it out of one of the AI's.
    await win.getByRole("button", { name: "New folder" }).click();
    await win.getByRole("textbox", { name: "Name of the new folder" }).fill("Town walls");
    await win.getByRole("button", { name: "Create" }).click();
    await expect(topics()).toHaveText(["About Cities", "About Money", "Town walls", "All documents"]);
    await win.getByRole("button", { name: "About Cities, 4 documents" }).click();
    const rows = win.getByRole("list", { name: "Documents" }).locator(".title");
    await expect(rows).toHaveText(["Cities before 12", "Cities before 8", "Cities before 4", "Cities before 0"]);
    await win.locator(".docs .row", { hasText: "Cities before 8" }).hover();
    await win.getByRole("button", { name: "Move Cities before 8" }).click();
    await win.getByRole("combobox", { name: "Folder" }).selectOption({ label: "Town walls" });
    await win.getByRole("button", { name: "Move", exact: true }).click();
    await expect(rows).toHaveCount(3);
    // The folder the reader named is their own, among those the AI made. (The row has gone before the move is kept: its place was taken by the question.)
    const whose = async () => Object.fromEntries(JSON.parse(await readFile(join(library, "topics.json"), "utf8")).topics.map((t: { name: string; hand?: true }) => [t.name, t.hand === true]));
    await expect.poll(whose).toEqual({ "About Cities": false, "About Money": false, "Town walls": true });

    // Reading one and coming back leads to the folder it was opened from; what was read is then on top.
    await win.getByText("Cities before 4").click();
    await win.getByRole("button", { name: "Library" }).click();
    await expect(win.getByRole("heading", { level: 1 })).toContainText("About Cities");
    await win.getByRole("button", { name: "Library" }).click();
    await expect(topics()).toHaveText(["About Cities", "About Money", "Town walls", "All documents"]);
    await expect(win.getByRole("list", { name: "Recent" }).locator(".title").first()).toHaveText("Cities before 4");

    await win.locator(".topics .row", { hasText: "Town walls" }).hover();
    await win.getByRole("button", { name: "Merge Town walls" }).click();
    await win.getByRole("combobox", { name: "Folder" }).selectOption({ label: "About Cities" });
    await win.getByRole("button", { name: "Merge", exact: true }).click();
    await expect(topics()).toHaveText(["About Cities", "About Money", "All documents"]);

    // The books of a folder have one colour, which the reader changes; one book can have another.
    const colours = (name: string) => win.getByRole("button", { name }).locator("i").evaluateAll((els) => [...new Set(els.map((e) => /cover-\d+/.exec(e.className)?.[0]))]);
    await expect.poll(() => colours("About Cities, 4 documents")).toHaveLength(1);
    await win.locator(".topics .row", { hasText: "About Cities" }).hover();
    await win.getByRole("button", { name: "Colour of About Cities" }).click();
    await win.getByRole("button", { name: "Plum" }).click();
    await expect.poll(() => colours("About Cities, 4 documents")).toEqual(["cover-6"]);
    await win.getByRole("button", { name: "About Cities, 4 documents" }).click();
    // Its book is pressed, and the colours stand round it, all of them in the window and none over another.
    const book = win.getByRole("button", { name: "Colour of Cities before 0" });
    await book.click();
    const ring = win.getByRole("group", { name: "Colour of Cities before 0" });
    await expect(ring).toBeVisible();
    await win.evaluate("Promise.all(document.querySelector('.ring').getAnimations({ subtree: true }).map((a) => a.finished)).then(() => 0)");
    const middle = (b: { x: number; y: number; width: number; height: number } | null) => [b!.x + b!.width / 2, b!.y + b!.height / 2] as const;
    const [x, y] = middle(await book.locator(".book").boundingBox());
    const places = await Promise.all((await ring.locator("button.pick").all()).map(async (b) => middle(await b.boundingBox())));
    expect(places).toHaveLength(12);
    const far = places.map(([px, py]) => Math.hypot(px - x, py - y));
    expect(Math.max(...far) - Math.min(...far)).toBeLessThan(1.5);
    for (const [i, [px, py]] of places.entries()) for (const [qx, qy] of places.slice(i + 1)) expect(Math.hypot(px - qx, py - qy)).toBeGreaterThan(18);
    await expect(ring).toBeInViewport({ ratio: 1 });
    // A press where the book is, which now lies under the ring's own, puts them away; so does one between the colours,
    // and one of the ground. None of them is a press of the painting, which would come up under it.
    const painting = () => win.evaluate("document.documentElement.classList.contains('painting-shown')");
    for (const [px, py] of [[x, y], [x + 24, y + 10], [12, 300]] as const) {
      await win.mouse.move(px, py);
      await win.mouse.down();
      expect(await painting()).toBe(false);
      await win.mouse.up();
      await expect(ring).toHaveCount(0);
      await win.mouse.click(x, y);
      await expect(ring).toBeVisible();
    }
    // The colours come out from under the pointer, which is still where the book was pressed. None of them is tried as it
    // passes, and a quick second press chooses none.
    await win.mouse.click(x, y);
    await expect(ring).toHaveCount(0);
    const own = await book.locator(".book").getAttribute("class");
    await win.evaluate(`(() => {
      window.looks = new Set();
      const look = () => {
        const middle = document.querySelector(".ring .book");
        if (middle) window.looks.add(middle.className);
        window.looking = requestAnimationFrame(look);
      };
      look();
    })()`);
    await win.mouse.click(x, y);
    await win.waitForTimeout(500);
    expect(await win.evaluate("cancelAnimationFrame(window.looking), [...window.looks]")).toEqual([own]);
    await win.mouse.click(x, y);
    await expect(ring).toHaveCount(0);
    await win.mouse.click(x, y);
    await win.waitForTimeout(60);
    await win.mouse.click(x, y);
    await expect(ring).toHaveCount(0);
    expect(await book.locator(".book").getAttribute("class")).toBe(own);
    await win.mouse.click(x, y);
    await win.getByRole("button", { name: "Rose" }).click();
    await expect(ring).toHaveCount(0);
    // It was the book that was pressed, not the document.
    await expect(rows).toHaveCount(4);
    await win.getByRole("button", { name: "Library" }).click();
    await expect.poll(async () => (await colours("About Cities, 4 documents")).toSorted()).toEqual(["cover-10", "cover-6"]);

    // A new document finds its own place.
    const kept = JSON.parse(await readFile(join(library, "topics.json"), "utf8"));
    expect(Object.keys(kept.docs)).toHaveLength(16);
    await app.close();
    app = await launch(user, { READING_APP_LIBRARY: library, READING_APP_PICK: join(process.cwd(), "tests/fixtures/two-pages.pdf") });
    win = await app.firstWindow();
    await expect(topics()).toHaveText(["About Cities", "About Money", "All documents"]);
    await expect.poll(async () => (await colours("About Cities, 4 documents")).toSorted()).toEqual(["cover-10", "cover-6"]);
    await win.getByRole("button", { name: "Add file" }).click();
    await expect(topics()).toHaveText(["About Cities", "About Money", "About two-pages", "All documents"]);

    // Stopped, the AI's folders are put away, and the reader has none of their own: one list, and the way to have it sort again.
    await win.getByRole("button", { name: "Stop AI sorting" }).click();
    await expect(win.getByRole("list", { name: "Documents" }).locator(".title")).toHaveCount(17);
    await expect(win.getByRole("heading", { name: "Folders" })).toHaveCount(0);
    await expect(win.getByRole("button", { name: "Let the AI sort" })).toBeVisible();

    // Let again, its folders are back. With each of them removed none is in sight, and it is stopped at the documents' heading: what is added next would be sent to it.
    await win.getByRole("button", { name: "Let the AI sort" }).click();
    await win.getByRole("group", { name: "Let the AI sort" }).getByRole("button", { name: "Let the AI sort" }).click();
    await expect(topics()).toHaveText(["About Cities", "About Money", "About two-pages", "All documents"]);
    for (const name of ["About Cities", "About Money", "About two-pages"]) {
      await win.locator(".topics .row", { hasText: name }).hover();
      await win.getByRole("button", { name: `Remove the folder ${name}` }).click();
      await win.getByRole("button", { name: "Remove folder" }).click();
      await expect(win.locator(".topics .topic .name", { hasText: name })).toHaveCount(0);
    }
    await expect(win.getByRole("heading", { name: "Folders" })).toHaveCount(0);
    const stop = win.locator(".heading", { hasText: "Documents" }).getByRole("button", { name: "Stop AI sorting" });
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(win.getByRole("button", { name: "Stop AI sorting" })).toHaveCount(0);
    await expect(win.locator(".heading", { hasText: "Documents" }).getByRole("button", { name: "Let the AI sort" })).toBeVisible();
  } finally {
    await app.close();
  }
});
