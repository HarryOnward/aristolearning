import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { Library, folderName } from "../../src/core/library";
import { loadRecord, saveRecord } from "../../src/core/record";
import { loadSettings, saveSettings } from "../../src/core/settings";

/** A one-page PDF with the given lines (text and size), top to bottom, and optionally a stored title. */
async function pdf(spec: { stored?: string; lines: [string, number][] }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (spec.stored) doc.setTitle(spec.stored);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  let y = 700;
  for (const [text, size] of spec.lines) {
    page.drawText(text, { x: 72, y, size, font });
    y -= size * 1.3;
  }
  return doc.save();
}

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const t = new Date(2026, 11, 18, 9, 30, 0);

let tmp: string;
let lib: Library;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "library-"));
  await mkdir(join(tmp, "lib"));
  lib = new Library(join(tmp, "lib"));
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("folderName", () => {
  it("replaces characters a file system may refuse and keeps the rest", () => {
    expect(folderName("注意力机制: 综述")).toBe("注意力机制- 综述");
    expect(folderName('a/b\\c:d*e?f"g<h>i|j\u0000k')).toBe("a-b-c-d-e-f-g-h-i-j-k");
  });

  it("cuts a long name to 60 characters", () => {
    expect(folderName("x".repeat(80))).toBe("x".repeat(60));
  });

  it("does not return an empty or dot-only name", () => {
    expect(folderName("")).toBe("document");
    expect(folderName("..")).toBe("document");
  });
});

describe("Library.add", () => {
  it("adds a document and lists it", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    expect(s).toMatchObject({ id: "20261218-093000-two-pages", title: "two-pages", questions: 0 });
    const rec = await loadRecord(lib.dir(s.id));
    expect(rec).toMatchObject({ version: 1, id: s.id, title: "two-pages", pages: 2, hasText: true, questions: [], added: t.toISOString() });
    expect((await readdir(lib.dir(s.id))).sort()).toEqual(["pages.json", "record.json", "record.md", "source.pdf", "text.txt"]);
    expect(await readFile(join(lib.dir(s.id), "text.txt"), "utf8")).toBe("=== Page 1 ===\nAlpha page one\n\n=== Page 2 ===\nBeta page two\n");
    expect(await lib.pageText(s.id, 2)).toBe("Beta page two");
    expect(await lib.pageText(s.id, 3)).toBeNull();
    expect(await lib.pageText(s.id, 0)).toBeNull();
    expect(await lib.list()).toEqual([s]);
  });

  it("keeps non-Latin names and separates duplicates", async () => {
    const p = join(tmp, "注意力机制 综述.pdf");
    await copyFile(fx("two-pages.pdf"), p);
    const a = await lib.add(p, t);
    const b = await lib.add(p, t);
    expect(a).toMatchObject({ id: "20261218-093000-注意力机制 综述", title: "注意力机制 综述" });
    expect(b.id).toBe("20261218-093000-注意力机制 综述-2");
    expect((await lib.add(p, t)).id).toBe("20261218-093000-注意力机制 综述-3");
  });

  it("names a document by the title printed on its first page, not by its file name", async () => {
    const p = join(tmp, "1706.03762v7.pdf");
    await writeFile(p, await pdf({ lines: [["Attention Is All You Need", 24], ["The dominant sequence transduction models are based on recurrent networks.", 10]] }));
    const s = await lib.add(p, t);
    expect(s).toMatchObject({ id: "20261218-093000-Attention Is All You Need", title: "Attention Is All You Need" });
    expect((await loadRecord(lib.dir(s.id))).title).toBe("Attention Is All You Need");
  });

  it("uses the title stored in the file when the first page bears it out", async () => {
    const p = join(tmp, "scan.pdf");
    await writeFile(p, await pdf({ stored: "Attention is all you need", lines: [["Attention Is All", 24], ["You Need", 24], ["Body text follows here in a smaller size.", 10]] }));
    expect((await lib.add(p, t)).title).toBe("Attention is all you need");
  });

  it("marks a scan as having no text", async () => {
    const s = await lib.add(fx("no-text.pdf"), t);
    expect((await loadRecord(lib.dir(s.id))).hasText).toBe(false);
  });

  it("says what is the matter with a PDF that is empty or that asks for a password", async () => {
    const p = join(tmp, "notes.pdf");
    await writeFile(p, "");
    await expect(lib.add(p, t)).rejects.toThrow('"notes.pdf" is empty.');
    await expect(lib.add(fx("locked.pdf"), t)).rejects.toThrow('"locked.pdf" is protected by a password. Save a copy without one, and add that.');
    expect(await readdir(join(tmp, "lib"))).toEqual([]);
  });

  it("refuses a file that is not a PDF and leaves no folder behind", async () => {
    const p = join(tmp, "notes.pdf");
    await writeFile(p, "these are not the bytes of a PDF");
    await expect(lib.add(p, t)).rejects.toThrow(/could not be read as a PDF/);
    expect(await readdir(join(tmp, "lib"))).toEqual([]);
    expect(await lib.list()).toEqual([]);
  });
});

describe("where a document's name comes from", () => {
  const titled = async () => {
    const p = join(tmp, "1706.03762v7.pdf");
    await writeFile(p, await pdf({ lines: [["Attention Is All You Need", 24], ["The dominant sequence transduction models are based on recurrent networks.", 10]] }));
    return p;
  };
  /** Puts a document back to how the app kept it before it named documents itself: called by its file's name, and nothing said about why. */
  const asKeptBefore = async (id: string, fileTitle: string) => {
    const file = join(lib.dir(id), "record.json");
    const { titleSource: _s, file: _f, ...old } = JSON.parse(await readFile(file, "utf8"));
    await writeFile(file, JSON.stringify({ ...old, title: fileTitle }));
  };

  it("is recorded with the document, along with the name of the PDF it was made from", async () => {
    const a = await lib.add(await titled(), t);
    expect(a).toMatchObject({ title: "Attention Is All You Need", file: "1706.03762v7.pdf" });
    expect(await loadRecord(lib.dir(a.id))).toMatchObject({ titleSource: "pdf", file: "1706.03762v7.pdf" });
    const b = await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 19));
    expect(await loadRecord(lib.dir(b.id))).toMatchObject({ title: "two-pages", titleSource: "file", file: "two-pages.pdf" });
    expect((await lib.list()).map((d) => d.file)).toEqual(["two-pages.pdf", "1706.03762v7.pdf"]);
  });

  it("gives a document added before the app named documents its own title, once, keeping its file's name and its folder", async () => {
    const s = await lib.add(await titled(), t);
    await asKeptBefore(s.id, "1706.03762v7");
    expect(await lib.list()).toMatchObject([{ id: s.id, title: "Attention Is All You Need", file: "1706.03762v7.pdf" }]);
    expect(await loadRecord(lib.dir(s.id))).toMatchObject({ title: "Attention Is All You Need", titleSource: "pdf", file: "1706.03762v7.pdf" });
    expect(await readdir(join(tmp, "lib"))).toEqual([s.id]);
  });

  it("leaves such a document called by its file's name when its PDF offers nothing better, and does not ask the PDF again", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await asKeptBefore(s.id, "two-pages");
    expect((await lib.list())[0]).toMatchObject({ title: "two-pages" });
    expect((await loadRecord(lib.dir(s.id))).titleSource).toBe("file");
    await rm(join(lib.dir(s.id), "source.pdf"));
    expect((await lib.list())[0]).toMatchObject({ title: "two-pages" });
  });

  it("never replaces a name the reader gave", async () => {
    const s = await lib.add(await titled(), t);
    expect(await lib.rename(s.id, "My copy of the transformer paper")).toBe("My copy of the transformer paper");
    expect(await loadRecord(lib.dir(s.id))).toMatchObject({ titleSource: "reader", file: "1706.03762v7.pdf" });
    expect((await lib.list())[0]!.title).toBe("My copy of the transformer paper");
  });

  it("still lists a document from before whose PDF has gone, under the name it had", async () => {
    const s = await lib.add(await titled(), t);
    await asKeptBefore(s.id, "1706.03762v7");
    await rm(join(lib.dir(s.id), "source.pdf"));
    expect(await lib.list()).toMatchObject([{ id: s.id, title: "1706.03762v7" }]);
    expect((await lib.list())[0]!.broken).toBeUndefined();
  });
});

describe("the reader's notes on a document", () => {
  const passage = { anchor: { page: 1, quote: "Alpha" }, boxes: [{ page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.02 }], text: "The first word." };

  it("are kept with the document, in its record and in the copy any editor can open", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    const note = await lib.addNote(s.id, passage, new Date("2026-12-18T10:00:00Z"));
    expect(note).toEqual({ id: 1, ...passage, made: "2026-12-18T10:00:00.000Z" });
    expect((await loadRecord(lib.dir(s.id))).notes).toEqual([note]);
    expect(await readFile(join(lib.dir(s.id), "record.md"), "utf8")).toContain('> p. 1: "Alpha"\n\nThe first word.');
  });

  it("have the sentence a marked word stands in, and none for a longer passage", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await writeFile(join(lib.dir(s.id), "pages.json"), JSON.stringify(["The crumb is soft at first. After a day the crumb gets firm."]));
    const marked = (quote: string, nth?: number) => lib.addNote(s.id, { anchor: { page: 1, quote }, boxes: [], text: "", ...(nth === undefined ? {} : { nth }) }, t);
    expect(await marked("crumb", 1)).toMatchObject({ sentence: "After a day the crumb gets firm." });
    expect("nth" in (await marked("crumb", 1))).toBe(false);
    expect("sentence" in (await marked("After a day the crumb gets"))).toBe(false);
    expect(await readFile(join(lib.dir(s.id), "record.md"), "utf8")).toContain('> p. 1: "crumb", in "After a day the crumb gets firm."');
  });

  it("can be taken away again", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await lib.addNote(s.id, passage, t);
    await lib.removeNote(s.id, 1);
    expect((await loadRecord(lib.dir(s.id))).notes).toEqual([]);
    await expect(lib.removeNote(s.id, 1)).rejects.toThrow("This document has no note 1.");
  });

  it("can be put back after that, as they were and where they were, under another number if theirs has been given away", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    const first = await lib.addNote(s.id, passage, t);
    const second = await lib.addNote(s.id, { ...passage, text: "The second." }, new Date("2026-12-18T11:00:00Z"));
    await lib.removeNote(s.id, 1);
    expect(await lib.restoreNote(s.id, 1)).toEqual(first);
    expect((await loadRecord(lib.dir(s.id))).notes).toEqual([first, second]);
    await expect(lib.restoreNote(s.id, 1)).rejects.toThrow("There is no removed note 1 to put back.");

    await lib.removeNote(s.id, 2);
    const other = await lib.addNote(s.id, passage, t);
    expect(other.id).toBe(2);
    expect(await lib.restoreNote(s.id, 2)).toEqual({ ...second, id: 3 });
    expect((await loadRecord(lib.dir(s.id))).notes).toEqual([first, other, { ...second, id: 3 }]);
  });

  it("can have their words changed, in the record and in the copy any editor can open", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    const made = await lib.addNote(s.id, passage, t);
    const changed = await lib.editNote(s.id, 1, { text: " The first word of all. " });
    expect(changed).toEqual({ ...made, text: "The first word of all." });
    expect((await loadRecord(lib.dir(s.id))).notes).toEqual([changed]);
    expect(await readFile(join(lib.dir(s.id), "record.md"), "utf8")).toContain('> p. 1: "Alpha"\n\nThe first word of all.');
    expect((await lib.editNote(s.id, 1, { color: "purple" })).color).toBe("purple");
    expect((await loadRecord(lib.dir(s.id))).notes![0]).toMatchObject({ color: "purple", text: "The first word of all." });
    await expect(lib.editNote(s.id, 9, { text: "x" })).rejects.toThrow("This document has no note 9.");
  });

  it("are written out as a notebook", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await lib.addNote(s.id, passage, t);
    expect(await lib.notebook(s.id)).toBe('# two-pages\n\n*two-pages.pdf*\n\n## Highlights\n\n> p. 1: "Alpha"\n\n**Note:** The first word.\n');
    // Under the sections that the page has found in it, where it has.
    expect(await lib.notebook(s.id, [{ title: "The first", page: 1, y: 0 }])).toContain('\n\n## The first\n\n> p. 1: "Alpha"\n\n**Note:** The first word.\n');
  });

  it("are all kept when several are made at once", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await Promise.all([1, 2, 3, 4, 5].map((i) => lib.addNote(s.id, { anchor: null, boxes: [], text: `Note ${i}` }, t)));
    expect((await loadRecord(lib.dir(s.id))).notes!.map((n) => n.id).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("Library.rename", () => {
  it("changes the title the reader sees and nothing else", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    expect(await lib.rename(s.id, "  A better   name ")).toBe("A better name");
    expect(await lib.list()).toMatchObject([{ id: s.id, title: "A better name" }]);
    expect(await readdir(join(tmp, "lib"))).toEqual([s.id]);
  });
  it("refuses an empty name and keeps the old one", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await expect(lib.rename(s.id, "   ")).rejects.toThrow("A document needs a name.");
    expect((await lib.list())[0]!.title).toBe("two-pages");
  });
});

describe("Library.search", () => {
  it("finds documents by a word in the title or in the text, those found by title first", async () => {
    const titled = join(tmp, "x.pdf");
    await writeFile(titled, await pdf({ lines: [["Alpha Waves in Sleep", 24], ["A study of slow oscillations during the night.", 10]] }));
    const older = await lib.add(fx("two-pages.pdf"), t);
    const newer = await lib.add(titled, new Date(2026, 11, 19, 8, 0, 0));
    await lib.add(fx("no-text.pdf"), new Date(2026, 11, 20, 8, 0, 0));

    expect(await lib.search("alpha")).toEqual([
      { id: newer.id, inTitle: true },
      { id: older.id, inTitle: false, page: 1, snippet: expect.stringContaining("Alpha page one"), words: "alpha" },
    ]);
    expect(await lib.search("beta")).toMatchObject([{ id: older.id, page: 2 }]);
    expect(await lib.search("oscillations sleep")).toMatchObject([{ id: newer.id, inTitle: false, page: 1 }]);
    expect(await lib.search("nowhere")).toEqual([]);
    expect(await lib.search("  ")).toEqual([]);
  });

  it("finds a document by what was asked, answered and noted there, when its own text has not the words", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    const dir = join(tmp, "lib", s.id);
    const rec = await loadRecord(dir);
    const turn = { status: "done" as const, provider: "p", asked: "2026-12-19T08:00:00.000Z" };
    await saveRecord(dir, {
      ...rec,
      questions: [{ n: 4, anchor: { page: 2, quote: "Beta" }, turns: [{ ...turn, question: "What is it?", answer: "Two pages." }, { ...turn, question: "What should a council do?", answer: "Plant in clusters." }] }],
      notes: [{ id: 1, anchor: { page: 1, quote: "Alpha" }, boxes: [], text: "Ask Tomas about ozone", made: turn.asked }],
    });
    expect(await lib.search("council")).toEqual([{ id: s.id, inTitle: false, in: "question", asked: { n: 4, i: 1 }, page: 2, snippet: "What should a council do?" }]);
    expect(await lib.search("clusters plant")).toMatchObject([{ in: "answer", asked: { n: 4, i: 1 }, snippet: "Plant in clusters." }]);
    expect(await lib.search("ozone")).toEqual([{ id: s.id, inTitle: false, in: "note", note: 1, page: 1, snippet: "Ask Tomas about ozone" }]);
    // What the document says itself comes first.
    expect(await lib.search("alpha")).toMatchObject([{ words: "alpha", page: 1 }]);
  });

  it("finds a document by the name the reader gave it", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await lib.rename(s.id, "Greek letters");
    expect(await lib.search("greek")).toEqual([{ id: s.id, inTitle: true }]);
  });
});

describe("Library.list", () => {
  it("lists newest first", async () => {
    const older = await lib.add(fx("two-pages.pdf"), t);
    const newer = await lib.add(fx("no-text.pdf"), new Date(2026, 11, 19, 8, 0, 0));
    expect((await lib.list()).map((s) => s.id)).toEqual([newer.id, older.id]);
  });

  it("counts what was asked about an answer among the questions", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    const file = join(lib.dir(s.id), "record.json");
    const turn = { question: "Why?", answer: "So.", status: "done", provider: "fake", asked: t.toISOString() };
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), questions: [{ n: 1, anchor: null, turns: [turn, turn] }, { n: 2, anchor: null, turns: [turn] }] }));
    expect((await lib.list())[0]).toMatchObject({ questions: 3 });
  });

  it("lists a broken folder as broken", async () => {
    const s = await lib.add(fx("two-pages.pdf"), t);
    await writeFile(join(lib.dir(s.id), "record.json"), "oops");
    const [entry] = await lib.list();
    expect(entry).toMatchObject({ id: s.id, questions: 0 });
    expect(entry!.broken).toMatch(/record/i);
    expect(await readFile(join(lib.dir(s.id), "record.json"), "utf8")).toBe("oops");
  });

  it("ignores files and folders that are not documents", async () => {
    await mkdir(join(tmp, "lib", "holiday photos"));
    await writeFile(join(tmp, "lib", "notes.txt"), "x");
    expect(await lib.list()).toEqual([]);
  });

  it("is empty for an empty folder", async () => {
    expect(await lib.list()).toEqual([]);
  });

  it("says the folder cannot be found, rather than looking empty, when it has gone", async () => {
    await lib.add(fx("two-pages.pdf"), t);
    await rename(join(tmp, "lib"), join(tmp, "moved"));
    await expect(lib.list()).rejects.toThrow(`The library folder ${join(tmp, "lib")} cannot be found. It may have been moved or renamed, or be on a drive that is not connected.`);
  });

  it("does not quietly recreate a library folder that has gone", async () => {
    await rename(join(tmp, "lib"), join(tmp, "moved"));
    await expect(lib.add(fx("two-pages.pdf"), t)).rejects.toThrow(/cannot be found/);
    expect((await readdir(tmp)).sort()).toEqual(["moved"]);
  });
});

describe("Library.dir", () => {
  it.each(["../outside", "a/b", "a\\b", "", ".", ".."])("refuses %j as a document id", (id) => {
    expect(() => lib.dir(id)).toThrow(/not a document id/);
  });
});

describe("settings", () => {
  it("starts with no library folder and remembers the one chosen", async () => {
    const file = join(tmp, "nested", "settings.json");
    expect(await loadSettings(file)).toEqual({ libraryRoot: null, placeQuestions: true, sortTopics: null, provider: null, asks: null, language: null, models: {}, translateTo: null });
    await saveSettings(file, { libraryRoot: "/somewhere" });
    expect(await loadSettings(file)).toEqual({ libraryRoot: "/somewhere", placeQuestions: true, sortTopics: null, provider: null, asks: null, language: null, models: {}, translateTo: null });
  });

  it("changes one setting without losing the others", async () => {
    const file = join(tmp, "settings.json");
    await saveSettings(file, { libraryRoot: "/somewhere" });
    await saveSettings(file, { placeQuestions: false });
    expect(await loadSettings(file)).toEqual({ libraryRoot: "/somewhere", placeQuestions: false, sortTopics: null, provider: null, asks: null, language: null, models: {}, translateTo: null });
  });

  it("keeps each of two choices made at once, and sets a damaged file aside instead of writing over it", async () => {
    const at = join(await mkdtemp(join(tmpdir(), "settings-")), "settings.json");
    await saveSettings(at, { libraryRoot: "/somewhere", placeQuestions: false });
    await Promise.all([saveSettings(at, { sortTopics: true }), saveSettings(at, { provider: "codex" }), saveSettings(at, { asks: "zh" })]);
    expect(await loadSettings(at)).toEqual({ libraryRoot: "/somewhere", placeQuestions: false, sortTopics: true, provider: "codex", asks: "zh", language: null, models: {}, translateTo: null });
    await writeFile(at, '{ "libraryRoot": "/some');
    await saveSettings(at, { provider: "codex" });
    expect(await readFile(`${at}.damaged`, "utf8")).toBe('{ "libraryRoot": "/some');
    expect((await loadSettings(at)).provider).toBe("codex");
  });

  it("remembers the language translations are made into, and takes nothing for one that is none", async () => {
    const file = join(tmp, "settings.json");
    await saveSettings(file, { translateTo: "ja" });
    await saveSettings(file, { language: "de" });
    expect(await loadSettings(file)).toMatchObject({ language: "de", translateTo: "ja" });
    await writeFile(file, JSON.stringify({ translateTo: "../x" }));
    expect((await loadSettings(file)).translateTo).toBeNull();
  });

  it("falls back to no library folder when the settings file is unreadable", async () => {
    const file = join(tmp, "settings.json");
    await writeFile(file, "{ nope");
    expect(await loadSettings(file)).toEqual({ libraryRoot: null, placeQuestions: true, sortTopics: null, provider: null, asks: null, language: null, models: {}, translateTo: null });
  });

  it("keeps the colour the reader chose for a book, until they leave it to the app again", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cover-"));
    const lib = new Library(dir);
    const { id } = await lib.add(fx("two-pages.pdf"), new Date(2026, 11, 22, 9));
    expect((await lib.list())[0]!.cover).toBeUndefined();
    await lib.setCover(id, 0);
    expect((await lib.list())[0]!.cover).toBe(0);
    await lib.setCover(id, null);
    expect((await lib.list())[0]!.cover).toBeUndefined();
    await rm(dir, { recursive: true });
  });
});
