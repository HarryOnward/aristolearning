import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collections } from "../../src/core/collections";
import { Library } from "../../src/core/library";
import { loadCollection, saveRecord } from "../../src/core/record";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const at = (h: number, m = 0) => new Date(2026, 11, 19, h, m, 0);

let tmp: string;
let lib: Library;
let cols: Collections;
let a: string;
let b: string;
let scan: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "cols-"));
  lib = new Library(tmp);
  cols = new Collections(lib);
  a = (await lib.add(fx("two-pages.pdf"), at(9, 0))).id;
  b = (await lib.add(fx("two-pages.pdf"), at(9, 1))).id;
  scan = (await lib.add(fx("no-text.pdf"), at(9, 2))).id;
  await lib.rename(a, "First paper");
  await lib.rename(b, "Second paper");
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("a collection", () => {
  it("is made from documents of the library, numbered in the order given, and kept in its own folder", async () => {
    const made = await cols.create("Attention", [b, a], at(10));
    expect(made).toMatchObject({ title: "Attention", docs: 2, books: [b, a], questions: 0 });
    const rec = JSON.parse(await readFile(join(tmp, "collections", made.id, "record.json"), "utf8"));
    expect(rec).toMatchObject({ version: 1, id: made.id, title: "Attention", sources: [{ n: 1, id: b, title: "Second paper" }, { n: 2, id: a, title: "First paper" }], questions: [] });
    expect(await readFile(join(tmp, "collections", made.id, "record.md"), "utf8")).toBe("# Attention\n\nDocuments:\n\n1. Second paper\n2. First paper\n");
  });

  it("is named after its first document when the reader gives no name", async () => {
    expect((await cols.create("  ", [a, b, scan], at(10))).title).toBe("First paper and 2 more");
    expect((await cols.create("", [a, b], at(10, 1))).title).toBe("First paper and 1 more");
  });

  it("needs two different documents that are in the library, and writes nothing otherwise", async () => {
    await expect(cols.create("One", [a], at(10))).rejects.toThrow("A collection needs at least two documents.");
    await expect(cols.create("Twice", [a, a], at(10))).rejects.toThrow("A collection needs at least two documents.");
    await expect(cols.create("Gone", [a, "nothing-here"], at(10))).rejects.toThrow(/nothing-here/);
    await expect(cols.create("Out", [a, "../x"], at(10))).rejects.toThrow(/not a document id/);
    expect(await cols.list()).toEqual([]);
  });

  it("does not show up among the library's documents", async () => {
    await cols.create("Attention", [a, b], at(10));
    expect((await lib.list()).map((d) => d.id).sort()).toEqual([a, b, scan].sort());
  });

  it("is listed newest first, with how many documents and questions it has; none when there are none", async () => {
    expect(await cols.list()).toEqual([]);
    const one = await cols.create("One", [a, b], at(10));
    const two = await cols.create("Two", [a, b, scan], at(11));
    expect(await cols.list()).toEqual([
      { id: two.id, title: "Two", added: at(11).toISOString(), docs: 3, books: [a, b, scan], questions: 0 },
      { id: one.id, title: "One", added: at(10).toISOString(), docs: 2, books: [a, b], questions: 0 },
    ]);
  });

  it("lists one whose record cannot be read as broken, and leaves the file as it is", async () => {
    const made = await cols.create("One", [a, b], at(10));
    const file = join(tmp, "collections", made.id, "record.json");
    await writeFile(file, "{ not json", "utf8");
    expect(await cols.list()).toEqual([{ id: made.id, title: made.id, added: "", docs: 0, books: [], questions: 0, broken: expect.stringContaining("not valid JSON") }]);
    expect(await readFile(file, "utf8")).toBe("{ not json");
  });

  it("is shown with each document as it is now: its name, its pages, whether it has text", async () => {
    const made = await cols.create("Mixed", [a, scan], at(10));
    await lib.rename(a, "Renamed since");
    const view = await cols.view(made.id);
    expect(view).toMatchObject({ id: made.id, title: "Mixed", questions: [] });
    expect(view.sources).toEqual([
      { n: 1, id: a, title: "Renamed since", pages: 2, hasText: true },
      { n: 2, id: scan, title: expect.any(String), pages: 1, hasText: false },
    ]);
  });

  it("marks a document that is no longer in the library as missing, under the name it had", async () => {
    const made = await cols.create("Pair", [a, b], at(10));
    await rm(lib.dir(b), { recursive: true });
    expect((await cols.view(made.id)).sources[1]).toEqual({ n: 2, id: b, title: "Second paper", pages: 0, hasText: false, missing: true });
  });

  it("is found by its name, and by what was asked and answered there", async () => {
    const made = await cols.create("Attention", [a, b], at(10));
    const dir = join(tmp, "collections", made.id);
    await saveRecord(dir, { ...(await loadCollection(dir)), questions: [{ n: 1, anchor: null, turns: [{ question: "Do they agree?", answer: "Only on the council.", status: "done", provider: "p", asked: "1" }] }] });
    expect(await cols.search("attention")).toEqual([{ id: made.id, collection: true, inTitle: true }]);
    expect(await cols.search("council")).toEqual([{ id: made.id, collection: true, inTitle: false, in: "answer", asked: { n: 1, i: 0 }, snippet: "Only on the council." }]);
    expect(await cols.search("first paper")).toEqual([]);
    expect(await cols.search(" ")).toEqual([]);
  });

  it("finds words of an answer across what the answer stresses, and shows them without its marks", async () => {
    const made = await cols.create("Attention", [a, b], at(10));
    const dir = join(tmp, "collections", made.id);
    await saveRecord(dir, { ...(await loadCollection(dir)), questions: [{ n: 1, anchor: null, turns: [{ question: "Do they agree?", answer: "Only on the **town council** of 1921.", status: "done", provider: "p", asked: "1" }] }] });
    expect(await cols.search("council of 1921")).toEqual([{ id: made.id, collection: true, inTitle: false, in: "answer", asked: { n: 1, i: 0 }, snippet: "Only on the town council of 1921." }]);
  });

  it("can be renamed", async () => {
    const made = await cols.create("Old", [a, b], at(10));
    expect(await cols.rename(made.id, "  New   name ")).toBe("New name");
    expect((await cols.view(made.id)).title).toBe("New name");
    await expect(cols.rename(made.id, "   ")).rejects.toThrow("A collection needs a name.");
  });

  it("takes more documents, each under the next number, and takes none twice", async () => {
    const made = await cols.create("Pair", [a, b], at(10));
    const view = await cols.addDocs(made.id, [b, scan]);
    expect(view.sources.map((s) => [s.n, s.id])).toEqual([[1, a], [2, b], [3, scan]]);
    await expect(cols.addDocs(made.id, ["nothing-here"])).rejects.toThrow(/nothing-here/);
  });

  it("keeps a removed document's number, so that earlier answers still point at the right document", async () => {
    const made = await cols.create("Three", [a, b, scan], at(10));
    const after = await cols.removeSource(made.id, 2);
    expect(after.sources.map((s) => [s.n, s.removed ?? false])).toEqual([[1, false], [2, true], [3, false]]);
    expect((await cols.list())[0]!.docs).toBe(2);
    // The documents themselves are untouched.
    expect((await lib.list()).length).toBe(3);
    // Put back, it is the same document under the same number; a new one never takes a number that was used.
    const back = await cols.addDocs(made.id, [b]);
    expect(back.sources.map((s) => [s.n, s.id, s.removed ?? false])).toEqual([[1, a, false], [2, b, false], [3, scan, false]]);
    await expect(cols.removeSource(made.id, 9)).rejects.toThrow("This collection has no document 9.");
  });

  it("drops its suggested questions when its documents change: they were about the ones it had", async () => {
    const made = await cols.create("Pair", [a, b], at(10));
    const dir = cols.dir(made.id);
    const starters = { questions: ["How do they differ?"], provider: "fake", made: at(10).toISOString() };
    const suggest = async () => saveRecord(dir, { ...(await loadCollection(dir)), starters });
    await suggest();
    expect((await cols.view(made.id)).starters).toEqual(starters);
    await cols.addDocs(made.id, [b]); // already in it: nothing changes
    expect((await cols.view(made.id)).starters).toEqual(starters);
    expect((await cols.addDocs(made.id, [scan])).starters).toBeUndefined();
    await suggest();
    expect((await cols.removeSource(made.id, 3)).starters).toBeUndefined();
    await suggest();
    await cols.addDocs(made.id, [scan]); // put back
    expect((await loadCollection(dir)).starters).toBeUndefined();
  });

  it("gives, for asking, the documents that are in it now, with where each one's text is", async () => {
    const made = await cols.create("Three", [a, b, scan], at(10));
    await cols.removeSource(made.id, 2);
    await lib.rename(a, "Renamed since");
    const { rec, sources } = await cols.forAsking(made.id);
    expect(sources).toEqual([
      { n: 1, title: "Renamed since", pages: 2, textFile: join(lib.dir(a), "text.txt"), dir: lib.dir(a) },
      { n: 3, title: expect.any(String), pages: 1, textFile: null, dir: lib.dir(scan) },
    ]);
    // The names kept in the record are brought up to date, for the Markdown copy.
    expect(rec.sources[0]!.title).toBe("Renamed since");
  });

  it("refuses an id that could lead out of the library", () => {
    for (const id of ["", ".", "..", "a/b", "a\\b"]) expect(() => cols.dir(id)).toThrow(/not a collection id/);
  });

  it("keeps nothing but collections in its folder", async () => {
    await cols.create("Pair", [a, b], at(10));
    expect((await readdir(join(tmp, "collections"))).length).toBe(1);
  });
});
