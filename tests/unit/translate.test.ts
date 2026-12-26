import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Library } from "../../src/core/library";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { TranslateService } from "../../src/core/translate";
import type { Language } from "../../src/shared/i18n";
import type { Translating } from "../../src/shared/translation";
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
    service = new TranslateService(lib, { manual: m.provider }, now, (made) => told.push(made));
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
    const ahead = service.page(docId, 2, "zh", "manual", { ahead: true });
    const reader = service.page(docId, 2, "zh", "manual");
    await asked(1);
    const later = service.page(docId, 2, "zh", "manual");
    await settle();
    m.asks[0]!.emit(ONE);
    m.asks[0]!.emit(DONE);
    const out = await ahead;
    expect(out).toMatchObject({ state: "done", page: { blocks: [TITLE] } });
    expect([await reader, await later]).toEqual([out, out]);
    expect(m.asks).toHaveLength(1);
  });

  it("stops the page it is on for the page the reader has come to, and keeps nothing of the first", async () => {
    const first = service.page(docId, 1, "zh", "manual").then(() => "done", (e: Error) => e.message);
    await asked(1);
    m.asks[0]!.emit(ONE);
    const second = service.page(docId, 2, "zh", "manual");
    expect(await first).toBe("Stopped.");
    expect(m.asks[0]!.stopped).toBe(true);
    await asked(2);
    // Whatever still arrives of the first is neither shown nor kept.
    const shown = told.length;
    m.asks[0]!.late(text("@@ p | The first page says\n第一页\n"));
    m.asks[0]!.late(DONE);
    expect(told).toHaveLength(shown);
    expect(m.asks[1]!.req.translating!.page).toBe(2);
    m.asks[1]!.emit(text("@@ p | a sentence that the second page takes up | then goes on to say rather more.\n第二页\n"));
    m.asks[1]!.emit(DONE);
    expect(await second).toMatchObject({ state: "done", page: { blocks: [{ text: "第二页" }] } });
    expect(Object.keys(await service.kept(docId, "zh"))).toEqual(["2"]);
    expect(told.at(-1)).toMatchObject({ page: 2 });
  });

  it("does not stop the page it is on for one that is only wanted ahead, nor for one that is kept", async () => {
    await translate(1);
    const second = service.page(docId, 2, "zh", "manual", { ahead: true });
    await asked(2);
    expect(await service.page(docId, 3, "zh", "manual", { ahead: true })).toEqual({ state: "busy" });
    expect(await service.page(docId, 1, "zh", "manual")).toMatchObject({ state: "done", page: { blocks: [TITLE] } });
    await settle();
    expect([m.asks.length, m.asks[1]!.stopped]).toEqual([2, false]);
    m.asks[1]!.emit(ONE);
    m.asks[1]!.emit(DONE);
    expect(await second).toMatchObject({ state: "done" });
    expect(Object.keys(await service.kept(docId, "zh"))).toEqual(["1", "2"]);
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
    // By now it is the page being translated, and is waiting to hear whether the AI can be used.
    expect(await waiting.page(docId, 2, "zh", "manual", { ahead: true })).toEqual({ state: "busy" });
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
    // Two documents are translated side by side: each has its one page.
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
