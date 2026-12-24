import { expect, test } from "@playwright/test";
import { realpath } from "node:fs/promises";
import { launch, tempDir } from "./helpers";

test("the window cannot be taken somewhere else", async () => {
  const app = await launch(await tempDir("reading-user-"));
  const win = await app.firstWindow();
  await expect(win.getByRole("heading", { name: "Library" })).toBeVisible();
  // Asked of the main process: after a refused navigation Playwright's own view of the page waits for a load that never comes.
  const inPage = (js: string) => app.evaluate(({ BrowserWindow }, code) => BrowserWindow.getAllWindows()[0]!.webContents.executeJavaScript(code), js);
  const url = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getURL());
  const home = await url();

  // What dropping a file on the window, or a link in a document, would do.
  await inPage('void (location.href = "file:///nonexistent-reading-app-test.html")');
  await new Promise((r) => setTimeout(r, 500));
  expect(await url()).toBe(home);
  expect(await inPage('document.querySelector("h1")?.textContent')).toBe("Library");

  await inPage('void window.open("about:blank")');
  await new Promise((r) => setTimeout(r, 500));
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await app.close();
});

test("the app and its window go by the name Aristolearning, and what it keeps stays where it was", async () => {
  const userData = await realpath(await tempDir("reading-user-"));
  const app = await launch(userData);
  const win = await app.firstWindow();
  await expect(win.getByRole("heading", { name: "Library" })).toBeVisible();
  const seen = await app.evaluate(({ app, BrowserWindow }) => ({
    name: app.getName(),
    title: BrowserWindow.getAllWindows()[0]!.getTitle(),
    kept: [app.getPath("userData"), app.getPath("sessionData")],
  }));
  expect(seen).toEqual({ name: "Aristolearning", title: "Aristolearning", kept: [userData, userData] });
  await app.close();
});
