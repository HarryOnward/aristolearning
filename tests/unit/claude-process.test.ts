import { describe, expect, it, vi } from "vitest";
import { runClaude } from "../../src/core/providers/claude-process";
import type { StreamEvent } from "../../src/core/providers/claude-stream";
import { FakeChild, INIT, RESULT, TEXT } from "./helpers/fake-child";

function setup() {
  const child = new FakeChild();
  const spawn = vi.fn(() => child as never);
  const events: StreamEvent[] = [];
  const run = runClaude({ cliPath: "/x/claude", cwd: "/cwd", args: ["-p"], input: "q" }, spawn, (e) => events.push(e));
  return { child, spawn, events, run };
}

describe("runClaude", () => {
  it("passes CLI_ENV to spawn, which keeps the user-level CLAUDE.md out of the run", () => {
    const { spawn } = setup();
    expect((spawn.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }])[2].env.CLAUDE_CODE_DISABLE_CLAUDE_MDS).toBe("1");
  });

  it("ok outcome from result event, events forwarded in order", async () => {
    const { child, events, run } = setup();
    const all = INIT() + TEXT("Hi") + RESULT("A");
    child.out(all.slice(0, 30));
    child.out(all.slice(30));
    child.close(0);
    expect(await run.done).toEqual({ ok: true, text: "A", cost: 0.01, sessionId: "s1" });
    expect(events.map((e) => e.type)).toEqual(["init", "text", "result"]);
  });

  it("an exit without a result says so, with what the program printed", async () => {
    const { child, run } = setup();
    child.stderr.emit("data", Buffer.from("boom"));
    child.close(1);
    const r = await run.done;
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe("Claude Code stopped without finishing. boom");
    expect(r.stopped).toBe(false);
  });

  it("missing CLI reports the path", async () => {
    const { child, run } = setup();
    child.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }));
    const r = await run.done;
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe("Claude Code was not found at /x/claude.");
  });

  it("stop kills and marks stopped", async () => {
    const { child, run } = setup();
    child.out(INIT());
    run.stop();
    child.close(null);
    const r = await run.done;
    expect(child.kill).toHaveBeenCalled();
    expect(r).toMatchObject({ ok: false, stopped: true, sessionId: "s1" });
  });

  it("leave kills too, and is done without waiting for the end: nothing said after it is passed on", async () => {
    const { child, events, run } = setup();
    child.out(INIT());
    run.leave();
    expect(await run.done).toMatchObject({ ok: false, stopped: true, sessionId: "s1" });
    expect(child.kill).toHaveBeenCalled();
    child.out(TEXT("Hi") + RESULT("A"));
    child.close(0);
    expect(events.map((e) => e.type)).toEqual(["init"]);
  });

  it("is_error result is a failure carrying the session id", async () => {
    const { child, run } = setup();
    child.out(RESULT("No conversation found", "s9", 0, true));
    child.close(1);
    expect(await run.done).toMatchObject({ ok: false, stopped: false, error: "No conversation found", sessionId: "s9" });
  });

  it("an exit without a result and without output gives the bare message", async () => {
    const { child, run } = setup();
    child.close(0);
    expect(await run.done).toMatchObject({ ok: false, stopped: false, error: "Claude Code stopped without finishing." });
  });

  it("passes cwd and args to spawn", () => {
    const { spawn } = setup();
    expect(spawn).toHaveBeenCalledWith("/x/claude", ["-p"], expect.objectContaining({ cwd: "/cwd" }));
  });
});
