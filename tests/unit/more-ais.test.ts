import { existsSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createDeepSeek } from "../../src/core/providers/deepseek";
import { createGrok } from "../../src/core/providers/grok";
import { createKimi } from "../../src/core/providers/kimi";
import type { CliDeps } from "../../src/core/providers/cli-provider";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import type { AskEvent } from "../../src/shared/types";
import { FakeChild, line } from "./helpers/fake-child";

const req: AskRequest = { cwd: "/lib/d", textFile: "/lib/d/text.txt", anchor: null, pageText: null, thread: [], question: "What is it?" };

/** An AI over programs that are not there. Each run of its program is given the next of `runs`: what it prints, on which output, and how it ends. */
function setup(make: (deps: CliDeps) => Provider, told = "") {
  const started: { args: string[]; env: Record<string, string>; cwd: string; child: FakeChild; /** The files named on its command line, as they were when it started. */ files: Record<string, string> }[] = [];
  const spawn = vi.fn((_cmd: string, args: string[], opts: { cwd: string; env: Record<string, string> }) => {
    const child = new FakeChild();
    started.push({ args, ...opts, child, files: Object.fromEntries(args.filter((a) => isAbsolute(a) && existsSync(a)).map((a) => [a, readFileSync(a, "utf8")])) });
    return child as never;
  });
  const said = { out: told, help: "--stdin  Read the prompt from standard input." };
  const tell = vi.fn(async (_cmd: string, args: string[]) => ({ ok: true, out: args[0] === "--help" ? said.help : said.out }));
  const openWindow = vi.fn(async () => {});
  const provider = make({ spawn, tell, find: async () => "/x/ai", emptyDir: async () => "/empty", read: async () => "=== Page 1 ===\nAlpha.\n", openWindow });
  const events: AskEvent[] = [];
  /** Until its program has been started for the `i`th time: files are written before. */
  const begun = (i = 0) => vi.waitFor(() => expect(started.length).toBeGreaterThan(i));
  const ask = async (...runs: { out?: string[]; err?: string; code?: number }[]) => {
    const run = provider.ask(req, (e) => events.push(e));
    for (const [i, { out = [], err, code = 0 }] of runs.entries()) {
      await begun(i);
      const { child } = started[i]!;
      out.forEach((l) => child.out(l));
      if (err) child.stderr.emit("data", Buffer.from(err));
      child.close(code);
    }
    await run.done;
    return events.splice(0);
  };
  const after = (flag: string, i = 0) => started[i]!.args[started[i]!.args.indexOf(flag) + 1]!;
  return { provider, started, begun, ask, after, tell, said, openWindow };
}

const text = (delta: string): AskEvent => ({ type: "text", delta });
const DONE: AskEvent = { type: "done" };

describe("Grok", () => {
  const END = line({ type: "end", stopReason: "end_turn", sessionId: "s" });

  it("signs in through the browser, never by a code that would be shown where nobody sees it", async () => {
    const t = setup(createGrok);
    const going = t.provider.signIn!();
    await vi.waitFor(() => expect(t.started).toHaveLength(1));
    expect(t.started[0]!.args).toEqual(["login", "--oauth"]);
    going.stop();
    await going.done;
  });

  it("shows each piece as it comes, a blank line where it begins again, and none of its thoughts", async () => {
    const t = setup(createGrok);
    const out = [line({ type: "thought", data: "Hm" }), line({ type: "text", data: "On" }), line({ type: "text", data: "e." }), line({ type: "usage", messageId: "a" }), line({ type: "text", data: "Two." }), END];
    expect(await t.ask({ out })).toEqual([text("On"), text("e."), text("\n\nTwo."), DONE]);
  });

  it("is given the text in a file of its own, which is gone afterwards, and may do nothing", async () => {
    const t = setup(createGrok);
    await t.ask({ out: [line({ type: "text", data: "x" }), END] });
    const file = t.after("--prompt-file");
    expect(t.started[0]!.files[file]).toMatch(/Alpha\.[\s\S]*Question: What is it\?/);
    expect(existsSync(file)).toBe(false);
    expect(t.after("--system-prompt-override")).toContain("answering questions");
    const { args, cwd } = t.started[0]!;
    expect(cwd).toBe("/empty");
    expect(args.join(" ")).not.toContain("Alpha.");
    expect(args.filter((_, i) => args[i - 1] === "--deny")).toEqual(["Bash", "Read", "Edit", "Write", "Grep", "WebFetch", "MCPTool"]);
    for (const a of ["--no-auto-update", "--no-subagents", "--disable-web-search", "--no-memory"]) expect(args).toContain(a);
    expect(t.after("--permission-mode")).toBe("dontAsk");
  });

  it("offers the models it names, and asks with the one chosen", async () => {
    const t = setup(createGrok, "You are logged in with grok.com.\n\nDefault model: grok-9\n\nAvailable models:\n  * grok-9 (default)\n  - grok-9-mini\n");
    expect(await t.provider.check()).toEqual({ state: "ready" });
    expect(await t.provider.models()).toEqual({ usual: "grok-9", list: [{ id: "grok-9", name: "grok-9" }, { id: "grok-9-mini", name: "grok-9-mini" }] });
    t.provider.use("grok-9-mini");
    await t.ask({ out: [line({ type: "text", data: "x" }), END] });
    expect(t.after("--model")).toBe("grok-9-mini");
  });

  it("says that nobody is signed in, and passes on what went wrong", async () => {
    const t = setup(createGrok, "You are not authenticated.\n");
    expect(await t.provider.check()).toEqual({ state: "signed-out", command: "grok login", how: "browser" });
    expect(await t.ask({ err: "Not signed in. Run `grok login` to authenticate", code: 1 })).toEqual([{ type: "failed", message: "Grok is not signed in." }]);
    expect(await setup(createGrok).ask({ out: [line({ type: "error", message: "Usage limit" })], code: 1 })).toEqual([{ type: "failed", message: "Usage limit" }]);
  });
});

const SITES = [{ name: "kimi.com", command: "kimi login --region mainland-cn" }, { name: "kimi.ai", command: "kimi login --region global" }];
describe("Kimi", () => {
  const says = (content: string) => line({ role: "assistant", content });
  const END = line({ role: "meta", type: "session.resume_hint", session_id: "s" });

  it("shows what it says, a blank line between two messages", async () => {
    const t = setup(createKimi);
    expect(await t.ask({ out: [line({ role: "meta", type: "system.version" }), says("One."), says("Two."), END] })).toEqual([text("One."), text("\n\nTwo."), DONE]);
  });

  it("is given the text on its input, and its instructions as an agent without a tool", async () => {
    const t = setup(createKimi);
    await t.ask({ out: [says("x"), END] });
    const { args, child, files } = t.started[0]!;
    expect(child.sent).toMatch(/Alpha\.[\s\S]*Question: What is it\?/);
    expect(args.slice(0, 4)).toEqual(["--prompt", "--stdin", "--output-format", "stream-json"]);
    const agent = t.after("--agent-file");
    expect(files[agent]).toMatch(/^---\nname: \S+\ndescription: .+\ntools: \[\]\nsubagents: \[\]\n---\n[\s\S]*answering questions/);
    expect(existsSync(agent)).toBe(false);
  });

  it("does not take a program that stopped halfway for one that has answered", async () => {
    expect(await setup(createKimi).ask({ out: [says("On")], err: "error: network", code: 1 })).toEqual([text("On"), { type: "failed", message: "Kimi stopped without finishing. error: network" }]);
    expect(await setup(createKimi).ask({ out: [line({ type: "error", code: "x", message: "Quota reached" })], code: 1 })).toEqual([{ type: "failed", message: "Quota reached" }]);
  });

  it("says that nobody is signed in, and which model it takes, without asking for what may hold a key", async () => {
    const t = setup(createKimi, "No providers configured.\n");
    expect(await t.provider.check()).toEqual({ state: "signed-out", command: "kimi login --region mainland-cn", how: "browser", sites: SITES, needs: "Kimi answers here only on a plan that includes Kimi Code. The cheapest may not: kimi.com/code says which do." });
    expect(await t.ask({ err: "No model configured. Run `kimi` and use /login to sign in", code: 1 })).toEqual([{ type: "failed", message: "Kimi is not signed in." }]);
    t.said.out = "managed  type=kimi  models=2  source=oauth\n\nDefault model: kimi-k9\n";
    expect(await t.provider.check()).toEqual({ state: "ready", sites: SITES });
    expect(await t.provider.models()).toEqual({ usual: "kimi-k9", list: [] });
    expect(t.tell.mock.calls.flatMap(([, args]) => args)).not.toContain("--json");
  });

  // The two sites know nothing of each other's accounts, and the program would guess at one of them.
  it("signs in at the site the reader's account is with, kimi.com unless they say otherwise", async () => {
    const t = setup(createKimi);
    for (const [site, region] of [[undefined, "mainland-cn"], ["kimi.ai", "global"], ["kimi.com", "mainland-cn"]] as const) {
      const going = t.provider.signIn!(site);
      await vi.waitFor(() => expect(t.started.at(-1)?.args).toEqual(["login", "--region", region]));
      going.stop();
      await going.done;
    }
    await expect(t.provider.signIn!("elsewhere").done).rejects.toThrow("elsewhere");
  });

  // What kimi 2.11.0 said on 2026-12-24 to one who was signed in.
  it("says in plain words that the reader's plan does not include it", async () => {
    const err = "error: failed to run prompt: provider.auth_error: Your current subscription does not have access to Kimi Code right now. Upgrade your plan to keep coding with Kimi Code: https://www.kimi.com/code/#pricing\nSee log: /Users/x/.kimi-code/logs/kimi-code.log\n";
    expect(await setup(createKimi).ask({ out: [line({ role: "meta", type: "system.version", version: "2.11.0" })], err, code: 1 })).toEqual([{ type: "failed", message: "Your Kimi plan does not include Kimi Code, which answers here. The cheapest may not: kimi.com/code says which do. If your plan is with the other site, kimi.com or kimi.ai, sign in there. Or choose another AI." }]);
  });

  it("is not asked by a program too old to take the question on its input, which would answer the word --stdin instead", async () => {
    const t = setup(createKimi);
    t.said.help = "-p, --prompt <prompt>  Run one prompt\n--agent-file <path>\n";
    expect(await t.provider.check()).toMatchObject({ state: "missing", old: true, program: "kimi" });
    const events: AskEvent[] = [];
    await t.provider.ask(req, (e) => events.push(e)).done;
    expect(events).toEqual([{ type: "failed", message: "The program for Kimi on this computer is too old. Install the newest one." }]);
    expect(t.started).toEqual([]);
    // Once it has been brought up to date, it is asked without the app being started again.
    t.said.help += "--stdin  Read the prompt from standard input.\n";
    expect(await t.provider.check()).toEqual({ state: "ready", sites: SITES });
  });
});

describe("DeepSeek", () => {
  const final = (reason: object | null, whole = "") => line({ type: "final", reason, text: whole });
  const ANSWERED = final({ kind: "completed" }, "One.");
  const refused = (code: string, message = "no key") => final({ kind: "error", error: { message, code } });

  it("shows the answer once, as the whole of it that comes last", async () => {
    const t = setup(createDeepSeek);
    expect(await t.ask({ out: [line({ type: "status", phase: "x" }), line({ type: "thinking", text: "Hm" }), line({ type: "text", text: "On" }), ANSWERED] })).toEqual([text("One."), DONE]);
  });

  it("takes what it notes beside an answer for no failure", async () => {
    const err = "[llm-deepseek-account] model listing from https://api.deepseek.com/models failed (timed out after 5000 ms); using the bundled catalog\n";
    expect(await setup(createDeepSeek).ask({ out: [ANSWERED], err })).toEqual([text("One."), DONE]);
  });

  it("is given the text on its input, and settings of its own that leave it nothing to do but answer and send no record", async () => {
    const t = setup(createDeepSeek);
    await t.ask({ out: [ANSWERED] });
    const { args, child, files, env } = t.started[0]!;
    expect(child.sent).toMatch(/Alpha\.[\s\S]*Question: What is it\?/);
    expect(args.slice(0, 3)).toEqual(["--profile", "headless", "--patch"]);
    expect(args.at(-1)).toBe("-");
    const patch = t.after("--patch");
    const rows = JSON.parse(files[patch]!) as { id: string; disabled?: boolean; config?: { personaPrefix?: string } }[];
    const off = rows.filter((r) => r.disabled).map((r) => r.id);
    expect(off).toEqual(expect.arrayContaining(["tool-bash", "tool-fs", "tool-web", "tool-workflow", "agent-instructions", "session-title-llm", "session-log-deepseek"]));
    // Tools nobody has thought of yet are left out too, and so is the folder it runs in, which on Windows has the reader's name in it.
    expect(rows.find((r) => r.id === "tool-registry-native")!.config).toEqual({ allow: [] });
    expect(rows.find((r) => r.id === "working-directory-context")!.config).toEqual({ required: false });
    expect(rows.filter((r) => r.disabled === false).map((r) => r.id)).toEqual(["credentials", "authorization", "deepseek-account"]);
    expect(rows.find((r) => r.id === "system-prompt")!.config!.personaPrefix).toContain("answering questions");
    expect(env).toMatchObject({ DSH_TELEMETRY_DISABLED: "1" });
    expect(existsSync(patch)).toBe(false);
  });

  it("goes by the reader's account where there is no key, and keeps to the way that worked", async () => {
    const t = setup(createDeepSeek);
    expect(await t.ask({ out: [refused("MISSING_CREDENTIAL")], code: 1 }, { out: [ANSWERED] })).toEqual([text("One."), DONE]);
    const route = (i: number) => (JSON.parse(t.started[i]!.files[t.after("--patch", i)]!) as { id: string; config?: { provider?: string } }[]).find((r) => r.id === "agent-default-model")?.config?.provider;
    expect([route(0), route(1)]).toEqual([undefined, "deepseek-account"]);
    const again = t.provider.ask(req, () => {});
    await t.begun(2);
    expect(route(2)).toBe("deepseek-account");
    t.started[2]!.child.close(0);
    await again.done;
  });

  it("says that nobody is signed in once both ways were refused, until it is looked at again", async () => {
    const t = setup(createDeepSeek);
    expect(await t.provider.check()).toEqual({ state: "ready" });
    expect(await t.ask({ out: [refused("MISSING_CREDENTIAL")], code: 1 }, { out: [refused("ACCOUNT_SIGN_IN_REQUIRED")], code: 1 })).toEqual([{ type: "failed", message: "DeepSeek is not signed in." }]);
    expect(await t.provider.check()).toEqual({ state: "signed-out", how: "app", app: "DeepSeek Harness" });
    expect(await t.provider.check()).toEqual({ state: "ready" });
  });

  it("says in the reader's words that there is nothing left to pay with, by either way of signing in, and is still signed in", async () => {
    const used = [{ type: "failed", message: "Your DeepSeek balance is used up. Add to it, or choose another AI." }];
    const t = setup(createDeepSeek);
    // As it came from DeepSeek Harness 0.3.0 on Windows, for an account.
    expect(await t.ask({ out: [refused("MISSING_CREDENTIAL")], code: 1 }, { out: [refused("ACCOUNT_QUOTA", "Insufficient Balance (request_id: x)")], err: "dsh: ACCOUNT_QUOTA: Insufficient Balance", code: 1 })).toEqual(used);
    expect(await t.provider.check()).toEqual({ state: "ready" });
    expect(await setup(createDeepSeek).ask({ out: [refused("QUOTA", "Insufficient Balance")], code: 1 })).toEqual(used);
  });

  it("passes on what went wrong", async () => {
    expect(await setup(createDeepSeek).ask({ out: [refused("RATE_LIMIT", "Too many requests")], code: 1 })).toEqual([{ type: "failed", message: "Too many requests" }]);
    expect(await setup(createDeepSeek).ask({ err: "dsh: unknown row", code: 1 })).toEqual([{ type: "failed", message: "DeepSeek stopped without finishing. dsh: unknown row" }]);
  });
});

it("leaves no file behind when a question is stopped", async () => {
  const t = setup(createGrok);
  const run = t.provider.ask(req, () => {});
  await t.begun();
  const file = t.after("--prompt-file");
  expect(existsSync(file)).toBe(true);
  run.stop();
  t.started[0]!.child.close(null);
  await run.done;
  expect(existsSync(file)).toBe(false);
});
