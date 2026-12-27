import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { launch, standInForSound, tempDir } from "./helpers";

let app: ElectronApplication;
let win: Page;
let env: Record<string, string>;
let userData: string;
const SILENT = ["--mute-audio"];

/** Listens to what goes to the loudspeaker, just before it, in every sound context the page opens. (As text, run in the page.) */
const listenIn = `(() => {
  const ears = [];
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to === this.context.destination) {
      const ear = this.context.createAnalyser();
      ear.fftSize = 8192;
      connect.call(this, ear);
      ears.push(ear);
    }
    return connect.call(this, to, ...rest);
  };
  window.level = () => Math.max(0, ...ears.map((ear) => {
    if (ear.context.state !== "running") return 0;
    const x = new Float32Array(ear.fftSize);
    ear.getFloatTimeDomainData(x);
    return Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  }));
  // How far the loudest instant of some seconds stands over their level.
  window.standsOut = async (seconds) => {
    let most = 0, sum = 0, count = 0;
    for (const until = performance.now() + seconds * 1000; performance.now() < until; await new Promise((r) => setTimeout(r, 100))) {
      for (const ear of ears) {
        if (ear.context.state !== "running") continue;
        const x = new Float32Array(ear.fftSize);
        ear.getFloatTimeDomainData(x);
        for (const v of x) { most = Math.max(most, Math.abs(v)); sum += v * v; count++; }
      }
    }
    return most / Math.sqrt(sum / count);
  };
})()`;
/** The loudest it is over a second, so that a pause between two notes is not taken for silence. */
const loudest = () =>
  win.evaluate<number>(`(async () => { let most = 0; for (let i = 0; i < 10; i++) { most = Math.max(most, window.level()); await new Promise((r) => setTimeout(r, 100)); } return most; })()`);
const button = () => win.getByRole("button", { name: /^Background sound/ });
const shot = async (name: string) => {
  if (!process.env["SHOT"]) return;
  await win.waitForTimeout(400); // It has finished opening.
  await win.screenshot({ path: `${process.env["SHOT"]}-${name}.png` });
};
const start = async () => {
  app = await launch(userData, env, SILENT);
  win = await app.firstWindow();
  await win.evaluate(listenIn);
};

test.beforeEach(async () => {
  userData = await tempDir("reading-user-");
  env = { READING_APP_LIBRARY: await tempDir("reading-lib-"), READING_APP_PICK: resolve("tests/fixtures/two-pages.pdf"), READING_APP_PROVIDER: "fake", READING_APP_SPEECH: "fake" };
  await start();
  await win.getByRole("button", { name: "Add file" }).click();
});
test.afterEach(async () => {
  await app.close();
});

test("the background sound: put on in the library, it goes on in a document, and is there again next time, waiting", async () => {
  await button().click();
  await shot("library");
  // It opens upwards out of the lower left corner.
  const [panel, note] = [(await win.getByRole("dialog").boundingBox())!, (await button().boundingBox())!];
  const { width, height } = await win.evaluate<{ width: number; height: number }>("({ width: innerWidth, height: innerHeight })");
  expect(panel.x).toBe(note.x);
  expect(note.x).toBeLessThan(30);
  expect(height - (note.y + note.height)).toBeLessThan(30);
  expect(panel.y + panel.height).toBeLessThan(note.y);
  expect(panel.width).toBeLessThan(width * 0.3);
  await win.getByRole("button", { name: "Rainy window", exact: true }).click();
  await expect.poll(loudest, { timeout: 15_000 }).toBeGreaterThan(0.01);
  await win.waitForTimeout(1500);
  await shot("rainy");
  await win.keyboard.press("Escape");
  await expect(win.getByRole("dialog")).toHaveCount(0);
  // Only its picture is still poured into the button. Its strips have no blur of their own, which would make it halt.
  const strips = await win.evaluate<{ all: number; blurred: number }>(`(() => {
    const all = [...document.querySelectorAll(".sound-strip *")];
    return { all: all.length, blurred: all.filter((el) => getComputedStyle(el).backdropFilter !== "none").length };
  })()`);
  expect(strips.all).toBeGreaterThan(0);
  expect(strips.blurred).toBe(0);
  await expect(win.locator(".sound-pour")).toHaveCount(0);

  await win.locator("button.doc").first().click();
  await expect(win.locator("canvas").first()).toBeVisible();
  await expect(button()).toHaveCount(1);
  await expect(button()).toHaveAccessibleName("Background sound, playing");
  expect(await loudest()).toBeGreaterThan(0.01);
  await button().click();
  await expect(win.getByRole("button", { name: "Rainy window", exact: true })).toHaveAttribute("aria-pressed", "true");
  await shot("reader");
  // In the smallest window there is, all of it can still be reached.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(900, 600));
  await win.getByRole("button", { name: "90 min" }).scrollIntoViewIfNeeded();
  await expect(win.getByRole("button", { name: "90 min" })).toBeInViewport({ ratio: 1 });
  await shot("small");
  await win.keyboard.press("Escape");
  for (const view of ["Question map", "Explain"]) {
    await win.getByRole("button", { name: view }).click();
    await expect(button()).toBeInViewport({ ratio: 1 });
    // It has a place of its own: the map ends above it.
    if (view === "Question map") {
      const map = (await win.locator(".map .panel").boundingBox())!;
      expect(map.y + map.height).toBeLessThan((await button().boundingBox())!.y);
    }
    await shot(view);
  }
  await win.getByRole("button", { name: "Read", exact: true }).click();
  await button().click();
  await win.getByRole("button", { name: "Pause" }).click();
  await expect.poll(loudest).toBeLessThan(0.0005);

  await app.close();
  await start();
  await win.getByRole("button", { name: "Background sound", exact: true }).click();
  await expect(win.getByRole("button", { name: "Rainy window", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await loudest()).toBe(0);
  await win.getByRole("button", { name: "Play" }).click();
  await expect.poll(loudest, { timeout: 15_000 }).toBeGreaterThan(0.01);
});

test("a mix can be removed with the mouse, whoever made it, and everything put back as it was", async () => {
  await button().click();
  const dialog = win.getByRole("dialog");
  await win.getByRole("button", { name: "After dark", exact: true }).click();
  const rain = (await win.getByRole("slider", { name: "Rain", exact: true }).boundingBox())!;
  await win.mouse.click(rain.x + rain.width * 0.6, rain.y + rain.height / 2);
  const birds = (await win.getByRole("slider", { name: "Birds", exact: true }).boundingBox())!;
  await win.mouse.click(birds.x + birds.width * 0.5, birds.y + birds.height / 2);
  await win.getByRole("button", { name: "Save mix" }).click();
  await shot("saved");
  const mixes = dialog.getByRole("list", { name: "Mixes" }).getByRole("listitem");
  await expect(mixes).toHaveCount(7);
  await expect(win.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await mixes.last().getByRole("button").click();
  await shot("removing");
  // The way to remove it lies within the panel, however long the mix's name is.
  const panel = (await dialog.boundingBox())!;
  const cross = (await win.getByRole("button", { name: /^Remove / }).boundingBox())!;
  expect(cross.x + cross.width).toBeLessThan(panel.x + panel.width);
  expect(await win.evaluate("(() => { const top = document.querySelector('.sound-top'); return top.scrollWidth - top.clientWidth; })()")).toBe(0);
  await mixes.last().getByRole("button", { name: /^Remove/ }).click();
  await expect(mixes).toHaveCount(6);
  await win.getByRole("button", { name: "Trio", exact: true }).click();
  await win.getByRole("button", { name: "Remove Trio" }).click();
  await expect(win.getByRole("button", { name: "Trio", exact: true })).toHaveCount(0);
  await win.getByRole("button", { name: "Reset" }).click();
  await expect.poll(loudest).toBeLessThan(0.0005);
  await shot("reset");
  await expect(mixes).toHaveCount(5);
});

test("a recording plays from the app's own files, and Shift goes to the next", async () => {
  await button().click();
  const strip = (await win.getByRole("slider", { name: "Classical" }).boundingBox())!;
  await win.mouse.click(strip.x + strip.width * 0.65, strip.y + strip.height / 2);
  await expect(win.getByText("Bach, Goldberg aria")).toBeVisible();
  await expect.poll(loudest, { timeout: 15_000 }).toBeGreaterThan(0.003);
  await shot("classical");
  await win.getByRole("button", { name: "Shift" }).click();
  await expect(win.getByText("Bach, Prelude in C major")).toBeVisible();
  await win.waitForTimeout(1200);
  expect(await loudest()).toBeGreaterThan(0.003);
  await expect(win.getByRole("alert")).toHaveCount(0);
});

test("the rain is a recording of rain, from the app's own files: alone it is heard, with drops that stand well out of it", async () => {
  await button().click();
  const strip = (await win.getByRole("slider", { name: "Rain", exact: true }).boundingBox())!;
  await win.mouse.click(strip.x + strip.width * 0.6, strip.y + strip.height / 2);
  await expect.poll(loudest, { timeout: 15_000 }).toBeGreaterThan(0.003);
  await win.waitForTimeout(2500); // It has come in.
  // Rain that is worked out is even: nothing in it stands five times over its level. Drops near a microphone stand ten times over it.
  expect(await win.evaluate<number>("window.standsOut(6)")).toBeGreaterThan(7);
  await expect(win.getByRole("alert")).toHaveCount(0);
});

test("explaining aloud: silent while it listens, and back once it has ended", async () => {
  await win.locator("button.doc").first().click();
  await button().click();
  await win.getByRole("button", { name: "Fireside", exact: true }).click();
  await expect.poll(loudest, { timeout: 15_000 }).toBeGreaterThan(0.01);
  await win.keyboard.press("Escape");
  await win.getByRole("button", { name: "Explain", exact: true }).click();
  await win.evaluate(standInForSound);
  await win.getByRole("button", { name: "Speak" }).click();
  await expect(win.getByRole("status")).toHaveText("Listening");
  await expect.poll(loudest).toBeLessThan(0.0005);
  await win.getByRole("button", { name: "Type instead" }).click();
  await expect.poll(loudest, { timeout: 15_000 }).toBeGreaterThan(0.01);
});
