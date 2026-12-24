import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AskService } from "../../src/core/ask";
import { Collections } from "../../src/core/collections";
import { Library } from "../../src/core/library";
import { createFake } from "../../src/core/providers/fake";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { loadCollection, loadRecord } from "../../src/core/record";
import type { AskEvent, AskInput, AskUpdate } from "../../src/shared/types";

// Lets a test make the next save of a record fail once, as a full disk or a locked file would.
const disk = vi.hoisted(() => ({ failNextSave: false }));
vi.mock("../../src/core/record", async (original) => {
  const real = await original<typeof import("../../src/core/record")>();
  return {
    ...real,
    saveRecord: (dir: string, rec: Parameters<typeof real.saveRecord>[1]) => {
      if (!disk.failNextSave) return real.saveRecord(dir, rec);
      disk.failNextSave = false;
      return Promise.reject(new Error("disk full"));
    },
  };
});

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const now = () => new Date("2026-12-18T10:00:00Z");

/** A provider the test drives by hand. */
function manual(availability = { ok: true } as { ok: boolean; reason?: string }) {
  const requests: AskRequest[] = [];
  const stop = vi.fn();
  let emit: (e: AskEvent) => void = () => {};
  const provider: Provider = {
    id: "manual",
    name: "Manual",
    models: async () => ({ usual: null, list: [] }),
    use: () => {},
    images: false,
    home: "",
    check: async () => ({ state: "ready" }),
    signIn: () => ({ done: Promise.resolve(), stop: () => {} }),
    available: async () => availability,
    ask(req, onEvent) {
      requests.push(req);
      let finish!: () => void;
      const done = new Promise<void>((r) => (finish = r));
      let live = true;
      emit = (e) => {
        if (!live) return;
        onEvent(e);
        if (e.type === "done" || e.type === "failed") finish();
      };
      return { stop: () => (stop(), (live = false), finish()), done };
    },
  };
  return { provider, requests, stop, emit: (e: AskEvent) => emit(e) };
}

let tmp: string;
let lib: Library;
let docId: string;
let dir: string;
let updates: AskUpdate[];
const emit = (u: AskUpdate) => void updates.push(u);
const ended = () => vi.waitFor(() => expect(updates.some((u) => u.type === "done" || u.type === "failed")).toBe(true));
const input = (over: Partial<AskInput> = {}): AskInput => ({ docId, n: null, anchor: null, question: "What is this?", providerId: "manual", ...over });

beforeEach(async () => {
  disk.failNextSave = false;
  tmp = await mkdtemp(join(tmpdir(), "ask-"));
  lib = new Library(tmp);
  docId = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 18, 9, 30, 0))).id;
  dir = lib.dir(docId);
  updates = [];
});
it("lets a provider get ready for a question that is being written, and writes nothing", async () => {
  const { provider } = manual();
  const prepare = vi.fn();
  const service = new AskService(lib, { manual: { ...provider, prepare }, plain: provider }, now);
  await service.prepare(docId, "manual");
  expect(prepare).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cwd: dir, textFile: join(dir, "text.txt"), question: "" }));
  await service.prepare(docId, "plain");
  await service.prepare(docId, "none");
  expect((await loadRecord(dir)).questions).toEqual([]);
});
it("asks about a passage though the text of its page cannot be read, and keeps the question once", async () => {
  await rm(join(dir, "pages.json"));
  const m = manual();
  const service = new AskService(lib, { manual: m.provider }, now);
  await service.start(input({ anchor: { page: 1, quote: "Alpha" } }), emit);
  expect(m.requests[0]!.pageText).toBeNull();
  m.emit({ type: "waiting", why: "Not there." });
  m.emit({ type: "text", delta: "So." });
  m.emit({ type: "done" });
  await ended();
  expect(updates.map((u) => u.type)).toEqual(["waiting", "text", "done"]);
  expect((await loadRecord(dir)).questions.map((q) => q.turns[0]!.answer)).toEqual(["So."]);
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true, maxRetries: 5 });
});

describe("AskService.remove", () => {
  it("takes a question away with its answer, and puts it back as it was", async () => {
    const ask = new AskService(lib, { fake: createFake() }, now);
    await ask.start(input({ providerId: "fake" }), emit);
    await ended();
    updates = [];
    await ask.start(input({ providerId: "fake", question: "And this?" }), emit);
    await ended();
    const before = (await loadRecord(dir)).questions;
    expect((await ask.remove(docId, 1)).map((q) => q.n)).toEqual([2]);
    expect((await loadRecord(dir)).questions.map((q) => q.n)).toEqual([2]);
    expect(await readFile(join(dir, "record.md"), "utf8")).not.toContain("Fake answer to: What is this?");
    await expect(ask.remove(docId, 1)).rejects.toThrow("There is no question 1 here.");
    expect(await ask.restore(docId, 1)).toEqual(before);
    expect((await loadRecord(dir)).questions).toEqual(before);
    await expect(ask.restore(docId, 1)).rejects.toThrow("There is no removed question 1 to put back.");
  });

  it("stops its answer first when that is still arriving, so that nothing is written for a question that is gone", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    m.emit({ type: "text", delta: "Half" });
    expect(await ask.remove(docId, 1)).toEqual([]);
    expect(m.stop).toHaveBeenCalledOnce();
    expect(ask.running(docId)).toBeNull();
    expect(updates).toEqual([{ type: "text", delta: "Half", docId, n: 1 }]);
    expect((await ask.restore(docId, 1))[0]!.turns[0]).toMatchObject({ answer: "Half", status: "stopped" });
  });

  it("leaves the answer to another question arriving", async () => {
    const m = manual();
    const ask = new AskService(lib, { fake: createFake(), manual: m.provider }, now);
    await ask.start(input({ providerId: "fake" }), emit);
    await ended();
    await ask.start(input({ question: "And this?" }), emit);
    await ask.remove(docId, 1);
    expect(m.stop).not.toHaveBeenCalled();
    m.emit({ type: "text", delta: "Whole" });
    m.emit({ type: "done" });
    await vi.waitFor(async () => expect((await loadRecord(dir)).questions).toMatchObject([{ n: 2, turns: [{ answer: "Whole", status: "done" }] }]));
  });
});

describe("AskService.start", () => {
  it("records a new question and its answer", async () => {
    const ask = new AskService(lib, { fake: createFake() }, now);
    const { n } = await ask.start(input({ providerId: "fake", anchor: { page: 1, quote: "Alpha" } }), emit);
    expect(n).toBe(1);
    await ended();
    expect((await loadRecord(dir)).questions[0]).toMatchObject({
      n: 1,
      anchor: { page: 1, quote: "Alpha" },
      turns: [{ question: "What is this?", answer: "Fake answer to: What is this?", status: "done", provider: "fake", asked: "2026-12-18T10:00:00.000Z" }],
    });
    expect(updates).toEqual([
      { type: "text", delta: "Fake answer to: What is this?", docId, n: 1 },
      { type: "done", docId, n: 1 },
    ]);
    expect(await readFile(join(dir, "record.md"), "utf8")).toContain("Fake answer to: What is this?");
  });

  it("puts the page of a quotation right, in the record and on the screen, when the AI got it wrong", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await writeFile(join(dir, "pages.json"), JSON.stringify(["The first page says little.", "The tree-lined streets were warmer at night."]));
    await ask.start(input(), emit);
    m.emit({ type: "text", delta: 'It says "the tree-lined streets were warmer" [p. 1].' });
    m.emit({ type: "done" });
    await ended();
    const right = 'It says "the tree-lined streets were warmer" [p. 2].';
    expect((await loadRecord(dir)).questions[0]!.turns[0]!.answer).toBe(right);
    expect(updates.at(-1)).toEqual({ type: "done", answer: right, docId, n: 1 });
  });

  it("keeps a name the document is given while its answer is still arriving", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    m.emit({ type: "text", delta: "Because" });
    await lib.rename(docId, "A name given mid-answer");
    m.emit({ type: "text", delta: " of this." });
    m.emit({ type: "done" });
    await ended();
    const rec = await loadRecord(dir);
    expect(rec.title).toBe("A name given mid-answer");
    expect(rec.questions[0]!.turns[0]).toMatchObject({ answer: "Because of this.", status: "done" });
  });

  it("keeps a note the reader makes while an answer is still arriving", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    m.emit({ type: "text", delta: "Because" });
    await lib.addNote(docId, { anchor: null, boxes: [], text: "Made mid-answer." }, now());
    m.emit({ type: "text", delta: " of this." });
    m.emit({ type: "done" });
    await ended();
    const rec = await loadRecord(dir);
    expect(rec.notes!.map((n) => n.text)).toEqual(["Made mid-answer."]);
    expect(rec.questions[0]!.turns[0]).toMatchObject({ answer: "Because of this.", status: "done" });
  });

  it("has the question on disk, marked stopped, before any answer arrives", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ question: "What is this?", answer: "", status: "stopped" });
  });

  it("records where the question stands, and does not tell the provider: it is for drawing, not for answering", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    const boxes = [{ page: 2, x: 0.1, y: 0.4, w: 0.3, h: 0.02 }];
    await ask.start(input({ anchor: { page: 2, quote: "Beta" }, boxes }), emit);
    expect((await loadRecord(dir)).questions[0]).toMatchObject({ boxes });
    expect(JSON.stringify(m.requests[0])).not.toContain("0.02");
  });

  it("gives the provider the document folder, its text file, the anchor and that page's text", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input({ anchor: { page: 2, quote: "Beta" }, question: "  Why?  " }), emit);
    expect(m.requests[0]).toEqual({ cwd: dir, textFile: join(dir, "text.txt"), anchor: { page: 2, quote: "Beta" }, pageText: "Beta page two", thread: [], question: "Why?" });
  });

  it("records that a question was one the app suggested; a follow-up is always the reader's own", async () => {
    const service = new AskService(lib, { fake: createFake() }, now);
    await service.start(input({ providerId: "fake", suggested: true }), emit);
    await ended();
    updates = [];
    await service.start(input({ providerId: "fake", n: 1, question: "And then?", suggested: true }), emit);
    await ended();
    updates = [];
    await service.start(input({ providerId: "fake", question: "Mine?" }), emit);
    // Waited for: an answer still being saved when the test's folder is removed makes the removal fail.
    await ended();
    const rec = await loadRecord(dir);
    expect(rec.questions.map((q) => q.suggested)).toEqual([true, undefined]);
    expect(rec.questions[0]!.turns).toHaveLength(2);
  });

  it("names no text file for a PDF without text", async () => {
    const scan = (await lib.add(fx("no-text.pdf"), new Date(2026, 11, 18, 9, 31, 0))).id;
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input({ docId: scan }), emit);
    expect(m.requests[0]).toMatchObject({ textFile: null, anchor: null, pageText: null });
  });

  it("keeps a follow-up inside its question and sends the thread with the question's own anchor", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input({ anchor: { page: 2, quote: "Beta" } }), emit);
    m.emit({ type: "text", delta: "First answer." });
    m.emit({ type: "done", drawn: { pages: "1 to 34", count: 34, of: 210 } });
    await ended();
    updates = [];
    const { n } = await ask.start(input({ n: 1, question: "Can you give an example?" }), emit);
    expect(n).toBe(1);
    expect(m.requests[1]).toMatchObject({ anchor: { page: 2, quote: "Beta" }, pageText: "Beta page two", thread: [{ question: "What is this?", answer: "First answer.", drawn: { pages: "1 to 34", count: 34, of: 210 } }], question: "Can you give an example?" });
    m.emit({ type: "text", delta: "Second answer." });
    m.emit({ type: "done" });
    await ended();
    const rec = await loadRecord(dir);
    expect(rec.questions).toHaveLength(1);
    expect(rec.questions[0]!.turns.map((t) => [t.question, t.answer, t.status])).toEqual([
      ["What is this?", "First answer.", "done"],
      ["Can you give an example?", "Second answer.", "done"],
    ]);
  });

  it("keeps partial text when the provider fails", async () => {
    const ask = new AskService(lib, { fake: createFake([{ type: "text", delta: "Half" }, { type: "failed", message: "gone" }]) }, now);
    await ask.start(input({ providerId: "fake" }), emit);
    await ended();
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ answer: "Half", status: "failed", error: "gone" });
    expect(updates.at(-1)).toEqual({ type: "failed", message: "gone", docId, n: 1 });
  });

  it("joins the pieces of an answer in the order they arrive", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    for (const delta of ["One", " two", " three", " four"]) m.emit({ type: "text", delta });
    m.emit({ type: "done" });
    await ended();
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ answer: "One two three four", status: "done" });
  });

  it("refuses a second question while one is running", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    await expect(ask.start(input({ question: "Another?" }), emit)).rejects.toThrow("A question is already being answered for this document.");
    expect((await loadRecord(dir)).questions).toHaveLength(1);
  });

  it("refuses two questions started at the same moment, keeping one", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    const results = await Promise.allSettled([ask.start(input({ question: "A?" }), emit), ask.start(input({ question: "B?" }), emit)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await loadRecord(dir)).questions).toHaveLength(1);
  });

  it("refuses, and records nothing, when the provider is unavailable", async () => {
    const m = manual({ ok: false, reason: "Claude Code was not found. Install it from https://claude.com/claude-code, then restart the app." });
    const ask = new AskService(lib, { manual: m.provider }, now);
    await expect(ask.start(input(), emit)).rejects.toThrow("Claude Code was not found");
    expect((await loadRecord(dir)).questions).toHaveLength(0);
    expect(m.requests).toHaveLength(0);
  });

  it.each([
    ["an empty question", { question: "   \n " }, /question/i],
    ["an unknown provider", { providerId: "nope" }, /nope/],
    ["a follow-up to a question that does not exist", { n: 9 }, /no question 9/],
  ])("refuses %s and records nothing", async (_label, over, message) => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await expect(ask.start(input(over), emit)).rejects.toThrow(message);
    expect((await loadRecord(dir)).questions).toHaveLength(0);
    expect(m.requests).toHaveLength(0);
  });

  it("refuses when the record cannot be read, and leaves the file as it was", async () => {
    await writeFile(join(dir, "record.json"), "{ not json");
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await expect(ask.start(input(), emit)).rejects.toMatchObject({ code: "corrupt" });
    expect(await readFile(join(dir, "record.json"), "utf8")).toBe("{ not json");
    expect(m.requests).toHaveLength(0);
  });

  it("tells the reader when the answer can no longer be saved, and stops the provider", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    await rm(dir, { recursive: true, force: true });
    m.emit({ type: "text", delta: "Half" });
    await ended();
    expect(updates.at(-1)).toMatchObject({ type: "failed", message: expect.stringContaining("could not be saved"), docId, n: 1 });
    expect(m.stop).toHaveBeenCalledOnce();
  });

  it("goes on when the record cannot be read for a moment, and loses none of the answer", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    await chmod(join(dir, "record.json"), 0o000);
    m.emit({ type: "text", delta: "First. " });
    await new Promise((r) => setTimeout(r, 40));
    await chmod(join(dir, "record.json"), 0o644);
    m.emit({ type: "text", delta: "Second." });
    m.emit({ type: "done" });
    await ended();
    expect(updates.at(-1)).toMatchObject({ type: "done" });
    expect(m.stop).not.toHaveBeenCalled();
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ answer: "First. Second.", status: "done" });
  });

  it("has a finished answer on disk before the app may quit", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    m.emit({ type: "text", delta: "All of it." });
    m.emit({ type: "done" });
    await ask.stopAll();
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ answer: "All of it.", status: "done" });
  });

  it("ends the answer as failed when one save fails, even if the next save works", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    disk.failNextSave = true;
    m.emit({ type: "text", delta: "Half" });
    await ended();
    expect(updates.at(-1)).toEqual({ type: "failed", message: "The answer could not be saved: disk full", docId, n: 1 });
    expect(m.stop).toHaveBeenCalledOnce();
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ answer: "Half", status: "failed", error: "The answer could not be saved: disk full" });
    expect(ask.running(docId)).toBeNull();
  });

  it("says which question is being answered, and that none is once it has ended", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    expect(ask.running(docId)).toBeNull();
    await ask.start(input(), emit);
    expect(ask.running(docId)).toBe(1);
    expect(ask.running("another-document")).toBeNull();
    m.emit({ type: "done" });
    await ended();
    expect(ask.running(docId)).toBeNull();
  });

  describe("a stop that comes while the question is still being set up", () => {
    // The first question of a session waits about a second while the program is looked for.
    const slow = () => {
      const m = manual();
      let found!: () => void;
      const looking = new Promise<{ ok: true }>((r) => (found = () => r({ ok: true })));
      return { m, found, provider: { ...m.provider, available: () => looking } };
    };

    it.each(["stop", "stopAll"] as const)("%s: no agent is started, and the question is kept as stopped", async (how) => {
      const s = slow();
      const ask = new AskService(lib, { manual: s.provider }, now);
      const starting = ask.start(input(), emit);
      const stopping = how === "stop" ? ask.stop(docId) : ask.stopAll();
      s.found();
      expect(await starting).toEqual({ n: 1 });
      await stopping;
      expect(s.m.requests).toEqual([]);
      expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ question: "What is this?", answer: "", status: "stopped" });
      expect(ask.running(docId)).toBeNull();
      await ask.start(input({ question: "And this?" }), emit);
      expect(s.m.requests).toHaveLength(1);
    });
  });

  it("accepts a new question after one has ended or been refused", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await expect(ask.start(input({ question: " " }), emit)).rejects.toThrow();
    await ask.start(input(), emit);
    m.emit({ type: "failed", message: "gone" });
    await ended();
    expect((await ask.start(input({ question: "Again?" }), emit)).n).toBe(2);
  });
});

describe("AskService.stop", () => {
  it("leaves a stopped turn with its partial text", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(input(), emit);
    m.emit({ type: "text", delta: "Half" });
    await ask.stop(docId);
    expect(m.stop).toHaveBeenCalledOnce();
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ answer: "Half", status: "stopped" });
    expect(updates).toEqual([{ type: "text", delta: "Half", docId, n: 1 }]);
    expect((await ask.start(input({ question: "Again?" }), emit)).n).toBe(2);
  });

  it("does nothing for a document with no running question", async () => {
    const ask = new AskService(lib, { manual: manual().provider }, now);
    await expect(ask.stop(docId)).resolves.toBeUndefined();
  });

  it("stopAll stops every running provider and keeps what arrived", async () => {
    const other = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 18, 9, 31, 0))).id;
    const a = manual();
    const b = manual();
    const ask = new AskService(lib, { a: a.provider, b: b.provider }, now);
    await ask.start(input({ providerId: "a" }), emit);
    await ask.start(input({ docId: other, providerId: "b" }), emit);
    a.emit({ type: "text", delta: "A half" });
    b.emit({ type: "text", delta: "B half" });
    await ask.stopAll();
    expect(a.stop).toHaveBeenCalledOnce();
    expect(b.stop).toHaveBeenCalledOnce();
    expect((await loadRecord(dir)).questions[0]!.turns[0]).toMatchObject({ answer: "A half", status: "stopped" });
    expect((await loadRecord(lib.dir(other))).questions[0]!.turns[0]).toMatchObject({ answer: "B half", status: "stopped" });
  });
});

describe("asking a collection", () => {
  let cols: Collections;
  let other: string;
  let colId: string;
  let colDir: string;
  const toCol = (over: Partial<AskInput> = {}): AskInput => input({ docId: colId, collection: true, ...over });

  beforeEach(async () => {
    cols = new Collections(lib);
    other = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 18, 9, 31, 0))).id;
    await lib.rename(docId, "First paper");
    await lib.rename(other, "Second paper");
    colId = (await cols.create("Pair", [docId, other], new Date(2026, 11, 18, 9, 40, 0))).id;
    colDir = cols.dir(colId);
  });

  it("puts the question to all its documents, and records it with the collection, not with any of them", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    expect(await ask.start(toCol({ question: "How do they differ?" }), emit)).toEqual({ n: 1 });
    expect(m.requests[0]).toEqual({
      cwd: colDir,
      textFile: null,
      anchor: null,
      pageText: null,
      thread: [],
      question: "How do they differ?",
      sources: [
        { n: 1, title: "First paper", pages: 2, textFile: join(lib.dir(docId), "text.txt"), dir: lib.dir(docId) },
        { n: 2, title: "Second paper", pages: 2, textFile: join(lib.dir(other), "text.txt"), dir: lib.dir(other) },
      ],
    });
    m.emit({ type: "text", delta: "One says A [1, p. 1]." });
    m.emit({ type: "done" });
    await ended();
    expect(updates).toEqual([
      { type: "text", delta: "One says A [1, p. 1].", docId: colId, n: 1, collection: true },
      { type: "done", docId: colId, n: 1, collection: true },
    ]);
    expect((await loadCollection(colDir)).questions).toMatchObject([{ n: 1, anchor: null, turns: [{ question: "How do they differ?", answer: "One says A [1, p. 1].", status: "done" }] }]);
    expect(await readFile(join(colDir, "record.md"), "utf8")).toBe("# Pair\n\nDocuments:\n\n1. First paper\n2. Second paper\n\n## 1. How do they differ?\n\nOne says A [1, p. 1].\n");
    expect((await loadRecord(dir)).questions).toEqual([]);
    expect((await loadRecord(lib.dir(other))).questions).toEqual([]);
  });

  it("sends a follow-up with the earlier turns, and leaves out a document taken out since", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(toCol({ question: "First?" }), emit);
    m.emit({ type: "text", delta: "First answer." });
    m.emit({ type: "done" });
    await ended();
    await cols.removeSource(colId, 1);
    await ask.start(toCol({ n: 1, question: "And then?" }), emit);
    expect(m.requests[1]).toMatchObject({ thread: [{ question: "First?", answer: "First answer." }], question: "And then?", sources: [{ n: 2, title: "Second paper" }] });
    expect((await loadCollection(colDir)).sources).toMatchObject([{ n: 1, removed: true }, { n: 2 }]);
  });

  it("keeps the documents' names in its record up to date as it is asked", async () => {
    await lib.rename(other, "Renamed since");
    const ask = new AskService(lib, { fake: createFake() }, now);
    await ask.start(toCol({ providerId: "fake" }), emit);
    await ended();
    expect((await loadCollection(colDir)).sources.map((s) => s.title)).toEqual(["First paper", "Renamed since"]);
  });

  it("refuses, and records nothing, when none of its documents can be read", async () => {
    const scan = (await lib.add(fx("no-text.pdf"), new Date(2026, 11, 18, 9, 32, 0))).id;
    await cols.addDocs(colId, [scan]);
    await cols.removeSource(colId, 1);
    await rm(lib.dir(other), { recursive: true });
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await expect(ask.start(toCol(), emit)).rejects.toThrow("None of this collection's documents has text that can be read.");
    expect((await loadCollection(colDir)).questions).toEqual([]);
    expect(m.requests).toHaveLength(0);
    // Nothing is left running: the next question is not turned away as a second one.
    await expect(ask.start(toCol(), emit)).rejects.toThrow("None of this collection's documents");
  });

  it("answers one question at a time for a collection, apart from the questions of its documents", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(toCol(), emit);
    await expect(ask.start(toCol(), emit)).rejects.toThrow("A question is already being answered for this collection.");
    // A document of the collection can be asked on its own meanwhile.
    expect(await ask.start(input(), emit)).toEqual({ n: 1 });
    expect(ask.running(colId, true)).toBe(1);
    expect(ask.running(colId)).toBeNull();
    expect(ask.running(docId, true)).toBeNull();
  });

  it("takes a collection's question away from the collection, and puts it back", async () => {
    const ask = new AskService(lib, { fake: createFake() }, now);
    await ask.start(toCol({ providerId: "fake" }), emit);
    await ended();
    expect(await ask.remove(colId, 1, true)).toEqual([]);
    expect((await loadCollection(colDir)).questions).toEqual([]);
    await expect(ask.restore(colId, 1)).rejects.toThrow("There is no removed question 1 to put back.");
    expect((await ask.restore(colId, 1, true)).map((q) => q.n)).toEqual([1]);
    expect((await loadCollection(colDir)).questions[0]!.turns[0]).toMatchObject({ question: "What is this?", status: "done" });
    expect((await loadCollection(colDir)).questions[0]!.turns[0]!.answer).not.toBe("");
  });

  it("stops a collection's answer, keeping what arrived", async () => {
    const m = manual();
    const ask = new AskService(lib, { manual: m.provider }, now);
    await ask.start(toCol(), emit);
    m.emit({ type: "text", delta: "Half" });
    await ask.stop(colId); // a document's answer by that id: there is none
    expect(m.stop).not.toHaveBeenCalled();
    await ask.stop(colId, true);
    expect(m.stop).toHaveBeenCalledOnce();
    expect((await loadCollection(colDir)).questions[0]!.turns[0]).toMatchObject({ answer: "Half", status: "stopped" });
    expect(ask.running(colId, true)).toBeNull();
  });
});
