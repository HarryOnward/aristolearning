import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFake } from "../../src/core/providers/fake";
import { installable, type InstallDeps } from "../../src/core/providers/install";
import type { Readiness } from "../../src/shared/api";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const MISSING: Readiness = { state: "missing", home: "https://example.org/" };
function setup(id: string, more: Partial<InstallDeps> = {}) {
  const now = { is: MISSING };
  const openWindow = vi.fn(async (_program: string, _args: string[], _name: string, _doing: string) => {});
  const ai = installable({ ...createFake(), id, name: "Some AI", check: async () => now.is }, { platform: "darwin", openWindow, ...more });
  return { ai, now, openWindow };
}
const IDS = ["claude-code", "chatgpt", "gemini", "grok", "kimi"];

describe("installing an AI's program from the app", () => {
  it.each(IDS)("says for %s what is fetched, from where and how much, and fetches it only once it is told to", async (id) => {
    for (const platform of ["darwin", "win32"] as const) {
      const { ai, openWindow } = setup(id, { platform });
      const is = (await ai.check()) as Extract<Readiness, { state: "missing" }>;
      expect(is).toMatchObject({ ...MISSING, install: { program: expect.stringMatching(/^[a-z]+$/), from: expect.stringMatching(/^[a-z.]+$/), megabytes: expect.any(Number) } });
      expect(openWindow).not.toHaveBeenCalled();
      const run = ai.install!();
      await vi.advanceTimersByTimeAsync(1);
      run.stop();
      const [, args, name, doing] = openWindow.mock.lastCall!;
      expect([name, doing]).toEqual(["Some AI", "Install"]);
      // What is run comes from where the reader was told it does, and over a line nobody can write into.
      const line = args.at(-1)!;
      const hosts = [...line.matchAll(/https?:\/\/([^/\s]+)/g)].map((m) => m[1]);
      expect(hosts).toEqual([is.install!.from]);
      expect(line).not.toContain("http://");
    }
  });

  it("runs the maker's own line, each in the system's own shell", async () => {
    const line = async (id: string, more: Partial<InstallDeps> = {}) => {
      const { ai, openWindow } = setup(id, more);
      const run = ai.install!();
      await vi.advanceTimersByTimeAsync(1);
      run.stop();
      return openWindow.mock.lastCall!.slice(0, 2);
    };
    expect(await line("grok")).toEqual(["/bin/bash", ["-c", "set -o pipefail; curl -fsSL https://x.ai/cli/unified/install.sh | bash"]]);
    // The window stays as it is when the maker's script ends itself, so that what went wrong can be read.
    expect(await line("grok", { platform: "win32" })).toEqual(["cmd.exe", ["/d", "/k", "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", '"irm https://x.ai/cli/unified/install.ps1 | iex"']]);
    // It would otherwise ask whether to start, and stay in the window.
    expect((await line("chatgpt"))[1]!.at(-1)).toContain("CODEX_NON_INTERACTIVE=1 sh");
  });

  it("brings Kimi's from the one site for everybody: the other has the same", async () => {
    expect(await setup("kimi").ai.check()).toMatchObject({ install: { from: "code.kimi.com" } });
  });

  it("offers nothing where it cannot be done: for an AI that is an app, or on another system", async () => {
    expect(await setup("deepseek").ai.check()).toEqual(MISSING);
    expect(setup("deepseek").ai.install).toBeUndefined();
    expect(await setup("grok", { platform: "linux" }).ai.check()).toEqual(MISSING);
  });

  it("says how much Grok brings on each system: on Windows its installer fetches a Git and helpers besides", async () => {
    const much = async (platform: NodeJS.Platform) => ((await setup("grok", { platform }).ai.check()) as { install?: { megabytes: number } }).install?.megabytes;
    expect([await much("darwin"), await much("win32")]).toEqual([180, 300]);
  });

  it("brings one that is too old up to date, by the same line", async () => {
    const { ai, now } = setup("kimi");
    now.is = { ...MISSING, state: "missing", old: true } as Readiness;
    expect(await ai.check()).toMatchObject({ old: true, install: { program: "kimi" } });
  });

  it("leaves one that is there as it is", async () => {
    const { ai, now } = setup("grok");
    now.is = { state: "ready" };
    expect(await ai.check()).toEqual({ state: "ready" });
  });

  it("is over once the program is found, signed in or not", async () => {
    const { ai, now } = setup("grok");
    let over = false;
    void ai.install!().done.then(() => (over = true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(over).toBe(false);
    now.is = { state: "signed-out", command: "grok login", how: "browser" };
    await vi.advanceTimersByTimeAsync(5000);
    expect(over).toBe(true);
  });

  it("stops waiting when the reader does, says so when it takes too long, and when no window opens", async () => {
    const stopped = setup("grok").ai.install!();
    await vi.advanceTimersByTimeAsync(1);
    stopped.stop();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(stopped.done).resolves.toBeUndefined();
    const why = (run: { done: Promise<void> }) => run.done.then(() => "", (e: Error) => e.message);
    const late = why(setup("grok").ai.install!());
    await vi.advanceTimersByTimeAsync(61 * 60_000);
    expect(await late).toBe("Installing Some AI took too long. Try again.");
    expect(await why(setup("grok", { openWindow: async () => Promise.reject(new Error("no window")) }).ai.install!())).toBe("no window");
  });
});
