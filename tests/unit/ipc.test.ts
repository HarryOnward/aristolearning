import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { createHash } from "node:crypto";
import { liesIn, startServices, type Host, type SpeechSetup } from "../../src/main/ipc";
import { modelDir, type FetchFile, type SpeechModel } from "../../src/core/speech/model";
import { createFake } from "../../src/core/providers/fake";
import type { Provider } from "../../src/core/providers/types";
import { PAINTINGS } from "../../src/shared/paintings";
import { ASK_UPDATE, MAP_UPDATE, WRAPPING_UP, type Channel, type Reply, type SpeechProgress, type SpeechStatus, type Update } from "../../src/shared/api";
import type { AddOutcome, AskUpdate, CollectionSummary, CollectionView, DocRecord, MapUpdate, DocSummary, TopicsView, WrapUpSoFar } from "../../src/shared/types";
import type { ReadingSummary } from "../../src/shared/readings";
import { pdfWithLinks } from "./helpers/documents";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);

/** What the system the tests run on calls it. */
const BIN = process.platform === "win32" ? "Recycle Bin" : "Trash";

let tmp: string;
let mapped: MapUpdate[];
let handlers: Map<Channel, (...args: unknown[]) => Promise<Reply<unknown>>>;
let sent: AskUpdate[];
let progress: SpeechProgress[];
let host: Host & { folder: string | null; pdf: string | null; microphone: boolean; copied: string[]; trashed: string[]; opened: string[]; shown: string[]; converted: string[]; printed: string[]; offered: [string, string][]; saveTo: string | null };

const WEIGHTS = "w".repeat(1000);
const tiny: SpeechModel = { id: "some-org/tiny", name: "Tiny", source: "example.org", revision: "abc", files: [{ path: "weights.bin", bytes: 1000, sha256: createHash("sha256").update(WEIGHTS).digest("hex") }] };
/** Serves the weights a byte at a time, far finer than progress is worth reporting. */
const fetchWeights = vi.fn<FetchFile>(async () => ({
  ok: true,
  status: 200,
  body: (async function* () {
    for (const byte of WEIGHTS) yield Buffer.from(byte);
  })(),
}));
let speech: SpeechSetup;
/** The newer version the app is told there is, and how often it was restarted into one. */
let newer: Update | null = null;
let restarted = 0;

const call = async <T>(channel: Channel, ...args: unknown[]): Promise<Reply<T>> => (await handlers.get(channel)!(...args)) as Reply<T>;
const value = async <T>(channel: Channel, ...args: unknown[]): Promise<T> => {
  const r = await call<T>(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
/** Stopped when a test is done, as what they still write would keep its folder from being taken away. */
const going: Awaited<ReturnType<typeof startServices>>[] = [];
const start = async (libraryRoot: string | null, now?: () => Date) => {
  const services = await startServices(host, { looksRoot: join(tmpdir(), "looks-test"), settingsFile: join(tmp, "settings.json"), paintings: join(tmp, "came"), libraryRoot, usualRoot: join(tmp, "Documents", "Aristolearning"), ownFolder: join(tmp, "app"), providers: { fake: createFake() }, speech, ...(now ? { now } : {}) });
  going.push(services);
  return services;
};

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "ipc-"));
  await mkdir(join(tmp, "lib"));
  handlers = new Map();
  sent = [];
  mapped = [];
  progress = [];
  fetchWeights.mockClear();
  speech = { root: join(tmp, "models"), model: tiny, needsModel: true, fetchFile: fetchWeights, engine: { transcribe: vi.fn(async (samples: Float32Array) => `  heard ${samples.length} samples \n`) } };
  host = {
    folder: null,
    pdf: null,
    microphone: true,
    allowMicrophone: async () => host.microphone,
    handle: (channel, fn) => void handlers.set(channel, fn),
    send: (channel, update) => void (channel === ASK_UPDATE ? sent.push(update as AskUpdate) : channel === MAP_UPDATE ? mapped.push(update as MapUpdate) : progress.push(update as SpeechProgress)),
    pickFolder: async () => host.folder,
    pickFile: async () => host.pdf,
    press: {
      clean: async (htmls) => htmls.map((html) => ({ html, pictures: [], title: null, byline: null, site: null, lang: null, heading: null, chars: html.length, opening: "" })),
      visit: async (url) => ({ kind: "page", url, article: { html: "<p>x</p>", pictures: [], title: "A page", byline: null, site: null, lang: null, heading: null, chars: 900, opening: "" }, picture: async () => null }),
      print: async (html) => {
        host.printed.push(html);
        return new Uint8Array(await readFile(fx("two-pages.pdf")));
      },
    },
    printed: [],
    offered: [],
    saveTo: null,
    save: async (name, as) => {
      host.offered.push([name, as]);
      return host.saveTo;
    },
    copied: [],
    copy: (text) => void host.copied.push(text),
    trashed: [],
    trash: async (path) => {
      host.trashed.push(path);
      await rm(path, { recursive: true });
    },
    converted: [],
    toJpeg: async (path) => {
      host.converted.push(path);
      return Buffer.from([0xff, 0xd8, 0xff]);
    },
    opened: [],
    shown: [],
    show: (path) => void host.shown.push(path),
    openOutside: async (url) => void host.opened.push(url),
    updates: { state: () => newer, restart: async () => void restarted++ },
  };
});
afterEach(async () => {
  await Promise.all(going.splice(0).map((s) => s.stopAll()));
  await rm(tmp, { recursive: true, force: true });
});

it("speaks the system's language until one is chosen, and then that one, here and after a start anew", async () => {
  const settingsFile = join(tmp, "settings.json");
  const spoken: string[] = [];
  const begin = async () => void going.push(await startServices({ ...host, speaks: (to) => void spoken.push(to) }, { looksRoot: join(tmpdir(), "looks-test"), settingsFile, paintings: join(tmp, "came"), libraryRoot: null, usualRoot: join(tmp, "Documents"), system: "zh", providers: { fake: createFake() }, speech }));
  await begin();
  expect(await value("language:get")).toEqual({ now: "zh", chosen: false });
  // What they last asked in tells nothing of someone who has just said which language is theirs.
  await writeFile(settingsFile, JSON.stringify({ asks: "zh", provider: "fake" }));
  await value("language:choose", "en");
  expect(await value("language:get")).toEqual({ now: "en", chosen: true });
  expect(JSON.parse(await readFile(settingsFile, "utf8"))).toMatchObject({ language: "en", asks: null, provider: "fake" });
  expect(await call("language:choose", "xx")).toEqual({ ok: false, error: "The app does not know that language." });
  await begin();
  expect(await value("language:get")).toEqual({ now: "en", chosen: true });
  expect(spoken).toEqual(["zh", "en", "en"]);
});

describe("the app's services", () => {
  it("has no library until one is chosen, and says so instead of failing obscurely", async () => {
    await start(null);
    expect(await value("library:root")).toBeNull();
    expect(await value("library:list")).toEqual([]);
    expect(await call("library:add")).toEqual({ ok: false, error: "Choose a library folder first." });
    expect(await call("ask:start", { docId: "x", n: null, anchor: null, question: "Q?", providerId: "fake" })).toEqual({ ok: false, error: "Choose a library folder first." });
  });

  const wave = {
    title: "Under the Wave off Kanagawa",
    artist: "Katsushika Hokusai",
    date: "ca. 1830–32",
    medium: "Woodblock print; ink and color on paper",
    dimensions: "10 1/8 x 14 15/16 in. (25.7 x 37.9 cm)",
    credit: "H. O. Havemeyer Collection, 1929",
    page: "https://www.metmuseum.org/art/collection/search/45434",
    read: null as string | null,
    picture: "data:image/jpeg;base64,/9j/4AAQ",
  };

  it("keeps the reader's own pictures for the ground, with or without a library, and moves one to the Trash", async () => {
    await start(null);
    const jpeg = "data:image/jpeg;base64,/9j/4AAQ";
    const kept = await value<{ id: string; name: string }>("pictures:add", "Lake.png", jpeg);
    expect(await value("pictures:list")).toEqual([kept]);
    expect(await value("pictures:get", kept.id)).toBe(jpeg);
    expect(await call("pictures:remove", "../settings")).toEqual({ ok: false, error: "There is no such picture." });
    await value("pictures:remove", kept.id);
    expect(host.trashed).toEqual([join(tmp, "pictures", `${kept.id}.jpg`)]);
    expect(await value("pictures:list")).toEqual([]);
  });

  it("hands over the pictures of the paintings the app comes with, and takes away what earlier versions fetched day by day", async () => {
    const { key } = PAINTINGS[0]!;
    await mkdir(join(tmp, "came", "small"), { recursive: true });
    await mkdir(join(tmp, "came", "large"));
    await writeFile(join(tmp, "came", "small", `${key}.jpg`), new Uint8Array([0xff, 0xd8, 0xff, 1]));
    await writeFile(join(tmp, "came", "large", `${key}.webp`), new Uint8Array([0x52, 0x49, 0x46, 0x46]));
    await mkdir(join(tmp, "paintings"));
    await writeFile(join(tmp, "paintings", "met-11325.jpg"), "fetched by an earlier version");
    await start(null);
    expect(await value("paintings:small", key)).toBe("data:image/jpeg;base64,/9j/AQ==");
    expect(await value("paintings:large", key)).toBe("data:image/webp;base64,UklGRg==");
    for (const other of ["../settings", "met-0", 7]) {
      expect(await call("paintings:small", other)).toEqual({ ok: false, error: "There is no such painting." });
      expect(await call("paintings:large", other)).toEqual({ ok: false, error: "There is no such painting." });
    }
    await expect(stat(join(tmp, "paintings"))).rejects.toThrow("ENOENT");
  });

  it("has the system open a phone's picture, and no other kind of file", async () => {
    await start(null);
    expect(await value("pictures:convert", "/photos/IMG_1.HEIC")).toBe("data:image/jpeg;base64,/9j/");
    for (const not of ["/etc/passwd", "", 7]) expect(await call("pictures:convert", not)).toEqual({ ok: false, error: "That is not a picture the app can open." });
    expect(host.converted).toEqual(["/photos/IMG_1.HEIC"]);
  });

  it("keeps the article about a painting, when there is one", async () => {
    await start(join(tmp, "lib"));
    const read = "https://en.wikipedia.org/wiki/The_Harvesters_(painting)";
    expect(await value<DocSummary>("library:addPainting", { ...wave, read })).toMatchObject({ title: "A page", url: read });
  });

  it("keeps a sheet of what the museum says of a painting, with the painting on it, when there is no article or it cannot be had", async () => {
    await start(join(tmp, "lib"));
    const cleaned = vi.spyOn(host.press, "clean");
    expect(await value<DocSummary>("library:addPainting", wave)).toMatchObject({ title: wave.title, url: wave.page });
    const sheet = cleaned.mock.calls[0]![0][0]!;
    for (const said of [wave.artist, wave.date, "Woodblock print; ink and color on paper", wave.dimensions, wave.credit, wave.page, `src="${wave.picture}"`]) expect(sheet).toContain(said);

    host.press.visit = async () => {
      throw new Error("en.wikipedia.org could not show that page (it answered 503).");
    };
    expect(await value<DocSummary>("library:addPainting", { ...wave, title: "A <b>bold</b> one", read: "https://en.wikipedia.org/wiki/Nothing" })).toMatchObject({ url: wave.page });
    expect(cleaned.mock.calls[1]![0][0]).toContain("A &lt;b&gt;bold&lt;/b&gt; one");
  });

  it("keeps nothing of a painting that is not what the app itself would ask to keep", async () => {
    await start(join(tmp, "lib"));
    const not = { ok: false, error: "That is not a painting the app can keep." };
    expect(await call("library:addPainting", { ...wave, page: "https://example.com/" })).toEqual(not);
    expect(await call("library:addPainting", { ...wave, read: "https://example.com/article" })).toEqual(not);
    expect(await call("library:addPainting", { ...wave, picture: "https://example.com/a.jpg" })).toEqual(not);
    expect(await call("library:addPainting", { ...wave, picture: 'data:image/jpeg;base64,AA"><script>' })).toEqual(not);
    expect(await call("library:addPainting", { ...wave, title: 7 })).toEqual(not);
    expect(await call("library:addPainting", null)).toEqual(not);
    expect(await value<DocSummary[]>("library:list")).toEqual([]);
  });

  it("opens a painting's page at its museum outside the app, and no other address", async () => {
    await start(null);
    await value("outside:open", "https://www.metmuseum.org/art/collection/search/45434");
    expect(host.opened).toEqual(["https://www.metmuseum.org/art/collection/search/45434"]);
    for (const other of ["http://www.metmuseum.org/art/collection/search/45434", "https://example.com/", "https://www.metmuseum.org.example.com/", "file:///etc/hosts", "not an address", 7])
      expect(await call("outside:open", other)).toEqual({ ok: false, error: "The app does not open that address." });
    expect(host.opened).toHaveLength(1);
  });

  it("opens an address that a page of a document links to outside the app, and no address that it does not", async () => {
    await start(join(tmp, "lib"));
    host.pdf = join(tmp, "linked.pdf");
    await writeFile(host.pdf, pdfWithLinks([{ rect: [85, 480, 127, 510], to: "https://example.org/a#:~:text=salt" }, { rect: [200, 300, 240, 312], to: "mailto:someone@example.org" }, { rect: [200, 100, 240, 112], to: "file:///etc/hosts" }]));
    const { id } = await value<DocSummary>("library:add");
    await value("outside:follow", id, 1, "https://example.org/a#:~:text=salt");
    expect(host.opened).toEqual(["https://example.org/a#:~:text=salt"]);
    // Not what the page does not link to, what is on no page of it, or what leads anywhere but out to the web; and of no document but one in the library.
    for (const [of, page, address] of [[id, 1, "https://example.org/b"], [id, 1, "https://example.org/a"], [id, 2, "https://example.org/a#:~:text=salt"], [id, "1", "https://example.org/a#:~:text=salt"], [id, 1, "mailto:someone@example.org"], [id, 1, "file:///etc/hosts"], [id, 1, 7]] as const)
      expect(await call("outside:follow", of, page, address), `${page} ${address}`).toEqual({ ok: false, error: "The app does not open that address." });
    expect((await call("outside:follow", "../elsewhere", 1, "https://example.org/a#:~:text=salt")).ok).toBe(false);
    expect(host.opened).toHaveLength(1);
  });

  it("remembers the chosen library folder for the next start", async () => {
    await start(null);
    host.folder = join(tmp, "lib");
    expect(await value("library:choose")).toBe(join(tmp, "lib"));
    expect(await value("library:root")).toBe(join(tmp, "lib"));
    handlers.clear();
    await start(null);
    expect(await value("library:root")).toBe(join(tmp, "lib"));
  });

  it("makes the usual folder when that is what the reader takes, without asking for one", async () => {
    await start(null);
    const usual = await value<string>("library:usual");
    expect(usual).toBe(join(tmp, "Documents", "Aristolearning"));
    expect(await value("library:choose", true)).toBe(usual);
    expect(await value("library:list")).toEqual([]);
    handlers.clear();
    await start(null);
    expect(await value("library:root")).toBe(usual);
  });

  it("refuses a folder nothing can be written in, and keeps the library it has", async () => {
    await start(join(tmp, "lib"));
    const locked = join(tmp, "locked");
    // Windows takes no notice of a folder's mode; there, a file stands where the folder should be.
    await (process.platform === "win32" ? writeFile(locked, "") : mkdir(locked, { mode: 0o500 }));
    host.folder = locked;
    expect(await call("library:choose")).toEqual({ ok: false, error: `Nothing can be saved in ${locked}. Choose another folder.` });
    expect(await value("library:root")).toBe(join(tmp, "lib"));
  });

  it("knows a folder that lies in another, as Windows takes names and as the others do", () => {
    for (const [folder, lies] of [["D:\\Aristolearning", true], ["d:\\aristolearning\\Library", true], ["D:\\Aristolearning\\..notes", true], ["D:\\Aristolearning library", false], ["D:\\", false], ["E:\\Aristolearning\\Library", false]] as const)
      expect(liesIn(folder, "D:\\Aristolearning", win32), folder).toBe(lies);
    for (const [folder, lies] of [["/Applications/A.app/Contents/MacOS", true], ["/Applications/A.app/Contents/MacOS/Library", true], ["/applications/a.app/contents/macos", false], ["/Applications/A.app", false]] as const)
      expect(liesIn(folder, "/Applications/A.app/Contents/MacOS", posix), folder).toBe(lies);
  });

  it("refuses a folder inside the app's own, which every new version empties, and keeps the library it has", async () => {
    await start(join(tmp, "lib"));
    for (const inside of [join(tmp, "app"), join(tmp, "app", "Library")]) {
      await mkdir(inside, { recursive: true });
      host.folder = inside;
      expect(await call("library:choose"), inside).toEqual({ ok: false, error: `${inside} is in the folder of the app itself, which is emptied with every new version. Choose another folder.` });
    }
    expect(await value("library:root")).toBe(join(tmp, "lib"));
    // A folder beside it is as good as any, though its name begins as the app's does.
    const beside = join(tmp, "app library");
    await mkdir(beside);
    host.folder = beside;
    expect(await value("library:choose")).toBe(beside);
  });

  it("refuses the usual folder too where the app itself was put there, and makes nothing in it", async () => {
    const usual = join(tmp, "Documents", "Aristolearning");
    going.push(await startServices(host, { looksRoot: join(tmpdir(), "looks-test"), settingsFile: join(tmp, "settings.json"), paintings: join(tmp, "came"), libraryRoot: null, usualRoot: usual, ownFolder: usual, providers: { fake: createFake() }, speech }));
    expect(await call("library:choose", true)).toEqual({ ok: false, error: `${usual} is in the folder of the app itself, which is emptied with every new version. Choose another folder.` });
    expect(await value("library:root")).toBeNull();
    await expect(stat(usual)).rejects.toThrow();
  });

  it("keeps the current library when choosing is cancelled", async () => {
    await start(join(tmp, "lib"));
    host.folder = null;
    expect(await value("library:choose")).toBeNull();
    expect(await value("library:root")).toBe(join(tmp, "lib"));
  });

  it("finds documents by keyword", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<DocSummary>("library:add");
    expect(await value("library:search", "beta")).toMatchObject([{ id: doc.id, inTitle: false, page: 2 }]);
    expect(await value("library:search", "two")).toEqual([{ id: doc.id, inTitle: true }]);
    expect(await value("library:search", 7)).toEqual([]);
  });

  it("places a question on the map once it is answered, unless that is switched off, and where the reader says", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const { id } = await value<DocSummary>("library:add");
    const ask = (n: number | null, question: string, about?: string) => value("ask:start", { docId: id, n, anchor: null, question, providerId: "fake", about });
    const stands = async () => (await value<DocRecord>("doc:record", id)).questions[0]!.turns.map((t) => t.stands);
    await ask(null, "What is it?");
    await vi.waitFor(() => expect(mapped.at(-1)).toMatchObject({ docId: id, type: "placed" }));
    expect(await stands()).toEqual([{ level: 0, under: null, by: "ai", next: "Why does answer 1 hold?" }]);

    expect(await value("map:auto")).toBe(true);
    expect(await value("map:auto", false)).toBe(false);
    const before = mapped.length;
    await ask(1, "Why?", "1");
    await vi.waitFor(async () => expect((await value<DocRecord>("doc:record", id)).questions[0]!.turns[1]!.status).toBe("done"));
    expect(mapped.length).toBe(before);
    await value("map:place", id, null, "fake");
    expect((await stands())[1]).toMatchObject({ level: 1, under: "1", by: "ai" });

    expect(await value("map:move", id, "1.1", { level: 2, under: "1" })).toMatchObject({ level: 2, under: "1", by: "reader" });
    await value("map:say", id, "1.1", "Because.");
    expect(await value("map:compare", id, "1.1", "fake")).toEqual({ is: "fits" });
    for (const bad of [["x", "fake"], ["1.1", 4]]) expect(await call("map:compare", id, ...bad)).toEqual({ ok: false, error: "That could not be understood by the app." });
    for (const bad of [["1.1", 4], ["x", "a"], ["1.1", "x".repeat(20_001)]]) expect(await call("map:say", id, ...bad)).toEqual({ ok: false, error: "That could not be understood by the app." });
    for (const bad of [{ level: 7, under: null }, { level: 1, under: "x" }, null]) expect(await call("map:move", id, "1.1", bad)).toEqual({ ok: false, error: "That place could not be understood by the app." });
    handlers.clear();
    await start(join(tmp, "lib"));
    expect(await value("map:auto")).toBe(false);
  });

  it("takes a question away and puts it back, and refuses what is not a question", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const { id } = await value<DocSummary>("library:add");
    await value("ask:start", { docId: id, n: null, anchor: null, question: "What is it?", providerId: "fake" });
    await vi.waitFor(async () => expect((await value<DocRecord>("doc:record", id)).questions[0]!.turns[0]!.status).toBe("done"));
    expect(await value("ask:remove", id, 1)).toEqual([]);
    expect((await value<DocRecord>("doc:record", id)).questions).toEqual([]);
    expect(await value("ask:restore", id, 1)).toMatchObject([{ n: 1, turns: [{ question: "What is it?", status: "done" }] }]);
    expect(await call("ask:restore", id, 1)).toEqual({ ok: false, error: "There is no removed question 1 to put back." });
    for (const bad of ["1", 1.5, null]) expect(await call("ask:remove", id, bad)).toEqual({ ok: false, error: "That question could not be understood by the app." });
    expect(await call("ask:remove", 7, 1)).toEqual({ ok: false, error: "That question could not be understood by the app." });
  });

  it("renames a document, and refuses a name that is not one", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<DocSummary>("library:add");
    expect(await value("doc:rename", doc.id, "  A better name ")).toBe("A better name");
    expect((await value<DocRecord>("doc:record", doc.id)).title).toBe("A better name");
    expect(await call("doc:rename", doc.id, 7)).toEqual({ ok: false, error: "A document needs a name." });
  });

  it("adds the files dropped on the library, whatever their kind, and says which could not be added", async () => {
    await start(join(tmp, "lib"));
    await writeFile(join(tmp, "notes.txt"), "plain text");
    await writeFile(join(tmp, "broken.pdf"), "not really a PDF");
    const out = await value<AddOutcome>("library:addDropped", [fx("two-pages.pdf"), join(tmp, "notes.txt"), join(tmp, "broken.pdf"), "", join(tmp, "a.zip")]);
    expect(out.added.map((d) => d.title)).toEqual(["two-pages", "notes"]);
    expect(out.problems).toEqual(['"broken.pdf" could not be read as a PDF.', '"a.zip" is not a kind of file that can be read here. PDF, EPUB, Word (.docx), Markdown, text and HTML files can.', "One of the files could not be found where it was dropped from."]);
    expect((await value<DocSummary[]>("library:list")).length).toBe(2);
    expect(await call("library:addDropped", "two-pages.pdf")).toEqual({ ok: false, error: "Those files could not be understood by the app." });
  });

  it("adds a picked PDF, serves its record and bytes, and adds nothing when picking is cancelled", async () => {
    await start(join(tmp, "lib"));
    expect(await value("library:add")).toBeNull();
    host.pdf = fx("two-pages.pdf");
    const doc = await value<DocSummary>("library:add");
    expect(doc.title).toBe("two-pages");
    expect(await value<DocSummary[]>("library:list")).toEqual([doc]);
    expect((await value<DocRecord>("doc:record", doc.id)).pages).toBe(2);
    const bytes = await value<Uint8Array>("doc:bytes", doc.id);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(bytes).equals(await readFile(fx("two-pages.pdf")))).toBe(true);
  });

  it("adds what a link leads to, and says when it is not one", async () => {
    await start(join(tmp, "lib"));
    expect(await value<DocSummary>("library:addLink", " example.org/a ")).toMatchObject({ title: "A page", url: "https://example.org/a" });
    expect(await call("library:addLink", 7)).toEqual({ ok: false, error: '"" is not a web address.' });
  });

  it("carries an error to the interface as its plain message", async () => {
    await start(join(tmp, "lib"));
    expect(await call("doc:record", "../outside")).toEqual({ ok: false, error: '"../outside" is not a document id.' });
    host.pdf = join(tmp, "missing.pdf");
    expect(await call("library:add")).toEqual({ ok: false, error: '"missing.pdf" could not be read as a PDF.' });
  });

  it("asks, forwards the answer as updates, and stops on request", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<DocSummary>("library:add");
    expect(await value("ask:start", { docId: doc.id, n: null, anchor: { page: 1, quote: "Alpha" }, question: "What is this?", providerId: "fake" })).toEqual({ n: 1 });
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ type: "done", docId: doc.id, n: 1 }));
    expect(sent[0]).toEqual({ type: "text", delta: "Fake answer to: What is this?", docId: doc.id, n: 1 });
    expect(await value("ask:stop", doc.id)).toBeUndefined();
    expect(await value("ask:running", doc.id)).toBeNull();
  });

  it("suggests questions for a document, keeps them in its record, and marks one that is then asked", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<DocSummary>("library:add");
    const questions = await value<string[]>("ask:suggest", doc.id, "fake");
    expect(questions).toEqual(["What is this document about?", "What is its main claim?", "What does the claim rest on?"]);
    expect((await value<{ starters: { questions: string[] } }>("doc:record", doc.id)).starters.questions).toEqual(questions);
    await value("ask:start", { docId: doc.id, n: null, anchor: null, question: questions[0], providerId: "fake", suggested: true });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ type: "done" }));
    expect((await value<{ questions: { suggested?: boolean }[] }>("doc:record", doc.id)).questions[0]!.suggested).toBe(true);
  });

  it("refuses to suggest with no library, or for something that is not a document and a provider", async () => {
    await start(null);
    expect(await call("ask:suggest", "x", "fake")).toEqual({ ok: false, error: "Choose a library folder first." });
    handlers.clear();
    await start(join(tmp, "lib"));
    expect(await call("ask:suggest", 3, "fake")).toEqual({ ok: false, error: "That request could not be understood by the app." });
    expect(await call("ask:suggest", "x", null)).toEqual({ ok: false, error: "That request could not be understood by the app." });
  });

  it("reports a library folder that has gone as a problem, not as an empty library", async () => {
    await start(join(tmp, "gone"));
    expect(await value("library:root")).toBe(join(tmp, "gone"));
    expect(await call("library:list")).toEqual({ ok: false, error: expect.stringContaining("cannot be found") });
    expect(await value("ask:running", "anything")).toBeNull();
  });

  it("changes a note's words, and refuses words that are not text or are far too long", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    await value("doc:addNote", doc.id, { anchor: { page: 1, quote: "Alpha" }, boxes: [], text: "" });
    expect(await value("doc:editNote", doc.id, 1, { text: "Mine now." })).toMatchObject({ id: 1, text: "Mine now." });
    expect(await value("doc:editNote", doc.id, 1, { color: "yellow" })).toMatchObject({ id: 1, text: "Mine now.", color: "yellow" });
    expect((await value<{ notes: { text: string; color: string }[] }>("doc:record", doc.id)).notes[0]).toMatchObject({ text: "Mine now.", color: "yellow" });
    const unclear = { ok: false, error: "That note could not be understood by the app." };
    expect(await call("doc:editNote", doc.id, 1, { text: 5 })).toEqual(unclear);
    expect(await call("doc:editNote", doc.id, 1, { text: "x".repeat(20_001) })).toEqual(unclear);
    expect(await call("doc:editNote", doc.id, 1, { color: "chartreuse" })).toEqual(unclear);
    expect(await call("doc:editNote", doc.id, 1, "x")).toEqual(unclear);
    expect(await call("doc:editNote", doc.id, "one", { text: "x" })).toEqual(unclear);

    // A highlight is made in a colour; one the app does not have is refused.
    expect(await value("doc:addNote", doc.id, { anchor: { page: 1, quote: "Alpha" }, boxes: [], text: "", color: "green" })).toMatchObject({ id: 2, color: "green" });
    expect(await call("doc:addNote", doc.id, { anchor: { page: 1, quote: "Alpha" }, boxes: [], text: "", color: "chartreuse" })).toEqual(unclear);
  });

  it("puts a document's notebook on the clipboard", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    await value("doc:addNote", doc.id, { anchor: { page: 2, quote: "Beta" }, boxes: [], text: "Mine." });
    await value("doc:copyNotebook", doc.id);
    expect(host.copied).toEqual(['# two-pages\n\n*two-pages.pdf*\n\n## Highlights\n\n> p. 2: "Beta"\n\n**Note:** Mine.\n']);
    await value("doc:copyNotebook", doc.id, [{ title: "Second", page: 2, y: 0 }]);
    expect(host.copied[1]).toContain('## Second\n\n> p. 2: "Beta"');
    for (const bad of ["x", [{ title: 1, page: 1, y: 0 }], [{ title: "a", page: 0, y: 0 }], [{ title: "a", page: 1, y: 2 }], [null]]) expect((await call("doc:copyNotebook", doc.id, bad)).ok).toBe(false);
  });

  it("keeps what the reader writes about a section, and how they put a question and its answer", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    expect(await value("doc:addNote", doc.id, { anchor: null, boxes: [], text: "Of this part.", at: { page: 2, y: 0.25, more: 1 } })).toMatchObject({ anchor: null, at: { page: 2, y: 0.25 }, text: "Of this part." });
    expect((await value<DocRecord>("doc:record", doc.id)).notes![0]!.at).toEqual({ page: 2, y: 0.25 });
    expect((await call("doc:addNote", doc.id, { anchor: null, boxes: [], text: "x", at: { page: 0, y: 0 } })).ok).toBe(false);
    for (const bad of [["x", { note: "a" }], ["1", null], ["1", { note: 4 }], ["1", { gist: "x".repeat(20_001) }]]) expect(await call("doc:reword", doc.id, ...bad)).toEqual({ ok: false, error: "That note could not be understood by the app." });
    expect(await call("doc:reword", doc.id, "1", { note: "a" })).toEqual({ ok: false, error: "There is no question 1 here." });
  });

  it("copies what it is given, and shows the file saved last where it lies, and no other", async () => {
    await start(join(tmp, "lib"));
    await value("outside:copy", "Why?\n\nBecause.");
    expect(host.copied).toEqual(["Why?\n\nBecause."]);
    expect((await call("outside:copy", 7)).ok).toBe(false);
    expect((await call("outside:showSaved")).ok).toBe(false);
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    host.saveTo = join(tmp, "out.md");
    await value("doc:export", doc.id, "notes", "markdown");
    await value("outside:showSaved");
    expect(host.shown).toEqual([join(tmp, "out.md")]);
  });

  it("exports a document's notes where the reader says, and writes nothing when they cancel", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    await value("doc:addNote", doc.id, { anchor: { page: 2, quote: "Beta" }, boxes: [], text: "Mine." });
    expect(await value("doc:export", doc.id, "notes", "pdf")).toBeNull();
    expect(host.printed).toEqual([]);

    host.saveTo = join(tmp, "Mine.md");
    expect(await value("doc:export", doc.id, "summary", "markdown")).toBe("Mine.md");
    expect(await readFile(host.saveTo, "utf8")).toBe('# two-pages\n\n*two-pages.pdf*\n\n## Your notes\n\n> p. 2: "Beta"\n\n**Note:** Mine.\n');
    host.saveTo = join(tmp, "Mine.pdf");
    expect(await value("doc:export", doc.id, "notes", "pdf")).toBe("Mine.pdf");
    expect((await readFile(host.saveTo)).subarray(0, 5).toString()).toBe("%PDF-");
    expect(host.printed).toEqual([expect.stringContaining("Mine.")]);
    expect(host.offered).toEqual([["two-pages, notes.pdf", "pdf"], ["two-pages, summary.md", "markdown"], ["two-pages, notes.pdf", "pdf"]]);
    expect((await call("doc:export", doc.id, "all", "pdf")).ok).toBe(false);
    expect((await call("doc:export", doc.id, "notes", "docx")).ok).toBe(false);
  });

  it.each([
    ["nothing", undefined],
    ["a question that is not text", { docId: "d", n: null, anchor: null, question: 5, providerId: "fake" }],
    ["a page that is not a whole number from 1", { docId: "d", n: null, anchor: { page: 0, quote: "q" }, question: "Q?", providerId: "fake" }],
    ["a passage that lies outside the page", { docId: "d", n: null, anchor: { page: 1, quote: "q" }, boxes: [{ page: 1, x: 0.9, y: 0.1, w: 0.5, h: 0.1 }], question: "Q?", providerId: "fake" }],
    ["a place that is not on a page", { docId: "d", n: null, anchor: null, at: { page: 1, y: 3 }, question: "Q?", providerId: "fake" }],
    ["a question number that is not a whole number from 1", { docId: "d", n: 1.5, anchor: null, question: "Q?", providerId: "fake" }],
  ])("refuses to ask with %s", async (_label, input) => {
    await start(join(tmp, "lib"));
    expect(await call("ask:start", input)).toEqual({ ok: false, error: "That question could not be understood by the app." });
  });

  it("keeps a note on a document and takes it away again", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    const input = { anchor: { page: 1, quote: "Alpha" }, boxes: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }], text: "Mine." };
    expect(await value("doc:addNote", doc.id, input)).toMatchObject({ id: 1, ...input });
    expect((await value<{ notes: unknown[] }>("doc:record", doc.id)).notes).toHaveLength(1);
    await value("doc:removeNote", doc.id, 1);
    expect((await value<{ notes: unknown[] }>("doc:record", doc.id)).notes).toEqual([]);
    expect(await value("doc:restoreNote", doc.id, 1)).toMatchObject({ id: 1, ...input });
    expect((await value<{ notes: unknown[] }>("doc:record", doc.id)).notes).toHaveLength(1);
  });

  it("writes a document's questions up, keeps what came of it, and refuses what is not a document and an AI", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    const record = () => value<{ questions: { turns: { status: string }[] }[]; wrapUp?: unknown }>("doc:record", doc.id);
    // With nothing answered there is nothing to write up.
    expect(await value("doc:wrapUp", doc.id, "fake")).toBeNull();
    await value("ask:start", { docId: doc.id, n: null, anchor: null, question: "What is this?", providerId: "fake" });
    await vi.waitFor(async () => expect((await record()).questions[0]?.turns[0]?.status).toBe("done"));
    expect(await value("doc:wrappingUp", doc.id)).toBeNull();
    const made = await value("doc:wrapUp", doc.id, "fake");
    expect(made).toMatchObject({ text: [[{ says: "Fake answer to: What is this?", on: ["1"] }]], from: ["1"], provider: "fake" });
    expect((await record()).wrapUp).toEqual(made);
    const unclear = { ok: false, error: "That request could not be understood by the app." };
    expect(await call("doc:wrapUp", doc.id, 5)).toEqual(unclear);
    expect(await call("doc:wrapUp", 5, "fake")).toEqual(unclear);
  });

  it("sends the page a text's paragraphs as they are finished, and stops writing it when the reader calls it off, or moves the document to the Trash", async () => {
    const written: WrapUpSoFar[] = [];
    const send = host.send as (channel: string, made: unknown) => void;
    host.send = ((channel: string, made: unknown) => void (channel === WRAPPING_UP ? written.push(made as WrapUpSoFar) : send(channel, made))) as Host["send"];
    // An AI that writes one paragraph, begins the next and goes no further.
    const fake = createFake();
    const stopped = vi.fn();
    const slow: Provider = { ...fake, ask: (req, on) => (req.wrapping ? (on({ type: "text", delta: "Eight did best. [1]\n\nFour" }), { stop: stopped, done: new Promise<void>(() => {}) }) : fake.ask(req, on)) };
    going.push(await startServices(host, { looksRoot: join(tmpdir(), "looks-test"), settingsFile: join(tmp, "settings.json"), paintings: join(tmp, "came"), libraryRoot: join(tmp, "lib"), usualRoot: tmp, providers: { fake: slow }, speech }));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    await value("ask:start", { docId: doc.id, n: null, anchor: null, question: "What is this?", providerId: "fake" });
    await vi.waitFor(() => expect(sent.at(-1)?.type).toBe("done"));

    const first = call("doc:wrapUp", doc.id, "fake");
    const far = { docId: doc.id, text: [[{ says: "Eight did best.", on: ["1"] }]] };
    await vi.waitFor(() => expect(written).toEqual([far]));
    // A reader who left the document and opens it again is given what there is.
    expect(await value("doc:wrappingUp", doc.id)).toEqual(far.text);
    await value("doc:stopWrapUp", doc.id);
    expect(await first).toEqual({ ok: true, value: null });
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(await value("doc:wrappingUp", doc.id)).toBeNull();
    expect((await value<DocRecord>("doc:record", doc.id)).wrapUp).toBeUndefined();

    const second = call("doc:wrapUp", doc.id, "fake");
    await vi.waitFor(() => expect(written).toHaveLength(2));
    expect(await call("doc:remove", doc.id)).toEqual({ ok: true, value: undefined });
    expect(await second).toEqual({ ok: true, value: null });
    expect(stopped).toHaveBeenCalledTimes(2);
  });

  it("keeps what the reader explains, has it listened to and checked, and refuses what is not words", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    const q = "What is on the pages?";
    expect(await value("explain:tell", doc.id, q, "Two names.")).toMatchObject({ question: q, goes: [{ said: [{ by: "reader", text: "Two names." }] }] });
    expect(await value("explain:listen", doc.id, q, "fake")).toBe("Why is that so?");
    await value("explain:hush", doc.id);
    expect(await value("explain:check", doc.id, q, "fake")).toMatchObject([{ is: "gap", page: 1 }]);
    const unclear = { ok: false, error: "That could not be understood by the app." };
    expect(await call("explain:tell", doc.id, q, 5)).toEqual(unclear);
    expect(await call("explain:tell", doc.id, "", "Words.")).toEqual(unclear);
    expect(await call("explain:tell", doc.id, q, "x".repeat(20_001))).toEqual(unclear);
    expect(await call("explain:listen", doc.id, q, 5)).toEqual(unclear);
    expect(await call("explain:check", doc.id, null, "fake")).toEqual(unclear);
  });

  it.each([
    ["nothing", undefined],
    ["words that are not text", { anchor: null, boxes: [], text: 5 }],
    ["a page that is not a whole number from 1", { anchor: { page: 0, quote: "q" }, boxes: [], text: "" }],
    ["a box that is not on the page", { anchor: { page: 1, quote: "q" }, boxes: [{ page: 1, x: 0.9, y: 0.1, w: 0.5, h: 0.1 }], text: "" }],
    ["a box with something missing", { anchor: { page: 1, quote: "q" }, boxes: [{ page: 1, x: 0.1, y: 0.1, w: 0.5 }], text: "" }],
    ["boxes that are not a list", { anchor: { page: 1, quote: "q" }, boxes: "all", text: "" }],
  ])("refuses a note with %s", async (_label, input) => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    expect(await call("doc:addNote", doc.id, input)).toEqual({ ok: false, error: "That note could not be understood by the app." });
  });

  it("signs in to an AI, comes back to the reader when that is done, and says how it then stands", async () => {
    let end!: () => void;
    const stop = vi.fn(() => end());
    let state = "signed-out";
    const signIn = vi.fn(() => ({ done: new Promise<void>((r) => (end = r)), stop }));
    const a = { ...createFake(), id: "a", check: async () => (state === "ready" ? { state } : { state, command: "a login", how: "browser" }) as never, signIn };
    const comeBack = vi.fn();
    const services = await startServices({ ...host, comeBack }, { looksRoot: join(tmpdir(), "looks-test"), settingsFile: join(tmp, "settings.json"), paintings: join(tmp, "came"), libraryRoot: null, usualRoot: tmp, providers: { a }, speech });
    going.push(services);
    const first = value("providers:signIn", "a");
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledOnce());
    state = "ready";
    end();
    expect(await first).toEqual({ state: "ready" });
    expect(comeBack).toHaveBeenCalledOnce();
    // Stopped, the reader is where they were, and nothing is brought to the front.
    state = "signed-out";
    const second = value("providers:signIn", "a");
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledTimes(2));
    await value("providers:stopSignIn", "a");
    expect(await second).toMatchObject({ state: "signed-out" });
    expect(comeBack).toHaveBeenCalledOnce();
    // Nor does a program that waits outlive the app.
    void value("providers:signIn", "a");
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledTimes(3));
    await services.stopAll();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("installs an AI's program, comes back to the reader once it is there, and refuses one it cannot install", async () => {
    let state = "missing";
    const a = { ...createFake(), id: "a", check: async () => ({ state }) as never, install: () => ({ done: Promise.resolve().then(() => void (state = "signed-out")), stop: () => {} }) };
    const comeBack = vi.fn();
    going.push(await startServices({ ...host, comeBack }, { looksRoot: join(tmpdir(), "looks-test"), settingsFile: join(tmp, "settings.json"), paintings: join(tmp, "came"), libraryRoot: null, usualRoot: tmp, providers: { a, b: { ...createFake(), id: "b" } }, speech }));
    expect(await value("providers:install", "a")).toEqual({ state: "signed-out" });
    expect(comeBack).toHaveBeenCalledOnce();
    expect(await call("providers:install", "b")).toMatchObject({ ok: false });
  });

  it("keeps which AI answers from one start to the next, and has none chosen until then", async () => {
    const settingsFile = join(tmp, "settings.json");
    const providers = { a: { ...createFake(), id: "a", name: "A", home: "https://a.example/get" }, b: { ...createFake(), id: "b", name: "B" } };
    const begin = () => startServices(host, { looksRoot: join(tmpdir(), "looks-test"), settingsFile, paintings: join(tmp, "came"), libraryRoot: null, usualRoot: tmp, providers, speech });
    const chosen = async () => ((await value("providers:list")) as { id: string; chosen: boolean }[]).filter((p) => p.chosen).map((p) => p.id);
    await begin();
    expect(await chosen()).toEqual([]);
    await value("providers:choose", "b");
    expect(await chosen()).toEqual(["b"]);
    await begin();
    expect(await chosen()).toEqual(["b"]);
    expect((await call("providers:choose", "constructor")).ok).toBe(false);
    // One that the app no longer has leaves the reader to choose again.
    await writeFile(settingsFile, JSON.stringify({ provider: "gone", models: { gone: "m" } }));
    await begin();
    expect(await chosen()).toEqual([]);
    await value("providers:choose", "a");
    expect(await chosen()).toEqual(["a"]);
    expect((await call("outside:open", "https://a.example/get")).ok).toBe(true);
    expect((await call("outside:open", "https://a.example/other")).ok).toBe(false);
  });

  it("keeps the model chosen for each AI, and gives it to that AI as the app starts", async () => {
    const settingsFile = join(tmp, "settings.json");
    const used: string[] = [];
    const make = (id: string) => ({ ...createFake(), id, name: id.toUpperCase(), use: (m: string | null) => void used.push(`${id}:${m}`) });
    const begin = () => startServices(host, { looksRoot: join(tmp, "looks"), settingsFile, paintings: join(tmp, "came"), libraryRoot: null, usualRoot: tmp, providers: { a: make("a"), b: make("b") }, speech });
    const models = async () => ((await value("providers:list")) as { model: string | null }[]).map((p) => p.model);
    await begin();
    expect(await value("providers:models", "a")).toEqual({ usual: "Quick", list: [{ id: "quick", name: "Quick" }, { id: "careful", name: "Careful" }] });
    await value("providers:choose", "a", "careful");
    await value("providers:choose", "b", null);
    expect(await models()).toEqual(["careful", null]);
    used.length = 0;
    await begin();
    expect(used).toEqual(["a:careful", "b:null"]);
    // Choosing the AI without a word about models leaves its model as it was.
    await value("providers:choose", "a");
    expect(await models()).toEqual(["careful", null]);
    await value("providers:choose", "a", null);
    expect(await models()).toEqual([null, null]);
    expect((await call("providers:choose", "a", "--dangerous")).ok).toBe(false);
  });

  it("lists the providers, the only one being the one that answers", async () => {
    await start(null);
    expect(await value("providers:list")).toEqual([{ id: "fake", name: "Fake", chosen: true, model: null }]);
    expect(await value("providers:check", "fake")).toEqual({ state: "ready" });
  });

  it("leads to a newer version: into it where it waits, and to where it is downloaded otherwise", async () => {
    await start(null);
    expect(await value("updates:state")).toBeNull();
    newer = { version: "0.2.0", how: "download" };
    await value("updates:get");
    expect([host.opened.at(-1), restarted]).toEqual(["https://aristolearning.app/#get", 0]);
    newer = { version: "0.2.0", how: "restart" };
    await value("updates:get");
    expect(restarted).toBe(1);
    newer = null;
  });

  it("stopAll resolves with nothing running and with no library", async () => {
    await expect((await start(null)).stopAll()).resolves.toBeUndefined();
  });
});

describe("voice input", () => {
  /** One second of a quiet tone. */
  const second = () => Float32Array.from({ length: 16000 }, (_, i) => 0.2 * Math.sin(i / 8));

  it("says which model it needs, how big it is and where it comes from, until the model is there", async () => {
    await start(null);
    expect(await value<SpeechStatus>("speech:status")).toEqual({ ready: false, keepsUp: false, model: { name: "Tiny", bytes: 1000, source: "example.org" } });
    expect(await call("speech:transcribe", second())).toEqual({ ok: false, error: "Download the speech model first." });
    expect(speech.engine.transcribe).not.toHaveBeenCalled();
  });

  it("says whether what recognises keeps up with someone speaking, so that their words can be shown as they say them", async () => {
    speech.engine = { keepsUp: true, transcribe: speech.engine.transcribe };
    await start(null);
    expect((await value<SpeechStatus>("speech:status")).keepsUp).toBe(true);
  });

  it("downloads the model once, reporting progress now and then rather than for every piece", async () => {
    await start(null);
    await Promise.all([value("speech:download"), value("speech:download")]);
    expect(fetchWeights).toHaveBeenCalledOnce();
    expect(await readFile(join(modelDir(speech.root, tiny), "weights.bin"), "utf8")).toBe(WEIGHTS);
    expect(progress.at(-1)).toEqual({ received: 1000, total: 1000 });
    expect(progress.length).toBeGreaterThan(5);
    expect(progress.length).toBeLessThanOrEqual(101);
    expect((await value<SpeechStatus>("speech:status")).ready).toBe(true);
  });

  it("downloads nothing where the model came with the app", async () => {
    speech.came = join(tmp, "came");
    await mkdir(modelDir(speech.came, tiny), { recursive: true });
    await writeFile(join(modelDir(speech.came, tiny), "weights.bin"), WEIGHTS);
    await start(null);
    expect((await value<SpeechStatus>("speech:status")).ready).toBe(true);
    expect(await value("speech:transcribe", second())).toBe("heard 16000 samples");
    await value("speech:download");
    expect(fetchWeights).not.toHaveBeenCalled();
  });

  it("turns speech into text once the model is there", async () => {
    await start(null);
    await value("speech:download");
    expect(await value("speech:transcribe", second())).toBe("heard 16000 samples");
  });

  it("tells the engine the words of the document that is being read, or of all in the collection", async () => {
    speech.needsModel = false;
    host.pdf = fx("two-pages.pdf");
    await start(join(tmp, "lib"));
    const add = async (title: string, page: string) => {
      const doc = await value<DocSummary>("library:add");
      await value("doc:rename", doc.id, title);
      await writeFile(join(tmp, "lib", doc.id, "pages.json"), JSON.stringify([page]));
      return doc.id;
    };
    const one = await add("Cold", "The isobutane boils in the evaporator. The evaporator is cold, and isobutane is a gas.");
    const heard = () => vi.mocked(speech.engine.transcribe).mock.lastCall![1]!;
    await value("speech:transcribe", second(), { id: one });
    expect(heard()).toEqual(expect.arrayContaining(["isobutane", "evaporator"]));

    const two = await add("Scores", "The BLEU falls. The BLEU rises.");
    const both = await value<CollectionSummary>("collection:create", "Both", [one, two]);
    await value("speech:transcribe", second(), { id: both.id, collection: true });
    expect(heard()).toEqual(expect.arrayContaining(["isobutane", "BLEU"]));
  });

  it("tells the engine first the names in what was just asked and answered, and leaves out the plain words the model's own vocabulary shows it to know", async () => {
    speech.needsModel = false;
    host.pdf = fx("two-pages.pdf");
    await start(join(tmp, "lib"));
    const doc = await value<DocSummary>("library:add");
    await writeFile(join(tmp, "lib", doc.id, "pages.json"), JSON.stringify(["The isobutane boils in the evaporator. The evaporator is cold, and isobutane is a gas."]));
    const heard = () => vi.mocked(speech.engine.transcribe).mock.lastCall![1]!;
    await value("speech:transcribe", second(), { id: doc.id, said: "Why is it cut there?\nThe enzyme Cas9 looks for a PAM motif." });
    expect(heard().slice(0, 2)).toEqual(["PAM", "Cas9"]);
    expect(heard()).toEqual(expect.arrayContaining(["isobutane", "evaporator"]));
    for (const said of [7, null, ["Cas9"], { text: "Cas9" }]) {
      await value("speech:transcribe", second(), { id: doc.id, said });
      expect(heard()).not.toContain("Cas9");
    }

    // The vocabulary comes with the model. In it "evaporator" is among the commonest words, and "motif" a late one.
    await mkdir(modelDir(speech.root, tiny), { recursive: true });
    await writeFile(join(modelDir(speech.root, tiny), "tokenizer.json"), JSON.stringify({ model: { vocab: Object.fromEntries(["the", "evaporator", "enzyme", "looks", "cold", "gas", "boils", "cut", "there", "cell", "line", "grown", "fusion", ...Array.from({ length: 90 }, (_, i) => `w${i}`), "motif"].map((w, i) => [`Ġ${w}`, i])) } }));
    await value("speech:transcribe", second(), { id: doc.id, said: "The enzyme Cas9 looks for a PAM motif." });
    expect(heard().slice(0, 3)).toEqual(["motif", "PAM", "Cas9"]);
    expect(heard()).toContain("isobutane");
    expect(heard()).not.toContain("evaporator");

    // What was asked and answered about the document before counts too, after what is before the reader now.
    const file = join(tmp, "lib", doc.id, "record.json");
    const record = JSON.parse(await readFile(file, "utf8")) as { questions: unknown[] };
    record.questions = [{ n: 1, anchor: { page: 1, quote: "the dCas9 fusion" }, turns: [{ question: "What is K562?", answer: "A cell line. It is grown with sgRNA.", status: "done" }] }];
    await writeFile(file, JSON.stringify(record));
    await value("speech:transcribe", second(), { id: doc.id, said: "A PAM motif." });
    expect(heard().slice(0, 5)).toEqual(["motif", "PAM", "sgRNA", "K562", "dCas9"]);
    await value("speech:transcribe", second(), { id: doc.id });
    expect(heard().slice(0, 3)).toEqual(["sgRNA", "K562", "dCas9"]);
  });

  it("says what has been said so far of a recording still being made, with no complaint when that is nothing yet, and tells the engine it is only that", async () => {
    await start(join(tmp, "lib"));
    // Before there is a model, and of too little or of silence, nothing has been said.
    expect(await value("speech:transcribe", second(), undefined, true)).toBe("");
    speech.needsModel = false;
    expect(await value("speech:transcribe", new Float32Array(100), undefined, true)).toBe("");
    expect(await value("speech:transcribe", new Float32Array(16000), undefined, true)).toBe("");
    expect(speech.engine.transcribe).not.toHaveBeenCalled();
    expect(await value("speech:transcribe", second(), undefined, true)).toBe("heard 16000 samples");
    expect(vi.mocked(speech.engine.transcribe).mock.lastCall![2]).toBe(true);
    await value("speech:transcribe", second());
    expect(vi.mocked(speech.engine.transcribe).mock.lastCall![2]).toBe(false);
    expect(await call("speech:transcribe", "no", undefined, true)).toEqual({ ok: false, error: "That recording could not be understood by the app." });
  });

  it("still recognises speech when the document's words cannot be had", async () => {
    speech.needsModel = false;
    await start(join(tmp, "lib"));
    for (const about of [{ id: "gone" }, { id: "../x" }, { id: "gone", collection: true }, "text", null, undefined]) {
      expect(await value("speech:transcribe", second(), about)).toBe("heard 16000 samples");
      expect(vi.mocked(speech.engine.transcribe).mock.lastCall![1]).toEqual([]);
    }
  });

  it("needs no download when the engine brings its own model", async () => {
    speech.needsModel = false;
    await start(null);
    expect((await value<SpeechStatus>("speech:status")).ready).toBe(true);
    expect(await value("speech:transcribe", second())).toBe("heard 16000 samples");
  });

  it("refuses what is not a usable recording, with a reason the reader can act on", async () => {
    speech.needsModel = false;
    await start(null);
    expect(await call("speech:transcribe", [0, 0, 0])).toEqual({ ok: false, error: "That recording could not be understood by the app." });
    expect(await call("speech:transcribe", new Float32Array(1000))).toEqual({ ok: false, error: "That was too short to hear. Speak a little longer and try again." });
    expect(await call("speech:transcribe", new Float32Array(16000 * 301).fill(0.2))).toEqual({ ok: false, error: "That recording is too long. Keep it under five minutes." });
    // Silence is not sent to the model: Whisper answers silence with words nobody said.
    expect(await call("speech:transcribe", new Float32Array(16000))).toEqual({ ok: false, error: "No speech was heard." });
    expect(await call("speech:transcribe", Float32Array.from({ length: 16000 }, (_, i) => 0.004 * Math.sin(i / 8)))).toEqual({ ok: false, error: "No speech was heard." });
    expect(speech.engine.transcribe).not.toHaveBeenCalled();
    vi.mocked(speech.engine.transcribe).mockResolvedValueOnce("   ");
    expect(await call("speech:transcribe", second())).toEqual({ ok: false, error: "No speech was heard." });
    expect(speech.engine.transcribe).toHaveBeenCalledOnce();
  });

  it("asks the system for the microphone and passes on the answer", async () => {
    await start(null);
    expect(await value("speech:allowMicrophone")).toBe(true);
    host.microphone = false;
    expect(await value("speech:allowMicrophone")).toBe(false);
  });
});

describe("collections, through the app's services", () => {
  const twoDocs = async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    return [await value<DocSummary>("library:add"), await value<DocSummary>("library:add")] as const;
  };

  it("makes a collection, lists it, shows it, renames it and changes what is in it", async () => {
    const [a, b] = await twoDocs();
    expect(await value("collection:list")).toEqual([]);
    const made = await value<CollectionSummary>("collection:create", "", [a.id, b.id]);
    expect(made).toMatchObject({ title: `${a.title} and 1 more`, docs: 2, questions: 0 });
    expect(await value("collection:list")).toEqual([made]);
    expect((await value<CollectionView>("collection:get", made.id)).sources.map((s) => [s.n, s.id])).toEqual([[1, a.id], [2, b.id]]);
    expect(await value("collection:rename", made.id, " Pair ")).toBe("Pair");
    expect((await value<CollectionView>("collection:removeDoc", made.id, 2)).sources.map((s) => s.removed ?? false)).toEqual([false, true]);
    expect((await value<CollectionView>("collection:addDocs", made.id, [b.id])).sources.map((s) => s.removed ?? false)).toEqual([false, false]);
    // The library's own list is of documents only.
    expect((await value<DocSummary[]>("library:list")).length).toBe(2);
  });

  it("asks a collection, and says of each piece of the answer that it is a collection's", async () => {
    const [a, b] = await twoDocs();
    const made = await value<CollectionSummary>("collection:create", "Pair", [a.id, b.id]);
    expect(await value("ask:start", { docId: made.id, collection: true, n: null, anchor: null, question: "Both?", providerId: "fake" })).toEqual({ n: 1 });
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ type: "done", docId: made.id, n: 1, collection: true }));
    expect(sent[0]).toEqual({ type: "text", delta: "Fake answer to: Both? [1, p. 1] [2, p. 2]", docId: made.id, n: 1, collection: true });
    expect((await value<CollectionView>("collection:get", made.id)).questions[0]!.turns[0]).toMatchObject({ question: "Both?", status: "done" });
    expect(await value("ask:running", made.id, true)).toBeNull();
    expect(await value("ask:stop", made.id, true)).toBeUndefined();
    expect(await value<DocRecord>("doc:record", a.id)).toMatchObject({ questions: [] });

    // What was asked is saved with the documents that its answers name by number.
    host.saveTo = join(tmp, "Pair.md");
    expect(await value("collection:export", made.id, "notes", "markdown")).toBe("Pair.md");
    const saved = await readFile(host.saveTo, "utf8");
    expect(saved).toContain(`# Pair\n\n- [1] ${a.title}\n- [2] ${b.title}\n`);
    expect(saved).toContain("\n\nFake answer to: Both? [1, p. 1] [2, p. 2]\n");
    expect((await call("collection:export", made.id, "all", "pdf")).ok).toBe(false);
  });

  it("suggests questions for a collection, and marks one that is then asked", async () => {
    const [a, b] = await twoDocs();
    const made = await value<CollectionSummary>("collection:create", "Pair", [a.id, b.id]);
    const questions = await value<string[]>("ask:suggest", made.id, "fake", true);
    expect(questions).toHaveLength(3);
    expect((await value<CollectionView>("collection:get", made.id)).starters?.questions).toEqual(questions);
    await value("ask:start", { docId: made.id, collection: true, n: null, anchor: null, question: questions[0], providerId: "fake", suggested: true });
    await vi.waitFor(() => expect(sent.at(-1)?.type).toBe("done"));
    expect((await value<CollectionView>("collection:get", made.id)).questions[0]!.suggested).toBe(true);
  });

  it("moves a collection to the Trash, stopping its answer first, and leaves its documents and the other collections alone", async () => {
    const [a, b] = await twoDocs();
    const made = await value<CollectionSummary>("collection:create", "Pair", [a.id, b.id]);
    const kept = await value<CollectionSummary>("collection:create", "Other", [a.id, b.id]);
    await value("ask:start", { docId: made.id, collection: true, n: null, anchor: null, question: "Both?", providerId: "fake" });
    expect(await call("collection:remove", made.id)).toEqual({ ok: true, value: undefined });
    expect(host.trashed).toEqual([join(tmp, "lib", "collections", made.id)]);
    expect(await value("ask:running", made.id, true)).toBeNull();
    expect((await value<CollectionSummary[]>("collection:list")).map((c) => c.id)).toEqual([kept.id]);
    expect((await value<DocSummary[]>("library:list")).length).toBe(2);
  });

  it("moves a document to the Trash, stopping its answer first; a collection it is in stays, and says it is gone", async () => {
    const [a, b] = await twoDocs();
    const made = await value<CollectionSummary>("collection:create", "Pair", [a.id, b.id]);
    await value("ask:start", { docId: a.id, n: null, anchor: null, question: "What?", providerId: "fake" });
    expect(await call("doc:remove", a.id)).toEqual({ ok: true, value: undefined });
    expect(host.trashed).toEqual([join(tmp, "lib", a.id)]);
    expect(await value("ask:running", a.id)).toBeNull();
    expect((await value<DocSummary[]>("library:list")).map((d) => d.id)).toEqual([b.id]);
    expect((await value<CollectionView>("collection:get", made.id)).sources.map((s) => s.missing ?? false)).toEqual([true, false]);
  });

  it("moves a document that cannot be read to the Trash too", async () => {
    const [a] = await twoDocs();
    await writeFile(join(tmp, "lib", a.id, "record.json"), "{");
    expect(await call("doc:remove", a.id)).toEqual({ ok: true, value: undefined });
    expect(host.trashed).toEqual([join(tmp, "lib", a.id)]);
  });

  it("moves nothing to the Trash that is not a document, and says so when the Trash refuses", async () => {
    const [a, b] = await twoDocs();
    await value("collection:create", "Pair", [a.id, b.id]);
    await mkdir(join(tmp, "lib", "the reader's own"));
    for (const id of ["", ".", "..", "../x", `x/../${a.id}`]) expect(await call("doc:remove", id)).toEqual({ ok: false, error: expect.stringContaining("not a document id") });
    for (const id of ["nothing-here", "collections", "the reader's own"]) expect(await call("doc:remove", id)).toEqual({ ok: false, error: "There is no such document." });
    expect(await call("doc:remove", 7)).toEqual({ ok: false, error: "That document could not be understood by the app." });
    expect(host.trashed).toEqual([]);
    host.trash = async () => {
      throw new Error("The volume has no Trash.");
    };
    expect(await call("doc:remove", a.id)).toEqual({ ok: false, error: `The document could not be moved to the ${BIN}: The volume has no Trash.` });
    expect(await value("library:list")).toHaveLength(2);
  });

  it("moves nothing to the Trash that is not a collection, and says so when the Trash refuses", async () => {
    const [a, b] = await twoDocs();
    const made = await value<CollectionSummary>("collection:create", "Pair", [a.id, b.id]);
    for (const id of ["", ".", "..", "../x", `../${a.id}`]) expect(await call("collection:remove", id)).toEqual({ ok: false, error: expect.stringContaining("not a collection id") });
    expect(await call("collection:remove", "nothing-here")).toEqual({ ok: false, error: "There is no such collection." });
    expect(await call("collection:remove", a.id)).toEqual({ ok: false, error: "There is no such collection." });
    expect(await call("collection:remove", 7)).toEqual({ ok: false, error: "That collection could not be understood by the app." });
    expect(host.trashed).toEqual([]);
    host.trash = async () => {
      throw new Error("The volume has no Trash.");
    };
    expect(await call("collection:remove", made.id)).toEqual({ ok: false, error: `The collection could not be moved to the ${BIN}: The volume has no Trash.` });
    expect(await value("collection:list")).toHaveLength(1);
  });

  it("refuses what it cannot understand, and says what is wrong when there is no library", async () => {
    await start(null);
    expect(await value("collection:list")).toEqual([]);
    expect(await call("collection:create", "x", ["a", "b"])).toEqual({ ok: false, error: "Choose a library folder first." });
    expect(await call("collection:get", "x")).toEqual({ ok: false, error: "Choose a library folder first." });
    const [a] = await twoDocs();
    const unclear = { ok: false, error: "That collection could not be understood by the app." };
    expect(await call("collection:create", "x", "not a list")).toEqual(unclear);
    expect(await call("collection:create", "x", [a.id, 7])).toEqual(unclear);
    expect(await call("collection:create", 5, [a.id, a.id])).toEqual(unclear);
    // A whole folder can be ticked at one press, so this is something a reader can meet: it is said plainly.
    expect(await call("collection:create", "x", Array.from({ length: 201 }, () => a.id))).toEqual({ ok: false, error: "No more than 200 documents go into a collection at once." });
    expect(await call("collection:addDocs", "x", null)).toEqual(unclear);
    expect(await call("collection:removeDoc", "x", "2")).toEqual(unclear);
    expect(await call("collection:get", "../x")).toEqual({ ok: false, error: expect.stringContaining("not a collection id") });
    expect(await call("collection:create", "x", [a.id])).toEqual({ ok: false, error: "A collection needs at least two documents." });
  });

  /** A library of so many documents, about cities and about money by turns. */
  const stocked = async (count: number): Promise<string> => {
    const lib = join(tmp, "lib");
    for (let i = 0; i < count; i++) {
      const dir = join(lib, `20261222-1000${10 + i}`);
      await mkdir(dir);
      await writeFile(join(dir, "pages.json"), '["Text."]');
      await writeFile(join(dir, "record.json"), JSON.stringify({ version: 1, id: "", title: `${i % 2 ? "Money" : "Cities"} ${i}`, titleSource: "pdf", added: "2026-12-22T10:00:00.000Z", pages: 1, hasText: true, questions: [] }));
    }
    return lib;
  };

  it("sorts the library only once the reader has allowed it, and keeps that choice", async () => {
    const lib = await stocked(15);
    await start(lib);
    expect(await value("topics:get")).toEqual({ on: null, topics: [], left: 15 });
    expect(await call("topics:sort")).toEqual({ ok: false, error: "AI sorting is switched off." });
    expect(await value("topics:allow", true)).toMatchObject({ on: true });
    const sorted = await value<TopicsView>("topics:sort");
    expect(sorted.topics.map((t) => [t.name, t.docs.length])).toEqual([["About Cities", 8], ["About Money", 7]]);
    const [cities, money] = sorted.topics.map((t) => t.id);
    expect((await value<TopicsView>("topics:rename", cities, "Towns")).topics[1]!.name).toBe("Towns");
    expect((await value<TopicsView>("topics:move", [sorted.topics[0]!.docs[0]], { id: money })).topics[0]!.docs).toHaveLength(8);
    expect((await value<TopicsView>("topics:merge", money, cities)).topics).toHaveLength(1);

    await value("topics:allow", false);
    await start(lib);
    expect(await value("topics:get")).toMatchObject({ on: false, topics: [{ name: "Towns" }] });
    expect((await call("topics:split", cities)).ok).toBe(false);
  });

  it("makes folders by hand whatever the reader has said of sorting, takes documents out, and removes a folder", async () => {
    await start(await stocked(3));
    const [a, b] = ["20261222-100010", "20261222-100011"];
    const made = await value<TopicsView>("topics:move", [a, b], { name: "Mine" });
    expect(made).toMatchObject({ on: null, topics: [{ name: "Mine", hand: true }], left: 0 });
    expect(made.topics[0]!.docs.toSorted()).toEqual([a, b]);
    expect((await value<TopicsView>("topics:move", [a], null)).topics[0]!.docs).toEqual([b]);
    expect((await value<TopicsView>("topics:remove", made.topics[0]!.id)).topics).toEqual([]);
    expect(await value<DocSummary[]>("library:list")).toHaveLength(3);

    // A folder is made by its name alone, with nothing in it.
    const empty = await value<TopicsView>("topics:create", " Friday ");
    expect(empty).toMatchObject({ on: null, topics: [{ name: "Friday", hand: true, docs: [] }], left: 0 });
    expect(await call("topics:create", "friday")).toEqual({ ok: false, error: 'There is already a folder called "Friday".' });
    expect(await call("topics:create", 5)).toEqual({ ok: false, error: "That folder could not be understood by the app." });
    await value("topics:remove", empty.topics[0]!.id);

    const unclear = { ok: false, error: "That folder could not be understood by the app." };
    const many = Array.from({ length: 5001 }, () => a);
    for (const bad of [[a, { name: "X" }], [[], { name: "X" }], [[1], { name: "X" }], [[a], undefined], [[a], { nothing: 1 }], [[a], { id: 5 }], [[a], "X"], [many, null]]) expect(await call("topics:move", ...bad)).toEqual(unclear);
    expect(await call("topics:remove", 5)).toEqual(unclear);
    expect(await call("topics:remove", "t99")).toEqual({ ok: false, error: "There is no such folder." });
  });

  it("tells the core whether the AI's folders are in sight", async () => {
    await start(await stocked(15));
    await value("topics:allow", true);
    const sorted = await value<TopicsView>("topics:sort");
    await value("topics:allow", false);
    // Out of sight, a folder of the AI's is the reader's once they use its name: no second one of that name comes back beside it.
    const taken = await value<TopicsView>("topics:move", [sorted.topics[0]!.docs[0]], { name: "About Money" });
    const money = taken.topics.filter((t) => t.name === "About Money");
    expect(money).toHaveLength(1);
    expect(money[0]).toMatchObject({ id: sorted.topics[1]!.id, hand: true });
    expect(money[0]!.docs).toHaveLength(8);
    await value("topics:allow", true);
    expect(await call("topics:rename", money[0]!.id, "About Cities")).toEqual({ ok: false, error: 'There is already a folder called "About Cities". Merge the two instead.' });
    await value("topics:allow", false);
    expect((await value<TopicsView>("topics:rename", money[0]!.id, "About Cities")).topics.map((t) => [t.name, t.docs.length])).toEqual([["About Cities", 15]]);
  });

  it("puts nothing of the reader's in a folder of the AI's that is out of sight", async () => {
    await start(await stocked(15));
    await value("topics:allow", true);
    const sorted = await value<TopicsView>("topics:sort");
    const [cities, money] = sorted.topics.map((t) => t.id);
    const doc = sorted.topics[0]!.docs[0];
    const mine = (await value<TopicsView>("topics:move", [doc], { name: "Mine" })).topics.find((t) => t.name === "Mine")!.id;
    await value("topics:allow", false);
    const none = { ok: false, error: "There is no such folder." };
    expect(await call("topics:merge", mine, money)).toEqual(none);
    expect(await call("topics:move", [doc], { id: cities })).toEqual(none);
    expect((await value<TopicsView>("topics:get")).topics.map((t) => [t.name, t.docs.length])).toEqual([["About Cities", 7], ["About Money", 7], ["Mine", 1]]);
    await value("topics:allow", true);
    expect((await value<TopicsView>("topics:merge", mine, cities)).topics.map((t) => [t.name, t.docs.length])).toEqual([["About Cities", 8], ["About Money", 7]]);
  });

  it("takes only a colour there is for a book or a topic", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const { id } = await value<DocSummary>("library:add");
    await value("doc:setCover", id, 11);
    expect((await value<DocSummary[]>("library:list"))[0]!.cover).toBe(11);
    const not = { ok: false, error: "The app does not have that colour." };
    for (const cover of [12, -1, 1.5, "3", "mixed", undefined]) expect(await call("doc:setCover", id, cover)).toEqual(not);
    const { topics } = await value<TopicsView>("topics:move", [id], { name: "Pairs" });
    expect((await value<TopicsView>("topics:setCover", topics[0]!.id, 6)).topics[0]!.cover).toBe(6);
    for (const cover of [12, null, "red", "mixed"]) expect(await call("topics:setCover", topics[0]!.id, cover)).toEqual(not);
  });
});

describe("what was read", () => {
  it("is kept by day as the pages come, and told with how much that was", async () => {
    let now = new Date(2026, 11, 23, 22);
    await start(join(tmp, "lib"), () => now);
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    await value("reading:read", doc.id, [1]);
    now = new Date(2026, 11, 24, 9);
    await value("reading:read", doc.id, [1, 2]);
    const s = await value<ReadingSummary>("reading:summary");
    expect([s.today, s.days.map((d) => d.day), s.documents, s.questions, s.words > 0]).toEqual(["2026-12-24", ["2026-12-23", "2026-12-24"], 1, 0, true]);
    expect(JSON.parse(await readFile(join(tmp, "lib", "reading.json"), "utf8")).days).toEqual({ "2026-12-23": { [doc.id]: [1] }, "2026-12-24": { [doc.id]: [1, 2] } });
  });

  it("is refused of pages the document has not, and where there is no library", async () => {
    await start(join(tmp, "lib"));
    host.pdf = fx("two-pages.pdf");
    const doc = await value<{ id: string }>("library:add");
    expect(await call("reading:read", doc.id, [9])).toEqual({ ok: false, error: "The document has no page 9." });
    for (const pages of ["1", null, [1, "2"], [undefined], {}]) expect((await call("reading:read", doc.id, pages)).ok).toBe(false);
    expect((await value<ReadingSummary>("reading:summary")).days).toEqual([]);
    handlers = new Map();
    await start(null);
    expect((await call("reading:read", doc.id, [1])).ok).toBe(false);
    expect((await call("reading:summary")).ok).toBe(false);
  });

  it("is saved as a picture where the reader says, and nothing that is no picture is", async () => {
    await start(join(tmp, "lib"), () => new Date(2026, 11, 24, 9));
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    expect(await value("reading:savePicture", png)).toBeNull();
    host.saveTo = join(tmp, "Mine.png");
    expect(await value("reading:savePicture", png)).toBe("Mine.png");
    expect(new Uint8Array(await readFile(host.saveTo))).toEqual(png);
    expect(host.offered).toEqual([["Aristolearning, 2026-12-24.png", "png"], ["Aristolearning, 2026-12-24.png", "png"]]);
    await value("outside:showSaved");
    expect(host.shown).toEqual([join(tmp, "Mine.png")]);
    host.saveTo = join(tmp, "Not.png");
    for (const not of [new Uint8Array([1, 2, 3]), new Uint8Array(0), "png", null, Array.from(png)]) expect(await call("reading:savePicture", not)).toEqual({ ok: false, error: "That is not something that can be exported." });
    await expect(readFile(host.saveTo)).rejects.toThrow("ENOENT");
  });
});
