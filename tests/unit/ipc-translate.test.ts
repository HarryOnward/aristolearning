import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFake } from "../../src/core/providers/fake";
import type { Provider } from "../../src/core/providers/types";
import { startServices, type Host } from "../../src/main/ipc";
import { TRANSLATING, TRANSLATION_PROGRESS, type Channel, type Reply } from "../../src/shared/api";
import type { Language } from "../../src/shared/i18n";
import type { Translated, TranslatedPage, Translating, TranslationProgress } from "../../src/shared/translation";
import type { DocSummary } from "../../src/shared/types";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const PAGES = ["Attention Is All You Need\nThe first page says a good deal about attention.", "The second page then goes on to say rather more of it."];

describe("translations, through the app's services", () => {
  let tmp: string;
  let handlers: Map<Channel, (...args: unknown[]) => Promise<Reply<unknown>>>;
  let translating: Translating[];
  let progress: TranslationProgress[];
  let host: Host;
  const going: Awaited<ReturnType<typeof startServices>>[] = [];
  const call = async <T>(channel: Channel, ...args: unknown[]): Promise<Reply<T>> => (await handlers.get(channel)!(...args)) as Reply<T>;
  const value = async <T>(channel: Channel, ...args: unknown[]): Promise<T> => {
    const r = await call<T>(channel, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  const settingsFile = () => join(tmp, "settings.json");
  const start = async ({ providers = { fake: createFake() }, library = true, system = "en" }: { providers?: Record<string, Provider>; library?: boolean; system?: Language } = {}) => {
    const services = await startServices(host, { looksRoot: join(tmp, "looks"), settingsFile: settingsFile(), paintings: join(tmp, "came"), libraryRoot: library ? join(tmp, "lib") : null, usualRoot: join(tmp, "Documents"), system, providers, speech: { root: join(tmp, "models"), model: { id: "none", name: "None", source: "", revision: "", files: [] }, needsModel: false, fetchFile: async () => ({ ok: false, status: 404, body: null }), engine: { transcribe: async () => "" } } });
    going.push(services);
    return services;
  };
  /** A document with pages long enough to be worth translating, in place of the fixture's three words each. */
  const add = async () => {
    const { id } = await value<DocSummary>("library:add");
    await writeFile(join(tmp, "lib", id, "pages.json"), JSON.stringify(PAGES));
    return id;
  };
  /** An AI that is asked and never answers. */
  const silent = (): Provider => ({ ...createFake(), ask: () => ({ stop: () => {}, done: new Promise<void>(() => {}) }) });

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), "ipc-translate-"));
    await mkdir(join(tmp, "lib"));
    handlers = new Map();
    translating = [];
    progress = [];
    // No more of the system than these calls come to.
    host = {
      handle: (channel: Channel, fn: (...args: unknown[]) => Promise<Reply<unknown>>) => void handlers.set(channel, fn),
      send: (channel: string, made: unknown) => {
        if (channel === TRANSLATING) translating.push(made as Translating);
        if (channel === TRANSLATION_PROGRESS) progress.push(made as TranslationProgress);
      },
      pickFile: async () => fx("two-pages.pdf"),
      trash: (path: string) => rm(path, { recursive: true }),
      press: {},
      fetchPicture: async () => ({ ok: false, status: 404, body: null }),
      updates: { state: () => null, restart: async () => {} },
    } as unknown as Host;
  });
  afterEach(async () => {
    await Promise.all(going.splice(0).map((s) => s.stopAll()));
    await rm(tmp, { recursive: true, force: true });
  });

  it("translates into the interface's language until another is chosen, and into that one from then on", async () => {
    await start({ library: false, system: "zh" });
    expect(await value("translate:language")).toBe("zh");
    await value("language:choose", "fr");
    expect(await value("translate:language")).toBe("fr");
    await value("translate:choose", "ja");
    expect(await value("translate:language")).toBe("ja");
    await value("language:choose", "de");
    expect(await value("translate:language")).toBe("ja");
    expect(JSON.parse(await readFile(settingsFile(), "utf8"))).toMatchObject({ language: "de", translateTo: "ja" });
    await start({ library: false, system: "zh" });
    expect(await value("translate:language")).toBe("ja");
  });

  it("does not take for a language what is none, asked for or found in the settings", async () => {
    await start({ library: false });
    expect(await call("translate:choose", "xx")).toEqual({ ok: false, error: "The app does not know that language." });
    expect(await value("translate:language")).toBe("en");
    await writeFile(settingsFile(), JSON.stringify({ translateTo: "xx" }));
    await start({ library: false });
    expect(await value("translate:language")).toBe("en");
  });

  it("has a page translated by the AI that answers, tells of its blocks as they come, and keeps it; the page after it is translated unasked, and how far the document is is told", async () => {
    await start();
    const id = await add();
    expect(await value("translate:kept", id, "zh")).toEqual({});
    const out = await value<Translated>("translate:page", id, 1, "zh");
    if (out.state !== "done") throw new Error("not translated");
    expect(out.page).toMatchObject({ by: "fake", blocks: [{ kind: "text", opens: "Attention Is All You Need", text: "[Simplified Chinese] Attention Is All You Need" }, { text: "[Simplified Chinese] The first page says a good deal about attention." }] });
    /** What was told of the first page: the one after it is being translated meanwhile, and is told of too. */
    const first = () => translating.filter((made) => made.page === 1);
    expect(first().map((made) => made.blocks.length)).toEqual([1, 2]);
    expect(first().at(-1)).toEqual({ docId: id, language: "zh", page: 1, blocks: out.page.blocks });
    // The second page was not asked for: it is translated because the reader is at the first, and kept like it.
    const kept = () => value<Record<number, TranslatedPage>>("translate:kept", id, "zh");
    await vi.waitFor(async () => expect(Object.keys(await kept())).toEqual(["1", "2"]));
    expect((await kept())[1]).toEqual(out.page);
    expect((await kept())[2]).toMatchObject({ by: "fake", blocks: [{ text: "[Simplified Chinese] The second page then goes on to say rather more of it." }] });
    expect(await value("translate:kept", id, "fr")).toEqual({});
    // How far it is goes to the window at each step, also for the page nobody is at.
    await vi.waitFor(() => expect(progress.at(-1)).toMatchObject({ docId: id, language: "zh", working: [], ready: 2, pages: 2, made: { page: 2 } }));
    expect(progress.some((far) => far.working.includes(2) && far.ready < 2)).toBe(true);
    // Asked for again, it is the kept one; told to do it again, it is made anew.
    expect(await value("translate:page", id, 1, "zh")).toEqual(out);
    expect(first()).toHaveLength(2);
    expect(await value("translate:page", id, 1, "zh", { again: true })).toMatchObject({ state: "done" });
    expect(first()).toHaveLength(4);
  });

  it("asks the AI the reader chose where there are several, and none before they have chosen", async () => {
    await start({ providers: { fake: createFake(), b: { ...createFake(), id: "b" } } });
    const id = await add();
    expect(await call("translate:page", id, 1, "zh")).toEqual({ ok: false, error: "No AI has been chosen yet." });
    await value("providers:choose", "b");
    expect(await value("translate:page", id, 1, "zh")).toMatchObject({ state: "done", page: { by: "b" } });
  });

  it("refuses what it cannot make sense of, and anything before there is a library", async () => {
    await start();
    const id = await add();
    for (const args of [[3, 1, "zh"], [id, "1", "zh"], [id, 1.5, "zh"], [id, 1, "xx"], [id, 1]]) expect(await call("translate:page", ...args)).toEqual({ ok: false, error: "That request could not be understood by the app." });
    for (const args of [[3, "zh"], [id, "../x"], [id]]) expect(await call("translate:kept", ...args)).toEqual({ ok: false, error: "That request could not be understood by the app." });
    expect(await call("translate:page", id, 9, "zh")).toEqual({ ok: false, error: "The document has no page 9." });
    await start({ library: false });
    expect(await call("translate:page", id, 1, "zh")).toEqual({ ok: false, error: "Choose a library folder first." });
    expect(await call("translate:kept", id, "zh")).toEqual({ ok: false, error: "Choose a library folder first." });
    expect(await call("translate:stop", id)).toEqual({ ok: true });
  });

  it("stops the page of a document when told to, when the document is removed, and when everything is stopped", async () => {
    const services = await start({ providers: { fake: silent() } });
    const id = await add();
    const stopped = { ok: false, error: "Stopped." };

    let page = call("translate:page", id, 1, "zh");
    await new Promise((r) => setTimeout(r, 20));
    await value("translate:stop", id);
    expect(await page).toEqual(stopped);

    page = call("translate:page", id, 1, "zh");
    await new Promise((r) => setTimeout(r, 20));
    await services.stopAll();
    expect(await page).toEqual(stopped);

    page = call("translate:page", id, 1, "zh");
    await new Promise((r) => setTimeout(r, 20));
    await value("doc:remove", id);
    expect(await page).toEqual(stopped);
  });
});
