import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addFollowUp, addNote, addQuestion, editNote, loadRecord, patchLastTurn, removeNote, removeQuestion, restoreQuestion, reword, saveRecord, setStandings } from "../../src/core/record";
import { briefly } from "../../src/shared/map";
import type { DocRecord } from "../../src/shared/types";

const now = new Date("2026-12-18T09:30:00Z");
const empty: DocRecord = { version: 1, id: "doc", title: "Doc", added: now.toISOString(), pages: 2, hasText: true, questions: [] };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "record-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("loadRecord", () => {
  it("refuses a corrupt file and leaves it untouched", async () => {
    await writeFile(join(dir, "record.json"), "{ not json");
    await expect(loadRecord(dir)).rejects.toMatchObject({ name: "RecordError", code: "corrupt" });
    expect(await readFile(join(dir, "record.json"), "utf8")).toBe("{ not json");
  });

  it("reports a missing file as missing", async () => {
    await expect(loadRecord(dir)).rejects.toMatchObject({ name: "RecordError", code: "missing" });
  });

  it.each([
    ["no version", { ...empty, version: undefined }],
    ["a later version", { ...empty, version: 2 }],
    ["questions that are not a list", { ...empty, questions: {} }],
    ["a bare list", []],
    ["null", null],
  ])("treats valid JSON with %s as corrupt", async (_label, value) => {
    const text = JSON.stringify(value);
    await writeFile(join(dir, "record.json"), text);
    await expect(loadRecord(dir)).rejects.toMatchObject({ code: "corrupt" });
    expect(await readFile(join(dir, "record.json"), "utf8")).toBe(text);
  });
});

describe("editing a record", () => {
  it("numbers questions from the highest n", () => {
    const a = addQuestion(empty, null, "First?", "fake", now);
    const b = addQuestion(a.rec, { page: 2, quote: "q" }, "Second?", "fake", now);
    expect([a.n, b.n]).toEqual([1, 2]);
    expect(b.rec.questions[1]!.turns[0]).toMatchObject({ question: "Second?", answer: "", status: "stopped", provider: "fake", asked: now.toISOString() });
    expect(b.rec.questions[1]!.anchor).toEqual({ page: 2, quote: "q" });
  });

  it("keeps where a question stands: the boxes of its passage, or, with no passage, the place that was being read", () => {
    const boxes = [{ page: 2, x: 0.1, y: 0.4, w: 0.3, h: 0.02 }];
    const a = addQuestion(empty, { page: 2, quote: "q" }, "First?", "fake", now, { boxes });
    expect(a.rec.questions[0]).toMatchObject({ n: 1, boxes });
    expect(a.rec.questions[0]).not.toHaveProperty("at");
    const b = addQuestion(a.rec, null, "Second?", "fake", now, { at: { page: 3, y: 0.25 } });
    expect(b.rec.questions[1]).toMatchObject({ n: 2, at: { page: 3, y: 0.25 } });
    expect(b.rec.questions[1]).not.toHaveProperty("boxes");
  });

  it("marks a question the app suggested, and no other", () => {
    const a = addQuestion(empty, null, "Suggested?", "fake", now, { suggested: true });
    const b = addQuestion(a.rec, null, "Mine?", "fake", now);
    expect(b.rec.questions.map((q) => q.suggested)).toEqual([true, undefined]);
  });

  it("does not reuse a number after a gap", () => {
    const withGap: DocRecord = { ...empty, questions: [{ n: 7, anchor: null, turns: [] }] };
    expect(addQuestion(withGap, null, "Next?", "fake", now).n).toBe(8);
  });

  it("leaves the record it was given unchanged", () => {
    const a = addQuestion(empty, null, "First?", "fake", now);
    patchLastTurn(a.rec, 1, { answer: "x" });
    addFollowUp(a.rec, 1, "More?", "fake", now);
    expect(empty.questions).toHaveLength(0);
    expect(a.rec.questions[0]!.turns).toHaveLength(1);
    expect(a.rec.questions[0]!.turns[0]!.answer).toBe("");
  });

  it("adds a follow-up inside its question", () => {
    const a = addQuestion(empty, null, "First?", "fake", now);
    const b = addFollowUp(a.rec, 1, "More?", "other", now);
    expect(b.questions).toHaveLength(1);
    expect(b.questions[0]!.turns.map((t) => [t.question, t.status, t.provider])).toEqual([
      ["First?", "stopped", "fake"],
      ["More?", "stopped", "other"],
    ]);
  });

  it("patches only the last turn of the question", () => {
    const a = addQuestion(empty, null, "First?", "fake", now);
    const b = patchLastTurn(a.rec, 1, { answer: "One.", status: "done" });
    const c = patchLastTurn(addFollowUp(b, 1, "More?", "fake", now), 1, { answer: "Half", status: "failed", error: "gone" });
    expect(c.questions[0]!.turns[0]).toMatchObject({ answer: "One.", status: "done" });
    expect(c.questions[0]!.turns[1]).toMatchObject({ answer: "Half", status: "failed", error: "gone" });
  });

  it("refuses a question number that does not exist", () => {
    expect(() => addFollowUp(empty, 3, "More?", "fake", now)).toThrow("no question 3");
    expect(() => patchLastTurn(empty, 3, { answer: "x" })).toThrow("no question 3");
  });
});

describe("the reader's own notes", () => {
  const passage = { anchor: { page: 2, quote: "scaled dot-product" }, boxes: [{ page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.02 }], text: "" };

  it("keeps the passage, where it is on the page, the reader's words and the time, numbered from the highest so far", () => {
    const a = addNote(empty, passage, now);
    expect(a.note).toEqual({ id: 1, ...passage, made: "2026-12-18T09:30:00.000Z" });
    const b = addNote(a.rec, { anchor: null, boxes: [], text: "  Read section 3 again.  " }, now);
    expect(b.note).toMatchObject({ id: 2, anchor: null, text: "Read section 3 again." });
    expect(b.rec.notes).toEqual([a.note, b.note]);
    expect(empty.notes).toBeUndefined();
    // A number below the highest is not used again after its note has gone.
    expect(addNote(removeNote(b.rec, 1), passage, now).note.id).toBe(3);
  });

  it("needs a passage or some words", () => {
    expect(() => addNote(empty, { anchor: null, boxes: [], text: "   " }, now)).toThrow("A note needs a passage or some words.");
  });

  it("changes a note's words and nothing else about it", () => {
    const { rec } = addNote(empty, passage, now);
    const out = editNote(rec, 1, { text: "  Read this twice.  " });
    expect(out.note).toEqual({ ...rec.notes![0], text: "Read this twice." });
    expect(out.rec.notes).toEqual([out.note]);
    // A highlight may lose its words and stay a highlight.
    expect(editNote(out.rec, 1, { text: " " }).note.text).toBe("");
  });

  it("keeps the colour a highlight was made in, and changes it without touching the words", () => {
    const made = addNote(empty, { ...passage, color: "green" }, now);
    expect(made.note.color).toBe("green");
    const out = editNote(made.rec, 1, { color: "blue" });
    expect(out.note).toEqual({ ...made.note, color: "blue" });
    expect(editNote(out.rec, 1, { text: "Other words." }).note).toMatchObject({ color: "blue", text: "Other words." });
    // A note on the whole document is not drawn, so it has no colour.
    expect(addNote(empty, { anchor: null, boxes: [], text: "Whole.", color: "green" }, now).note.color).toBeUndefined();
  });

  it("refuses to leave a note with neither a passage nor words, and says so when there is no such note", () => {
    const { rec } = addNote(empty, { anchor: null, boxes: [], text: "Read section 3 again." }, now);
    expect(() => editNote(rec, 1, { text: "  " })).toThrow("A note needs a passage or some words.");
    expect(() => editNote(rec, 7, { text: "x" })).toThrow("This document has no note 7.");
  });

  it("removes a note by its number, and says so when there is none", () => {
    const { rec } = addNote(empty, passage, now);
    expect(removeNote(rec, 1).notes).toEqual([]);
    expect(() => removeNote(rec, 7)).toThrow("This document has no note 7.");
  });
});

describe("taking a question away", () => {
  /** Three questions, the second with a follow-up; the third stands under that follow-up, which stands under the first. */
  const three = () => {
    let rec = addQuestion(empty, null, "One?", "fake", now).rec;
    rec = addQuestion(rec, { page: 1, quote: "Alpha" }, "Two?", "fake", now).rec;
    rec = addFollowUp(rec, 2, "And then?", "fake", now, "2");
    rec = addQuestion(rec, null, "Three?", "fake", now).rec;
    return setStandings(rec, {
      "1": { level: 0, under: null, by: "ai" },
      "2": { level: 1, under: "1", by: "ai" },
      "2.1": { level: 2, under: "2", by: "reader" },
      "3": { level: 3, under: "2.1", by: "ai" },
    });
  };
  const under = (rec: DocRecord, n: number) => rec.questions.find((q) => q.n === n)!.turns[0]!.stands;

  it("takes it away with its follow-ups and leaves the others as they were, and says so when there is none", () => {
    const { rec, removed } = removeQuestion(three(), 2);
    expect(rec.questions.map((q) => q.n)).toEqual([1, 3]);
    expect(removed.question.turns.map((t) => t.question)).toEqual(["Two?", "And then?"]);
    expect(rec.questions[0]).toEqual(three().questions[0]);
    expect(() => removeQuestion(rec, 2)).toThrow("There is no question 2 here.");
  });

  it("puts what stood under one of its answers under what that answer stood under, so that the line goes on without it", () => {
    const { rec } = removeQuestion(three(), 2);
    expect(under(rec, 3)).toEqual({ level: 3, under: "1", by: "ai" });
    expect(under(removeQuestion(three(), 1).rec, 2)).toEqual({ level: 1, under: null, by: "ai" });
  });

  it("puts it back as it was, where it was, with what stood under it under it again", () => {
    const { rec, removed } = removeQuestion(three(), 2);
    const back = restoreQuestion(rec, removed);
    expect(back.rec).toEqual(three());
    expect(back.question.n).toBe(2);
  });

  it("leaves a question that was moved meanwhile where the reader put it", () => {
    const { rec, removed } = removeQuestion(three(), 2);
    const moved = setStandings(rec, { "3": { level: 1, under: null, by: "reader" } });
    expect(under(restoreQuestion(moved, removed).rec, 3)).toEqual({ level: 1, under: null, by: "reader" });
  });

  it("gives it a new number when its own has been given to another since, and what it says of its own answers goes with it", () => {
    const { rec, removed } = removeQuestion(three(), 3);
    const later = addQuestion(rec, null, "Another?", "fake", now).rec;
    expect(later.questions.at(-1)!.n).toBe(3);
    const again = removeQuestion(setStandings(addFollowUp(three(), 3, "More?", "fake", now, "3"), { "3.1": { level: 3, under: "3", by: "ai" } }), 3);
    const back = restoreQuestion(addQuestion(again.rec, null, "Another?", "fake", now).rec, again.removed);
    expect(back.question.n).toBe(4);
    expect(back.question.turns[1]).toMatchObject({ about: "4", stands: { under: "4" } });
    expect(back.question.turns[0]!.stands).toEqual({ level: 3, under: "2.1", by: "ai" });
    expect(removed.question.n).toBe(3);
  });
});

describe("saveRecord", () => {
  it("puts a new copy in the place of the old one, so that a program that reads it meanwhile never finds it empty", async () => {
    const first = addQuestion(empty, null, "First?", "fake", now).rec;
    await saveRecord(dir, first);
    const reading = await open(join(dir, "record.md"), "r");
    const second = addQuestion(first, null, "Second?", "fake", now).rec;
    await saveRecord(dir, second);
    const read = await reading.readFile("utf8");
    expect(read).toContain("First?");
    expect(read).not.toContain("Second?");
    await reading.close();
    // Windows lets nothing take the place of a file that is open: there the copy waits for the next save.
    if (process.platform === "win32") await saveRecord(dir, second);
    expect(await readFile(join(dir, "record.md"), "utf8")).toContain("Second?");
  });

  it("saves, reloads identically, and leaves no temp file", async () => {
    const a = addQuestion(empty, null, "First?", "fake", now);
    const b = addQuestion(a.rec, { page: 2, quote: "q" }, "Second?", "fake", now);
    await saveRecord(dir, b.rec);
    expect(await loadRecord(dir)).toEqual(b.rec);
    expect((await readdir(dir)).sort()).toEqual(["record.json", "record.md"]);
    expect(await readFile(join(dir, "record.md"), "utf8")).toContain("## 2. Second?");
  });

  it("has saved what matters when the copy for reading elsewhere cannot be written, and writes that the next time it can", async () => {
    const a = addQuestion(empty, null, "First?", "fake", now);
    await mkdir(join(dir, "record.md")); // in the way, as a file held by another program is
    await saveRecord(dir, a.rec);
    expect(await loadRecord(dir)).toEqual(a.rec);
    expect((await readdir(dir)).sort()).toEqual(["record.json", "record.md"]);
    await rm(join(dir, "record.md"), { recursive: true });
    await saveRecord(dir, a.rec);
    expect(await readFile(join(dir, "record.md"), "utf8")).toContain("First?");
  });
});

describe("questions that share an idea", () => {
  const t = (alike?: string[]) => ({ question: "q", answer: "a", status: "done" as const, provider: "p", asked: "1", ...(alike ? { core: { gist: "g", rests: [], alike } } : {}) });
  const rec = () => ({ questions: [{ n: 1, anchor: null, turns: [t()] }, { n: 2, anchor: null, turns: [t(["1"]), t(["2"])] }, { n: 3, anchor: null, turns: [t(["1", "2.1"])] }] });
  const alike = (r: { questions: { n: number; turns: { core?: { alike?: string[] } }[] }[] }, n: number, i = 0) => r.questions.find((q) => q.n === n)!.turns[i]!.core?.alike;

  it("forget one that is taken away, so that another given its number is not taken for it, and know it again when it is put back", () => {
    const { rec: without, removed } = removeQuestion(rec(), 2);
    expect(alike(without, 3)).toEqual(["1"]);
    expect(alike(restoreQuestion(without, removed).rec, 3)).toEqual(["1", "2.1"]);
    // Its number was given to another meanwhile.
    const taken = { questions: [...without.questions, { n: 2, anchor: null, turns: [t()] }] };
    const back = restoreQuestion(taken, removed);
    expect(back.question.n).toBe(4);
    expect(alike(back.rec, 3)).toEqual(["1", "4.1"]);
    expect(alike(back.rec, 4, 1)).toEqual(["4"]);
  });
});

describe("an answer that puts another right", () => {
  const t = (corrects?: string) => ({ question: "q", answer: "a", status: "done" as const, provider: "p", asked: "1", ...(corrects ? { core: { gist: "g", rests: [], corrects } } : {}) });
  const rec = () => ({ questions: [{ n: 1, anchor: null, turns: [t()] }, { n: 2, anchor: null, turns: [t(), t("2")] }, { n: 3, anchor: null, turns: [t("2.1")] }] });
  const of = (r: { questions: { n: number; turns: { core?: { corrects?: string } }[] }[] }, n: number, i = 0) => r.questions.find((q) => q.n === n)!.turns[i]!.core?.corrects;
  it("does not say so of a question that is gone, whose number another may be given, and does again when that is put back", () => {
    const { rec: without, removed } = removeQuestion(rec(), 2);
    expect(of(without, 3)).toBeUndefined();
    expect(of(restoreQuestion(without, removed).rec, 3)).toBe("2.1");
    const other = { questions: [...without.questions, { n: 2, anchor: null, turns: [t()] }].sort((a, b) => a.n - b.n) };
    const back = restoreQuestion(other, removed);
    expect(of(back.rec, 3)).toBe("4.1");
    expect(of(back.rec, 4, 1)).toBe("4");
  });
});

describe("what the reader changes in the notebook", () => {
  const core = { gist: "Heat goes out.", rests: [], short: "Why is it warm?" };
  const asked = addQuestion(empty, null, "Why is the back of it as warm as it is?", "fake", now).rec;
  const rec: DocRecord = { ...asked, questions: asked.questions.map((q) => ({ ...q, turns: q.turns.map((t) => ({ ...t, answer: "Heat.", core })) })) };
  const turn = (r: DocRecord) => r.questions[0]!.turns[0]!;

  it("keeps the reader's wording of a question and of its answer in short, and their note, beside what was there", () => {
    const next = reword(reword(rec, "1", { question: " Why warm? ", gist: "It loses heat there." }), "1", { note: "Check at home.\nTwice." });
    expect(turn(next)).toEqual({ ...turn(rec), mine: { question: "Why warm?", gist: "It loses heat there.", note: "Check at home.\nTwice." } });
    expect(briefly(turn(next))).toBe("Why warm?");
  });

  it("goes back to what was there when the reader's is taken away, or is the same", () => {
    const next = reword(rec, "1", { question: "Why warm?", gist: "Mine.", note: "A note." });
    expect(turn(reword(next, "1", { question: "", note: " " })).mine).toEqual({ gist: "Mine." });
    expect(turn(reword(next, "1", { question: "Why is it warm?", gist: "Heat goes out.", note: "" }))).toEqual(turn(rec));
    expect(() => reword(rec, "2", { note: "x" })).toThrow("There is no question 2 here.");
  });
});
