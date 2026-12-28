import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createClaudeCode } from "../../src/core/providers/claude-code";
import { COLLECTION_SYSTEM_PROMPT, SYSTEM_PROMPT, TRANSLATING_SYSTEM_PROMPT, WRAPPING_SYSTEM_PROMPT, buildPrompt } from "../../src/core/prompt";
import type { AskRequest } from "../../src/core/providers/types";
import type { AskEvent } from "../../src/shared/types";
import { DELTA, FakeChild, INIT, line, REFUSED, RESULT, TEXT, TEXT_START, THINK_START, TOOL_START } from "./helpers/fake-child";

const req: AskRequest = { cwd: "/lib/doc", textFile: "/lib/doc/text.txt", anchor: { page: 1, quote: "Alpha" }, pageText: "Alpha page one", thread: [], question: "What is this?" };
const tick = () => new Promise((r) => setTimeout(r, 0));

const unread = async (): Promise<string> => Promise.reject(new Error("not there"));

/** `read` gives a document's text; unless a test says otherwise there is none to be had, and the program is told where the file is. */
function setup(findCli: () => Promise<string | null> = async () => "/x/claude", read = unread) {
  const child = new FakeChild();
  const spawn = vi.fn(() => child as never);
  const provider = createClaudeCode({ spawn, findCli, read, emptyDir: async () => "/tmp/empty" });
  const events: AskEvent[] = [];
  return { child, spawn, provider, events };
}

/** Starts an ask, feeds the child the given output, closes it, and returns what the provider emitted. */
async function collect(lines: string[], code = 0): Promise<AskEvent[]> {
  const { child, provider, events } = setup();
  const run = provider.ask(req, (e) => events.push(e));
  await tick();
  for (const l of lines) child.out(l);
  child.close(code);
  await run.done;
  return events;
}

describe("the Claude Code provider", () => {
  it("passes on each piece of the answer as it arrives, and does not repeat it when the whole message follows", async () => {
    const events = await collect([INIT(), TEXT_START(), DELTA("Part"), DELTA(" one."), TEXT("Part one."), RESULT("Part one.")]);
    expect(events).toEqual([{ type: "text", delta: "Part" }, { type: "text", delta: " one." }, { type: "done" }]);
  });

  it("does not take what the program itself has to say for a part of the answer", async () => {
    // Seen when signed out and when there was no connection, CLI 2.1.282, 2026-12-22: the words come as a message, and again as the result.
    const own = line({ type: "assistant", message: { model: "<synthetic>", content: [{ type: "text", text: "API Error: Connection refused" }] } });
    expect(await collect([INIT(), own, RESULT("API Error: Connection refused", "s1", 0, true)], 1)).toEqual([{ type: "failed", message: "API Error: Connection refused" }]);
  });

  it("says that Claude cannot be reached from the second time it has tried in vain", async () => {
    const retry = (attempt: number) => line({ type: "system", subtype: "api_retry", attempt, max_retries: 10, retry_delay_ms: 588, error_status: null, error: "unknown" });
    expect(await collect([INIT(), retry(1), TEXT_START(), DELTA("Here."), RESULT("Here.")])).toEqual([{ type: "text", delta: "Here." }, { type: "done" }]);
    expect((await collect([INIT(), retry(1), retry(2), retry(3)])).slice(0, 2)).toEqual([{ type: "waiting", why: "Claude cannot be reached. Trying again…" }, { type: "waiting", why: "Claude cannot be reached. Trying again…" }]);
  });

  it("puts a blank line between two blocks of streamed text", async () => {
    const events = await collect([TEXT_START(), DELTA("One."), TEXT("One."), TEXT_START(), DELTA("Two"), DELTA("."), TEXT("Two."), RESULT("Two.")]);
    expect(events).toEqual([{ type: "text", delta: "One." }, { type: "text", delta: "\n\nTwo" }, { type: "text", delta: "." }, { type: "done" }]);
  });

  it("leaves out what the program says it is about to do before it opens a file: that is no part of the answer", async () => {
    const events = await collect([TEXT_START(), DELTA("I'll look"), DELTA(" at the document."), TEXT("I'll look at the document."), TOOL_START(), TEXT_START(), DELTA("Because"), DELTA(" of the sky."), TEXT("Because of the sky."), RESULT("Because of the sky.")]);
    expect(events).toEqual([{ type: "waiting", why: "Reading the text…" }, { type: "text", delta: "Because" }, { type: "text", delta: " of the sky." }, { type: "done" }]);
  });

  it("says which page of a long text it has come to, since reading all of a book takes long", async () => {
    const book = Array.from({ length: 300 }, (_, i) => `=== Page ${i + 1} ===\n${"word ".repeat(1200)}\nend`).join("\n");
    const opens = (input: object) => line({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input }] } });
    const { child, provider } = setup(undefined, async () => book);
    const events: unknown[] = [];
    const run = provider.ask(req, (e) => events.push(e));
    await tick();
    for (const l of [TOOL_START(), opens({ file_path: "/lib/doc/text.txt", offset: 241, limit: 60 }), opens({ file_path: "/elsewhere.txt", offset: 9 })]) child.out(l);
    await tick();
    child.close(0);
    await run.done;
    expect(events.slice(0, 3)).toEqual([{ type: "waiting", why: "Reading the text…" }, { type: "waiting", why: "Reading page 81 of 300…" }, expect.objectContaining({ type: "failed" })]);
  });

  it("says at the end which pages of a long text the answer had before it: those sent along, and those opened whole", async () => {
    const book = Array.from({ length: 300 }, (_, i) => `=== Page ${i + 1} ===\n${i === 9 ? "albedo " : ""}${"word ".repeat(1200)}\nend`).join("\n");
    const took = (from: number, lines: number, filePath = "/lib/doc/text.txt") => line({ type: "user", message: { content: [{ type: "tool_result", content: "…" }] }, tool_use_result: { type: "text", file: { filePath, content: "…", startLine: from, numLines: lines } } });
    const { child, provider } = setup(undefined, async () => book);
    const events: any[] = [];
    const run = provider.ask({ ...req, question: "What is the albedo?", anchor: null }, (e) => events.push(e));
    await tick();
    const given = Number(/given="(\d+)/.exec(child.sent!)![1]);
    // Lines 241 to 246 are pages 81 and 82; the next lines begin a page that it saw only the first line of.
    for (const l of [TOOL_START(), took(241, 7), took(1, 900, "/elsewhere.txt"), TEXT_START(), DELTA("It is 0.3."), RESULT("It is 0.3.")]) child.out(l);
    child.close(0);
    await run.done;
    const { drawn } = events.at(-1);
    expect(events.at(-1).type).toBe("done");
    expect(drawn.of).toBe(300);
    expect(drawn.pages).toMatch(/ and 81 to 82$/);
    expect(given).toBeGreaterThan(0);
  });

  it("says so too when it had the whole of a long text before it", async () => {
    const book = Array.from({ length: 60 }, (_, i) => `=== Page ${i + 1} ===\n${"word ".repeat(1200)}\nend`).join("\n");
    const { child, provider } = setup(undefined, async () => book);
    const events: any[] = [];
    const run = provider.ask({ ...req, question: "Is there a sum anywhere in the book?", anchor: null }, (e) => events.push(e));
    await tick();
    for (const l of [TEXT_START(), DELTA("Nowhere."), RESULT("Nowhere.")]) child.out(l);
    child.close(0);
    await run.done;
    expect(events.at(-1)).toEqual({ type: "done", drawn: { pages: "1 to 60", count: 60, of: 60 } });
  });

  it("reads the text from the disk itself, as it is run in the app", async () => {
    const dir = await mkdtemp(join(tmpdir(), "claude-code-"));
    const textFile = join(dir, "text.txt");
    await writeFile(textFile, Array.from({ length: 300 }, (_, i) => `=== Page ${i + 1} ===\n${"word ".repeat(1200)}`).join("\n"));
    const child = new FakeChild();
    const provider = createClaudeCode({ spawn: () => child as never, findCli: async () => "/x/claude", emptyDir: async () => "/tmp/empty" });
    const events: any[] = [];
    const run = provider.ask({ ...req, textFile, question: "What is a word?", anchor: null }, (e) => events.push(e));
    await vi.waitFor(() => expect(child.sent).not.toBeNull());
    for (const l of [TEXT_START(), DELTA("It is short."), RESULT("It is short.")]) child.out(l);
    child.close(0);
    await run.done;
    await rm(dir, { recursive: true });
    expect(events.at(-1).drawn.of).toBe(300);
  });

  it("keeps an answer that is under way when the program opens a file in the middle of it", async () => {
    const long = "The canopy covers the sky. ".repeat(12);
    const events = await collect([TEXT_START(), DELTA(long), TEXT(long), TOOL_START(), TEXT_START(), DELTA("More."), TEXT("More."), RESULT("More.")]);
    expect(events).toEqual([{ type: "text", delta: long }, { type: "text", delta: "\n\nMore." }, { type: "done" }]);
  });

  it("sends a document of ordinary length along with the question, so that no time goes on opening it", async () => {
    const { child, spawn, provider } = setup(undefined, async () => "=== Page 1 ===\nThe whole paper.");
    const run = provider.ask(req, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [, args] = spawn.mock.calls[0] as unknown as [string, string[]];
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args).not.toContain("--model"); // the answer itself is the reader's own choice of model still
    expect(child.sent).toContain("The whole paper.");
    expect(child.sent).toContain("What is this?");
  });

  it("lets it open a book, which is too long to send with every question", async () => {
    const { child, spawn, provider } = setup(undefined, async () => "word ".repeat(60_000));
    const run = provider.ask(req, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [, args] = spawn.mock.calls[0] as unknown as [string, string[]];
    expect(args[args.indexOf("--tools") + 1]).toBe("Read");
    expect(child.sent).toContain("/lib/doc/text.txt");
    expect(child.sent!.length).toBeLessThan(5_000);
  });

  it("still shows whole messages from a program that sends no pieces", async () => {
    const events = await collect([INIT(), TEXT("Part one."), TEXT("Part two."), RESULT("Part one.\n\nPart two.")]);
    expect(events).toEqual([{ type: "text", delta: "Part one." }, { type: "text", delta: "\n\nPart two." }, { type: "done" }]);
  });

  it("reports an error result as failed", async () => {
    expect(await collect([RESULT("Credit balance is too low", "s1", 0, true)], 1)).toEqual([{ type: "failed", message: "Credit balance is too low" }]);
  });

  it("says to update Claude Code when the installed one does not know an option this app uses", async () => {
    const { child, provider, events } = setup();
    const run = provider.ask(req, (e) => events.push(e));
    await tick();
    child.stderr.emit("data", Buffer.from("error: unknown option '--restricted'\n"));
    child.close(1);
    await run.done;
    expect(events).toEqual([{ type: "failed", message: "This version of Claude Code is too old for this app. Update it (run “claude update” in a terminal), then ask again." }]);
  });

  it("says what to do when Claude Code is not signed in", async () => {
    const [failed] = await collect([RESULT("Not logged in · Please run /login", "s1", 0, true)], 1);
    expect(failed).toEqual({ type: "failed", message: "Claude is not signed in." });
  });

  it("reports an exit with no result as failed", async () => {
    expect(await collect([], 1)).toEqual([{ type: "failed", message: "Claude Code stopped without finishing." }]);
  });

  it("reads a character rightly that arrives in two pieces", async () => {
    const { child, provider, events } = setup();
    const run = provider.ask(req, (e) => events.push(e));
    await tick();
    const bytes = Buffer.from(TEXT("注意力机制") + RESULT("注意力机制"));
    const cut = bytes.indexOf(Buffer.from("力")) + 1;
    child.stdout.emit("data", bytes.subarray(0, cut));
    child.stdout.emit("data", bytes.subarray(cut));
    child.close(0);
    await run.done;
    expect(events[0]).toEqual({ type: "text", delta: "注意力机制" });
  });

  it("keeps the text that arrived before a failure", async () => {
    expect(await collect([TEXT("Half")], 1)).toEqual([{ type: "text", delta: "Half" }, { type: "failed", message: "Claude Code stopped without finishing." }]);
  });

  it("emits nothing after stop and kills the child", async () => {
    const { child, provider, events } = setup();
    const run = provider.ask(req, (e) => events.push(e));
    await tick();
    child.out(TEXT("Half"));
    run.stop();
    child.out(TEXT(" more"));
    child.out(RESULT("Half more"));
    child.close(null);
    await run.done;
    expect(events).toEqual([{ type: "text", delta: "Half" }]);
    expect(child.kill).toHaveBeenCalled();
  });

  it("does not start the program when stopped before it was found", async () => {
    const { spawn, provider, events } = setup();
    const run = provider.ask(req, (e) => events.push(e));
    run.stop();
    await run.done;
    expect(spawn).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("is unavailable when the program is not found", async () => {
    const { provider } = setup(async () => null);
    expect(await provider.available()).toEqual({ ok: false, reason: "Claude Code was not found. Install it from https://claude.com/claude-code, then restart the app." });
  });

  it("is available when the program is found", async () => {
    expect(await setup().provider.available()).toEqual({ ok: true });
  });

  it("fails an ask, without throwing, when the program is not found", async () => {
    const { spawn, provider, events } = setup(async () => null);
    await provider.ask(req, (e) => events.push(e)).done;
    expect(spawn).not.toHaveBeenCalled();
    expect(events).toEqual([{ type: "failed", message: expect.stringContaining("Claude Code was not found") }]);
  });

  it("fails an ask, without throwing, when the program cannot be started", async () => {
    const spawn = vi.fn(() => {
      throw new Error("EACCES");
    });
    const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", emptyDir: async () => "/tmp/empty" });
    const events: AskEvent[] = [];
    await provider.ask(req, (e) => events.push(e)).done;
    expect(events).toEqual([{ type: "failed", message: expect.stringContaining("EACCES") }]);
  });

  it("runs in an empty folder, so that the document's own can be moved meanwhile, with Read of that one as the only tool and no resumed session", async () => {
    const { child, spawn, provider } = setup();
    const run = provider.ask(req, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [cmd, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { cwd: string }];
    expect(cmd).toBe("/x/claude");
    expect(opts.cwd).toBe("/tmp/empty");
    expect(args[0]).toBe("-p");
    // Sent by standard input: a command line may be no longer than 32,767 characters on Windows, and a map of many questions is.
    expect(args.join(" ")).not.toContain("What is this?");
    expect(child.sent).toContain("What is this?");
    const flag = (name: string) => args[args.indexOf(name) + 1];
    expect(flag("--tools")).toBe("Read");
    expect(flag("--output-format")).toBe("stream-json");
    expect(flag("--add-dir")).toBe("/lib/doc");
    expect(flag("--system-prompt")).toBe(SYSTEM_PROMPT);
    expect(args).toEqual(expect.arrayContaining(["--verbose", "--strict-mcp-config", "--disable-slash-commands"]));
    // Streaming; file tools confined to the document folder and no settings files loaded; no transcript kept by the CLI.
    expect(args).toEqual(expect.arrayContaining(["--include-partial-messages", "--restricted", "--no-session-persistence"]));
    expect(flag("--setting-sources")).toBe("project");
    expect(args).not.toContain("--resume");
    expect(args).not.toContain("--model");
    // On a hard question the answer began after 2 s instead of 6 to 18, and said much the same.
    expect(flag("--effort")).toBe("low");
  });

  it("lets the agent read each document of a collection, and nothing else", async () => {
    const { child, spawn, provider } = setup();
    const sources = [
      { n: 1, title: "A", pages: 2, textFile: "/lib/a/text.txt", dir: "/lib/a" },
      { n: 2, title: "B", pages: 2, textFile: null, dir: "/lib/b" },
    ];
    const run = provider.ask({ cwd: "/lib/collections/c", textFile: null, anchor: null, pageText: null, thread: [], question: "Both?", sources }, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { cwd: string }];
    expect(opts.cwd).toBe("/tmp/empty");
    expect(args.flatMap((a, i) => (a === "--add-dir" ? [args[i + 1]] : []))).toEqual(["/lib/collections/c", "/lib/a", "/lib/b"]);
    expect(args[args.indexOf("--system-prompt") + 1]).toBe(COLLECTION_SYSTEM_PROMPT);
    expect(args).toContain("--restricted");
  });

  it("names no folder when it opens nothing, and the library's own instead of hundreds, which Windows takes no command that long for", async () => {
    const folders = async (count: number, read?: () => Promise<string>) => {
      const { child, spawn, provider } = setup(undefined, read);
      const root = "/Users/someone with a long name/OneDrive - A University/Documents/Aristolearning";
      const sources = Array.from({ length: count }, (_, i) => ({ n: i + 1, title: "T", pages: 1, textFile: `${root}/d${i}/text.txt`, dir: `${root}/20261223-101112-${"a-document-with-quite-a-long-name".repeat(2)}-${i}` }));
      const run = provider.ask({ cwd: `${root}/collections/c`, textFile: null, anchor: null, pageText: null, thread: [], question: "All?", sources }, () => {});
      await tick();
      child.close(0);
      await run.done;
      const args = (spawn.mock.calls[0] as unknown as [string, string[]])[1];
      expect(args.join(" ").length).toBeLessThan(30_000);
      return args.flatMap((a, i) => (a === "--add-dir" ? [args[i + 1]!.replace(root, "")] : []));
    };
    expect(await folders(3, async () => "=== Page 1 ===\ntext")).toEqual(["/collections/c"]);
    expect(await folders(20)).toHaveLength(21);
    expect(await folders(250)).toEqual(["/collections/c", ""]);
  });

  it("fails an ask, and does not leave it hanging, when something goes wrong before the program is started", async () => {
    const provider = createClaudeCode({ spawn: vi.fn(() => new FakeChild() as never), findCli: async () => "/x/claude", read: unread, emptyDir: async () => Promise.reject(new Error("ENOSPC: no space left on device")) });
    const events: AskEvent[] = [];
    await provider.ask(req, (e) => events.push(e)).done;
    expect(events).toEqual([{ type: "failed", message: "ENOSPC: no space left on device" }]);
  });

  it("checks an explanation with the model that finds what is false in it", async () => {
    const { child, spawn, provider } = setup();
    const run = provider.ask({ ...req, anchor: null, checking: { question: "What did the study find?", said: [{ by: "reader", text: "The model confirmed it." }] } }, () => {});
    await vi.waitFor(() => expect(child.sent).not.toBeNull());
    child.close(0);
    await run.done;
    const [, args] = spawn.mock.calls[0] as unknown as [string, string[]];
    expect(args[args.indexOf("--model") + 1]).toBe("opus");
  });

  it("places questions with a small request: one model named, no tools, no thinking", async () => {
    const { child, spawn, provider } = setup();
    const run = provider.ask({ ...req, textFile: null, anchor: null, placing: { title: "T", wanted: ["1"], questions: [{ id: "1", question: "Why?", answer: "So." }] } }, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { env?: Record<string, string> }];
    const flag = (name: string) => args[args.indexOf(name) + 1];
    expect(flag("--model")).toBe("opus");
    expect(flag("--tools")).toBe("");
    expect(args).toContain("--restricted");
    expect(opts.env?.["MAX_THINKING_TOKENS"]).toBe("0");
    expect(flag("--system-prompt")).toContain("as JSON");
  });

  it("writes the questions up with the message alone: no tools, and thought about first, by the model that answered them", async () => {
    const { child, spawn, provider } = setup();
    const wrapping = { title: "T", questions: [{ num: 1, question: "Why?", answer: "So." }] };
    // It has the document's file and a passage with it here, to show that neither is opened or sent.
    const run = provider.ask({ ...req, question: "", wrapping }, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { env?: Record<string, string> }];
    const flag = (name: string) => args[args.indexOf(name) + 1];
    expect([flag("--effort"), flag("--tools"), args.includes("--model"), args.includes("--input-format")]).toEqual(["medium", "", false, false]);
    expect(flag("--system-prompt")).toBe(WRAPPING_SYSTEM_PROMPT);
    expect(opts.env?.["MAX_THINKING_TOKENS"]).toBeUndefined();
    expect(child.sent).toBe(buildPrompt({ ...req, question: "", wrapping }));
  });

  // It has the document's file and a passage with it here, to show that neither is opened or sent.
  const page: AskRequest = { ...req, question: "", language: "Simplified Chinese", translating: { title: "T", page: 2, text: "Beta page two", before: "", after: "" } };

  it("translates a page with the message alone: no tools, no thinking, and the model that answers questions", async () => {
    const { child, spawn, provider } = setup();
    const run = provider.ask(page, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [, args, opts] = spawn.mock.calls[0] as unknown as [string, string[], { env?: Record<string, string> }];
    const flag = (name: string, of = args) => of[of.indexOf(name) + 1];
    expect([flag("--effort"), flag("--tools"), args.includes("--model"), args.includes("--input-format")]).toEqual(["low", "", false, false]);
    expect(flag("--system-prompt")).toBe(TRANSLATING_SYSTEM_PROMPT);
    expect(opts.env?.["MAX_THINKING_TOKENS"]).toBe("0");
    expect(child.sent).toBe(buildPrompt(page));

    provider.use("haiku");
    void provider.ask(page, () => {});
    await tick();
    const chosen = (spawn.mock.calls[1] as unknown as [string, string[]])[1];
    expect([flag("--model", chosen), chosen.includes("--fallback-model")]).toEqual(["haiku", false]);
  });

  it("passes a translation on as it arrives, from its first word, though an answer that begins so is held back", async () => {
    const { child, provider, events } = setup();
    const run = provider.ask(page, (e) => events.push(e));
    await tick();
    // A translation that does not keep to the form may begin as a word about what it will do begins.
    for (const l of [INIT(), TEXT_START(), DELTA("我")]) child.out(l);
    expect(events).toEqual([{ type: "text", delta: "我" }]);
    for (const l of [DELTA("们提出一种网络。"), RESULT("x")]) child.out(l);
    child.close(0);
    await run.done;
    expect(events).toEqual([{ type: "text", delta: "我" }, { type: "text", delta: "们提出一种网络。" }, { type: "done" }]);
  });

  it("leaves a program started for a question that is being written to that question, when a page is translated meanwhile", async () => {
    const children: FakeChild[] = [];
    const spawn = vi.fn((..._a: unknown[]) => (children.push(new FakeChild()), children.at(-1) as never));
    const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", read: async () => "Alpha page one", emptyDir: async () => "/tmp/empty" });
    provider.prepare!({ ...req, question: "", anchor: null, pageText: null });
    void provider.ask(page, () => {});
    await vi.waitFor(() => expect(children).toHaveLength(2));
    const waiting = children.find((c) => c.sent === null)!;
    expect(children.find((c) => c.sent !== null)!.sent).toBe(buildPrompt(page));
    void provider.ask(req, () => {});
    await vi.waitFor(() => expect(waiting.sent).not.toBeNull());
    expect(waiting.sent).toContain("What is this?");
    expect(children).toHaveLength(2);
  });

  it("is started while a question is being written, and is then given the question when it comes", async () => {
    const children: FakeChild[] = [];
    const spawn = vi.fn((..._a: unknown[]) => (children.push(new FakeChild()), children.at(-1) as never));
    const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", read: async () => "Alpha page one", emptyDir: async () => "/tmp/empty" });
    provider.prepare!({ ...req, question: "", anchor: null, pageText: null });
    provider.prepare!({ ...req, question: "", anchor: null, pageText: null });
    await vi.waitFor(() => expect(children).toHaveLength(1));
    expect(spawn.mock.calls[0]![1]).toContain("stream-json");
    expect(children[0]!.sent).toBeNull();

    const events: AskEvent[] = [];
    const run = provider.ask(req, (e) => events.push(e));
    await vi.waitFor(() => expect(children[0]!.sent).not.toBeNull());
    const { message } = JSON.parse(children[0]!.sent!) as { message: { content: { text: string }[] } };
    expect(message.content[0]!.text).toContain("What is this?");
    for (const l of [INIT(), TEXT_START(), DELTA("A page."), RESULT("A page.")]) children[0]!.out(l);
    children[0]!.close(0);
    await run.done;
    expect(events).toEqual([{ type: "text", delta: "A page." }, { type: "done" }]);

    // It is used once. One for something else, or one that has ended meanwhile, is not used at all.
    provider.prepare!({ ...req, cwd: "/lib/other", question: "" });
    await vi.waitFor(() => expect(children).toHaveLength(2));
    void provider.ask(req, () => {});
    await vi.waitFor(() => expect(children).toHaveLength(3));
    expect([children[1]!.sent === null, children[2]!.sent!.includes("What is this?")]).toEqual([true, true]);
  });

  it("shows the first words at once, unless they may be about what it is going to do", async () => {
    const { child, provider, events } = setup(undefined, async () => "Alpha page one");
    void provider.ask({ ...req, looks: { dir: "/looks", pages: [1] } as never }, (e) => events.push(e));
    await vi.waitFor(() => expect(child.sent).not.toBeNull());
    [TEXT_START(), DELTA("Half")].forEach((l) => child.out(l));
    expect(events).toEqual([{ type: "text", delta: "Half" }]);
  });

  it("names the model that reads figures well only where the question is about one, as it is slower to begin", async () => {
    const model = async (over: Partial<typeof req>) => {
      const { child, spawn, provider } = setup(undefined, async () => "The whole paper.");
      const run = provider.ask({ ...req, anchor: null, thread: [], looks: { dir: "/kept", pages: [2] }, ...over } as never, () => {});
      await vi.waitFor(() => expect(child.sent).not.toBeNull());
      child.close(0);
      await run.done;
      const [, args] = spawn.mock.calls[0] as unknown as [string, string[]];
      return args.includes("--model") ? args[args.indexOf("--model") + 1] : null;
    };
    expect(await model({ question: "Why do the trees warm the street at night?" })).toBeNull();
    expect(await model({ question: "Does the line in Figure 2 agree with the text?" })).toBe("opus");
    expect(await model({ question: "图2里的虚线在哪里过零？" })).toBe("opus");
    // What follows such a question is about the same picture.
    expect(await model({ question: "What does +0.5 at 0% mean?", thread: [{ question: "Where does the dashed curve cross zero?", answer: "At 27%." }] })).toBe("opus");
    expect(await model({ question: "Can they figure this out for other cities?" })).toBeNull();
  });

  it("leaves an ordinary question to the account's usual model, whatever the account is", async () => {
    const children: FakeChild[] = [];
    const spawn = vi.fn((..._a: unknown[]) => (children.push(new FakeChild()), children.at(-1) as never));
    const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", read: async () => "The whole paper.", emptyDir: async () => "/tmp/empty", tell: async () => ({ ok: true, out: '{"loggedIn": true, "subscriptionType": "max"}' }) });
    await provider.check!();
    void provider.ask({ ...req, anchor: null, thread: [], question: "Why do the trees warm the street at night?" }, () => {});
    await vi.waitFor(() => expect(children[0]?.sent).toBeTruthy());
    expect(spawn.mock.calls[0]![1]).not.toContain("--model");
  });

  it("asks again of the usual model, and shows nothing, where the best one begins with its own notes", async () => {
    const THINKS = () => JSON.stringify({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } } }) + "\n";
    const children: FakeChild[] = [];
    const spawn = vi.fn((..._a: unknown[]) => (children.push(new FakeChild()), children.at(-1) as never));
    const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", read: async () => "=== Page 1 ===\nThe whole paper.", look: async () => new Uint8Array([1]), emptyDir: async () => "/tmp/empty" });
    const why = { ...req, anchor: null, thread: [], question: "What does the figure show?", looks: { dir: "/kept/pages/d", pages: [1] } };
    const named = (at: number) => (spawn.mock.calls[at]![1] as string[]).includes("opus");
    const events: AskEvent[] = [];
    const run = provider.ask(why, (e) => events.push(e));
    await vi.waitFor(() => expect(children[0]?.sent).toBeTruthy());
    [INIT(), TEXT_START(), DELTA("Key point: keep ~100 words.")].forEach((l) => children[0]!.out(l));
    // It is stopped, and ends.
    children[0]!.close(null as never);
    await vi.waitFor(() => expect(children[1]?.sent).toBeTruthy());
    expect([named(0), named(1)]).toEqual([true, false]);
    [INIT(), TEXT_START(), DELTA("They hold it in."), RESULT("They hold it in.")].forEach((l) => children[1]!.out(l));
    children[1]!.close(0);
    await run.done;
    expect(events).toEqual([{ type: "text", delta: "They hold it in." }, { type: "done" }]);

    // One that has thought first is taken at its word.
    const told: AskEvent[] = [];
    const next = provider.ask(why, (e) => told.push(e));
    await vi.waitFor(() => expect(children[2]?.sent).toBeTruthy());
    [INIT(), THINKS(), TEXT_START(), DELTA("They hold it in."), RESULT("They hold it in.")].forEach((l) => children[2]!.out(l));
    children[2]!.close(0);
    await next.done;
    expect([named(2), children.length]).toEqual([true, 3]);
    expect(told).toEqual([{ type: "text", delta: "They hold it in." }, { type: "done" }]);

    // Asked in Chinese it does so more often, and is given more thought.
    void provider.ask({ ...why, question: "图2里的虚线在哪里过零？" }, () => {});
    await vi.waitFor(() => expect(children[3]?.sent).toBeTruthy());
    const args = spawn.mock.calls[3]![1] as string[];
    expect([named(3), args[args.indexOf("--effort") + 1]]).toEqual([true, "medium"]);
  });

  it("can look at the pictures of pages with figures, and opens nothing else", async () => {
    const { child, spawn, provider } = setup(undefined, async () => "=== Page 1 ===\nThe whole paper.");
    const events: AskEvent[] = [];
    const run = provider.ask({ ...req, question: "What does the figure show?", looks: { dir: "/kept/pages/d", pages: [2, 3] } }, (e) => events.push(e));
    await vi.waitFor(() => expect(child.sent).not.toBeNull());
    child.out(TEXT_START());
    child.out(DELTA("I need to look at the figure."));
    child.out(TOOL_START());
    child.out(TEXT_START());
    child.out(DELTA("The bar is blue."));
    child.close(0);
    await run.done;
    const [, args] = spawn.mock.calls[0] as unknown as [string, string[]];
    expect(args[args.indexOf("--tools") + 1]).toBe("Read");
    expect(args.filter((_a, i) => args[i - 1] === "--add-dir")).toEqual(["/lib/doc", "/kept/pages/d"]);
    expect(child.sent).toContain(`${join("/kept/pages/d", "page-2.jpg")}, ${join("/kept/pages/d", "page-3.jpg")}`);
    // The program's usual model read a point off a curve wrongly each time it was tried.
    expect(args[args.indexOf("--model") + 1]).toBe("opus");
    expect(child.sent).toContain("The whole paper.");
    expect(child.sent).not.toContain("You have no tools here");
    expect(events.slice(0, 2)).toEqual([{ type: "waiting", why: "Looking at the page…" }, { type: "text", delta: "The bar is blue." }]);
  });

  it("sends the picture of the figure's page along with the question, so that it need not be opened first", async () => {
    const paper = "=== Page 1 ===\nAs Figure 2 shows.\n=== Page 2 ===\nFigure 1. One.\n=== Page 3 ===\nFigure 2. Cooling by trees.\n";
    const seen = async (over: Partial<AskRequest>, look: (file: string) => Promise<Uint8Array> = async (file) => Buffer.from(file)) => {
      const child = new FakeChild();
      const spawn = vi.fn(() => child as never);
      const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", read: async () => paper, look, emptyDir: async () => "/tmp/empty" });
      const run = provider.ask({ ...req, anchor: null, question: "What does Figure 2 show?", looks: { dir: "/kept", pages: [2, 3] }, ...over }, () => {});
      await vi.waitFor(() => expect(child.sent).not.toBeNull());
      child.close(0);
      await run.done;
      const [, args] = spawn.mock.calls[0] as unknown as [string, string[]];
      const content = args.includes("--input-format") ? (JSON.parse(child.sent!).message.content as { type: string; text?: string; source?: { data: string } }[]) : null;
      return { args, text: content ? content.at(-1)!.text! : child.sent!, pictures: (content ?? []).flatMap((c) => (c.source ? [Buffer.from(c.source.data, "base64").toString()] : [])) };
    };
    const one = await seen({});
    expect(one.pictures).toEqual([join("/kept", "page-3.jpg")]);
    expect(one.text).toContain("page 3");
    // Those of the other pages can still be opened; the one it was given is not named again.
    expect(one.text).toContain(join("/kept", "page-2.jpg"));
    expect(one.text).not.toContain(join("/kept", "page-3.jpg"));
    expect(one.args[one.args.indexOf("--tools") + 1]).toBe("Read");
    // With every one of them in sight there is nothing to open.
    const all = await seen({ question: "Do the curves cross?" });
    expect(all.pictures).toEqual([join("/kept", "page-2.jpg"), join("/kept", "page-3.jpg")]);
    expect(all.args[all.args.indexOf("--tools") + 1]).toBe("");
    // The page a passage was selected on, where the question names no figure.
    expect((await seen({ question: "Is this what the curve shows?", anchor: { page: 2, quote: "One" }, looks: { dir: "/kept", pages: [2, 3, 4] } })).pictures).toEqual([join("/kept", "page-2.jpg")]);
    // Not to be told, not about a figure, or not to be read: as before.
    expect((await seen({ question: "Do the curves cross?", looks: { dir: "/kept", pages: [2, 3, 4] } })).pictures).toEqual([]);
    expect((await seen({ question: "Why is it so?" })).pictures).toEqual([]);
    const gone = await seen({}, async () => Promise.reject(new Error("ENOENT")));
    expect([gone.pictures, gone.text.includes(join("/kept", "page-3.jpg"))]).toEqual([[], true]);
  });

  it("asks again when the program says it is not signed in and is: a busy computer can make it say so", async () => {
    const asked = async (status: string) => {
      const children: FakeChild[] = [];
      const spawn = vi.fn(() => children[children.push(new FakeChild()) - 1] as never);
      const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", read: unread, emptyDir: async () => "/tmp/empty", tell: async () => ({ ok: true, out: status }) });
      const events: AskEvent[] = [];
      const run = provider.ask(req, (e) => events.push(e));
      const out = () => (children.at(-1)!.out(RESULT("Not logged in · Please run /login", "s1", 0, true)), children.at(-1)!.close(1));
      await vi.waitFor(() => expect(children).toHaveLength(1));
      out();
      await Promise.race([run.done, vi.waitFor(() => expect(children).toHaveLength(2))]);
      return { children, events, out, run };
    };
    const well = await asked('{"loggedIn": true}');
    for (const l of [INIT(), TEXT_START(), DELTA("Here."), RESULT("Here.")]) well.children[1]!.out(l);
    well.children[1]!.close(0);
    await well.run.done;
    expect(well.events).toEqual([{ type: "text", delta: "Here." }, { type: "done" }]);
    // Once is enough, and one that is signed out is told so at once.
    const twice = await asked('{"loggedIn": true}');
    twice.out();
    await twice.run.done;
    expect([twice.children.length, twice.events.length, twice.events[0]!.type]).toEqual([2, 1, "failed"]);
    const signedOut = await asked('{"loggedIn": false}');
    expect([signedOut.children.length, signedOut.events[0]!.type]).toEqual([1, "failed"]);
  });

  it("shows the first words of an answer at once although it could open a file, unless they say that it is about to", async () => {
    const { child, provider } = setup();
    const events: AskEvent[] = [];
    const run = provider.ask(req, (e) => events.push(e));
    await tick();
    child.out(TEXT_START());
    child.out(DELTA("The canopy covers the sky"));
    await tick();
    expect(events).toEqual([{ type: "text", delta: "The canopy covers the sky" }]);
    child.close(0);
    await run.done;
  });

  it("compares the reader's words with an answer, and with the document they are about", async () => {
    const { child, spawn, provider } = setup(undefined, async () => "=== Page 1 ===\nThe whole paper.");
    const run = provider.ask({ ...req, textFile: "/lib/doc/text.txt", anchor: null, comparing: { question: "Why?", answer: "So.", rests: [], said: "Because" } }, () => {});
    await tick();
    child.close(0);
    await run.done;
    const [, args] = spawn.mock.calls[0] as unknown as [string, string[]];
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--system-prompt") + 1]).toContain("You do not grade them");
    // A reason that is false in a small way was passed over by the program's usual model every time, and by this one never.
    expect(args[args.indexOf("--model") + 1]).toBe("opus");
    expect(args[args.indexOf("--effort") + 1]).toBe("medium");
    expect(child.sent).toContain("The whole paper.");
  });

  it("looks for the program again after a miss, and not again after a hit", async () => {
    const findCli = vi.fn<() => Promise<string | null>>().mockResolvedValueOnce(null).mockResolvedValue("/x/claude");
    const { provider } = setup(findCli);
    expect((await provider.available()).ok).toBe(false);
    expect((await provider.available()).ok).toBe(true);
    expect((await provider.available()).ok).toBe(true);
    expect(findCli).toHaveBeenCalledTimes(2);
  });

  it("tells whether it can be used: there, and signed in", async () => {
    const check = (out: string, path: string | null = "/x/claude") => createClaudeCode({ spawn: vi.fn(), findCli: async () => path, emptyDir: async () => "/tmp/empty", tell: async () => ({ ok: true, out }) }).check();
    expect(await check('{"loggedIn": true}')).toEqual({ state: "ready" });
    expect(await check('{"loggedIn": false}')).toEqual({ state: "signed-out", command: "claude auth login", how: "browser" });
    // An older one that does not know the question is left to say so itself when it is asked something.
    expect(await check("error: unknown command")).toEqual({ state: "ready" });
    expect(await check("", null)).toEqual({ state: "missing", home: "https://claude.com/claude-code" });
  });

  it("offers the models Claude Code says this account may use, and tells which answers when none is chosen", async () => {
    const models = [{ value: "default", resolvedModel: "claude-opus-9[1m]", displayName: "Default (recommended)" }, { value: "opus", resolvedModel: "claude-opus-9", displayName: "Opus 9" }, { value: "haiku", resolvedModel: "claude-haiku-9", displayName: "Haiku 9" }];
    const out = `${JSON.stringify({ type: "system" })}\nnot json\n${JSON.stringify({ type: "control_response", response: { subtype: "success", response: { models } } })}\n`;
    const tell = vi.fn(async (_cmd: string, _args: string[], _input?: string) => ({ ok: true, out }));
    const of = (t: typeof tell, path: string | null = "/x/claude") => createClaudeCode({ spawn: vi.fn(), findCli: async () => path, tell: t, emptyDir: async () => tmpdir() }).models();
    expect(await of(tell)).toEqual({ usual: "Opus 9", list: [{ id: "opus", name: "Opus 9" }, { id: "haiku", name: "Haiku 9" }] });
    // Asked with nothing of the reader's own loaded, and without putting any question.
    expect(tell.mock.calls[0]![1]).toContain("--restricted");
    expect(tell.mock.calls[0]![2]).toContain('"initialize"');
    expect(await of(vi.fn(async () => ({ ok: false, out: "error: unknown option" })))).toEqual({ usual: null, list: [] });
    expect(await of(tell, null)).toEqual({ usual: null, list: [] });
  });

  it("asks with the model chosen, small requests too, and with its own choice again once none is", async () => {
    const { spawn, provider } = setup();
    const model = async (r: AskRequest) => {
      void provider.ask(r, () => {});
      await tick();
      const args = (spawn.mock.calls.at(-1) as unknown as [string, string[]])[1];
      return args.includes("--model") ? args[args.indexOf("--model") + 1] : null;
    };
    const small: AskRequest = { ...req, comparing: { question: "Q?", answer: "A.", rests: [], said: "S." } };
    provider.use("haiku");
    expect([await model(req), await model(small)]).toEqual(["haiku", "haiku"]);
    provider.use(null);
    expect([await model(req), await model(small)]).toEqual([null, "opus"]);
  });
});

/** What Opus 5.5 wrote before its answers to questions in Chinese, or in their place, 2026-12-23 and 2026-12-28. */
describe("an answer to a question in Chinese that does not begin as one", () => {
  const NOTES = "学业:\nAnswer in Chinese, everyday words, ~100 words. Key point: anything at ordinary temperature radiates; leaves at roughly";
  const ANSWER = "能送回来，而且不用很烫。树叶和夜里的空气差不多一样温。";

  /** Puts the question. Each program started for it writes the next of `runs` and ends; one that is stopped ends too, as it does when killed. */
  async function asked(runs: string[][], over: Partial<AskRequest> = {}, chosen: string | null = null) {
    const children: FakeChild[] = [];
    const spawn = vi.fn((..._a: unknown[]) => (children.push(new FakeChild()), children.at(-1) as never));
    const provider = createClaudeCode({ spawn, findCli: async () => "/x/claude", read: async () => "=== Page 1 ===\nThe whole essay.", emptyDir: async () => "/tmp/empty" });
    provider.use(chosen);
    const events: AskEvent[] = [];
    const run = provider.ask({ ...req, question: "树叶没有被晒烫，它还能把热送回来吗？", ...over }, (e) => events.push(e));
    for (const [i, lines] of runs.entries()) {
      await vi.waitFor(() => expect(children[i]?.sent).toBeTruthy());
      lines.forEach((l) => children[i]!.out(l));
      children[i]!.close(children[i]!.kill.mock.calls.length > 0 ? null : 0);
    }
    // Were it asked once more than is said here, it would not end.
    await Promise.race([run.done, vi.waitFor(() => expect(children.length).toBeGreaterThan(runs.length))]);
    const after = (option: string) => spawn.mock.calls.map(([, args]) => ((args as string[]).includes(option) ? (args as string[])[(args as string[]).indexOf(option) + 1] : null));
    return { shown: events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join(""), last: events.at(-1), efforts: after("--effort"), models: after("--model") };
  }

  it("is stopped where it is the model's own notes, and asked for once more with more thought", async () => {
    const { shown, last, efforts, models } = await asked([
      [INIT(), TEXT_START(), DELTA(NOTES.slice(0, 40)), DELTA(NOTES.slice(40))],
      [INIT(), THINK_START(), TEXT_START(), DELTA(ANSWER), TEXT(ANSWER), RESULT(ANSWER)],
    ]);
    expect(shown).toBe(ANSWER);
    expect(last).toEqual({ type: "done" });
    expect(efforts).toEqual(["low", "medium"]);
    expect(models).toEqual([null, null]);
  });

  it("is stopped too where the notes run on into the answer, and where the question speaks of English but does not ask for it", async () => {
    const notes = "Say it in plain words, cite page two, not the wall: 夜里树叶比晴朗的天空暖得多，所以能送回热来。";
    const { shown, efforts } = await asked([[INIT(), TEXT_START(), ...notes.match(/.{1,5}/gu)!.map(DELTA)], [INIT(), THINK_START(), TEXT_START(), DELTA(ANSWER), RESULT(ANSWER)]], { question: "这句英文我读不太懂，请用中文讲。" });
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low", "medium"]);
  });

  it("is asked for once more at once: the program that wrote the notes takes a while to end, and what it still says is not heard", async () => {
    const children: FakeChild[] = [];
    const provider = createClaudeCode({ spawn: () => (children.push(new FakeChild()), children.at(-1) as never), findCli: async () => "/x/claude", read: async () => "The whole essay.", emptyDir: async () => "/tmp/empty" });
    const events: AskEvent[] = [];
    const run = provider.ask({ ...req, question: "树叶没有被晒烫，它还能把热送回来吗？" }, (e) => events.push(e));
    await vi.waitFor(() => expect(children[0]?.sent).toBeTruthy());
    [INIT(), TEXT_START(), DELTA(NOTES)].forEach((l) => children[0]!.out(l));
    await vi.waitFor(() => expect(children[1]?.sent).toBeTruthy());
    [DELTA("cold effectively."), THINK_START(), TEXT_START(), DELTA("别的回答，不该看到。")].forEach((l) => children[0]!.out(l));
    [INIT(), THINK_START(), TEXT_START(), DELTA(ANSWER)].forEach((l) => children[1]!.out(l));
    children[0]!.close(null);
    children[1]!.out(RESULT(ANSWER));
    children[1]!.close(0);
    await run.done;
    expect(events).toEqual([{ type: "text", delta: ANSWER }, { type: "done" }]);
  });

  it("is asked for once more of the model the reader chose", async () => {
    const { shown, efforts, models } = await asked([[INIT(), TEXT_START(), DELTA(NOTES)], [INIT(), THINK_START(), TEXT_START(), DELTA(ANSWER), RESULT(ANSWER)]], {}, "sonnet");
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low", "medium"]);
    expect(models).toEqual(["sonnet", "sonnet"]);
  });

  it.each([":", "解", "出:", "<reasoning_effort>5</reasoning_effort>", "]<thinking_mode>\n\n</thinking_mode>"])("loses what the model let slip before it thought, and is asked for once: %j", async (slip) => {
    const { shown, efforts } = await asked([[INIT(), TEXT_START(), DELTA(slip), TEXT(slip), THINK_START(), TEXT_START(), DELTA(ANSWER), TEXT(ANSWER), RESULT(ANSWER)]]);
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low"]);
  });

  it("loses what its maker stopped, and is what was written in its place", async () => {
    const { shown, efforts } = await asked([[INIT(), TEXT_START(), DELTA(NOTES.slice(0, 40)), TEXT(NOTES.slice(0, 40)), REFUSED(), TEXT_START(), DELTA(ANSWER), TEXT(ANSWER), RESULT(ANSWER)]]);
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low"]);
  });

  it.each(["Prompt:\n \nResponse:\n ", ":", ""])("is asked for once more where the whole of it is no answer: %j", async (whole) => {
    const { shown, efforts } = await asked([[INIT(), TEXT_START(), DELTA(whole), RESULT("")], [INIT(), THINK_START(), TEXT_START(), DELTA(ANSWER), RESULT(ANSWER)]]);
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low", "medium"]);
  });

  it("is shown the second time whatever it is, and not asked for a third time", async () => {
    const again = "Need careful: doc says beyond 50% each further ten points adds less than 0.2 °C.\n\n到一半就差不多到头了。";
    const { shown, last, efforts } = await asked([[INIT(), TEXT_START(), DELTA(NOTES)], [INIT(), TEXT_START(), DELTA(again.slice(0, 70)), DELTA(again.slice(70)), RESULT(again)]]);
    expect(shown).toBe(again);
    expect(last).toEqual({ type: "done" });
    expect(efforts).toEqual(["low", "medium"]);
  });

  it("loses a stray mark before its first word", async () => {
    const { shown, efforts } = await asked([[INIT(), TEXT_START(), DELTA("："), DELTA(ANSWER), RESULT(ANSWER)]]);
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low"]);
  });

  it("is looked at too where it comes as a whole and not in pieces", async () => {
    const { shown, efforts } = await asked([[INIT(), TEXT(NOTES)], [INIT(), TEXT(ANSWER), RESULT(ANSWER)]]);
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low", "medium"]);
  });

  it("is asked for once more of the model that reads figures well, where it is about one", async () => {
    const { shown, efforts, models } = await asked([[INIT(), TEXT_START(), DELTA(NOTES)], [INIT(), THINK_START(), TEXT_START(), DELTA(ANSWER), RESULT(ANSWER)]], { question: "图2里的虚线在哪里过零？", looks: { dir: "/kept/pages/d", pages: [2] } });
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["medium", "medium"]);
    expect(models).toEqual(["opus", "opus"]);
  });

  it("may be put off by a word in English about the page it is going to look at", async () => {
    const word = "I'll look at the figure on page 2 to see exactly where the dashed line crosses zero, then answer.";
    const { shown, efforts } = await asked([[INIT(), TEXT_START(), DELTA(word.slice(0, 70)), DELTA(word.slice(70)), TEXT(word), TOOL_START(), TEXT_START(), DELTA(ANSWER), TEXT(ANSWER), RESULT(ANSWER)]], { looks: { dir: "/kept/pages/d", pages: [2] } });
    expect(shown).toBe(ANSWER);
    expect(efforts).toEqual(["low"]);
  });

  it("keeps its order where it comes as a whole, with a word before it about the page it is going to look at", async () => {
    const word = "我先看一下第二页上的那张图，再来回答。";
    const { shown, efforts } = await asked([[INIT(), TEXT(word), TEXT(ANSWER), RESULT(ANSWER)]], { looks: { dir: "/kept/pages/d", pages: [2] } });
    expect(shown).toBe(`${word}\n\n${ANSWER}`);
    expect(efforts).toEqual(["low"]);
  });

  it("is not asked for once more when the reader stops it, and nothing of it is shown", async () => {
    const children: FakeChild[] = [];
    const provider = createClaudeCode({ spawn: () => (children.push(new FakeChild()), children.at(-1) as never), findCli: async () => "/x/claude", read: async () => "The whole essay.", emptyDir: async () => "/tmp/empty" });
    const events: AskEvent[] = [];
    const run = provider.ask({ ...req, question: "树叶没有被晒烫，它还能把热送回来吗？" }, (e) => events.push(e));
    await vi.waitFor(() => expect(children[0]?.sent).toBeTruthy());
    [INIT(), TEXT_START(), DELTA(NOTES.slice(0, 40))].forEach((l) => children[0]!.out(l));
    run.stop();
    children[0]!.close(null);
    await run.done;
    expect(events).toEqual([]);
    expect(children).toHaveLength(1);
  });
});

describe("an answer in English to a question in another language that asks for it", () => {
  const ENGLISH = "Leaves at night are about as warm as the air around them, and so they send far more heat back to the ground than a clear sky does.";

  it.each([
    ["请用英文回答：树叶没有被晒烫，它还能把热送回来吗？", []],
    ["把我刚才说的翻译成英语。", []],
    ["“把热送回来”英文怎么说？", []],
    ["葉はなぜ熱を返すのですか。英語で答えてください。", []],
    ["왜 그런지 영어로 설명해 주세요.", []],
    ["那白天呢？", [{ question: "以后都用英文回答我。", answer: "I will." }]],
  ])("is shown as it is, and asked for once: %s", async (question, thread) => {
    const { child, spawn, provider, events } = setup(undefined, async () => "The whole essay.");
    const run = provider.ask({ ...req, question, thread }, (e) => events.push(e));
    await vi.waitFor(() => expect(child.sent).not.toBeNull());
    [INIT(), TEXT_START(), ...ENGLISH.match(/.{1,5}/gu)!.map(DELTA), TEXT(ENGLISH), RESULT(ENGLISH)].forEach((l) => child.out(l));
    child.close(0);
    await Promise.race([run.done, vi.waitFor(() => expect(spawn.mock.calls.length).toBeGreaterThan(1))]);
    expect(events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("")).toBe(ENGLISH);
    expect(spawn).toHaveBeenCalledTimes(1);
  });
});

describe("an answer in Chinese that begins as one, with no thought before it", () => {
  const CHINESE: AskRequest = { ...req, question: "这句英文我读不太懂，请用中文讲。" };

  it("is shown while it is being written", async () => {
    const { child, provider, events } = setup(undefined, async () => "The whole essay.");
    void provider.ask(CHINESE, (e) => events.push(e));
    await vi.waitFor(() => expect(child.sent).not.toBeNull());
    [INIT(), TEXT_START(), DELTA("晚上没有太阳，"), DELTA("所以树挡不了阳光")].forEach((l) => child.out(l));
    expect(events.map((e) => (e.type === "text" ? e.delta : e)).join("")).toBe("晚上没有太阳，所以树挡不了阳光");
  });

  // The first six began answers of 2026-12-23; the others are made up: a term, a quotation, a number, a sum and a list of names in front, and answers of a few words.
  it.each([
    "白天树木降温,夜间反而增温。在冠层覆盖率60%的街道,14:00时比无树街道低2.6 °C。",
    "因为太阳是个\"小光源\"：地面上一个点一旦被遮住，再加一层叶子也几乎没有区别。",
    "简单说：\"linearly\"（线性地）是指树越多，夜里多出来的热就按同样的步子一直往上加。",
    "Linearly. 夜里，树冠像一层盖子挡住天空，地面的热散不出去。",
    "不能直接照搬；按文中的推理，成都这类潮湿气候里夜间代价应该更小。",
    "会。树叶不用被晒烫，只要比晴朗的夜空暖，就能把热送回来。",
    "Canopy cover（树冠覆盖率）是指从正上方看，树叶盖住地面的比例。",
    "“The penalty should shrink as the air grows more humid, because the sky itself then sends more heat down.” 这句是说：空气越潮，夜里的代价越小。",
    "27%。树冠盖住这么多街面时，夜里开始变暖。",
    "2.6 °C × 8 h = 20.8 °C·h\n0.9 °C × 8 h = 7.2 °C·h\n20.8 °C·h − 7.2 °C·h = 13.6 °C·h\n所以白天省下的比夜里多出来的多。",
    "比较了 ResNet-50、DenseNet-121、Vision Transformer、Swin Transformer、Random Forest 和 Support Vector Machine 六种。",
    "是的。",
    "不能。",
    "42 [p. 3]。",
    "r = 0.82 [p. 4]",
    "Maria Wilson [p. 1]。",
    "“Canopy cover”。",
  ])("is shown whole, and asked for once: %s", async (answer) => {
    const { child, spawn, provider, events } = setup(undefined, async () => "The whole essay.");
    const run = provider.ask(CHINESE, (e) => events.push(e));
    await vi.waitFor(() => expect(child.sent).not.toBeNull());
    [INIT(), TEXT_START(), ...answer.match(/.{1,5}/gsu)!.map(DELTA), TEXT(answer), RESULT(answer)].forEach((l) => child.out(l));
    child.close(0);
    await Promise.race([run.done, vi.waitFor(() => expect(spawn.mock.calls.length).toBeGreaterThan(1))]);
    expect(events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("")).toBe(answer);
    expect(spawn).toHaveBeenCalledTimes(1);
  });
});
