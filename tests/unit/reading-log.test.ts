import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Collections } from "../../src/core/collections";
import { Library } from "../../src/core/library";
import { Readings } from "../../src/core/reading-log";
import { loadCollection, loadRecord, saveRecord } from "../../src/core/record";
import { amountOf } from "../../src/shared/readings";
import type { Question } from "../../src/shared/types";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const at = (day: number, hour = 10, minute = 0) => new Date(2026, 11, day, hour, minute);
const asked = (n: number, when: Date): Question => ({ n, anchor: null, turns: [{ question: `Question ${n}?`, answer: "An answer.", status: "done", provider: "fake", asked: when.toISOString() }] });

let tmp: string;
let lib: Library;
let cols: Collections;
let readings: Readings;
let doc: string;
const kept = () => join(tmp, "lib", "reading.json");

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "reading-log-"));
  await mkdir(join(tmp, "lib"));
  lib = new Library(join(tmp, "lib"));
  cols = new Collections(lib);
  readings = new Readings(lib, cols);
  doc = (await lib.add(fx("two-pages.pdf"), at(1, 9))).id;
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("the pages that were read", () => {
  it("are kept in the library's folder by day, with how much is on each", async () => {
    await readings.read(doc, [2, 1], at(24));
    await readings.read(doc, [2], at(24, 23, 59));
    await readings.read(doc, [2], at(25, 0, 1));
    const pages = (await lib.pages(doc))!.map((text) => amountOf(text));
    expect(pages.every((a) => a.words > 0)).toBe(true);
    expect(JSON.parse(await readFile(kept(), "utf8"))).toEqual({
      version: 1,
      days: { "2026-12-24": { [doc]: [1, 2] }, "2026-12-25": { [doc]: [2] } },
      pages: { [doc]: { 1: [pages[0]!.words, pages[0]!.chars], 2: [pages[1]!.words, pages[1]!.chars] } },
    });
  });

  it("are refused where the document has no such page, or is not there", async () => {
    await expect(readings.read(doc, [1, 3], at(24))).rejects.toThrow("The document has no page 3.");
    await expect(readings.read(doc, [0], at(24))).rejects.toThrow("The document has no page 0.");
    await expect(readings.read(doc, [1.5], at(24))).rejects.toThrow("The document has no page 1.5.");
    await expect(readings.read("nothing", [1], at(24))).rejects.toThrow("There is no such document.");
    await expect(readFile(kept(), "utf8")).rejects.toThrow("ENOENT");
  });

  it("count though the document has no text that can be read", async () => {
    const scan = (await lib.add(fx("no-text.pdf"), at(2, 9))).id;
    await readings.read(scan, [1], at(24));
    expect(JSON.parse(await readFile(kept(), "utf8"))).toEqual({ version: 1, days: { "2026-12-24": { [scan]: [1] } }, pages: { [scan]: { 1: [0, 0] } } });
  });

  it("are all kept when they come at once", async () => {
    await Promise.all([readings.read(doc, [1], at(24)), readings.read(doc, [2], at(24)), readings.read(doc, [1], at(25))]);
    expect(JSON.parse(await readFile(kept(), "utf8")).days).toEqual({ "2026-12-24": { [doc]: [1, 2] }, "2026-12-25": { [doc]: [1] } });
  });

  it("leave a file that cannot be read as it is, and say so", async () => {
    await writeFile(kept(), "{ not json");
    await expect(readings.read(doc, [1], at(24))).rejects.toThrow(`The record file ${kept()} is not valid JSON. It was left unchanged.`);
    await expect(readings.summary(at(24))).rejects.toThrow("is not valid JSON. It was left unchanged.");
    expect(await readFile(kept(), "utf8")).toBe("{ not json");
    await writeFile(kept(), '{"version":1,"days":[]}');
    await expect(readings.read(doc, [1], at(24))).rejects.toThrow(`The record file ${kept()} is not a version 1 reading record. It was left unchanged.`);
    expect(await readFile(kept(), "utf8")).toBe('{"version":1,"days":[]}');
  });
});

describe("what has been read so far", () => {
  it("is nothing in a library where nothing was read or asked", async () => {
    expect(await readings.summary(at(24))).toEqual({ today: "2026-12-24", days: [], words: 0, chars: 0, documents: 0, questions: 0 });
  });

  it("has the days of the pages read, and those of the questions and notes there were before", async () => {
    const dir = lib.dir(doc);
    await saveRecord(dir, { ...(await loadRecord(dir)), questions: [asked(1, at(10, 15)), asked(2, at(10, 23, 30))] });
    await lib.addNote(doc, { anchor: null, boxes: [], text: "Mine." }, at(12, 8));
    // Only added: nothing says that it was read.
    await lib.add(fx("no-text.pdf"), at(2, 9));
    await readings.read(doc, [1], at(24));
    const words = amountOf((await lib.pages(doc))![0]!).words;
    expect(await readings.summary(at(24, 12))).toEqual({
      today: "2026-12-24",
      days: [
        { day: "2026-12-10", words: 0, chars: 0 },
        { day: "2026-12-12", words: 0, chars: 0 },
        { day: "2026-12-24", words, chars: 0 },
      ],
      words,
      chars: 0,
      documents: 1,
      questions: 2,
    });
  });

  it("has what was asked of a collection, which is not itself a document that is read", async () => {
    const other = (await lib.add(fx("two-pages.pdf"), at(2, 9))).id;
    const col = await cols.create("Pair", [doc, other], at(3, 9));
    const dir = cols.dir(col.id);
    await saveRecord(dir, { ...(await loadCollection(dir)), questions: [asked(1, at(11, 9))] });
    const s = await readings.summary(at(24));
    expect([s.days.map((d) => d.day), s.documents, s.questions]).toEqual([["2026-12-11"], 0, 1]);
  });

  it("still knows what was read of a document that is gone", async () => {
    await readings.read(doc, [1, 2], at(23));
    const before = await readings.summary(at(24));
    await rm(lib.dir(doc), { recursive: true });
    expect(await readings.summary(at(24))).toEqual(before);
    expect([before.documents, before.words > 0]).toEqual([1, true]);
  });

  it("passes over a document whose record cannot be read", async () => {
    await readings.read(doc, [1], at(23));
    await writeFile(join(lib.dir(doc), "record.json"), "{ not json");
    expect((await readings.summary(at(24))).days.map((d) => d.day)).toEqual(["2026-12-23"]);
  });
});
