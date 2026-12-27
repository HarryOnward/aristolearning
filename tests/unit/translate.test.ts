import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Library } from "../../src/core/library";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { PACE, TranslateService } from "../../src/core/translate";
import type { Language } from "../../src/shared/i18n";
import type { Translating, TranslationProgress } from "../../src/shared/translation";
import type { AskEvent } from "../../src/shared/types";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const now = () => new Date("2026-12-25T02:10:00Z");
const MADE = { by: "manual", made: "2026-12-25T02:10:00.000Z" };

/** A provider the test drives by hand: every asking of it can be given what arrives, each by itself. */
function manual(availability = { ok: true } as { ok: boolean; reason?: string }, /** What it waits for before it says whether it can be used. */ gate: Promise<void> = Promise.resolve()) {
  const asks: { req: AskRequest; stopped: boolean; /** What arrives, unless it was stopped. */ emit: (e: AskEvent) => void; /** What arrives although it was stopped. */ late: (e: AskEvent) => void }[] = [];
  const provider: Provider = {
    id: "manual",
    name: "Manual",
    models: async () => ({ usual: null, list: [] }),
    use: () => {},
    images: false,
    home: "",
    check: async () => ({ state: "ready" }),
    signIn: () => ({ done: Promise.resolve(), stop: () => {} }),
    available: async () => (await gate, availability),
    ask(req, onEvent) {
      let finish!: () => void;
      const done = new Promise<void>((r) => (finish = r));
      const late = (e: AskEvent) => {
        onEvent(e);
        if (e.type === "done" || e.type === "failed") finish();
      };
      const asked = { req, stopped: false, late, emit: (e: AskEvent) => void (asked.stopped || late(e)) };
      asks.push(asked);
      return { stop: () => ((asked.stopped = true), finish()), done };
    },
  };
  return { provider, asks };
}

const PAGES = [
  "Attention Is All You Need\nThe first page says a good deal about attention, and it ends in the middle of",
  "a sentence that the second page takes up at its top. The second page then goes on to say rather more.",
  "The third page closes the matter with a few words of its own.",
  "p. 4",
];
const TITLE = { kind: "title", opens: "Attention Is All You Need", closes: "", text: "注意力就是你所需要的一切" };
const text = (delta: string): AskEvent => ({ type: "text", delta });
const ONE = text("@@ t | Attention Is All You Need\n注意力就是你所需要的一切\n");
const DONE: AskEvent = { type: "done" };
/** A few turns of the loop, for what would follow if something were wrongly begun. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

// A page at a time here: nothing is translated ahead of the reader. That is described further down.
describe("translating the pages of a document", () => {
  let tmp: string;
  let lib: Library;
  let docId: string;
  let m: ReturnType<typeof manual>;
  let told: Translating[];
  let service: TranslateService;
  const asked = (n: number) => vi.waitFor(() => expect(m.asks).toHaveLength(n));
  const file = (language: string) => join(lib.dir(docId), `translation.${language}.json`);
  /** Has a page translated to the end. */
  const translate = async (page: number, language: Language = "zh", ...arrives: AskEvent[]) => {
    const before = m.asks.length;
    const run = service.page(docId, page, language, "manual");
    await asked(before + 1);
    for (const e of arrives.length > 0 ? arrives : [ONE]) m.asks[before]!.emit(e);
    m.asks[before]!.emit(DONE);
    return run;
  };

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), "translate-"));
    lib = new Library(tmp);
    docId = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 25, 9, 30, 0))).id;
    // Pages long enough to be worth translating, in place of the fixture's three words each.
    await writeFile(join(lib.dir(docId), "pages.json"), JSON.stringify(PAGES));
    m = manual();
    told = [];
    service = new TranslateService(lib, { manual: m.provider }, now, (made) => told.push(made), () => {}, { ...PACE, ahead: 0 });
  });
  afterEach(() => rm(tmp, { recursive: true, force: true }));

  it("keeps a page once it is translated, and gives it back from then on without asking", async () => {
    const page = { blocks: [TITLE], ...MADE };
    expect(await translate(1)).toEqual({ state: "done", page });
    expect(await service.page(docId, 1, "zh", "manual")).toEqual({ state: "done", page });
    expect(m.asks).toHaveLength(1);
    // It is beside the document, in a file of its language, and there for the app when it is opened again.
    expect(JSON.parse(await readFile(file("zh"), "utf8"))).toEqual({ language: "zh", pages: { "1": page } });
    expect(await new TranslateService(lib, { manual: m.provider }, now).kept(docId, "zh")).toEqual({ 1: page });
  });

  it("asks nothing for a page with fewer than twenty letters on it", async () => {
    expect(await service.page(docId, 4, "zh", "manual")).toEqual({ state: "none" });
    await settle();
    expect(m.asks).toHaveLength(0);
    expect(await service.kept(docId, "zh")).toEqual({});
    expect(await readdir(lib.dir(docId))).not.toContain("translation.zh.json");
  });

  it("sends the page, the document's name, the language by its English name, and nothing to open", async () => {
    void service.page(docId, 2, "zh", "manual").catch(() => {});
    await asked(1);
    expect(m.asks[0]!.req).toEqual({ cwd: lib.dir(docId), textFile: null, anchor: null, pageText: null, thread: [], question: "", language: "Simplified Chinese", translating: { title: "two-pages", page: 2, text: PAGES[1], before: PAGES[0], after: PAGES[2] } });
  });

  it("sends no more than 600 characters of the page before and of the page after, and nothing where there is no page", async () => {
    await writeFile(join(lib.dir(docId), "pages.json"), JSON.stringify(["a".repeat(100) + "b".repeat(599) + "😀", PAGES[1], "😀" + "c".repeat(599) + "d".repeat(100)]));
    void service.page(docId, 2, "fr", "manual").catch(() => {});
    await asked(1);
    expect(m.asks[0]!.req.translating).toMatchObject({ before: "b".repeat(599) + "😀", after: "😀" + "c".repeat(599) });
    await service.stop(docId);
    void service.page(docId, 1, "fr", "manual").catch(() => {});
    await asked(2);
    expect(m.asks[1]!.req.translating).toMatchObject({ page: 1, before: "", after: PAGES[1] });
    await service.stop(docId);
    void service.page(docId, 3, "fr", "manual").catch(() => {});
    await asked(3);
    expect(m.asks[2]!.req.translating).toMatchObject({ page: 3, after: "" });
    expect(m.asks[2]!.req.language).toBe("French");
  });

  it("tells of the blocks as they arrive, each time they have changed", async () => {
    const run = service.page(docId, 1, "zh", "manual");
    await asked(1);
    const { emit } = m.asks[0]!;
    // A line that may yet be a marker is no block.
    emit(text("@@ t | Attention Is"));
    expect(told).toEqual([]);
    emit(text(" All You Need\n注意"));
    expect(told).toEqual([{ docId, language: "zh", page: 1, blocks: [{ ...TITLE, text: "注意" }] }]);
    emit(text("力就是你所需要的一切\n"));
    expect(told.at(-1)!.blocks).toEqual([TITLE]);
    // Nothing new to show: nothing is told.
    emit(text("\n"));
    emit({ type: "waiting", why: "Claude cannot be reached. Trying again…" });
    expect(told).toHaveLength(2);
    emit(text("@@ p | The first page says a good deal about attention, | and it ends in the middle of\n第一页"));
    expect(told.at(-1)!.blocks.map((b) => b.text)).toEqual([TITLE.text, "第一页"]);
    emit(DONE);
    expect(await run).toEqual({ state: "done", page: { blocks: [TITLE, { kind: "text", opens: "The first page says a good deal about attention,", closes: "and it ends in the middle of", text: "第一页" }], ...MADE } });
  });

  it("keeps a page that is in the language already as one with nothing to translate", async () => {
    const page = { blocks: [], same: true, ...MADE };
    expect(await translate(1, "en", text("@@ same"))).toEqual({ state: "done", page });
    expect(await service.kept(docId, "en")).toEqual({ 1: page });
    expect(await service.page(docId, 1, "en", "manual")).toEqual({ state: "done", page });
    expect(m.asks).toHaveLength(1);
  });

  it("keeps an answer that is not in the form asked for as its paragraphs", async () => {
    const out = await translate(1, "zh", text("注意力就是你所需要的一切\n\n第一页讲了很多。"));
    expect(out).toMatchObject({ state: "done", page: { blocks: [{ kind: "text", opens: "", closes: "", text: "注意力就是你所需要的一切" }, { kind: "text", opens: "", text: "第一页讲了很多。" }] } });
  });

  it("says that no translation came back when nothing did, and keeps nothing", async () => {
    await expect(translate(1, "zh", text("  \n"))).rejects.toThrow("No translation came back. Try again.");
    expect(await service.kept(docId, "zh")).toEqual({});
    expect(await readdir(lib.dir(docId))).not.toContain("translation.zh.json");
  });

  it("gives the AI's own words for what went wrong, and keeps nothing of what had arrived", async () => {
    const run = service.page(docId, 1, "zh", "manual");
    await asked(1);
    m.asks[0]!.emit(ONE);
    m.asks[0]!.emit({ type: "failed", message: "Claude is not signed in." });
    await expect(run).rejects.toThrow("Claude is not signed in.");
    expect(await service.kept(docId, "zh")).toEqual({});
    // It is asked for again like any page that is not kept.
    expect(await translate(1)).toMatchObject({ state: "done" });
  });

  it("asks nothing of an AI that cannot be used, and says why", async () => {
    const away = manual({ ok: false, reason: "Claude Code was not found." });
    const unnamed = manual({ ok: false });
    const of = (provider: Provider) => new TranslateService(lib, { manual: provider }, now).page(docId, 1, "zh", "manual");
    await expect(of(away.provider)).rejects.toThrow("Claude Code was not found.");
    await expect(of(unnamed.provider)).rejects.toThrow("Manual is not available.");
    await expect(service.page(docId, 1, "zh", "nobody")).rejects.toThrow('There is no AI provider called "nobody".');
    expect([away.asks, unnamed.asks, m.asks].map((a) => a.length)).toEqual([0, 0, 0]);
  });

  it("asks once for a page that is asked for twice, and gives both the same", async () => {
    const first = service.page(docId, 2, "zh", "manual");
    const second = service.page(docId, 2, "zh", "manual");
    await asked(1);
    const later = service.page(docId, 2, "zh", "manual");
    await settle();
    m.asks[0]!.emit(ONE);
    m.asks[0]!.emit(DONE);
    const out = await first;
    expect(out).toMatchObject({ state: "done", page: { blocks: [TITLE] } });
    expect([await second, await later]).toEqual([out, out]);
    expect(m.asks).toHaveLength(1);
  });

  it("goes on with the page it is on when the reader comes to another, and keeps both", async () => {
    const first = service.page(docId, 1, "zh", "manual");
    await asked(1);
    m.asks[0]!.emit(ONE);
    const second = service.page(docId, 2, "zh", "manual");
    await asked(2);
    expect(m.asks[0]!.stopped).toBe(false);
    expect(m.asks[1]!.req.translating!.page).toBe(2);
    // What still arrives of the first is told like before, for when the reader is back at it.
    m.asks[0]!.emit(text("@@ p | The first page says\n第一页\n"));
    expect(told.at(-1)).toMatchObject({ page: 1, blocks: [TITLE, { text: "第一页" }] });
    m.asks[1]!.emit(text("@@ p | a sentence that the second page takes up | then goes on to say rather more.\n第二页\n"));
    m.asks[1]!.emit(DONE);
    expect(await second).toMatchObject({ state: "done", page: { blocks: [{ text: "第二页" }] } });
    m.asks[0]!.emit(DONE);
    expect(await first).toMatchObject({ state: "done", page: { blocks: [TITLE, { text: "第一页" }] } });
    expect(Object.keys(await service.kept(docId, "zh"))).toEqual(["1", "2"]);
  });

  it("leaves the page it is on alone when the reader comes to one that is kept", async () => {
    await translate(1);
    const second = service.page(docId, 2, "zh", "manual");
    await asked(2);
    expect(await service.page(docId, 1, "zh", "manual")).toMatchObject({ state: "done", page: { blocks: [TITLE] } });
    await settle();
    expect([m.asks.length, m.asks[1]!.stopped]).toEqual([2, false]);
    m.asks[1]!.emit(ONE);
    m.asks[1]!.emit(DONE);
    expect(await second).toMatchObject({ state: "done" });
  });

  it("translates a kept page again when told to, and what was kept of it stays until the new one is whole", async () => {
    await translate(1);
    await translate(2);
    const again = service.page(docId, 1, "zh", "manual", { again: true });
    await asked(3);
    m.asks[2]!.emit(text("@@ t | Attention Is All You Need\n你只需要注意力\n"));
    await settle();
    const kept = await service.kept(docId, "zh");
    expect([Object.keys(kept), kept[1]!.blocks[0]!.text]).toEqual([["1", "2"], TITLE.text]);
    m.asks[2]!.emit(DONE);
    expect(await again).toMatchObject({ state: "done", page: { blocks: [{ ...TITLE, text: "你只需要注意力" }] } });
    expect((await service.kept(docId, "zh"))[1]!.blocks[0]!.text).toBe("你只需要注意力");
  });

  it("keeps what there was of a page when translating it again goes wrong, brings nothing or is stopped", async () => {
    await translate(1);
    const old = async () => (await service.kept(docId, "zh"))[1]?.blocks[0]?.text;
    const failed = service.page(docId, 1, "zh", "manual", { again: true });
    await asked(2);
    m.asks[1]!.emit(text("@@ t | Attention Is All You Need\n你只"));
    m.asks[1]!.emit({ type: "failed", message: "You have reached your limit for now." });
    await expect(failed).rejects.toThrow("You have reached your limit for now.");
    expect(await old()).toBe(TITLE.text);

    const empty = service.page(docId, 1, "zh", "manual", { again: true });
    await asked(3);
    m.asks[2]!.emit(DONE);
    await expect(empty).rejects.toThrow("No translation came back. Try again.");
    expect(await old()).toBe(TITLE.text);

    const stopped = service.page(docId, 1, "zh", "manual", { again: true }).then(() => "done", (e: Error) => e.message);
    await asked(4);
    m.asks[3]!.emit(text("@@ t | Attention Is All You Need\n你只"));
    await service.stop(docId);
    expect(await stopped).toBe("Stopped.");
    expect(await old()).toBe(TITLE.text);
    // Asked for like any page from then on, it is the one that was kept.
    expect(await service.page(docId, 1, "zh", "manual")).toMatchObject({ state: "done", page: { blocks: [TITLE] } });
    expect(m.asks).toHaveLength(4);
  });

  it("keeps what there is of a page when it cannot be translated again for want of an AI", async () => {
    await translate(1);
    const away = new TranslateService(lib, { manual: manual({ ok: false, reason: "Not there." }).provider }, now);
    await expect(away.page(docId, 1, "zh", "manual", { again: true })).rejects.toThrow("Not there.");
    expect(Object.keys(await service.kept(docId, "zh"))).toEqual(["1"]);
  });

  it("stops when told to, and keeps nothing of the page it was on", async () => {
    const run = service.page(docId, 1, "zh", "manual").then(() => "done", (e: Error) => e.message);
    await asked(1);
    m.asks[0]!.emit(ONE);
    await service.stop(docId);
    expect(await run).toBe("Stopped.");
    expect(m.asks[0]!.stopped).toBe(true);
    expect(await service.kept(docId, "zh")).toEqual({});
    // Nothing is left of it: the page can be asked for afresh.
    expect(await translate(1)).toMatchObject({ state: "done" });
  });

  it("does not begin a page that was stopped before the AI was asked", async () => {
    const run = service.page(docId, 1, "zh", "manual").then(() => "done", (e: Error) => e.message);
    await service.stop(docId);
    expect(await run).toBe("Stopped.");
    await settle();
    expect(m.asks).toHaveLength(0);
    const all = service.page(docId, 2, "zh", "manual").then(() => "done", (e: Error) => e.message);
    await service.stopAll();
    expect(await all).toBe("Stopped.");
    await settle();
    expect(m.asks).toHaveLength(0);
  });

  it("does not ask the AI for a page that was stopped while it was being made ready", async () => {
    let open!: () => void;
    const slow = manual({ ok: true }, new Promise<void>((r) => (open = r)));
    const waiting = new TranslateService(lib, { manual: slow.provider }, now);
    const run = waiting.page(docId, 1, "zh", "manual").then(() => "done", (e: Error) => e.message);
    await settle();
    // By now it is a page being translated, and is waiting to hear whether the AI can be used.
    const stopped = waiting.stop(docId);
    open();
    await stopped;
    expect(await run).toBe("Stopped.");
    await settle();
    expect(slow.asks).toHaveLength(0);
  });

  it("stops every document's page at once when the library is closed", async () => {
    const other = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 25, 9, 31, 0))).id;
    await writeFile(join(lib.dir(other), "pages.json"), JSON.stringify(PAGES));
    const runs = [service.page(docId, 1, "zh", "manual"), service.page(other, 1, "zh", "manual")].map((r) => r.then(() => "done", (e: Error) => e.message));
    // Two documents are translated side by side.
    await asked(2);
    await service.stopAll();
    expect(await Promise.all(runs)).toEqual(["Stopped.", "Stopped."]);
    expect(m.asks.map((a) => a.stopped)).toEqual([true, true]);
  });

  it("keeps each language's pages by themselves", async () => {
    await translate(1);
    await translate(1, "fr", text("@@ t | Attention Is All You Need\nL’attention suffit\n"));
    expect(m.asks.map((a) => a.req.language)).toEqual(["Simplified Chinese", "French"]);
    expect((await service.kept(docId, "zh"))[1]!.blocks[0]!.text).toBe(TITLE.text);
    expect((await service.kept(docId, "fr"))[1]!.blocks[0]!.text).toBe("L’attention suffit");
    expect(await service.kept(docId, "de")).toEqual({});
  });

  it("stops a page for the same page in another language, and keeps the first under neither", async () => {
    const zh = service.page(docId, 1, "zh", "manual").then(() => "done", (e: Error) => e.message);
    await asked(1);
    m.asks[0]!.emit(ONE);
    const fr = service.page(docId, 1, "fr", "manual");
    expect(await zh).toBe("Stopped.");
    await asked(2);
    m.asks[0]!.late(DONE);
    m.asks[1]!.emit(text("@@ t | Attention Is All You Need\nL’attention suffit\n"));
    m.asks[1]!.emit(DONE);
    await fr;
    expect(await service.kept(docId, "zh")).toEqual({});
    expect((await service.kept(docId, "fr"))[1]!.blocks[0]!.text).toBe("L’attention suffit");
  });

  it("refuses a page the document has not got", async () => {
    for (const page of [0, 5, 1.5, -1]) await expect(service.page(docId, page, "zh", "manual")).rejects.toThrow(`The document has no page ${String(page)}.`);
    await settle();
    expect(m.asks).toHaveLength(0);
  });

  it("refuses what is no language, which would name a file of its own", async () => {
    const no = "../../outside" as Language;
    await expect(service.page(docId, 1, no, "manual")).rejects.toThrow("The app does not know that language.");
    await expect(service.kept(docId, no)).rejects.toThrow("The app does not know that language.");
    expect(m.asks).toHaveLength(0);
  });

  it("takes a file it cannot make sense of for an empty one, and leaves out of it what is no page", async () => {
    await writeFile(file("zh"), "{ not json");
    expect(await service.kept(docId, "zh")).toEqual({});
    const page = { blocks: [TITLE], ...MADE };
    await writeFile(file("zh"), JSON.stringify({ language: "zh", pages: { "1": page, "2": { blocks: "none" }, "3": { blocks: [{ kind: "text" }], ...MADE }, x: page, "04": page } }));
    expect(await service.kept(docId, "zh")).toEqual({ 1: page });
  });

  it("does not ask for a page whose translation it could not keep: a file that is there and cannot be read is not written over", async () => {
    await mkdir(file("zh"));
    expect(await service.kept(docId, "zh")).toEqual({});
    await expect(service.page(docId, 1, "zh", "manual")).rejects.toThrow();
    // Nor again, which does not look for what is kept.
    await expect(service.page(docId, 1, "zh", "manual", { again: true })).rejects.toThrow();
    await settle();
    expect(m.asks).toHaveLength(0);
  });
});

/** Sixteen pages; the seventh has nothing on it to translate. */
const LONG = Array.from({ length: 16 }, (_, i) => (i === 6 ? "p. 7" : `Page ${String(i + 1)} of the long document says enough to be worth translating.`));
const block = (page: number) => text(`@@ p | Page ${String(page)} of the long document | worth translating.\n第 ${String(page)} 页\n`);

describe("translating ahead of the reader", () => {
  let tmp: string;
  let lib: Library;
  let docId: string;
  let m: ReturnType<typeof manual>;
  let told: Translating[];
  let said: TranslationProgress[];
  let service: TranslateService;
  const asked = (n: number) => vi.waitFor(() => expect(m.asks).toHaveLength(n));
  /** The pages the AI was asked for, in that order. */
  const pages = () => m.asks.map((a) => a.req.translating!.page);
  const inOrder = () => pages().sort((a, b) => a - b);
  /** The last asking of the AI for a page, once there is one. */
  const ask = async (page: number) => vi.waitFor(() => {
    const found = [...m.asks].reverse().find((a) => a.req.translating!.page === page);
    expect(found).toBeDefined();
    return found!;
  });
  /** A page comes to its end: translated, unless something else arrives. */
  const end = async (page: number, ...arrives: AskEvent[]) => {
    const { emit } = await ask(page);
    for (const e of arrives.length > 0 ? arrives : [block(page), DONE]) emit(e);
  };
  /** The pages that are being translated, as the service last said. */
  const working = () => said.at(-1)?.working ?? [];
  /** Lets every page that is being translated come to its end, and those begun after them, until none is. */
  const drain = async () => {
    for (let on = working(); on.length > 0; on = working()) {
      for (const page of on) await end(page);
      await vi.waitFor(() => expect(working().some((page) => on.includes(page))).toBe(false));
    }
  };
  /** The reader comes to a page. How that ends is looked at by whoever wants to know. */
  const come = (page: number, language: Language = "zh") => {
    const run = service.page(docId, page, language, "manual");
    run.catch(() => {});
    return run;
  };
  /** Another document of as many pages, which the reader goes over to. */
  const another = async () => {
    const id = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 27, 9, 45, 0))).id;
    await writeFile(join(lib.dir(id), "pages.json"), JSON.stringify(LONG));
    return id;
  };
  /** The pages of one document the AI was asked for. */
  const of = (id: string) => m.asks.filter((a) => a.req.cwd === lib.dir(id)).map((a) => a.req.translating!.page).sort((a, b) => a - b);
  /** The asking of the AI for a page of one document, once there is one. */
  const one = (id: string, page: number) => vi.waitFor(() => {
    const found = m.asks.find((a) => a.req.cwd === lib.dir(id) && a.req.translating!.page === page);
    expect(found).toBeDefined();
    return found!;
  });
  /** The reader comes to a page, and its first words arrive: from there on pages are translated ahead of them. Gives how it ends. */
  const read = async (page: number) => {
    const before = m.asks.length;
    const ended = come(page).then(() => "done", (e: Error) => e.message);
    await asked(before + 1);
    m.asks[before]!.emit(block(page));
    return { ended };
  };

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), "translate-"));
    lib = new Library(tmp);
    docId = (await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 27, 9, 30, 0))).id;
    await writeFile(join(lib.dir(docId), "pages.json"), JSON.stringify(LONG));
    m = manual();
    told = [];
    said = [];
    service = new TranslateService(lib, { manual: m.provider }, now, (made) => told.push(made), (far) => said.push(far));
  });
  afterEach(async () => {
    await service.stopAll();
    await rm(tmp, { recursive: true, force: true });
  });

  it("begins nothing ahead until the page the reader is at has shown its first words, then keeps four pages going at once", async () => {
    void come(1);
    await asked(1);
    await settle();
    expect(pages()).toEqual([1]);
    m.asks[0]!.emit(block(1));
    await asked(4);
    await settle();
    expect(inOrder()).toEqual([1, 2, 3, 4]);
  });

  it("begins the next page as each one ends, as far as ten pages beyond the reader's, and passes over a page with nothing on it", async () => {
    await read(1);
    await asked(4);
    // They end in any order; each makes room for the next that is not translated yet.
    for (const [ends, begins] of [[3, 5], [1, 6], [2, 8], [4, 9], [5, 10], [6, 11]] as const) {
      await end(ends, ...(ends === 1 ? [DONE] : []));
      await vi.waitFor(() => expect(pages()).toContain(begins));
    }
    await drain();
    await settle();
    // Page 7 has nothing on it, and page 12 is more than ten beyond the first.
    expect(inOrder()).toEqual([1, 2, 3, 4, 5, 6, 8, 9, 10, 11]);
    expect(Object.keys(await service.kept(docId, "zh"))).toEqual(["1", "2", "3", "4", "5", "6", "8", "9", "10", "11"]);
    expect((await service.kept(docId, "zh"))[11]).toMatchObject({ blocks: [{ text: "第 11 页" }] });
  });

  it("goes on ahead from where the reader is when they read on, and asks once for a page that was begun before they came to it", async () => {
    await read(5);
    await asked(4);
    expect(inOrder()).toEqual([5, 6, 8, 9]);
    (await ask(8)).emit(block(8));
    const shown = told.length;
    const eighth = come(8);
    await settle();
    // Nothing more is asked for it, and what there is of it is told at once.
    expect(inOrder()).toEqual([5, 6, 8, 9]);
    expect(told.slice(shown)).toEqual([{ docId, language: "zh", page: 8, blocks: [{ kind: "text", opens: "Page 8 of the long document", closes: "worth translating.", text: "第 8 页" }] }]);
    (await ask(8)).emit(DONE);
    expect(await eighth).toMatchObject({ state: "done", page: { blocks: [{ text: "第 8 页" }] } });
    await drain();
    // Ten beyond page 8 would be page 18: it is translated to its last page.
    expect(inOrder()).toEqual([5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  });

  it("begins a page the reader comes to at once though four are being translated, and nothing ahead of it until fewer than four are", async () => {
    await read(1);
    await asked(4);
    await read(14);
    await settle();
    expect(inOrder()).toEqual([1, 2, 3, 4, 14]);
    expect(m.asks.map((a) => a.stopped)).toEqual([false, false, false, false, false]);
    await end(2);
    await vi.waitFor(() => expect(working()).toEqual([1, 3, 4, 14]));
    await settle();
    expect(inOrder()).toEqual([1, 2, 3, 4, 14]);
    await end(3);
    await asked(6);
    expect(inOrder()).toEqual([1, 2, 3, 4, 14, 15]);
  });

  it("translates ahead of the reader only in the document they came to last, and keeps four going over all documents: what was begun in the one they left is finished and kept, and nothing more is begun there", async () => {
    await read(1);
    await asked(4);
    const other = await another();
    expect(other).not.toBe(docId);
    service.page(other, 1, "zh", "manual").catch(() => {});
    // The page they have come to is begun at once. Its first words begin nothing ahead of it: four pages of the document they left are still going.
    (await one(other, 1)).emit(block(1));
    await settle();
    expect([of(docId), of(other)]).toEqual([[1, 2, 3, 4], [1]]);
    // As those end, it is in the document the reader is in that the next page is begun.
    for (const page of [2, 3]) for (const e of [block(page), DONE]) (await one(docId, page)).emit(e);
    await vi.waitFor(() => expect(of(other)).toEqual([1, 2]));
    (await one(docId, 1)).emit(DONE);
    for (const e of [block(4), DONE]) (await one(docId, 4)).emit(e);
    await vi.waitFor(() => expect(of(other)).toEqual([1, 2, 3, 4]));
    await settle();
    // Of the document that was left, all that was begun is kept, none of it was stopped, and no further page was begun.
    await vi.waitFor(async () => expect(Object.keys(await service.kept(docId, "zh"))).toEqual(["1", "2", "3", "4"]));
    expect(of(docId)).toEqual([1, 2, 3, 4]);
    expect(m.asks.some((a) => a.stopped)).toBe(false);
    expect(m.asks).toHaveLength(8);
  });

  it("goes on ahead in a document again when the reader comes back to it", async () => {
    await read(1);
    await asked(4);
    const other = await another();
    service.page(other, 1, "zh", "manual").catch(() => {});
    await one(other, 1);
    for (const page of [1, 2, 3, 4]) for (const e of page === 1 ? [DONE] : [block(page), DONE]) (await one(docId, page)).emit(e);
    await vi.waitFor(async () => expect(Object.keys(await service.kept(docId, "zh"))).toEqual(["1", "2", "3", "4"]));
    await settle();
    // The other document's first page has shown no words yet: nothing is begun ahead in either.
    expect([of(docId), of(other)]).toEqual([[1, 2, 3, 4], [1]]);
    void come(4);
    await vi.waitFor(() => expect(of(docId)).toEqual([1, 2, 3, 4, 5, 6, 8]));
    expect(of(other)).toEqual([1]);
  });

  it("never has more than six pages translated at once, over all documents: for the page the reader comes to, the one begun last gives way", async () => {
    await read(1);
    await asked(4);
    const other = await another();
    const runs: Promise<string>[] = [];
    for (const page of [1, 9, 12]) {
      runs.push(service.page(other, page, "zh", "manual").then(() => "done", (e: Error) => e.message));
      await one(other, page);
    }
    await vi.waitFor(() => expect(m.asks.filter((a) => a.stopped).map((a) => [a.req.cwd === lib.dir(other), a.req.translating!.page])).toEqual([[true, 9]]));
    expect(await runs[1]).toBe("Stopped.");
    expect(m.asks.filter((a) => !a.stopped)).toHaveLength(6);
  });

  it("never has more than six pages of a document translated at once: for the page the reader comes to, the one begun last gives way", async () => {
    await read(1);
    await asked(4);
    const runs: Promise<string>[] = [];
    for (const page of [14, 15, 16]) {
      runs.push(come(page).then(() => "done", (e: Error) => e.message));
      await vi.waitFor(() => expect(pages()).toContain(page));
    }
    expect(inOrder()).toEqual([1, 2, 3, 4, 14, 15, 16]);
    // Of page 15 the least is lost: it was begun last.
    expect(await runs[1]).toBe("Stopped.");
    expect(m.asks.filter((a) => a.stopped).map((a) => a.req.translating!.page)).toEqual([15]);
    expect(working()).toEqual([1, 2, 3, 4, 14, 16]);
    await drain();
    expect([await runs[0], await runs[2]]).toEqual(["done", "done"]);
  });

  it("keeps to itself what goes wrong ahead of the reader, and begins nothing more ahead until a page they wait for arrives", async () => {
    await read(1);
    await asked(4);
    await end(3, { type: "failed", message: "You have reached your limit for now." });
    // Those that were under way then come to their end, the reader's own among them: that shows nothing of how the AI is now.
    for (const page of [1, 2, 4]) await end(page, ...(page === 1 ? [DONE] : []));
    await vi.waitFor(() => expect(working()).toEqual([]));
    await settle();
    expect(inOrder()).toEqual([1, 2, 3, 4]);
    // Nor does a page that is kept.
    expect(await come(2)).toMatchObject({ state: "done" });
    await settle();
    expect(inOrder()).toEqual([1, 2, 3, 4]);
    // The page that went wrong is asked for when the reader comes to it, and from its first words on it goes on ahead.
    await read(3);
    await asked(8);
    expect(inOrder()).toEqual([1, 2, 3, 3, 4, 5, 6, 8]);
  });

  it("tells a reader who comes to a page that went wrong ahead of them what went wrong then", async () => {
    await read(1);
    await asked(4);
    await end(3, { type: "failed", message: "You have reached your limit for now." });
    await vi.waitFor(() => expect(working()).toEqual([1, 2, 4]));
    const third = service.page(docId, 3, "zh", "manual");
    await asked(5);
    m.asks[4]!.emit({ type: "failed", message: "You have reached your limit for now." });
    await expect(third).rejects.toThrow("You have reached your limit for now.");
  });

  it("does not go on ahead from a page that is in the reader's language already", async () => {
    const first = come(1);
    await asked(1);
    m.asks[0]!.emit(text("@@ same"));
    m.asks[0]!.emit(DONE);
    expect(await first).toMatchObject({ state: "done", page: { same: true } });
    await settle();
    expect(pages()).toEqual([1]);
    // Nor when they come back to it. From a page that is translated it does.
    await come(1);
    await settle();
    expect(pages()).toEqual([1]);
    await read(2);
    await asked(5);
    expect(inOrder()).toEqual([1, 2, 3, 4, 5]);
  });

  it("goes on ahead at once from a page that is kept, and from one with nothing on it", async () => {
    await read(1);
    await drain();
    expect(inOrder()).toEqual([1, 2, 3, 4, 5, 6, 8, 9, 10, 11]);
    // Page 2 is kept: ten beyond it is page 12, begun without anything being waited for.
    expect(await come(2)).toMatchObject({ state: "done" });
    await asked(11);
    expect(pages().at(-1)).toBe(12);
    // Page 7 has nothing on it: the pages after it go on, four at once with page 12 under way.
    expect(await come(7)).toEqual({ state: "none" });
    await asked(14);
    expect(inOrder().slice(-4)).toEqual([12, 13, 14, 15]);
  });

  it("stops the pages of one language when the reader asks for another", async () => {
    const { ended: zh } = await read(1);
    await asked(4);
    void come(1, "fr");
    expect(await zh).toBe("Stopped.");
    await asked(5);
    expect(m.asks.map((a) => [a.req.language, a.stopped])).toEqual([["Simplified Chinese", true], ["Simplified Chinese", true], ["Simplified Chinese", true], ["Simplified Chinese", true], ["French", false]]);
    expect(await service.kept(docId, "zh")).toEqual({});
  });

  it("stops all of a document's pages when told to, keeps none of them, and begins none after", async () => {
    const { ended: first } = await read(1);
    await asked(4);
    await service.stop(docId);
    expect(await first).toBe("Stopped.");
    expect(m.asks.map((a) => a.stopped)).toEqual([true, true, true, true]);
    for (const a of m.asks) a.late(DONE);
    await settle();
    expect(m.asks).toHaveLength(4);
    expect(await service.kept(docId, "zh")).toEqual({});
    expect(working()).toEqual([]);
  });

  it("says how far it is whenever a page is begun or ends: the pages being translated, and how many are ready of how many", async () => {
    void come(1);
    await asked(1);
    // The page with nothing on it is ready as it is.
    expect(said.at(-1)).toEqual({ docId, language: "zh", working: [1], ready: 1, pages: 16 });
    m.asks[0]!.emit(block(1));
    await asked(4);
    expect(said.at(-1)).toEqual({ docId, language: "zh", working: [1, 2, 3, 4], ready: 1, pages: 16 });
    await end(2);
    await vi.waitFor(() => expect(working()).toEqual([1, 3, 4, 5]));
    const made = said.find((far) => far.made);
    expect(made).toMatchObject({ docId, language: "zh", ready: 2, pages: 16, made: { page: 2, translated: { blocks: [{ text: "第 2 页" }], ...MADE } } });
    await drain();
    expect(said.at(-1)).toEqual(expect.objectContaining({ working: [], ready: 11, pages: 16 }));
  });
});
