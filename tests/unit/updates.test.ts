import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { createUpdates, type UpdaterLike } from "../../src/main/updates";
import type { Update } from "../../src/shared/api";

const updater = () => Object.assign(new EventEmitter(), { autoDownload: false, autoInstallOnAppQuit: false, checkForUpdates: vi.fn(async () => {}), quitAndInstall: vi.fn() });
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function begin(options?: Parameters<typeof createUpdates>[2]) {
  const from = updater();
  const told: Update[] = [];
  const updates = createUpdates(from as unknown as UpdaterLike, (u) => told.push(u), options);
  return { from, told, updates };
}

describe("new versions", () => {
  it("are looked for at the start and every so often, and fetched and put in place without being asked for", () => {
    const { from, updates, told } = begin({ every: 1000 });
    expect([from.autoDownload, from.autoInstallOnAppQuit]).toEqual([true, true]);
    expect(from.checkForUpdates).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(from.checkForUpdates).toHaveBeenCalledTimes(3);
    expect([updates.state(), told]).toEqual([null, []]);
    updates.stop();
    vi.advanceTimersByTime(5000);
    expect(from.checkForUpdates).toHaveBeenCalledTimes(3);
  });

  it("are told of once they wait for a restart, and not looked for again until then", () => {
    const { from, updates, told } = begin({ every: 1000 });
    from.emit("update-available", { version: "0.2.0" });
    expect(told).toEqual([]);
    from.emit("update-downloaded", { version: "0.2.0" });
    expect(told).toEqual([{ version: "0.2.0", how: "restart" }]);
    vi.advanceTimersByTime(3000);
    expect(from.checkForUpdates).toHaveBeenCalledTimes(1);
    from.emit("error", new Error("late"));
    expect(updates.state()).toEqual({ version: "0.2.0", how: "restart" });
    updates.restart();
    expect(from.quitAndInstall).toHaveBeenCalledWith(true, true);
  });

  it("are to be downloaded by hand when they cannot be put in place, and wait for the system's word where it has one", () => {
    let placed = () => {};
    const { from, told } = begin({ placed: (then) => void (placed = then) });
    from.emit("update-available", { version: "0.2.0" });
    from.emit("update-downloaded", { version: "0.2.0" });
    expect(told).toEqual([]);
    from.emit("error", new Error("Could not get code signature for running application"));
    expect(told).toEqual([{ version: "0.2.0", how: "download" }]);
    placed();
    expect(told.at(-1)).toEqual({ version: "0.2.0", how: "restart" });
  });

  it("that cannot be asked about are not spoken of", async () => {
    const { from, told } = begin();
    from.emit("error", new Error("net::ERR_INTERNET_DISCONNECTED"));
    expect(told).toEqual([]);
  });
});

describe("what is packed", () => {
  it("has the speech library's own version of what it runs on, which is packed beside it", async () => {
    const [ours, theirs] = await Promise.all(["package.json", "node_modules/@huggingface/transformers/package.json"].map(async (f) => (JSON.parse(await readFile(f, "utf8")) as { dependencies: Record<string, string> }).dependencies["onnxruntime-node"]));
    expect(ours).toBe(theirs);
  });
});
