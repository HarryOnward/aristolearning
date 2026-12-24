import { expect, test } from "@playwright/test";
import { copyFile, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { launch, tempDir } from "./helpers";

test("the first time, the app asks where the reading is kept, and makes the folder it offers", async () => {
  const [user, documents] = [await tempDir("reading-user-"), await tempDir("reading-documents-")];
  let app = await launch(user, { READING_APP_DOCUMENTS: documents });
  let win = await app.firstWindow();
  await expect(win.getByRole("dialog", { name: "Where should your reading be kept?" })).toBeVisible();
  expect(await readdir(documents)).toEqual([]);
  await win.waitForTimeout(500);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-place.png` });
  await win.getByRole("button", { name: "Keep it here" }).click();
  await expect(win.getByText("Add a file or a web page to start reading.")).toBeVisible();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  expect(await readdir(documents)).toEqual(["Aristolearning"]);
  await app.close();

  app = await launch(user, { READING_APP_DOCUMENTS: documents });
  win = await app.firstWindow();
  await expect(win.getByText("Add a file or a web page to start reading.")).toBeVisible();
  await expect(win.getByRole("dialog")).toHaveCount(0);
  await app.close();
});

test("the library stays where it is in its window: only a list too long for it moves, under its search", async () => {
  const [library, from] = [await tempDir("reading-lib-"), await tempDir("reading-src-")];
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: library });
  const win = await app.firstWindow();
  const spare = () => win.evaluate<number>("document.scrollingElement.scrollHeight - innerHeight");
  await expect(win.getByText("Add a file or a web page to start reading.")).toBeVisible();
  expect(await spare()).toBe(0);
  const files = Array.from({ length: 16 }, (_, n) => join(from, `Paper ${n + 1}.pdf`));
  for (const f of files) await copyFile(resolve("tests/fixtures/two-pages.pdf"), f);
  await win.evaluate(`(() => { const input = document.createElement("input"); input.type = "file"; input.multiple = true; input.id = "carried"; input.style.position = "fixed"; document.body.append(input); })()`);
  await win.locator("#carried").setInputFiles(files);
  await win.evaluate(`(() => {
    const carried = new DataTransfer();
    for (const file of document.querySelector("#carried").files) carried.items.add(file);
    const library = document.querySelector("main.library");
    for (const type of ["dragenter", "dragover", "drop"]) library.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: carried }));
    document.querySelector("#carried").remove();
  })()`);
  await expect(win.locator("button.doc")).toHaveCount(16, { timeout: 20_000 });
  expect(await spare()).toBe(0);
  const find = win.getByRole("searchbox", { name: "Find" });
  const at = (await find.boundingBox())!;
  await win.locator("button.doc").last().scrollIntoViewIfNeeded();
  await expect(win.locator("button.doc").last()).toBeInViewport({ ratio: 1 });
  expect(await find.boundingBox()).toEqual(at);
  const sheet = (await win.locator("main.library").boundingBox())!;
  expect(sheet.y + sheet.height).toBeLessThan(await win.evaluate<number>("innerHeight - 40"));
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-long.png` });
  await app.close();
});

test("the window comes back as large as it was left", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  const size = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getSize());
  let app = await launch(user, { READING_APP_LIBRARY: library });
  await app.firstWindow();
  expect(await size()).toEqual([1280, 860]);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(940, 660));
  await app.close();
  app = await launch(user, { READING_APP_LIBRARY: library });
  await app.firstWindow();
  expect(await size()).toEqual([940, 660]);
  await app.close();
});

test("the window is no larger at each start where the system says it is some pixels larger than it is", async () => {
  const [user, library] = [await tempDir("reading-user-"), await tempDir("reading-lib-")];
  for (let i = 0; i < 3; i++) {
    const app = await launch(user, { READING_APP_LIBRARY: library });
    await app.firstWindow();
    // As Windows does where the screen is enlarged by half.
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]!, { x, y, width, height } = win.getNormalBounds();
      win.getNormalBounds = () => ({ x, y, width: width + 4, height: height + 2 });
    });
    await app.close();
    expect(JSON.parse(await readFile(join(user, "window.json"), "utf8"))).toMatchObject({ width: 1280, height: 860 });
  }
});
