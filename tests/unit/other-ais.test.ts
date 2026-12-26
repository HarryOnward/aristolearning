import { describe, expect, it, vi } from "vitest";
import { CHATGPT_PLACES, createChatGpt } from "../../src/core/providers/chatgpt";
import { createGemini, pickModel } from "../../src/core/providers/gemini";
import { buildPrompt } from "../../src/core/prompt";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import type { AskEvent } from "../../src/shared/types";
import { FakeChild, line } from "./helpers/fake-child";

const req: AskRequest = { cwd: "/lib/d", textFile: "/lib/d/text.txt", anchor: null, pageText: null, thread: [], question: "What is it?" };
const small: AskRequest = { ...req, comparing: { question: "Q?", answer: "A.", rests: [], said: "S." } };
const MODELS = "gemini-9-xenon-high\tX\ngemini-9-xenon-medium\tX\ngemini-9-xenon-low\tX\ngemini-8-old-low\tO\nclaude-opus-5-5-low\tC\n";
const settle = () => new Promise((r) => setTimeout(r, 5));

type Make = (deps: Parameters<typeof createChatGpt>[0]) => Provider;
function setup(make: Make, told: { ok: boolean; out: string } = { ok: true, out: MODELS }, path: string | null = "/x/ai") {
  const child = new FakeChild();
  const spawn = vi.fn((_cmd: string, _args: string[], _opts: { cwd: string; env: Record<string, string> }) => child as never);
  const tell = vi.fn(async () => told);
  const provider = make({ spawn, tell, find: async () => path, emptyDir: async () => "/empty", read: async () => "=== Page 1 ===\nAlpha.\n" });
  const events: AskEvent[] = [];
  const ask = async (lines: string[], r = req, code = 0) => {
    const run = provider.ask(r, (e) => events.push(e));
    await settle();
    for (const l of lines) child.out(l);
    child.close(code);
    await run.done;
    return events;
  };
  return { child, spawn, tell, provider, events, ask, args: () => spawn.mock.calls[0]![1] };
}

const said = (text: string) => line({ type: "item.completed", item: { id: text, type: "agent_message", text } });
const TURN_DONE = line({ type: "turn.completed", usage: {} });

describe("ChatGPT, through Codex", () => {
  it("shows what it says, a blank line between two messages, and nothing of its notices", async () => {
    const t = setup(createChatGpt);
    const events = await t.ask([line({ type: "thread.started" }), line({ type: "item.completed", item: { type: "error", message: "Code Mode is unavailable" } }), said("One."), said("Two."), TURN_DONE]);
    expect(events).toEqual([{ type: "text", delta: "One." }, { type: "text", delta: "\n\nTwo." }, { type: "done" }]);
  });

  it("is given the text itself, in an empty folder, with its tools off and its instructions in place", async () => {
    const t = setup(createChatGpt);
    await t.ask([said("x"), TURN_DONE]);
    expect(t.child.sent).toContain("Alpha.");
    expect(t.spawn.mock.calls[0]![2].cwd).toBe("/empty");
    const args = t.args();
    for (const a of ["--ephemeral", "--ignore-user-config", "features.shell_tool=false", 'web_search="disabled"', 'approval_policy="never"']) expect(args).toContain(a);
    expect(args.some((a) => a.startsWith("developer_instructions=") && a.includes("answering questions"))).toBe(true);
    expect(args.join(" ")).not.toContain("Alpha.");
    expect(args.at(-1)).toBe("-");
  });

  it("thinks less about a small request", async () => {
    const effort = async (r: AskRequest) => {
      const t = setup(createChatGpt);
      await t.ask([said("x"), TURN_DONE], r);
      return t.args().find((a) => a.startsWith("model_reasoning_effort="));
    };
    expect(await effort(req)).toBe('model_reasoning_effort="medium"');
    expect(await effort(small)).toBe('model_reasoning_effort="low"');
  });

  it("thinks little about a page it is to translate, and is sent that page alone", async () => {
    const page: AskRequest = { ...req, question: "", language: "French", translating: { title: "T", page: 1, text: "Alpha.", before: "", after: "" } };
    const t = setup(createChatGpt);
    await t.ask([said("x"), TURN_DONE], page);
    expect(t.args().find((a) => a.startsWith("model_reasoning_effort="))).toBe('model_reasoning_effort="low"');
    expect(t.child.sent).toBe(buildPrompt(page));
  });

  it("says how to sign in, naming the whole place of a program the terminal does not know", async () => {
    const at = CHATGPT_PLACES[0]!;
    const t = setup(createChatGpt, { ok: false, out: "Not logged in\n" }, at);
    expect(await t.provider.check()).toEqual({ state: "signed-out", command: `${at} login`, how: "browser" });
    const run = t.provider.ask(req, (e) => t.events.push(e));
    await settle();
    t.child.stderr.emit("data", Buffer.from("Error: Not logged in. Run `codex login` or set CODEX_API_KEY.\n"));
    t.child.close(1);
    await run.done;
    expect(t.events).toEqual([{ type: "failed", message: "ChatGPT is not signed in." }]);
    expect(await setup(createChatGpt, { ok: false, out: "Not logged in" }).provider.check()).toEqual({ state: "signed-out", command: "codex login", how: "browser" });
  });

  it("passes on what went wrong", async () => {
    const t = setup(createChatGpt);
    expect(await t.ask([line({ type: "turn.failed", error: { message: "You have hit your usage limit." } })], req, 1)).toEqual([{ type: "failed", message: "You have hit your usage limit." }]);
  });
});

const user = { role: "user" };
const step = (s: object) => line({ event: "step_update", step_update: s });
const OK = line({ event: "result", result: { status: "SUCCESS", response: "whole" } });

describe("choosing a model", () => {
  it("offers ChatGPT's own list, best first and without the hidden ones, and asks with the one chosen", async () => {
    const list = JSON.stringify({ models: [{ slug: "old", display_name: "Old", visibility: "list", priority: 5 }, { slug: "secret", display_name: "Secret", visibility: "hide", priority: 2 }, { slug: "new", display_name: "New", visibility: "list", priority: 1 }] });
    const t = setup(createChatGpt, { ok: true, out: `${list}\nsome notice` });
    expect(await t.provider.models()).toEqual({ usual: null, list: [{ id: "new", name: "New" }, { id: "old", name: "Old" }] });
    t.provider.use("old");
    await t.ask([said("x"), TURN_DONE]);
    expect(t.args().slice(-3)).toEqual(["--model", "old", "-"]);
  });

  it("offers Gemini's models once each, whatever they are made to think, and asks with the one chosen", async () => {
    const t = setup(createGemini, { ok: true, out: "gemini-9-xenon-high\tGemini Xenon (High)\ngemini-9-xenon-low\tGemini Xenon (Low)\ngemini-8-old-low\tGemini Old (Low)\ngemini-pro-orchestrator\tOrchestrator\nclaude-opus-5-5-low\tClaude Opus 5.5 (Low)\n" });
    expect(await t.provider.models()).toEqual({ usual: "Gemini Xenon", list: [{ id: "gemini-9-xenon", name: "Gemini Xenon" }, { id: "gemini-8-old", name: "Gemini Old" }] });
    t.provider.use("gemini-8-old");
    await t.ask([]);
    expect(t.args()[t.args().indexOf("--model") + 1]).toBe("gemini-8-old-low");
    t.provider.use(null);
    void t.provider.ask(req, () => {});
    await settle();
    const second = t.spawn.mock.calls[1]![1];
    expect(second[second.indexOf("--model") + 1]).toBe("gemini-9-xenon-low");
  });

  it("has nothing to offer where the program does not say, or is not there", async () => {
    for (const make of [createChatGpt, createGemini]) {
      expect(await setup(make, { ok: false, out: "error: unknown command" }).provider.models()).toEqual({ usual: null, list: [] });
      expect(await setup(make, { ok: true, out: MODELS }, null).provider.models()).toEqual({ usual: null, list: [] });
    }
  });
});

describe("Gemini, through Antigravity", () => {
  it("shows each piece as it comes, and a blank line where it begins again", async () => {
    const t = setup(createGemini);
    const events = await t.ask([step({ step_index: 1, step_type: "agent_response", state: "ACTIVE", text_delta: "On" }), step({ step_index: 1, step_type: "agent_response", state: "DONE", text_delta: "e." }), step({ step_index: 2, step_type: "tool", state: "DONE", tool_name: "t" }), step({ step_index: 3, step_type: "agent_response", state: "DONE", text_delta: "Two." }), OK]);
    expect(events).toEqual([{ type: "text", delta: "On" }, { type: "text", delta: "e." }, { type: "text", delta: "\n\nTwo." }, { type: "done" }]);
  });

  it("is given its instructions and the text in one message, may use no tool, and answers with a Gemini model", async () => {
    const t = setup(createGemini);
    await t.ask([step({ step_index: 1, step_type: "agent_response", text_delta: "x" }), OK]);
    const sent = JSON.parse(t.child.sent!) as { event: string; message: { role: string; content: string } };
    expect(sent).toMatchObject({ event: "user", message: user });
    expect(sent.message.content).toMatch(/answering questions[\s\S]*Alpha\.[\s\S]*Question: What is it\?/);
    const args = t.args();
    const { deny } = (JSON.parse(args[args.indexOf("--settings") + 1]!) as { permissions: { deny: string[] } }).permissions;
    expect(deny).toEqual(expect.arrayContaining(["read_file(*)", "write_file(*)", "command(*)", "mcp(*)"]));
    expect(args[args.indexOf("--model") + 1]).toBe("gemini-9-xenon-low");
    expect(args.at(-1)).toBe("-p=");
  });

  it("takes the first Gemini named, and never another maker's model", () => {
    expect(pickModel(MODELS)).toBe("gemini-9-xenon-low");
    expect(pickModel("gemini-pro-orchestrator\tO\nclaude-opus-5-5-low\tC\n")).toBeNull();
  });

  it("says that it is signed out, or not there", async () => {
    const out = "Error: Please sign in to view available models. Launch the CLI without arguments to sign in.";
    const t = setup(createGemini, { ok: false, out });
    expect(await t.provider.check()).toEqual({ state: "signed-out", command: "agy", how: "window" });
    expect(await t.ask([])).toEqual([{ type: "failed", message: "Gemini is not signed in." }]);
    const none = setup(createGemini, undefined, null);
    expect(await none.provider.check()).toEqual({ state: "missing", home: "https://antigravity.google/docs/cli" });
    expect(await none.provider.available()).toMatchObject({ ok: false, reason: expect.stringContaining("https://antigravity.google/docs/cli") });
  });

  it("passes on what went wrong, and does not call silence an answer", async () => {
    expect(await setup(createGemini).ask([line({ event: "result", result: { status: "ERROR", error: "Quota reached", response: "" } })], req, 1)).toEqual([{ type: "failed", message: "Quota reached" }]);
    expect(await setup(createGemini).ask([OK])).toEqual([{ type: "failed", message: "Gemini finished without an answer. Ask again." }]);
    expect(await setup(createGemini).ask([], req, 1)).toEqual([{ type: "failed", message: "Gemini stopped without finishing." }]);
  });

  it("emits nothing once it is stopped", async () => {
    const t = setup(createGemini);
    const run = t.provider.ask(req, (e) => t.events.push(e));
    await settle();
    run.stop();
    t.child.out(step({ step_index: 1, step_type: "agent_response", text_delta: "late" }));
    t.child.close(null);
    await run.done;
    expect(t.child.kill).toHaveBeenCalled();
    expect(t.events).toEqual([]);
  });
});
