import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { BUILT, launch, tempDir } from "./helpers";

const electronPath = createRequire(import.meta.url)("electron") as unknown as string;

// A quit that starts outside the app's own code (the system's quit command, a terminate signal) takes a
// different path through Electron from app.quit() called by a test driver, so it is tested as a plain process.
test("the app exits when the system asks it to quit", async () => {
  const child = spawn(electronPath, [BUILT, `--user-data-dir=${await tempDir("reading-user-")}`], { stdio: "ignore", env: { ...process.env, READING_APP_BACKGROUND: "1" } });
  const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  await new Promise((r) => setTimeout(r, 3000));
  expect(child.exitCode).toBeNull();

  child.kill("SIGTERM");
  const outcome = await Promise.race([exited.then(() => "exited"), new Promise((r) => setTimeout(() => r("still running after 5 s"), 5000))]);
  if (outcome !== "exited") child.kill("SIGKILL");
  expect(outcome).toBe("exited");
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// Windows has no such signal: there a program is asked to quit through its window, and what stands in for the AI has to be an .exe.
const EXE = process.env["READING_E2E_CLAUDE_EXE"];

test("quitting while an answer is arriving keeps what arrived and leaves no agent process behind", async () => {
  test.skip(process.platform === "win32" && !EXE, "needs READING_E2E_CLAUDE_EXE: tests/e2e/stand-in-claude.mjs as a program for Windows");
  const library = await tempDir("reading-lib-");
  const pidFile = join(await tempDir("reading-pid-"), "pid");
  const app = await launch(await tempDir("reading-user-"), {
    READING_APP_LIBRARY: library,
    READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"),
    READING_APP_CLAUDE: EXE ?? resolve("tests/e2e/stand-in-claude.mjs"),
    STAND_IN_PID_FILE: pidFile,
  });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByRole("textbox").fill("What is this?");
  await win.getByRole("button", { name: "Send" }).click();
  await expect(win.getByText("Half an answer")).toBeVisible();
  await expect(win.getByRole("button", { name: "Stop" })).toBeVisible();
  const agent = Number(await readFile(pidFile, "utf8"));
  expect(alive(agent)).toBe(true);

  const exited = new Promise((r) => app.process().once("exit", r));
  if (process.platform === "win32") void app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close()).catch(() => {});
  else app.process().kill("SIGTERM");
  expect(await Promise.race([exited.then(() => "exited"), new Promise((r) => setTimeout(() => r("still running after 8 s"), 8000))])).toBe("exited");

  const [folder] = await readdir(library);
  const record = JSON.parse(await readFile(join(library, folder!, "record.json"), "utf8"));
  expect(record.questions[0].turns[0]).toMatchObject({ question: "What is this?", answer: "Half an answer", status: "stopped" });
  await expect.poll(() => alive(agent), { timeout: 5000 }).toBe(false);
});

test("quitting while a question is only being typed leaves no agent process behind", async () => {
  const pidFile = join(await tempDir("reading-pid-"), "pid");
  const app = await launch(await tempDir("reading-user-"), {
    READING_APP_LIBRARY: await tempDir("reading-lib-"),
    READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"),
    READING_APP_CLAUDE: resolve("tests/e2e/stand-in-claude.mjs"),
    STAND_IN_PID_FILE: pidFile,
  });
  const win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Ask a question" }).click();
  await win.getByRole("textbox").fill("What");
  // Claude is started as soon as something is typed, so that it is ready when the question is sent.
  await expect.poll(() => readFile(pidFile, "utf8").catch(() => ""), { timeout: 5000 }).not.toBe("");
  const agent = Number(await readFile(pidFile, "utf8"));

  const exited = new Promise((r) => app.process().once("exit", r));
  app.process().kill("SIGTERM");
  expect(await Promise.race([exited.then(() => "exited"), new Promise((r) => setTimeout(() => r("still running after 8 s"), 8000))])).toBe("exited");
  await expect.poll(() => alive(agent), { timeout: 5000 }).toBe(false);
});
