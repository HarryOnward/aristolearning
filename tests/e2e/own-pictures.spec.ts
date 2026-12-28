import { expect, test, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { drawn, launch, tempDir } from "./helpers";

const shot = async (win: Page, name: string) => {
  if (process.env["SHOT"]) await win.screenshot({ path: `${process.env["SHOT"]}-own-${name}.png` });
};

test("the reader's own pictures take their turn on the ground, are there the next time, and can be removed", async () => {
  const [user, trash, from] = [await tempDir("reading-user-"), await tempDir("reading-trash-"), await tempDir("reading-src-")];
  const env = { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_TRASH: trash };
  let app = await launch(user, env);
  try {
    let win = await app.firstWindow();
    const label = () => win.locator(".painting-name:not(.answers-by)").last();
    const more = () => win.getByRole("button", { name: "More" });
    await more().click();
    await expect(win.getByRole("button", { name: "Read about it" })).toBeVisible();
    await win.waitForTimeout(300);
    await shot(win, "more");
    await win.keyboard.press("Escape");
    const sunset = join(from, "Sunset over the bay.png");
    await writeFile(sunset, await drawn(win));
    await writeFile(join(from, "letter.jpg"), "not a picture");
    const files = [sunset, join(from, "letter.jpg")];
    // What a phone takes, which only macOS opens for the app.
    if (process.platform === "darwin") {
      await promisify(execFile)("/usr/bin/sips", ["-s", "format", "heic", sunset, "--out", join(from, "IMG_2031.HEIC")]);
      files.push(join(from, "IMG_2031.HEIC"));
    }
    await win.locator("input[type=file]").setInputFiles(files);
    await expect(label()).toContainText("Sunset over the bay");
    await expect(win.getByRole("alert")).toHaveText("“letter.jpg” could not be opened as a picture.");
    await more().click();
    await expect(win.getByRole("button", { name: "Remove" })).toBeVisible();
    await expect(win.getByRole("button", { name: "Read about it" })).toHaveCount(0);
    await win.keyboard.press("Escape");
    const kept = await readdir(join(user, "pictures"));
    expect(kept).toHaveLength(files.length - 1);
    // Small copies: the reader's own files are neither moved nor used again.
    for (const f of kept) expect((await readFile(join(user, "pictures", f))).length).toBeLessThan(400_000);
    await win.waitForTimeout(2000);
    await shot(win, "mosaic");
    await win.mouse.move(150, 600);
    await win.mouse.down();
    await win.waitForTimeout(1200);
    await shot(win, "held");
    await win.mouse.up();
    if (process.platform === "darwin") {
      await win.getByRole("button", { name: "Another" }).click();
      await expect(label()).toContainText("IMG_2031");
    }
    await win.getByRole("button", { name: "Another" }).click();
    await expect(label().getByRole("link")).toBeVisible();
    await shot(win, "painting");

    // Still there after the app was closed, and found among all the pictures without going through every painting
    // to come to it; then it is taken away, and only the app's copy of it.
    await app.close();
    app = await launch(user, env);
    win = await app.firstWindow();
    await expect(win.locator(".painting-name:not(.answers-by)")).toBeVisible();
    await win.getByRole("button", { name: "All pictures" }).click();
    const all = win.getByRole("dialog", { name: "All pictures" });
    await all.getByRole("button", { name: "Sunset over the bay" }).click();
    await all.getByRole("button", { name: "Use as background" }).click();
    await expect(label()).toContainText("Sunset over the bay");
    await more().click();
    await win.getByRole("button", { name: "Remove" }).click();
    await expect(label()).not.toContainText("Sunset");
    expect(await readdir(trash)).toEqual([expect.stringContaining("Sunset over the bay.jpg")]);
    expect(await readdir(from)).toContain("Sunset over the bay.png");
  } finally {
    await app.close();
  }
});
