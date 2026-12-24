// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keptWhole, setWhole, startWhole } from "../../src/renderer/src/whole";

const scale = vi.fn();
let stop = () => {};
beforeEach(() => {
  localStorage.clear();
  scale.mockClear();
  (window as unknown as { app: unknown }).app = { whole: { scale } };
  Object.defineProperty(window, "outerWidth", { value: 1440, configurable: true });
});
afterEach(() => stop());
const press = (key: string, over = false) => {
  const e = new KeyboardEvent("keydown", { key, metaKey: true, cancelable: true, bubbles: true });
  if (over) e.preventDefault();
  document.dispatchEvent(e);
};

it("shows the whole app at the size the reader has chosen, from the start", () => {
  setWhole(1.3);
  scale.mockClear();
  stop = startWhole();
  expect(scale).toHaveBeenCalledWith(1.3);
  localStorage.setItem("reading-app.whole", "9");
  expect(keptWhole()).toBe(1);
});

it("makes it no larger than a small window has room for, and does so once there is room", () => {
  Object.defineProperty(window, "outerWidth", { value: 792, configurable: true });
  stop = startWhole();
  setWhole(1.3);
  expect(scale).toHaveBeenLastCalledWith(1.1);
  Object.defineProperty(window, "outerWidth", { value: 1440, configurable: true });
  window.dispatchEvent(new Event("resize"));
  expect(scale).toHaveBeenLastCalledWith(1.3);
  expect(keptWhole()).toBe(1.3);
});

it("goes by the keys that do this everywhere, where nothing else has taken them", () => {
  stop = startWhole();
  press("=");
  expect(keptWhole()).toBe(1.15);
  press("+", true);
  expect(keptWhole()).toBe(1.15);
  press("=");
  press("=");
  expect(keptWhole()).toBe(1.3);
  press("-");
  expect(keptWhole()).toBe(1.15);
  press("0");
  expect(keptWhole()).toBe(1);
});
