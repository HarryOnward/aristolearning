import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExplainService, parseFindings, parseListener } from "../../src/core/explain";
import { Library } from "../../src/core/library";
import { buildPrompt, systemPrompt } from "../../src/core/prompt";
import { createFake } from "../../src/core/providers/fake";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { loadRecord } from "../../src/core/record";
import type { AskEvent, Said } from "../../src/shared/types";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const now = () => new Date("2026-12-20T10:00:00Z");
const Q = "What is on the pages?";

/** A provider the test drives by hand: each request waits to be answered. */
function manual() {
  const asked: { req: AskRequest; emit: (e: AskEvent) => void; stop: ReturnType<typeof vi.fn> }[] = [];
  const provider: Provider = {
    id: "manual",
    name: "Manual",
    models: async () => ({ usual: null, list: [] }),
    use: () => {},
    images: false,
    home: "",
    check: async () => ({ state: "ready" }),
    signIn: () => ({ done: Promise.resolve(), stop: () => {} }),
    available: async () => ({ ok: true }),
    ask(req, onEvent) {
      let live = true;
      const stop = vi.fn(() => void (live = false));
      asked.push({ req, emit: (e) => live && onEvent(e), stop });
      return { stop, done: Promise.resolve() };
    },
  };
  const reply = (i: number, value: unknown) => {
    asked[i]!.emit({ type: "text", delta: typeof value === "string" ? value : JSON.stringify(value) });
    asked[i]!.emit({ type: "done" });
  };
  return { provider, asked, reply, came: (n: number) => vi.waitFor(() => expect(asked).toHaveLength(n)) };
}

describe("what a listener wrote back", () => {
  it("is the one question it asks, or nothing", () => {
    expect(parseListener('Sure. {"ask": "Why  would that\\nhold?"}')).toBe("Why would that hold?");
    expect(parseListener('{"ask": null}')).toBeNull();
    expect(parseListener('{"ask": "  "}')).toBeNull();
    expect(parseListener("Go on.")).toBeNull();
    expect(parseListener(JSON.stringify({ ask: "x".repeat(400) }))).toBeNull();
  });
});

describe("what a check wrote back", () => {
  const pages = ["Trails tie two items together.", "The Web was not directly in-\nfluenced by the memex. Others “named” it."];
  const said: Said[] = [
    { by: "reader", text: "The Web came from Bush's idea. The mind doesn't work like that." },
    { by: "listener", text: "Why does it not?" },
  ];
  const read = (value: unknown) => parseFindings(JSON.stringify(value), said, pages);

  it("gives what was clear, what differs from the text and what was missing", () => {
    expect(
      read({
        clear: ["How a trail is made"],
        look_again: [
          { kind: "differs", title: "Where the Web came from", said: "the web came from Bush's idea", why: " It grew out of  hypertext. ", text: "The Web was not directly influenced by the memex.", page: 2 },
          { kind: "gap", title: "You did not say why", said: "The mind doesn’t work like that.", missing: "What association does.", ask: "Why does recall work by association?", text: "Trails tie two items together", page: 1 },
        ],
      }),
    ).toEqual([
      { is: "clear", title: "How a trail is made" },
      { is: "differs", title: "Where the Web came from", said: "the web came from Bush's idea", why: "It grew out of hypertext.", text: "The Web was not directly influenced by the memex.", page: 2 },
      { is: "gap", title: "You did not say why", said: "The mind doesn’t work like that.", missing: "What association does.", ask: "Why does recall work by association?", text: "Trails tie two items together", page: 1 },
    ]);
  });

  it("gives where the reader departs from the author, and what of their own reasoning is still to be shown", () => {
    const own = (v: unknown) => read({ clear: [], look_again: [], own_view: v });
    expect(own([{ title: "The Web had other sources", said: "The Web came from Bush's idea", open: " What makes it  so. " }])).toEqual([{ is: "parts", title: "The Web had other sources", said: "The Web came from Bush's idea", open: "What makes it so." }]);
    expect(own([{ title: "The mind works otherwise", said: "I never said this", open: null }])).toEqual([{ is: "parts", title: "The mind works otherwise" }]);
  });

  it("finds the page a passage is really on, also when parts of it are left out", () => {
    const at = (text: string, page: number) => read({ look_again: [{ kind: "differs", title: "T", said: "the web came", text, page }] });
    expect(at("Trails tie two items together.", 2)[0]).toMatchObject({ page: 1 });
    expect(at("The Web was not … influenced by the memex", 2)[0]).toMatchObject({ page: 2 });
  });

  it("does not say that the reader differs from the text when either of them cannot be found", () => {
    const clear = ["Trails"];
    expect(read({ clear, look_again: [{ kind: "differs", title: "T", said: "the web came from Bush", text: "The Web owes everything to it.", page: 2 }] })).toEqual([{ is: "clear", title: "Trails" }]);
    expect(read({ clear, look_again: [{ kind: "differs", title: "T", said: "I never said this", text: "Trails tie two items together.", page: 1 }] })).toEqual([{ is: "clear", title: "Trails" }]);
    // The listener's words are not the reader's.
    expect(read({ clear, look_again: [{ kind: "differs", title: "T", said: "Why does it not?", text: "Trails tie two items together.", page: 1 }] })).toEqual([{ is: "clear", title: "Trails" }]);
    // Something missing stays missing without a passage or a quotation.
    expect(read({ look_again: [{ kind: "gap", title: "T", said: "I never said this", missing: "The reason.", text: "Nowhere.", page: 1 }] })).toEqual([{ is: "gap", title: "T", missing: "The reason." }]);
  });

  it("is refused when nothing in it can be used, rather than taken for a good explanation", () => {
    const refusal = "The check could not be matched to the document. Try again.";
    for (const v of ["nothing", "{}", '{"clear": [], "look_again": []}', '{"look_again": [{"kind": "differs", "title": "T", "said": "no", "text": "no", "page": 1}]}']) expect(() => parseFindings(v, said, pages)).toThrow(refusal);
  });
});

describe("what the AI is told", () => {
  const base = { cwd: "/doc", anchor: null, pageText: null, thread: [], question: "" };
  const said: Said[] = [{ by: "reader", text: "It files by association." }, { by: "listener", text: "Why?" }, { by: "reader", text: "I forget." }];
  it("as the listener: the reader's words and not the document, which it has not read", () => {
    const req: AskRequest = { ...base, textFile: null, listening: { title: "Memex", question: Q, said } };
    const prompt = buildPrompt(req);
    expect(prompt).toContain(Q);
    expect(prompt).toContain("Reader: It files by association.\nYou: Why?\nReader: I forget.");
    expect(prompt).not.toContain("text.txt");
    expect(systemPrompt(req)).toContain("You have not read it");
  });
  it("to check: the document, and the reader's words", () => {
    const req: AskRequest = { ...base, textFile: "/doc/text.txt", checking: { question: Q, said } };
    const prompt = buildPrompt(req);
    expect(prompt).toContain("/doc/text.txt");
    expect(prompt).toContain("Reader: It files by association.\nListener: Why?\nReader: I forget.");
    expect(systemPrompt(req)).toContain("in their own words");
  });
});

describe("ExplainService", () => {
  let tmp: string;
  let lib: Library;
  let id: string;
  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), "explain-"));
    lib = new Library(tmp);
    id = (await lib.add(fx("two-pages.pdf"), now())).id;
  });
  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });
  const kept = async () => (await loadRecord(lib.dir(id))).explained;
  const gap = { look_again: [{ kind: "gap", title: "No reason", missing: "Why.", ask: "Why two?" }] };

  it("keeps the reader's words as they come, and what the listener asks between them", async () => {
    const m = manual();
    const s = new ExplainService(lib, { manual: m.provider }, now);
    await s.tell(id, Q, "  There are two pages. ");
    const heard = s.listen(id, Q, "manual");
    await m.came(1);
    expect(m.asked[0]!.req).toMatchObject({ textFile: null, listening: { question: Q, said: [{ by: "reader", text: "There are two pages." }] } });
    m.reply(0, { ask: "Why two?" });
    expect(await heard).toBe("Why two?");
    const part = { question: Q, goes: [{ begun: "2026-12-20T10:00:00.000Z", said: [{ by: "reader", text: "There are two pages." }, { by: "listener", text: "Why two?" }, { by: "reader", text: "One for each letter." }] }] };
    expect(await s.tell(id, Q, "One for each letter.")).toEqual(part);
    expect(await kept()).toEqual([part]);
    await expect(s.tell(id, Q, "  ")).rejects.toThrow("There are no words in that.");
  });

  it("the listener is not waited for when the reader goes on, and asks three times at most", async () => {
    const m = manual();
    const s = new ExplainService(lib, { manual: m.provider }, now);
    await s.tell(id, Q, "One.");
    const first = s.listen(id, Q, "manual");
    await m.came(1);
    await s.tell(id, Q, "Two.");
    expect(await first).toBeNull();
    expect(m.asked[0]!.stop).toHaveBeenCalledOnce();
    for (const i of [1, 2, 3]) {
      const next = s.listen(id, Q, "manual");
      await m.came(i + 1);
      m.reply(i, { ask: `Why ${i}?` });
      await next;
      // Having asked, it waits for the reader.
      expect(await s.listen(id, Q, "manual")).toBeNull();
      await s.tell(id, Q, "Well.");
    }
    expect(await s.listen(id, Q, "manual")).toBeNull();
    expect(m.asked).toHaveLength(4);
    const quiet = s.listen(id, "Another question?", "manual");
    expect(await quiet).toBeNull();
  });

  it("checks the words against the document, once, and begins afresh when the reader explains it again", async () => {
    const m = manual();
    const s = new ExplainService(lib, { manual: m.provider }, now);
    await expect(s.check(id, Q, "manual")).rejects.toThrow("Nothing has been explained yet.");
    await s.tell(id, Q, "There are two pages.");
    const [a, b] = [s.check(id, Q, "manual"), s.check(id, Q, "manual")];
    await m.came(1);
    expect(m.asked[0]!.req).toMatchObject({ textFile: join(lib.dir(id), "text.txt"), checking: { question: Q } });
    m.reply(0, gap);
    const found = [{ is: "gap", title: "No reason", missing: "Why.", ask: "Why two?" }];
    expect(await Promise.all([a, b])).toEqual([found, found]);
    expect(await s.check(id, Q, "manual")).toEqual(found);
    expect(m.asked).toHaveLength(1);
    const again = await s.tell(id, Q, "Two, one for each letter.");
    expect(again.goes.map((g) => [g.said.length, g.findings?.length])).toEqual([[1, 1], [1, undefined]]);
    const md = await readFile(join(lib.dir(id), "record.md"), "utf8");
    expect(md).toContain(`## In your own words\n\n### ${Q}\n\nThere are two pages.\n\n- Missing: No reason. Why.\n\n**Explained again**\n\nTwo, one for each letter.`);
  });

  it("says which questions of a document are being checked, for as long as they are", async () => {
    const m = manual();
    const s = new ExplainService(lib, { manual: m.provider }, now);
    expect(s.checking(id)).toEqual([]);
    await s.tell(id, Q, "There are two pages.");
    const checked = s.check(id, Q, "manual");
    expect(s.checking(id)).toEqual([Q]);
    expect(s.checking("another-document")).toEqual([]);
    await m.came(1);
    m.reply(0, gap);
    await checked;
    expect(s.checking(id)).toEqual([]);
  });

  it("words that come while a check is on are a new go: what is being checked stays what it was", async () => {
    const m = manual();
    const s = new ExplainService(lib, { manual: m.provider }, now);
    await s.tell(id, Q, "First.");
    const check = s.check(id, Q, "manual");
    await m.came(1);
    await s.tell(id, Q, "Second.");
    m.reply(0, gap);
    await check;
    expect((await kept())![0]!.goes.map((g) => [g.said[0]!.text, g.findings?.length])).toEqual([["First.", 1], ["Second.", undefined]]);
  });

  it("says why when a check fails, keeps the words, and can be asked again", async () => {
    const m = manual();
    const s = new ExplainService(lib, { manual: m.provider }, now);
    await s.tell(id, Q, "First.");
    const failed = s.check(id, Q, "manual");
    await m.came(1);
    m.asked[0]!.emit({ type: "failed", message: "No network." });
    await expect(failed).rejects.toThrow("No network.");
    expect((await kept())![0]!.goes[0]!.findings).toBeUndefined();
    const again = s.check(id, Q, "manual");
    await m.came(2);
    m.reply(1, gap);
    expect(await again).toHaveLength(1);
    await expect(s.check(id, Q, "nobody")).resolves.toHaveLength(1);
    await expect(s.listen(id, Q, "nobody")).rejects.toThrow('There is no AI provider called "nobody".');
  });

  it("refuses a document with no text, and stops everything when told to", async () => {
    const m = manual();
    const s = new ExplainService(lib, { manual: m.provider }, now);
    const scan = (await lib.add(fx("no-text.pdf"), new Date("2026-12-20T10:01:00Z"))).id;
    await s.tell(scan, Q, "A drawing.");
    await expect(s.check(scan, Q, "manual")).rejects.toThrow("No text could be read from this PDF, so there is nothing to check your words against.");
    await s.tell(id, Q, "First.");
    const refused = expect(s.check(id, Q, "manual")).rejects.toThrow("Stopped.");
    await m.came(1);
    await s.stopAll();
    await refused;
    expect(m.asked[0]!.stop).toHaveBeenCalledOnce();
  });

  it("the stand-in provider listens and checks too", async () => {
    const s = new ExplainService(lib, { fake: createFake() }, now);
    await s.tell(id, Q, "There are two pages.");
    expect(await s.listen(id, Q, "fake")).toBe("Why is that so?");
    await s.tell(id, Q, "Because each has a name. The second is Gamma.");
    expect(await s.listen(id, Q, "fake")).toBeNull();
    expect(await s.check(id, Q, "fake")).toEqual([{ is: "clear", title: "What is on the pages" }, { is: "differs", title: "What the second page is called", said: "The second is Gamma", text: "Beta page two", page: 2 }]);
  });
});
