import { describe, expect, it } from "vitest";
import { alikeOf, askings, byPart, correctedBy, explained, laid, moved, nexts, numbersOf, ownAnswer, pointsOf, withCores } from "../../src/shared/map";
import type { Level, Question, Standing, Turn } from "../../src/shared/types";

let minute = 0;
const turn = (question: string, stands?: Standing, answer = "An answer.") => ({ question, answer, status: "done" as const, provider: "fake", asked: `2026-12-20T10:${String(minute++).padStart(2, "0")}:00.000Z`, ...(stands ? { stands } : {}) });
const at = (level: Level, under: string | null = null, next?: string): Standing => ({ level, under, by: "ai", ...(next ? { next } : {}) });
const same: Standing = { same: true, by: "ai" };
const q = (n: number, ...turns: ReturnType<typeof turn>[]): Question => ({ n, anchor: null, turns });
/** Each lane as its questions, a question set in from the edge of its depth marked with a ">" for each step. */
const lanes = (questions: Question[], partOf: (n: number) => number = () => 0) => {
  const points = pointsOf(askings(questions));
  return laid(points, nexts(points).map((o) => ({ under: o.under.id, text: o.text })), (p) => partOf(p.n)).map((l) => `${l.part}: ${l.items.map((s) => ">".repeat(s.indent) + s.key).join(" ")}`);
};

describe("the map of questions", () => {
  it("takes every question that has an answer, follow-ups too, in the order they were asked", () => {
    const first = turn("a");
    const second = turn("b");
    const later = turn("a, again");
    expect(askings([q(1, first, later), q(2, second), q(3, turn("c", undefined, ""))]).map((a) => a.id)).toEqual(["1", "2", "1.1"]);
    expect(askings([q(1, second, first)]).map((a) => a.turn.question)).toEqual(["b", "a"]); // the clock was set back
    expect(askings([q(3, turn("c", undefined, ""))], 3).map((a) => a.id)).toEqual(["3"]); // its answer is arriving
  });

  it("numbers every question once, in the order asked, wherever it stands", () => {
    const [a, d, again, b, none] = [turn("a"), turn("d"), turn("a, simpler", same), turn("b"), turn("stopped", undefined, "")];
    const c = turn("c");
    expect([...numbersOf([q(1, a, again, b, none, c), q(2, d)])]).toEqual([["1", 1], ["2", 2], ["1.2", 3], ["1.4", 4]]);
    // One that was only just asked has its number already.
    expect([...numbersOf([q(1, a, turn("now", undefined, ""))]).values()]).toEqual([1, 2]);
  });

  it("keeps a line of questions in one lane while each goes deeper, and starts a lane for each new line", () => {
    const qs = [q(1, turn("a", at(0)), turn("b", at(1, "1")), turn("again", same), turn("c", at(3, "1.1"))), q(2, turn("d", at(0)))];
    expect(lanes(qs)).toEqual(["0: 1 1.1 1.3", "0: 2"]);
  });

  it("gives a second question about one answer a lane of its own, after all that came of the first, and one that is no deeper last, set in under what it is about", () => {
    const qs = [q(1, turn("a", at(0))), q(2, turn("b", at(1, "1"))), q(3, turn("c", at(2, "2"))), q(4, turn("no deeper than a", at(0, "1"))), q(5, turn("fork of b", at(2, "2"))), q(6, turn("fork of a", at(1, "1"))), q(7, turn("no deeper than that", at(0, "4")))];
    expect(lanes(qs)).toEqual(["0: 1 2 3", "0: 5", "0: 6", "0: >4", "0: >>7"]);
  });

  it("puts the lanes by the part of the text a line began at, and what could be asked next at the end of its line", () => {
    const qs = [q(1, turn("a", at(0, null, "why a?"))), q(2, turn("b", at(1, "1", "why b?"))), q(3, turn("c", at(0)))];
    expect(lanes(qs, (n) => (n === 3 ? 0 : 2))).toEqual(["0: 3", "2: 1 2 2+"]);
    expect(laid([], [{ under: null, text: "What is it?" }], () => 0).map((l) => l.items.map((s) => [s.key, s.level, s.offer]))).toEqual([[["+What is it?", 0, "What is it?"]]]);
  });

  it("stands a question asked about a passage elsewhere beside its own part, with what follows from it, and keeps one asked about no passage on its line", () => {
    const qs = [q(1, turn("a", at(0))), { ...q(2, turn("b", at(1, "1")), turn("b2", at(2, "2"))), anchor: { page: 2, quote: "x" } }, q(3, turn("c", at(1, "1")))];
    const all = pointsOf(askings(qs));
    const drawn = byPart(all, (p) => (p.n === 2 ? 4 : p.n), (p) => p.n === 2);
    expect(laid(drawn.points, [], drawn.partOf).map((l) => `${l.part}: ${l.items.map((s) => s.key).join(" ")}`)).toEqual(["1: 1 3", "4: 2 2.1"]);
    expect(all.find((p) => p.id === "2")!.under).toBe("1");
  });

  it("finds the questions that share an idea from either side, and leaves out what is not on the map", () => {
    const qs = withCores([q(1, turn("a", at(0))), q(2, turn("b", at(1))), q(3, turn("c", at(1)))], { "2": { gist: "", rests: [], alike: ["1", "9"] }, "3": { gist: "", rests: [], alike: ["1"] } });
    const points = pointsOf(askings(qs));
    expect(alikeOf(points, "1").map((p) => p.id)).toEqual(["2", "3"]);
    expect(alikeOf(points, "2").map((p) => p.id)).toEqual(["1"]);
  });

  it("offers one deeper question for each line that has not reached the ground, until something deeper was asked", () => {
    const qs = [q(1, turn("a", at(0, null, "why a?"))), q(2, turn("b", at(1, "1", "why b?"))), q(3, turn("c", at(3, null, "never"))), q(4, turn("d", at(0)))];
    expect(nexts(pointsOf(askings(qs))).map((n) => n.text)).toEqual(["why b?"]);
  });

  it("does not offer again what has been asked, wherever that was put", () => {
    const qs = [q(1, turn("a", at(1, null, "Why a?"))), q(2, turn("why  a?", at(1, "1"))), q(3, turn("b", at(0, null, "Why b?")))];
    expect(nexts(pointsOf(askings(qs))).map((n) => n.text)).toEqual(["Why b?"]);
  });

  it("does not offer again what was just asked and has no place yet", () => {
    const qs = [q(1, turn("a", at(0, null, "Why a?")), turn("Why a?"))];
    expect(nexts(pointsOf(askings(qs)), askings(qs))).toEqual([]);
  });

  it("offers one of two that ask much the same, and both of two that only share their subject", () => {
    const of = (one: string, other: string) => nexts(pointsOf(askings([q(1, turn("a", at(0, null, one))), q(2, turn("b", at(0, null, other)))]))).length;
    expect(of("Why does a closed canopy hold heat at night?", "Why does the closed canopy hold the heat at night?")).toBe(1);
    expect(of("为什么树冠在夜里会留住热量？", "为什么树冠在夜里会留住更多热量？")).toBe(1);
    expect(of("Why does it hold below 20 °C?", "Why does it hold below 30 °C?")).toBe(2);
    expect(of("Why does shade cool a street by day?", "Why does shade warm a street by night?")).toBe(2);
    expect(of("为什么树荫能让街道降温？", "为什么夜里有树的街道更暖？")).toBe(2);
  });

  it("starts a line of its own with a question whose parent has no place", () => {
    expect(lanes([q(1, turn("a")), q(2, turn("b", at(1, "1")))])).toEqual(["0: 2"]);
  });

  it("lets the reader move a question, but not under itself or a later one", () => {
    const all = askings([q(1, turn("a", at(1, null, "why?")), turn("b")), q(2, turn("c"))]);
    expect(moved(all, "1", { level: 1, under: null })).toEqual({ level: 1, under: null, by: "reader", next: "why?" });
    expect(moved(all, "1", { level: 0, under: null })).toEqual({ level: 0, under: null, by: "reader" }); // what was deeper from there is not from here
    expect(moved(all, "2", { level: 1, under: "1.1" })).toMatchObject({ under: "1.1" });
    expect(moved(all, "1.1", { same: true })).toEqual({ same: true, by: "reader" });
    for (const under of ["1", "2"]) expect(() => moved(all, "1", { level: 1, under })).toThrow("asked before it");
    expect(() => moved(all, "1", { same: true })).toThrow("Only a follow-up");
    expect(() => moved(all, "9", { same: true })).toThrow("no question 9");
  });
});

describe("what became of an answer", () => {
  const t = (over: Partial<Turn> = {}): Turn => ({ question: "q", answer: "a", status: "done", provider: "p", asked: "1", ...over });
  it("is corrected by the last later one that puts it right", () => {
    const core = (corrects?: string) => ({ core: { gist: "g", rests: [], ...(corrects ? { corrects } : {}) } });
    const all = askings([
      { n: 1, anchor: null, turns: [t({ asked: "1", ...core() }), t({ asked: "2", ...core("1") })] },
      { n: 2, anchor: null, turns: [t({ asked: "3", ...core("1") })] },
      { n: 3, anchor: null, turns: [t({ asked: "4", ...core("9") })] },
    ]);
    expect([...correctedBy(all)]).toEqual([["1", "2"]]);
  });
  it("is the reader's own words only as long as nothing is known to be wrong with them, and theirs for good once they agree", () => {
    const said = (is?: "fits" | "objects" | "differs" | "missing") => t({ said: "Mine.", ...(is ? { remark: is === "fits" ? { is } : { is, text: "x" } } : {}) });
    expect([said(), said("fits"), said("objects"), said("differs"), said("missing"), t()].map(ownAnswer)).toEqual(["Mine.", "Mine.", "Mine.", undefined, undefined, undefined]);
    expect([said(), said("fits"), said("objects"), said("differs"), said("missing"), t()].map(explained)).toEqual([false, true, true, false, false, false]);
  });
});
