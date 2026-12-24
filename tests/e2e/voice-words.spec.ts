import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, tempDir } from "./helpers";

test("what is said is recognised with the open document's words in mind", async () => {
  const file = join(await tempDir("reading-file-"), "cold.md");
  await writeFile(file, "# How cold is made\n\nThe isobutane boils in the evaporator. The evaporator is cold.\n\nThen the isobutane goes to the condenser, and the condenser is warm.\n");
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: file, READING_APP_PROVIDER: "fake", READING_APP_SPEECH: "fake-words" }, ["--use-fake-device-for-media-stream"]);
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click();
    await win.getByRole("button", { name: "Ask a question" }).click();
    await expect(win.getByRole("textbox")).toBeEnabled();
    await win.getByRole("button", { name: "Voice input" }).click();
    await expect(win.getByRole("button", { name: "Finish recording" })).toBeVisible();
    await win.waitForTimeout(1000);
    await win.getByRole("button", { name: "Finish recording" }).click();
    await expect(win.getByRole("textbox")).toHaveValue(/Expected .*evaporator/);
    for (const word of ["isobutane", "condenser"]) await expect(win.getByRole("textbox")).toHaveValue(new RegExp(word));
  } finally {
    await app.close();
  }
});
