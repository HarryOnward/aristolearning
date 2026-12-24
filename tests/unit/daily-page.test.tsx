// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAME, bringWanted, dailyOn, keepBringing, setDaily } from "../../src/renderer/src/daily";
import { ready } from "../../src/renderer/src/ready";
import { FIRST_DAY, onDay } from "../../src/shared/daily";
import { stubApp } from "./helpers/app-stub";

// jsdom opens no pictures: that one is cut and made smaller is seen in the app itself.
vi.mock("../../src/renderer/src/ready", () => ({ ready: vi.fn(async (_bytes: Uint8Array, cut: readonly number[]) => new Uint8Array([cut.length])) }));

const HOUR = 3_600_000;
const [today, tomorrow] = [onDay(FIRST_DAY), onDay(FIRST_DAY + 1)];
let app: ReturnType<typeof stubApp>["app"];
let kept: string[];
const came = vi.fn();
let stop = () => {};
beforeEach(() => {
  ({ app } = stubApp());
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 24, 12));
  kept = [];
  app.paintings.kept.mockImplementation(async () => [...kept]);
  app.paintings.bring.mockImplementation(async () => new Uint8Array([9]));
  app.paintings.keep.mockImplementation(async (key) => void kept.push(key));
  came.mockClear();
  window.addEventListener(CAME, came);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  stop();
  stop = () => {};
  window.removeEventListener(CAME, came);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("bringing the day's painting", () => {
  it("brings the day's and the next day's, one after the other, each cut as it is to be, and tells of each", async () => {
    expect(await bringWanted()).toBe(true);
    expect(app.paintings.bring.mock.calls).toEqual([[today.key], [tomorrow.key]]);
    expect(vi.mocked(ready)).toHaveBeenCalledWith(new Uint8Array([9]), today.cut);
    expect(app.paintings.keep).toHaveBeenCalledWith(today.key, new Uint8Array([4]));
    expect(came).toHaveBeenCalledTimes(2);
    expect(await bringWanted()).toBe(true);
    expect(app.paintings.bring).toHaveBeenCalledTimes(2);
  });

  it("goes on to the next when one cannot be had, and says that not all came", async () => {
    app.paintings.bring.mockRejectedValueOnce(new Error("503"));
    expect(await bringWanted()).toBe(false);
    expect(kept).toEqual([tomorrow.key]);
  });

  it("is never done twice at once", async () => {
    await Promise.all([bringWanted(), bringWanted()]);
    expect(app.paintings.bring).toHaveBeenCalledTimes(2);
  });

  it("is not done once the reader has switched it off, and is done at once when it is on again", async () => {
    expect(dailyOn()).toBe(true);
    setDaily(false);
    expect(dailyOn()).toBe(false);
    stop = keepBringing();
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(app.paintings.bring).not.toHaveBeenCalled();
    setDaily(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(app.paintings.bring).toHaveBeenCalled();
  });
});

describe("day after day", () => {
  it("begins a little after the app has started, and brings one more each day", async () => {
    stop = keepBringing();
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.paintings.bring).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(app.paintings.bring).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(app.paintings.bring).toHaveBeenCalledTimes(3);
    expect(kept.at(-1)).toBe(onDay(FIRST_DAY + 2).key);
  });

  it("asks a museum that does not answer less and less often, and again as soon as there is a network", async () => {
    app.paintings.bring.mockRejectedValue(new Error("There is no network."));
    stop = keepBringing();
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    const tries = app.paintings.bring.mock.calls.length / 2;
    expect(tries).toBeGreaterThan(3);
    expect(tries).toBeLessThan(10);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(app.paintings.bring.mock.calls.length / 2).toBe(tries + 1);
  });

  it("ends when it is stopped", async () => {
    keepBringing()();
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(app.paintings.bring).not.toHaveBeenCalled();
  });
});
