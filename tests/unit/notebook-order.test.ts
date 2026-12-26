import { describe, expect, it } from "vitest";
import { notebookOf, type Entry, type Item } from "../../src/shared/notebook";
import type { Section } from "../../src/shared/sections";
import type { Note, Question, Turn } from "../../src/shared/types";

const turn = (question: string, minute: number, more: Partial<Turn> = {}): Turn => ({ question, answer: "Yes.", status: "done", provider: "fake", asked: `2026-12-18T09:0${minute}:00.000Z`, ...more });
const at = (level: 0 | 1 | 2 | 3, under: string | null = null): Partial<Turn> => ({ stands: { level, under, by: "ai" } });
const box = (page: number, y: number, x = 0.1) => [{ page, x, y, w: 0.3, h: 0.02 }];
const mark = (id: number, page: number, y: number, x?: number): Note => ({ id, anchor: { page, quote: `m${id}` }, boxes: box(page, y, x), text: "", made: "2026-12-18T09:00:00.000Z" });
const asked = (n: number, page: number, y: number, ...turns: Turn[]): Question => ({ n, anchor: { page, quote: `q${n}` }, boxes: box(page, y), turns });
const SECTIONS: Section[] = [{ title: "One", page: 1, y: 0.1 }, { title: "Two", page: 2, y: 0.1 }, { title: "Three", page: 3, y: 0.1 }];

const lines = (e: Entry): unknown[] => [e.asking.id, ...e.with.map((a) => `=${a.id}`), ...e.under.map(lines)];
const said = (i: Item) => ("note" in i ? `m${i.note.id}` : lines(i.entry));
const book = (questions: Question[], notes: Note[], sections: Section[] = SECTIONS) => notebookOf(questions, notes, sections).parts.map((p) => [p.section?.title ?? null, ...p.items.map(said)]);

describe("how a notebook is put together", () => {
  it("has the highlights and the questions together, under the sections they lie in, as they come in the text", () => {
    const questions = [asked(1, 2, 0.5, turn("Late?", 1)), asked(2, 1, 0.3, turn("Early?", 2))];
    expect(book(questions, [mark(1, 2, 0.2), mark(2, 1, 0.6), mark(3, 1, 0.05)])).toEqual([[null, "m3"], ["One", ["2"], "m2"], ["Two", "m1", ["1"]], ["Three"]]);
  });

  it("has what was asked about an answer under it, however deep, and one that asks for the same again with it", () => {
    const questions = [asked(1, 1, 0.3, turn("Why?", 1, at(0)), turn("And why that?", 2, at(1, "1")), turn("Simpler?", 3, { stands: { same: true, by: "ai" } }), turn("Is that so?", 4, at(3, "1.1")))];
    expect(book(questions, [])[0]).toEqual(["One", ["1", ["1.1", "=1.2", ["1.3"]]]]);
  });

  it("has a question about a passage of another section there, whatever it led on from", () => {
    const questions = [asked(1, 1, 0.3, turn("Why?", 1, at(0))), asked(2, 3, 0.5, turn("And here?", 2, at(1, "1"))), asked(3, 1, 0.8, turn("Or here?", 3, at(1, "1")))];
    expect(book(questions, [])).toEqual([["One", ["1", ["3"]]], ["Two"], ["Three", ["2"]]]);
  });

  it("has a question that has no answer, and one that has no place on the map", () => {
    const questions = [asked(1, 1, 0.3, turn("Failed?", 1, { answer: "", status: "failed" })), asked(2, 1, 0.4, turn("Not placed?", 2), turn("Nor this?", 3))];
    expect(book(questions, [])[0]).toEqual(["One", ["1"], ["2", "=2.1"]]);
  });

  it("has what the reader wrote where they were reading, among what they marked there, and what they wrote about it all by itself", () => {
    const written: Note = { id: 4, anchor: null, boxes: [], at: { page: 2, y: 0.5 }, text: "Of the second.", made: "2026-12-18T09:00:00.000Z" };
    const whole: Note = { id: 5, anchor: null, boxes: [], text: "Of it all.", made: "2026-12-18T09:00:00.000Z" };
    const made = notebookOf([], [whole, written, mark(1, 2, 0.4), mark(2, 2, 0.6)], SECTIONS);
    expect(made.whole).toEqual([whole]);
    expect(made.parts.map((p) => p.items.map(said))).toEqual([[], ["m1", "m4", "m2"], []]);
    // Where the sections are not known it is still there, in its place.
    expect(notebookOf([], [whole, mark(1, 2, 0.4), written, mark(2, 1, 0.4)], []).parts).toEqual([{ section: null, items: [{ note: mark(2, 1, 0.4) }, { note: mark(1, 2, 0.4) }, { note: written }] }]);
  });

  it("reads one column to its end before the other, where the sections show that there are two", () => {
    const two: Section[] = [{ title: "Left", page: 1, y: 0.1, x: 0.08 }, { title: "Right", page: 1, y: 0.5, x: 0.52 }, { title: "Next", page: 2, y: 0.5, x: 0.52 }];
    expect(book([], [mark(1, 1, 0.2, 0.55), mark(2, 1, 0.6, 0.1), mark(3, 1, 0.7, 0.55)], two)).toEqual([["Left", "m2", "m1"], ["Right", "m3"], ["Next"]]);
  });
});
