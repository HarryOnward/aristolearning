import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { launch, tempDir } from "./helpers";

/** What is painted behind an element, as the browser worked it out. (As text: this file has no browser types.) */
const painted = (selector: string) => `(() => {
  const s = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
  return { image: s.backgroundImage, colour: s.backgroundColor, behind: s.backdropFilter };
})()`;

const alpha = (colour: string) => Number(/rgba\(.*,\s*([\d.]+)\)/.exec(colour)?.[1] ?? 1);

test("the ground and the page that lies on it are plain, the library lies on the painting's squares, and buttons let the ground show through", async () => {
  const app = await launch(await tempDir("reading-user-"), {
    READING_APP_LIBRARY: await tempDir("reading-lib-"),
    READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"),
    READING_APP_PROVIDER: "fake",
  });
  try {
    const win = await app.firstWindow();
    await win.getByRole("button", { name: "Add file" }).click();
    await win.locator("button.doc").first().waitFor();

    const ground = (await win.evaluate(painted("body"))) as { image: string };
    expect(ground.image).toBe("none");

    // In the library the squares have a painting's colours, behind everything and out of the pointer's way, and the list is a sheet of clear paper on them.
    await win.locator("canvas.painting").waitFor({ state: "attached" });
    const painting = await win.evaluate(`(() => {
      const s = getComputedStyle(document.querySelector("canvas.painting"));
      return { z: s.zIndex, pointer: s.pointerEvents };
    })()`);
    expect(painting).toEqual({ z: "-1", pointer: "none" });
    const sheet = alpha(await win.evaluate<string>(`getComputedStyle(document.querySelector("main.library"), "::after").backgroundColor`));
    expect(sheet).toBeGreaterThanOrEqual(0.7);
    expect(sheet).toBeLessThan(1);

    const button = (await win.evaluate(painted(".library .tools .btn:not(.primary)"))) as { colour: string; behind: string };
    expect(alpha(button.colour)).toBeLessThan(0.5);
    expect(button.behind).toContain("blur");
    // The one action stays dark enough to read white on, whatever is behind it.
    // (It was just pressed, and takes a moment to come back from being out of use.)
    const main = async () => alpha(((await win.evaluate(painted(".library .tools .btn.primary"))) as { colour: string }).colour);
    await expect.poll(main).toBeGreaterThanOrEqual(0.85);
    expect(await main()).toBeLessThan(1);

    await win.locator("button.doc").first().click();
    await win.locator(".page canvas").first().waitFor();
    const page = (await win.evaluate(painted(".pdf .page"))) as { image: string; colour: string };
    expect(page.image).toBe("none");
    expect(page.colour).toBe("rgb(255, 255, 255)");
  } finally {
    await app.close();
  }
});
