import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { launch, tempDir } from "./helpers";

// The stand-in provider answers with the question's own text, so a long question gives a long answer.
const LONG = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1} of a long answer.`).join("\n\n");

test("a long answer is read from its start: neither the slip nor the pages follow it down", async () => {
  const app = await launch(await tempDir("reading-user-"), { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake" });
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().click();
    const pages = () => win.locator(".pdf").evaluate((el) => el.scrollTop);
    const ask = async (text: string) => {
      await win.getByRole("textbox").fill(text);
      const before = await pages();
      await win.keyboard.press("Enter");
      await expect(win.getByRole("button", { name: "Send" })).toBeVisible();
      await expect(win.locator(".turn-note")).toHaveCount(0);
      expect(await pages()).toBe(before);
    };
    /** Where the last element matching `selector` is in the open slip, whose height is given too, and how far the slip could still scroll. */
    const place = (selector: string) =>
      win.evaluate(`(() => {
        const panel = document.querySelector(".thread");
        const item = [...panel.querySelectorAll(${JSON.stringify(selector)})].at(-1);
        return { below: Math.round(item.getBoundingClientRect().top - panel.getBoundingClientRect().top), height: panel.clientHeight, more: Math.round(panel.scrollHeight - panel.clientHeight - panel.scrollTop) };
      })()`) as Promise<{ below: number; height: number; more: number }>;

    await win.getByRole("button", { name: "Ask a question" }).click();
    await ask("A short first question");
    // A follow-up whose answer is far longer than the slip: the reader is left at its start, with the rest below.
    await ask(LONG);
    const long = await place(".follow-up");
    expect(long.below).toBeGreaterThan(-4);
    expect(long.below).toBeLessThan(long.height / 2 + 4);
    expect(long.more).toBeGreaterThan(300);

    // A new question has a flag and a slip of its own, and the first one folds.
    await win.getByRole("button", { name: "Ask a question" }).click();
    await ask("A short second question");
    await expect(win.locator(".answer")).toContainText("Fake answer to: A short second question");
    expect(await win.locator(".questions > li").count()).toBe(2);
    expect(await win.locator("li .flag[aria-expanded=true]").count()).toBe(1);
  } finally {
    await app.close();
  }
});
