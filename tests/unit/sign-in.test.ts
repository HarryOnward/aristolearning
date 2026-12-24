import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClaudeCode } from "../../src/core/providers/claude-code";
import { createChatGpt } from "../../src/core/providers/chatgpt";
import { createGemini } from "../../src/core/providers/gemini";
import { FakeChild } from "./helpers/fake-child";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(5);
/** How a sign-in ended: null while it goes on, "" when it ended well, and otherwise why it did not. */
const ended = (done: Promise<void>) => {
  const at: { how: string | null } = { how: null };
  done.then(() => (at.how = ""), (e: Error) => (at.how = e.message));
  return at;
};

function setup(out = "") {
  const child = new FakeChild();
  const said = { out };
  const deps = { spawn: vi.fn((_cmd: string, _args: string[], _opts: { cwd: string }) => child as never), tell: vi.fn(async () => ({ ok: true, out: said.out })), emptyDir: async () => "/empty", openWindow: vi.fn(async () => {}) };
  return { child, said, deps };
}

describe("signing in to an AI from the app", () => {
  it.each([
    ["Claude", ["auth", "login"], (d: ReturnType<typeof setup>["deps"]) => createClaudeCode({ ...d, findCli: async () => "/x/ai" })],
    ["ChatGPT", ["login"], (d: ReturnType<typeof setup>["deps"]) => createChatGpt({ ...d, find: async () => "/x/ai" })],
  ] as const)("has %s's own program do it, which opens the browser and waits for it", async (_name, args, make) => {
    const { child, deps } = setup();
    const run = make(deps).signIn();
    const at = ended(run.done);
    await settle();
    expect(deps.spawn).toHaveBeenCalledExactlyOnceWith("/x/ai", args, expect.objectContaining({ cwd: "/empty" }));
    // It asks for a code on its input should the browser not come back to it: were that closed, it would give up.
    expect(child.sent).toBeNull();
    child.out("Opening browser to sign in…\n");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(at.how).toBeNull();
    child.close(0);
    await settle();
    expect(at.how).toBe("");
  });

  it("says that it did not work, and what the program said last, without the address it printed", async () => {
    const { child, deps } = setup();
    const at = ended(createChatGpt({ ...deps, find: async () => "/x/ai" }).signIn().done);
    await settle();
    child.stderr.emit("data", Buffer.from("Navigate to https://example.org/?state=secret\nError: Port 1455 is already in use\n"));
    child.close(1);
    await settle();
    expect(at.how).toBe("Signing in to ChatGPT did not work: Port 1455 is already in use");
  });

  it("ends the program when the reader stops, or has not been back for a quarter of an hour", async () => {
    const one = setup();
    const run = createClaudeCode({ ...one.deps, findCli: async () => "/x/ai" }).signIn();
    const at = ended(run.done);
    await settle();
    run.stop();
    await settle();
    expect(one.child.kill).toHaveBeenCalledOnce();
    expect(at.how).toBe("");

    const two = setup();
    const late = ended(createClaudeCode({ ...two.deps, findCli: async () => "/x/ai" }).signIn().done);
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    expect(two.child.kill).toHaveBeenCalledOnce();
    expect(late.how).toBe("Signing in to Claude took too long. Try again.");
  });

  it("opens a window for Gemini's program, which signs in there, and sees for itself when that is done", async () => {
    const { said, deps } = setup("Error: Please sign in to view available models.");
    const gemini = createGemini({ ...deps, find: async () => "/x/agy" });
    expect(await gemini.check()).toEqual({ state: "signed-out", command: "agy", how: "window" });
    const at = ended(gemini.signIn().done);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(deps.openWindow).toHaveBeenCalledExactlyOnceWith("/x/agy", [], "Gemini");
    expect(deps.spawn).not.toHaveBeenCalled();
    expect(at.how).toBeNull();
    said.out = "gemini-9-xenon-low\tX\n";
    await vi.advanceTimersByTimeAsync(5_000);
    expect(at.how).toBe("");
  });
});
