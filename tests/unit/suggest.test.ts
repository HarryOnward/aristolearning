import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AskService } from "../../src/core/ask";
import { Collections } from "../../src/core/collections";
import { Library } from "../../src/core/library";
import { buildPrompt } from "../../src/core/prompt";
import { createFake } from "../../src/core/providers/fake";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { loadCollection, loadRecord, saveRecord } from "../../src/core/record";
import { SuggestService, parseStarters } from "../../src/core/suggest";
import type { AskEvent } from "../../src/shared/types";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const now = () => new Date("2026-12-19T10:00:00Z");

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
        if (e.type !== "text") finish();
      };
      return { stop: () => (stop(), (live = false), finish()), done };
    },
  };
  return { provider, requests, stop, emit: (e: AskEvent) => emit(e) };
}

const base = { cwd: "/doc", textFile: "/doc/text.txt", anchor: null, pageText: null, thread: [], question: "", starters: true };

describe("reading the questions out of what the AI wrote", () => {
  it("takes one question a line, without the numbers, marks or quotes put around them", () => {
    expect(parseStarters('1. What problem is this about?\n\n2) Why does it matter?\n- How was it tested?\n• "What follows from it?"\n**Who is it for?**')).toEqual([
      "What problem is this about?",
      "Why does it matter?",
      "How was it tested?",
      "What follows from it?",
      "Who is it for?",
    ]);
  });

  it("keeps five at most, each once, and none that is not a line of reasonable length", () => {
    const many = ["A?", "B?", "A?", "C?", "D?", "E?", "F?"].join("\n");
    expect(parseStarters(many)).toEqual(["A?", "B?", "C?", "D?", "E?"]);
    expect(parseStarters(`Short?\n${"x".repeat(400)}?`)).toEqual(["Short?"]);
    expect(parseStarters("  \n\n")).toEqual([]);
  });
});

describe("the message that asks for them", () => {
  it("names the text file and asks for questions, not for an answer", () => {
    const prompt = buildPrompt({ cwd: "/doc", textFile: "/doc/text.txt", anchor: null, pageText: null, thread: [], question: "", starters: true });
    expect(prompt).toContain("/doc/text.txt");
    expect(prompt).toContain("one question on each line");
    expect(prompt).toContain("language the document is written in");
    expect(prompt).not.toContain("Question:");
  });

  it("asks for the few whose answers carry the core, the one that carries most first, for one document and for several", () => {
    for (const prompt of [buildPrompt(base), buildPrompt({ ...base, textFile: null, sources: [{ n: 1, dir: "/a", title: "A", pages: 2, textFile: "/a/text.txt" }] })]) {
      expect(prompt).toContain("three to five");
      expect(prompt).toContain("carry the core");
      expect(prompt).toMatch(/Put first the question whose answer carries most/);
    }
  });
});

describe("the starters' language", () => {
  it("writes in Chinese for a reader whose last question, here or elsewhere, was in Chinese", () => {
    expect(buildPrompt({ ...base, language: "Chinese" })).toContain("Write your questions in Chinese");
    expect(buildPrompt({ ...base })).not.toContain("in Chinese");
    const mixed = buildPrompt({ ...base, language: "Chinese", asked: ["Why at night?", "为什么晚上更热？"] });
    expect(mixed).toContain("Write your questions in Chinese");
    expect(mixed).not.toContain("in the language of these");
  });

  it("is the reader's own once they have asked something, and the document's before that", () => {
    expect(buildPrompt({ ...base, asked: ["为什么夜里更暖？"] })).toContain("- 为什么夜里更暖？\nWrite your questions in the language of these");
    expect(buildPrompt({ ...base, asked: [] })).not.toContain("language of these");
  });
});

describe("SuggestService", () => {
  let tmp: string;
  let lib: Library;
  let docId: string;
  let dir: string;
  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), "suggest-"));
    lib = new Library(tmp);
    docId = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 18, 9, 30, 0))).id;
    dir = lib.dir(docId);
  });
  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  it("asks the provider about the whole document, and keeps the questions with it", async () => {
    const m = manual();
    const tell = vi.fn();
    const service = new SuggestService(lib, { manual: m.provider }, now, tell);
    const pending = service.suggest(docId, "manual");
    await vi.waitFor(() => expect(m.requests).toHaveLength(1));
    expect(m.requests[0]).toMatchObject({ cwd: dir, textFile: join(dir, "text.txt"), anchor: null, pageText: null, thread: [], starters: true });
    m.emit({ type: "text", delta: "1. What is on page one?\n2. What is on" });
    // One that is whole can be read while the next is written.
    expect(tell).toHaveBeenCalledExactlyOnceWith({ docId, collection: false, questions: ["What is on page one?"] });
    m.emit({ type: "text", delta: " page two?\n" });
    m.emit({ type: "done" });
    expect(await pending).toEqual(["What is on page one?", "What is on page two?"]);
    expect((await loadRecord(dir)).starters).toEqual({ questions: ["What is on page one?", "What is on page two?"], provider: "manual", made: "2026-12-19T10:00:00.000Z", core: true });
  });

  it("gives the questions it already has without asking again", async () => {
    const m = manual();
    const service = new SuggestService(lib, { manual: m.provider }, now);
    const first = service.suggest(docId, "manual");
    await vi.waitFor(() => expect(m.requests).toHaveLength(1));
    m.emit({ type: "text", delta: "Only one?" });
    m.emit({ type: "done" });
    await first;
    expect(await service.suggest(docId, "manual")).toEqual(["Only one?"]);
    expect(m.requests).toHaveLength(1);
  });

  it("makes new ones for a document whose questions were not chosen for its core", async () => {
    const old = { questions: ["Who wrote it?"], provider: "manual", made: "2026-12-18T10:00:00.000Z" };
    await saveRecord(dir, { ...(await loadRecord(dir)), starters: old });
    const m = manual();
    const pending = new SuggestService(lib, { manual: m.provider }, now).suggest(docId, "manual");
    await vi.waitFor(() => expect(m.requests).toHaveLength(1));
    // Until there are others, the ones it had stay in the record.
    expect((await loadRecord(dir)).starters).toEqual(old);
    m.emit({ type: "text", delta: "What does it show?" });
    m.emit({ type: "done" });
    expect(await pending).toEqual(["What does it show?"]);
    expect((await loadRecord(dir)).starters).toMatchObject({ questions: ["What does it show?"], core: true });
  });

  it("asked twice at once, asks the provider once", async () => {
    const m = manual();
    const service = new SuggestService(lib, { manual: m.provider }, now);
    const [a, b] = [service.suggest(docId, "manual"), service.suggest(docId, "manual")];
    await vi.waitFor(() => expect(m.requests).toHaveLength(1));
    m.emit({ type: "text", delta: "Once?" });
    m.emit({ type: "done" });
    expect(await Promise.all([a, b])).toEqual([["Once?"], ["Once?"]]);
    expect(m.requests).toHaveLength(1);
  });

  it("keeps a question the reader asks while the suggestions are being made", async () => {
    const m = manual();
    const service = new SuggestService(lib, { manual: m.provider }, now);
    const asking = new AskService(lib, { fake: createFake() }, now);
    const pending = service.suggest(docId, "manual");
    await vi.waitFor(() => expect(m.requests).toHaveLength(1));
    const ended = new Promise<void>((done) => void asking.start({ docId, n: null, anchor: null, question: "Mine?", providerId: "fake" }, (u) => u.type !== "text" && done()));
    await ended;
    m.emit({ type: "text", delta: "Theirs?" });
    m.emit({ type: "done" });
    await pending;
    const rec = await loadRecord(dir);
    expect(rec.questions.map((q) => q.turns[0]!.question)).toEqual(["Mine?"]);
    expect(rec.starters?.questions).toEqual(["Theirs?"]);
  });

  it("says why when it cannot: no such provider, provider unavailable, provider failed, nothing usable came back", async () => {
    const service = (p: Provider) => new SuggestService(lib, { manual: p }, now);
    await expect(service(manual().provider).suggest(docId, "other")).rejects.toThrow('There is no AI provider called "other".');
    await expect(service(manual({ ok: false, reason: "Not installed." }).provider).suggest(docId, "manual")).rejects.toThrow("Not installed.");

    const failing = manual();
    const failed = service(failing.provider).suggest(docId, "manual");
    await vi.waitFor(() => expect(failing.requests).toHaveLength(1));
    failing.emit({ type: "failed", message: "No network." });
    await expect(failed).rejects.toThrow("No network.");

    const empty = manual();
    const nothing = service(empty.provider).suggest(docId, "manual");
    await vi.waitFor(() => expect(empty.requests).toHaveLength(1));
    empty.emit({ type: "text", delta: "\n \n" });
    empty.emit({ type: "done" });
    await expect(nothing).rejects.toThrow("No questions came back. Try again.");
    expect((await loadRecord(dir)).starters).toBeUndefined();
  });

  it("can be asked again after it could not", async () => {
    const m = manual();
    const service = new SuggestService(lib, { manual: m.provider }, now);
    const first = service.suggest(docId, "manual");
    await vi.waitFor(() => expect(m.requests).toHaveLength(1));
    m.emit({ type: "failed", message: "No network." });
    await expect(first).rejects.toThrow();
    const second = service.suggest(docId, "manual");
    await vi.waitFor(() => expect(m.requests).toHaveLength(2));
    m.emit({ type: "text", delta: "Now?" });
    m.emit({ type: "done" });
    expect(await second).toEqual(["Now?"]);
  });

  it("refuses a document with no text: there is nothing to base questions on", async () => {
    const scan = (await lib.add(fx("no-text.pdf"), new Date(2026, 11, 18, 9, 31, 0))).id;
    const m = manual();
    await expect(new SuggestService(lib, { manual: m.provider }, now).suggest(scan, "manual")).rejects.toThrow("No text could be read from this PDF, so there is nothing to suggest questions from.");
    expect(m.requests).toHaveLength(0);
  });

  it("stopAll stops the provider and keeps nothing", async () => {
    const m = manual();
    const service = new SuggestService(lib, { manual: m.provider }, now);
    const pending = service.suggest(docId, "manual");
    await vi.waitFor(() => expect(m.requests).toHaveLength(1));
    m.emit({ type: "text", delta: "Half a" });
    const refused = expect(pending).rejects.toThrow("Stopped.");
    await service.stopAll();
    await refused;
    expect(m.stop).toHaveBeenCalledOnce();
    expect((await loadRecord(dir)).starters).toBeUndefined();
  });

  describe("for a collection", () => {
    let cols: Collections;
    let other: string;
    let colId: string;
    beforeEach(async () => {
      cols = new Collections(lib);
      other = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 18, 9, 31, 0))).id;
      colId = (await cols.create("Pair", [docId, other], new Date(2026, 11, 18, 9, 40, 0))).id;
    });

    it("asks about all its documents, and keeps the questions with the collection only", async () => {
      const m = manual();
      const service = new SuggestService(lib, { manual: m.provider }, now);
      const pending = service.suggest(colId, "manual", true);
      await vi.waitFor(() => expect(m.requests).toHaveLength(1));
      expect(m.requests[0]).toMatchObject({ cwd: cols.dir(colId), textFile: null, starters: true, sources: [{ n: 1, dir: lib.dir(docId) }, { n: 2, dir: lib.dir(other) }] });
      m.emit({ type: "text", delta: "Where do they differ?" });
      m.emit({ type: "done" });
      expect(await pending).toEqual(["Where do they differ?"]);
      expect((await loadCollection(cols.dir(colId))).starters).toEqual({ questions: ["Where do they differ?"], provider: "manual", made: "2026-12-19T10:00:00.000Z", core: true });
      expect((await loadRecord(dir)).starters).toBeUndefined();
      expect(await service.suggest(colId, "manual", true)).toEqual(["Where do they differ?"]);
      expect(m.requests).toHaveLength(1);
    });

    it("keeps none when its documents changed while they were being made", async () => {
      const m = manual();
      const pending = new SuggestService(lib, { manual: m.provider }, now).suggest(colId, "manual", true);
      const refused = expect(pending).rejects.toThrow("The documents changed while the questions were being made. Try again.");
      await vi.waitFor(() => expect(m.requests).toHaveLength(1));
      await cols.removeSource(colId, 2);
      m.emit({ type: "text", delta: "Where do they differ?" });
      m.emit({ type: "done" });
      await refused;
      expect((await loadCollection(cols.dir(colId))).starters).toBeUndefined();
    });

    it("refuses when none of its documents can be read", async () => {
      const scans = await Promise.all([32, 33].map(async (s) => (await lib.add(fx("no-text.pdf"), new Date(2026, 11, 18, 9, s, 0))).id));
      const blank = (await cols.create("Scans", scans, new Date(2026, 11, 18, 9, 41, 0))).id;
      const m = manual();
      await expect(new SuggestService(lib, { manual: m.provider }, now).suggest(blank, "manual", true)).rejects.toThrow("None of this collection's documents has text that can be read.");
      expect(m.requests).toHaveLength(0);
    });

    it("stops only the one named", async () => {
      const [c, d] = [manual(), manual()];
      const service = new SuggestService(lib, { c: c.provider, d: d.provider }, now);
      const ofCollection = expect(service.suggest(colId, "c", true)).rejects.toThrow("Stopped.");
      const ofDocument = service.suggest(docId, "d");
      await vi.waitFor(() => expect([c.requests.length, d.requests.length]).toEqual([1, 1]));
      await service.stop(colId, true);
      await ofCollection;
      d.emit({ type: "text", delta: "Still here?" });
      d.emit({ type: "done" });
      expect(await ofDocument).toEqual(["Still here?"]);
      await expect(service.stop("nothing", true)).resolves.toBeUndefined();
    });
  });

  it("the stand-in provider suggests questions too, numbered as an AI would", async () => {
    expect(await new SuggestService(lib, { fake: createFake() }, now).suggest(docId, "fake")).toEqual(["What is this document about?", "What is its main claim?", "What does the claim rest on?"]);
  });
});
