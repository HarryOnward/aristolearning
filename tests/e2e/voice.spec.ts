import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { launch, tempDir } from "./helpers";

// Chromium's own stand-in microphone and camera: no real device is touched. (Its companion switch that
// answers permission requests is left out on purpose: the app's own rules are what is under test.)
const FAKE_DEVICES = ["--use-fake-device-for-media-stream"];

let app: ElectronApplication;
let win: Page;
test.beforeEach(async () => {
  app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake", READING_APP_SPEECH: "fake" }, FAKE_DEVICES);
  win = await app.firstWindow();
  await win.getByRole("button", { name: "Add file" }).click();
  await win.locator("button.doc").first().click();
  await win.getByRole("button", { name: "Ask a question" }).click();
  await expect(win.getByRole("textbox")).toBeEnabled();
});
test.afterEach(async () => {
  await app.close();
});

test("speaking puts the words in the question box, after what was typed, without sending", async () => {
  await win.getByRole("textbox").fill("First,");
  await win.getByRole("button", { name: "Voice input" }).click();
  await expect(win.getByRole("button", { name: "Finish recording" })).toBeVisible();
  await win.waitForTimeout(1300);
  await win.getByRole("button", { name: "Finish recording" }).click();
  // The stand-in recogniser reports how much sound reached it, and how loud: a real recording of the stand-in
  // microphone's beeps, resampled, crossed into the app.
  await expect(win.getByRole("textbox")).toHaveValue(/^First, Heard \d+\.\d seconds of sound, loudest \d\.\d\d\.$/);
  const [, seconds, loudest] = (await win.getByRole("textbox").inputValue()).match(/Heard (\d+\.\d) seconds of sound, loudest (\d\.\d\d)/)!.map(Number);
  expect(seconds).toBeGreaterThan(0.8);
  expect(seconds).toBeLessThan(4);
  expect(loudest).toBeGreaterThan(0.2);
  await expect(win.locator(".questions > li")).toHaveCount(0);
  await expect(win.getByRole("button", { name: "Voice input" })).toBeVisible();
});

test("what is being said is read in the question box while the reader is still speaking, and cannot be sent or changed until they are done", async () => {
  const box = win.getByRole("textbox");
  await box.fill("First,");
  await win.getByRole("button", { name: "Voice input" }).click();
  await expect(win.getByRole("button", { name: "Finish recording" })).toBeVisible();
  // The stand-in recogniser says how much sound it was given: that grows while the recording goes on.
  await expect(box).toHaveValue(/^First, Heard \d+\.\d seconds of sound, loudest \d\.\d\d\.$/, { timeout: 15_000 });
  const sofar = Number((await box.inputValue()).match(/Heard (\d+\.\d)/)![1]);
  await expect(win.getByRole("button", { name: "Finish recording" })).toBeVisible();
  await expect(box).toHaveAttribute("readonly", "");
  await expect(win.getByRole("button", { name: "Send" })).toBeDisabled();
  await expect.poll(async () => Number((await box.inputValue()).match(/Heard (\d+\.\d)/)![1]), { timeout: 15_000 }).toBeGreaterThan(sofar);

  await win.getByRole("button", { name: "Finish recording" }).click();
  await expect(win.getByRole("button", { name: "Voice input" })).toBeVisible();
  await expect(box).toHaveValue(/^First, Heard \d+\.\d seconds of sound, loudest \d\.\d\d\.$/);
  await expect(box).not.toHaveAttribute("readonly", "");
  await expect(win.getByRole("button", { name: "Send" })).toBeEnabled();
  await expect(win.locator(".questions > li")).toHaveCount(0);
});

test("a cancelled recording leaves the box as it was", async () => {
  await win.getByRole("button", { name: "Voice input" }).click();
  await win.getByRole("button", { name: "Cancel" }).click();
  await expect(win.getByRole("button", { name: "Voice input" })).toBeVisible();
  await expect(win.getByRole("textbox")).toHaveValue("");
});

test("the page may use the microphone and nothing else", async () => {
  // As text, run in the page: this file is compiled without the browser's types.
  const ask = (constraints: string) => win.evaluate<string>(`navigator.mediaDevices.getUserMedia(${constraints}).then((s) => (s.getTracks().forEach((t) => t.stop()), "allowed"), (e) => e.name)`);
  expect(await ask("{ audio: true }")).toBe("allowed");
  expect(await ask("{ video: true }")).toBe("NotAllowedError");
  expect(await ask("{ audio: true, video: true }")).toBe("NotAllowedError");
  expect(await win.evaluate<string>(`navigator.permissions.query({ name: "geolocation" }).then((p) => p.state)`)).toBe("denied");
});

test("speaking into a highlight's note writes the words there, to be read over and saved", async () => {
  const line = win.locator('[data-page="1"] .textLayer').getByText("Alpha page one");
  const box = (await line.boundingBox())!;
  await win.mouse.move(box.x + 1, box.y + box.height / 2);
  await win.mouse.down();
  await win.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
  await win.mouse.up();
  await win.getByRole("toolbar", { name: "Selection" }).getByRole("button", { name: "Note" }).click();
  const card = win.getByRole("dialog", { name: "Highlight" });
  const note = card.getByRole("textbox", { name: "Your note" });
  await expect(note).toBeFocused();
  await win.keyboard.type("First,");
  await card.getByRole("button", { name: "Voice input" }).click();
  await expect(card.getByRole("button", { name: "Finish recording" })).toBeVisible();
  await win.waitForTimeout(1300);
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-speaking.png` });
  await card.getByRole("button", { name: "Finish recording" }).click();
  await expect(note).toHaveValue(/^First, Heard \d+\.\d seconds of sound, loudest \d\.\d\d\.$/);
  await expect(note).toBeFocused();
  // The card is still inside the pane with the recording buttons in it, and nothing was asked.
  await expect(win.locator(".questions > li")).toHaveCount(0);
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card).toHaveCount(0);
  await expect(win.locator('[data-page="1"] .note-flag')).toHaveCount(1);
  await win.getByRole("button", { name: /^Notebook/ }).click();
  await expect(win.locator("li.marked .words")).toHaveText(/^First, Heard /);
});
