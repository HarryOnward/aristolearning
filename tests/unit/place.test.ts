import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AskService } from "../../src/core/ask";
import { Collections } from "../../src/core/collections";
import { Library } from "../../src/core/library";
import { PlaceService, parseCores, parsePlaces, parseRemark } from "../../src/core/place";
import { buildPrompt } from "../../src/core/prompt";
import { createFake } from "../../src/core/providers/fake";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { loadCollection, loadRecord } from "../../src/core/record";
import { askings, isLong } from "../../src/shared/map";
import type { AskEvent, MapUpdate, Question, Standing } from "../../src/shared/types";

const turn = (question: string, asked: string, more: { stands?: Standing; about?: string } = {}) => ({ question, answer: "An answer.", status: "done" as const, provider: "fake", asked, ...more });
const QUESTIONS: Question[] = [
  { n: 1, anchor: null, turns: [turn("a", "1"), turn("simpler?", "2"), turn("why?", "3", { about: "1" })] },
  { n: 2, anchor: null, turns: [turn("b", "4")] },
];
const ALL = askings(QUESTIONS);
const read = (places: unknown[], wanted = ["1", "1.1", "1.2", "2"]) => parsePlaces(`Here:\n\`\`\`json\n${JSON.stringify({ places })}\n\`\`\``, ALL, wanted);

describe("reading places out of what the AI wrote", () => {
  it("takes the ones that make sense, whatever is written around them", () => {
    expect(read([{ id: "1", kind: "new", level: 0, under: null, next: " Why   so? " }, { id: "1.1", kind: "same" }, { id: 2, kind: "new", level: 3, under: "1", next: "Deeper?" }])).toEqual({
      "1": { level: 0, under: null, by: "ai", next: "Why so?" },
      "1.1": { same: true, by: "ai" },
      "2": { level: 3, under: "1", by: "ai" }, // there is nothing under the ground
    });
  });

  it("leaves out what does not: the question is then not placed, and nothing is guessed", () => {
    expect(read([{ id: "1", level: 4, under: null }, { id: "1.1", level: 1.5 }, { id: "2", level: 1, under: "7" }, { id: "9", level: 0 }, null, "x"])).toEqual({});
    expect(read([{ id: "1", level: 1, under: "2" }])).toEqual({}); // asked later
    expect(read([{ id: "1", kind: "same" }])).toEqual({}); // not a follow-up
    expect(read([{ id: "2", level: 0, under: null }], ["1"])).toEqual({}); // not asked for
    for (const text of ["", "I cannot say.", "{", '{"places": 3}', "[1]"]) expect(parsePlaces(text, ALL, ["1"])).toEqual({});
  });

  it("puts a question that explains another deeper than that one, as explaining means", () => {
    const under = (level: number, explains: boolean) => read([{ id: "1", level: 1, under: null }, { id: "2", level, under: "1", explains }])["2"];
    expect(under(1, true)).toMatchObject({ level: 2, under: "1" });
    expect(under(0, true)).toMatchObject({ level: 2, under: "1" });
    expect(under(3, true)).toMatchObject({ level: 3 });
    expect(under(1, false)).toMatchObject({ level: 1, under: null });
    expect(read([{ id: "1", level: 3, under: null }, { id: "2", level: 3, under: "1", explains: true }])["2"]).toMatchObject({ level: 3 });
  });

  it("does not put a doubt with what the text says, nor short of the answer it is about: it asks whether that holds", () => {
    const doubt = (level: number, stance?: string) => read([{ id: "1", level: 2, under: null }, { id: "1.1", level, under: "1", stance }])["1.1"];
    expect(doubt(0, "objects")).toMatchObject({ level: 2, under: "1" });
    expect(doubt(3, "objects")).toMatchObject({ level: 3, under: "1" });
    expect(doubt(0)).toMatchObject({ level: 0, under: "1" });
    expect(doubt(0, "holds")).toMatchObject({ level: 0, under: "1" });
    expect(read([{ id: "1", level: 0, under: null, stance: "objects" }])["1"]).toMatchObject({ level: 1, under: null });
  });

  it("leaves a question that the map offered in the column it was offered in", () => {
    const next = "Why does it hold?";
    const asked = askings([{ n: 1, anchor: null, turns: [turn("a", "1", { stands: { level: 1, under: null, by: "ai", next } }), turn("why does it hold", "2", { about: "1" }), turn("Something else?", "3", { about: "1" })] }]);
    const put = (level: number) => parsePlaces(JSON.stringify({ places: [{ id: "1.1", level, under: "1" }, { id: "1.2", level, under: "1" }] }), asked, ["1.1", "1.2"]);
    expect(put(0)).toMatchObject({ "1.1": { level: 2, under: "1" }, "1.2": { level: 0 } });
    expect(put(3)).toMatchObject({ "1.1": { level: 2, under: "1" }, "1.2": { level: 3 } });
  });

  it("draws a question that was offered under an answer from that answer, whatever else it is said to be about", () => {
    const asked = askings([{ n: 1, anchor: null, turns: [turn("a", "1", { stands: { level: 0, under: null, by: "ai" } }), turn("b", "2", { stands: { level: 0, under: "1", by: "ai", next: "Why does it hold?" }, about: "1" }), turn("Why does it hold?", "3")] }]);
    expect(parsePlaces(JSON.stringify({ places: [{ id: "1.2", level: 2, under: "1" }] }), asked, ["1.2"])["1.2"]).toMatchObject({ level: 1, under: "1.1" });
  });

  it("joins a question asked afresh to an earlier answer only where it goes deeper: the rest began at the text", () => {
    const fresh = (level: number) => read([{ id: "1", level: 1, under: null }, { id: "2", level, under: "1" }])["2"];
    expect(fresh(2)).toMatchObject({ level: 2, under: "1" });
    expect(fresh(1)).toMatchObject({ level: 1, under: null });
    expect(fresh(0)).toMatchObject({ level: 0, under: null });
    expect(read([{ id: "1", level: 1, under: null }, { id: "1.1", level: 0, under: "1" }])["1.1"]).toMatchObject({ level: 0, under: "1" });
  });

  it("takes a request to say it again that was made from the map, if it is about the answer just before it", () => {
    const asked = askings([{ n: 1, anchor: null, turns: [turn("a", "1"), turn("simpler?", "2", { about: "1" }), turn("why?", "3", { about: "1" }), turn("a again", "4", { about: "1" })] }]);
    const same = (id: string) => parsePlaces(JSON.stringify({ places: [{ id, kind: "same" }] }), asked, [id]);
    expect(same("1.1")).toEqual({ "1.1": { same: true, by: "ai" } });
    expect(same("1.3")).toEqual({});
  });

  it("keeps what the reader asked it about, whatever the AI says", () => {
    expect(read([{ id: "1.2", level: 1, under: null }])).toEqual({ "1.2": { level: 1, under: "1", by: "ai" } });
  });

  it("keeps a follow-up with what it was asked after, where the AI would have it under an answer of another exchange", () => {
    const asked = askings([{ n: 1, anchor: null, turns: [turn("a", "1")] }, { n: 2, anchor: null, turns: [turn("b", "2"), turn("why?", "3"), turn("and why that?", "4")] }]);
    const under = (id: string, to: string | null) => parsePlaces(JSON.stringify({ places: [{ id, level: 2, under: to }] }), asked, [id])[id];
    expect(under("2.1", "1")).toMatchObject({ under: "2" });
    expect(under("2.2", "1")).toMatchObject({ under: "2.1" });
    // Within the exchange the AI is believed; but asked beneath an answer, a question is never left standing alone.
    expect(under("2.2", "2")).toMatchObject({ under: "2" });
    expect(under("2.2", null)).toMatchObject({ under: "2.1" });
    expect(under("2", null)).toMatchObject({ under: null });
  });

  it("puts a question about a mere repetition under the question that was repeated", () => {
    expect(read([{ id: "1.1", kind: "same" }, { id: "2", level: 1, under: "1.1" }])["2"]).toMatchObject({ under: "1" });
  });
});

describe("reading what an answer comes down to", () => {
  const cores = (places: unknown[], wanted = ["1", "1.1", "1.2", "2"]) => parseCores(JSON.stringify({ places }), ALL, wanted);

  it("takes the main statement, what it rests on, and the questions that share its idea", () => {
    expect(cores([{ id: "2", kind: "new", level: 0, gist: " Heat  goes one way. ", rests: ["Heat spreads", " ", 4, "Work moves it back"], alike: [1, "1.2", "2", "7"] }])).toEqual({
      "2": { gist: "Heat goes one way.", rests: ["Heat spreads", "Work moves it back"], alike: ["1", "1.2"] },
    });
    expect(cores([{ id: "1", gist: "So.", rests: ["a", "b", "c", "d", "e", "f"] }])["1"]!.rests).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("keeps that the reader objects, or puts forward a view of their own, and nothing else of the kind", () => {
    const stance = (v: unknown) => cores([{ id: "2", gist: "So.", stance: v }])["2"]!.stance;
    expect([stance("objects"), stance("holds"), stance("doubts"), stance(null)]).toEqual(["objects", "holds", undefined, undefined]);
    // What they said themselves, in their own words and in no others: readers did not know what was made of them.
    const said = askings([{ n: 1, anchor: null, turns: [turn("But margins are\nchoices too. Doesn’t that sink it?", "1")] }]);
    const view = (v: string, more = { stance: "objects" } as object) => parseCores(JSON.stringify({ places: [{ id: "1", gist: "So.", view: v, ...more }] }), said, ["1"])["1"]!.view;
    expect(view(" margins are  choices too. ")).toBe("margins are choices too.");
    expect(view("doesn't that sink it?")).toBe("doesn't that sink it?");
    expect(view("Margins cannot be omissions.")).toBeUndefined();
    expect(view("margins are choices too.", {})).toBeUndefined();
  });

  it("leaves out what says nothing, what only repeats, what was not asked for, and the question an answer is under", () => {
    expect(cores([{ id: "1", kind: "same", gist: "x" }, { id: "2", rests: "x" }, { id: "9", gist: "x" }, null])).toEqual({});
    expect(cores([{ id: "2", gist: "x" }], ["1"])).toEqual({});
    expect(cores([{ id: "1", gist: "x".repeat(401) }])).toEqual({});
    expect(cores([{ id: "2", gist: "So.", under: "1", alike: ["1"] }])).toEqual({ "2": { gist: "So.", rests: [] } });
    // What an answer puts right is an earlier one.
    expect(cores([{ id: "2", gist: "So.", corrects: "1.2" }])).toEqual({ "2": { gist: "So.", rests: [], corrects: "1.2" } });
    expect(cores([{ id: "2", gist: "So.", corrects: "2" }])).toEqual({ "2": { gist: "So.", rests: [] } });
    expect(cores([{ id: "1", gist: "So.", corrects: "2" }])).toEqual({ "1": { gist: "So.", rests: [] } });
    expect(cores([{ id: "2", gist: "So.", corrects: null }])).toEqual({ "2": { gist: "So.", rests: [] } });
  });
});

describe("the name of a question", () => {
  const asked = askings([{ n: 1, anchor: null, turns: [{ question: "Why so?", answer: "It is.", status: "done", provider: "p", asked: "1" }] }]);
  const name = (text: unknown) => parseCores(JSON.stringify({ places: [{ id: "1", gist: "So.", name: text }] }), asked, ["1"])["1"]?.name;

  it("is kept when it is one line of the overview at most, without a full stop", () => {
    expect(name(" Cooling at  night. ")).toBe("Cooling at night");
    expect(name("夜间为什么更暖")).toBe("夜间为什么更暖");
    for (const none of ["x".repeat(29), "夜".repeat(15), "", 4]) expect(name(none)).toBeUndefined();
  });
});

describe("the short form of a question", () => {
  const RAMBLING = "So if I have understood it, heat goes from what is hot to what is cold and never back by itself, and that is why a fridge needs a motor. Is that right?";
  const long = askings([{ n: 1, anchor: null, turns: [{ question: RAMBLING, answer: "Yes.", status: "done", provider: "p", asked: "1" }, { question: "Why so?", answer: "It is.", status: "done", provider: "p", asked: "2" }] }]);
  const short = (id: string, text: unknown) => parseCores(JSON.stringify({ places: [{ id, gist: "So.", short: text }] }), long, ["1", "1.1"])[id]?.short;

  it("is kept for a question too long for the map, and never put in place of one that is not", () => {
    expect(short("1", " Why does a fridge  need a motor? ")).toBe("Why does a fridge need a motor?");
    expect(short("1.1", "Why does heat go one way?")).toBeUndefined();
    // One that is as long as what it stands for, or longer than the map has room for, is none.
    for (const none of [RAMBLING, "x".repeat(91), "", 4]) expect(short("1", none)).toBeUndefined();
  });

  it("counts a Chinese character as the two letters it is as wide as", () => {
    expect([isLong("热".repeat(45)), isLong("热".repeat(46)), isLong("a".repeat(90)), isLong("a".repeat(91))]).toEqual([false, true, false, true]);
  });
});

describe("reading how the reader's words compare with an answer", () => {
  it("takes what is the wrong way round, what is missing, or that they agree, and nothing else", () => {
    expect(parseRemark('Here: {"is": "differs", "say": " You have it  cooling; the answer says it warms. "}')).toEqual({ is: "differs", text: "You have it cooling; the answer says it warms." });
    expect(parseRemark('{"is": "missing", "say": "Why the sums grow."}')).toEqual({ is: "missing", text: "Why the sums grow." });
    expect(parseRemark('{"is": "objects", "say": "The text speaks of paper maps alone."}')).toEqual({ is: "objects", text: "The text speaks of paper maps alone." });
    expect(parseRemark('{"is": "fits", "say": "Well done!"}')).toEqual({ is: "fits" });
    for (const bad of ["", "It fits.", '{"is": "wrong", "say": "x"}', '{"is": "differs", "say": " "}', '{"is": "missing"}', `{"is": "missing", "say": "${"x".repeat(401)}"}`]) expect(parseRemark(bad)).toBeNull();
  });
});

describe("placing a document's questions", () => {
  let tmp: string;
  let lib: Library;
  let id: string;
  let told: MapUpdate[];
  let requests: AskRequest[];
  /** What the AI replies, one after another; held until `let go` when it is a promise. */
  let replies: (AskEvent[] | Promise<AskEvent[]> | (() => Promise<AskEvent[]>))[];
  let place: PlaceService;
  let ask: AskService;
  const emit = (u: MapUpdate) => void told.push(u);
  const reply = (places: unknown[]): AskEvent[] => [{ type: "text", delta: JSON.stringify({ places }) }, { type: "done" }];

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), "reading-place-"));
    await mkdir(join(tmp, "lib"));
    lib = new Library(join(tmp, "lib"));
    id = (await lib.add(join(import.meta.dirname, "../fixtures/two-pages.pdf"), new Date())).id;
    [told, requests, replies] = [[], [], []];
    const ai: Provider = {
      ...createFake(),
      ask(req, onEvent) {
        requests.push(req);
        let live = true;
        const done = (async () => {
          const next = replies.shift();
          for (const e of (await (typeof next === "function" ? next() : next)) ?? []) if (live) onEvent(e);
        })();
        return { stop: () => void (live = false), done };
      },
    };
    place = new PlaceService(lib, { ai });
    let t = Date.UTC(2026, 11, 20);
    ask = new AskService(lib, { fake: createFake() }, () => new Date((t += 1000)));
  });
  afterEach(() => rm(tmp, { recursive: true, force: true }));

  const asks = (question: string, n: number | null = null, about?: string) =>
    new Promise<void>((resolve, reject) => void ask.start({ docId: id, n, anchor: null, question, providerId: "fake", ...(about ? { about } : {}) }, (u) => u.type === "done" && resolve()).catch(reject));
  const stands = async () => Object.fromEntries(askings((await loadRecord(lib.dir(id))).questions).map((a) => [a.id, a.turn.stands]));

  it("sends the questions with their answers, keeps the places, and tells of them", async () => {
    await asks("What is it?");
    await asks("Why?", 1, "1");
    replies.push(reply([{ id: "1", level: 0, under: null, next: "Why so?" }, { id: "1.1", level: 1, under: "1" }]));
    await place.place(id, null, "ai", emit);
    const prompt = buildPrompt(requests[0]!);
    expect(prompt).toContain("Question 1: What is it?\nAnswer: Fake answer to: What is it?");
    expect(prompt).toContain("Question 1.1 (follows up on 1; asked about the answer to 1): Why?");
    expect(prompt).toContain("Place questions 1, 1.1.");
    const placed = { "1": { level: 0, under: null, by: "ai", next: "Why so?" }, "1.1": { level: 1, under: "1", by: "ai" } };
    expect(await stands()).toEqual(placed);
    expect(told).toEqual([{ docId: id, type: "placing" }, { docId: id, type: "placed", stands: placed }]);
    expect(await readFile(join(lib.dir(id), "record.md"), "utf8")).toContain("*How it works, asked about the answer to 1.*");
    // All have a place: the AI is not asked again.
    await place.place(id, null, "ai", emit);
    expect(requests).toHaveLength(1);
  });

  it("keeps what each answer comes down to with its place, and has it written for one placed earlier without moving it", async () => {
    await asks("What is it?");
    const core = { gist: "It is a thing.", rests: ["Things are"] };
    replies.push(reply([{ id: "1", level: 0, under: null, ...core }]), reply([{ id: "1", level: 1, under: null, next: "Why?", gist: "Another.", rests: ["More"] }]), reply([{ id: "1", level: 0, under: null, next: "Why, put otherwise?" }]));
    await place.place(id, null, "ai", emit);
    expect(told.at(-1)).toEqual({ docId: id, type: "placed", stands: { "1": { level: 0, under: null, by: "ai" } }, cores: { "1": core } });
    const turn = async () => (await loadRecord(lib.dir(id))).questions[0]!.turns[0]!;
    expect((await turn()).core).toEqual(core);
    await place.place(id, ["1"], "ai", emit);
    expect(await turn()).toMatchObject({ stands: { level: 0, under: null, by: "ai", next: "Why?" }, core: { gist: "Another.", rests: ["More"] } });
    // What is there already is not lost when nothing comes back, and the reader is told. Nor is a question that is on the map put in other words.
    await place.place(id, ["1"], "ai", emit);
    expect((await turn()).stands).toMatchObject({ next: "Why?" });
    expect((await turn()).core).toEqual({ gist: "Another.", rests: ["More"] });
    expect(told.at(-1)).toEqual({ docId: id, type: "failed", message: "The AI did not say what the answer rests on." });
  });

  it("does not give what was found for a question that is gone to the next one, which has its number", async () => {
    await asks("Old?");
    replies.push(async () => {
      await ask.remove(id, 1);
      await asks("New?");
      return reply([{ id: "1", level: 2, under: null, gist: "About the old one.", rests: ["Old"] }]);
    });
    await place.place(id, null, "ai", emit);
    const [q] = (await loadRecord(lib.dir(id))).questions;
    expect(q!.turns[0]).toMatchObject({ question: "New?" });
    expect([q!.turns[0]!.stands, q!.turns[0]!.core]).toEqual([undefined, undefined]);
    expect(told.at(-1)).toEqual({ docId: id, type: "placed", stands: {} });
  });

  it("asks nothing more once everything is being stopped", async () => {
    await asks("What is it?");
    await place.stopAll();
    await place.place(id, null, "ai", emit);
    expect(requests).toHaveLength(0);
  });

  it("keeps what the reader said in their own words, in the record and its copy, until they take it away", async () => {
    await asks("What is it?");
    await place.say(id, "1", "  A thing,\n in short. ");
    const turn = async () => (await loadRecord(lib.dir(id))).questions[0]!.turns[0]!;
    expect((await turn()).said).toBe("A thing,\n in short.");
    expect(await readFile(join(lib.dir(id), "record.md"), "utf8")).toContain("**In your own words:** A thing, in short.");
    await place.say(id, "1", " ");
    expect("said" in (await turn())).toBe(false);
    await expect(place.say(id, "7", "x")).rejects.toThrow("There is no question 7 here.");
  });

  describe("comparing the reader's words with the answer", () => {
    const remark = (is: string, say: string): AskEvent[] => [{ type: "text", delta: JSON.stringify({ is, say }) }, { type: "done" }];
    const turn = async (i = 0) => (await loadRecord(lib.dir(id))).questions[0]!.turns[i]!;

    it("sends the question, the answer, the words and the document, and keeps what came of it until the words change", async () => {
      await asks("What is it?");
      await asks("Why?", 1, "1");
      replies.push(reply([{ id: "1.1", level: 1, under: "1", gist: "So.", rests: ["Sums grow"] }]), remark("differs", "It grows, not shrinks."));
      await place.place(id, ["1.1"], "ai", emit);
      await place.say(id, "1.1", "It shrinks");
      expect(await place.compare(id, "1.1", "ai")).toEqual({ is: "differs", text: "It grows, not shrinks." });
      const prompt = buildPrompt(requests[1]!);
      for (const part of ["What is it?", "Why?", "Fake answer to: Why?", "1. Sums grow", "It shrinks"]) expect(prompt).toContain(part);
      expect(requests[1]!.textFile).toBe(join(lib.dir(id), "text.txt"));
      expect((await turn(1)).remark).toEqual({ is: "differs", text: "It grows, not shrinks." });
      expect(await readFile(join(lib.dir(id), "record.md"), "utf8")).toContain("**In your own words:** It shrinks\n\n**Beside the answer:** It grows, not shrinks.");
      await place.say(id, "1.1", "It grows");
      expect("remark" in (await turn(1))).toBe(false);
    });

    it("sends what was answered since about the same, which may have put the answer right", async () => {
      await asks("Does the budget close?");
      await asks("And the wind?", 1, "1");
      await asks("What is a tree?");
      replies.push(reply([{ id: "1.1", level: 1, under: "1" }]), remark("differs", "The wind was left out."));
      await place.place(id, ["1.1"], "ai", emit);
      await place.say(id, "1", "It closes");
      await place.compare(id, "1", "ai");
      const prompt = buildPrompt(requests[1]!);
      for (const part of ["Asked and answered since", "Question: And the wind?", "Fake answer to: And the wind?"]) expect(prompt).toContain(part);
      expect(prompt).not.toContain("What is a tree?");
      // Of the later one, nothing has been said since.
      await place.say(id, "1.1", "It was left out");
      replies.push(remark("fits", ""));
      await place.compare(id, "1.1", "ai");
      expect(buildPrompt(requests[2]!)).not.toContain("answered since");
    });

    it("keeps which of the things the answer rests on their words give, and none that the answer has not", () => {
      const rests = ["Sums grow", "Large sums flatten"];
      expect(parseRemark('{"is": "fits", "say": "", "given": [2, 2, 7, "x"]}', rests)).toEqual({ is: "fits", given: ["Large sums flatten"] });
      expect(parseRemark('{"is": "missing", "say": "The point.", "given": []}', rests)).toEqual({ is: "missing", text: "The point.", given: [] });
      expect(parseRemark('{"is": "fits", "say": ""}', rests)).toEqual({ is: "fits" });
    });

    it("keeps what is said of a step the reader added themself, only where nothing is wrong", () => {
      expect(parseRemark('{"is": "fits", "say": "", "yours": " That it must choose whom to fail is yours. "}')).toEqual({ is: "fits", yours: "That it must choose whom to fail is yours." });
      expect(parseRemark('{"is": "fits", "say": "", "yours": null}')).toEqual({ is: "fits" });
      expect(parseRemark('{"is": "missing", "say": "The point.", "yours": "x"}')).toEqual({ is: "missing", text: "The point." });
      // What they said rightly that is not among those statements is credited too, whatever else is wrong.
      expect(parseRemark('{"is": "differs", "say": "It grows.", "given": [], "also": [" Wind is half of it. ", 7, ""]}', ["Sums grow"])).toEqual({ is: "differs", text: "It grows.", given: [], also: ["Wind is half of it."] });
    });

    it("keeps nothing about words that were changed or taken away meanwhile", async () => {
      await asks("What is it?");
      await place.say(id, "1", "First");
      let go!: (e: AskEvent[]) => void;
      replies.push(new Promise((r) => (go = r)));
      const comparing = place.compare(id, "1", "ai");
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      await place.say(id, "1", "Second");
      go(remark("missing", "The point."));
      expect(await comparing).toBeNull();
      expect("remark" in (await turn())).toBe(false);
    });

    it("says why when it could not be done, and stops with the app", async () => {
      await asks("What is it?");
      await expect(place.compare(id, "1", "ai")).rejects.toThrow("Nothing has been said about that answer yet.");
      await expect(place.compare(id, "7", "ai")).rejects.toThrow("There is no question 7 here.");
      await place.say(id, "1", "A thing");
      await expect(place.compare(id, "1", "nobody")).rejects.toThrow('There is no AI provider called "nobody".');
      replies.push([{ type: "text", delta: "Fine by me." }, { type: "done" }], [{ type: "failed", message: "No credit." }], new Promise(() => {}));
      await expect(place.compare(id, "1", "ai")).rejects.toThrow("The AI did not say how your words compare with the answer.");
      await expect(place.compare(id, "1", "ai")).rejects.toThrow("No credit.");
      const cut = expect(place.compare(id, "1", "ai")).rejects.toThrow("Stopped.");
      await vi.waitFor(() => expect(requests).toHaveLength(3));
      await place.stopAll();
      await cut;
      expect("remark" in (await turn())).toBe(false);
    });
  });

  it("asks once more for what did not come back, or could not be read, before it says anything", async () => {
    await asks("What is it?");
    await asks("What else?");
    replies.push([{ type: "text", delta: "I cannot say." }, { type: "done" }], reply([{ id: "2", level: 0, under: null }, { id: "1", level: 1, under: null }]));
    await place.place(id, null, "ai", emit);
    expect(told.at(-1)).toMatchObject({ type: "placed" });
    expect(told.filter((u) => u.type === "placing")).toHaveLength(1);
    expect(Object.values(await stands()).every(Boolean)).toBe(true);
  });

  it("says so when no place, or not every place, came back, and keeps what did", async () => {
    await asks("What is it?");
    await asks("What else?");
    replies.push(reply([{ id: "2", level: 0, under: null }]), reply([]), [{ type: "failed", message: "No credit." }]);
    await place.place(id, null, "ai", emit);
    expect(told.at(-1)).toEqual({ docId: id, type: "failed", message: "The AI did not say where some of the questions belong." });
    expect(Object.keys((await stands())!).filter((k) => k === "2")).toEqual(["2"]);
    expect((await stands())["1"]).toBeUndefined();
    await place.place(id, null, "ai", emit);
    expect(told.at(-1)).toEqual({ docId: id, type: "failed", message: "No credit." });
  });

  it("never overrides the reader, who may have decided while the AI was thinking", async () => {
    await asks("What is it?");
    let go!: (e: AskEvent[]) => void;
    replies.push(new Promise((r) => (go = r)));
    const placing = place.place(id, ["1"], "ai", emit);
    expect(await place.move(id, "1", { level: 2, under: null })).toEqual({ level: 2, under: null, by: "reader" });
    go(reply([{ id: "1", level: 0, under: null, next: "Why so?" }]));
    await placing;
    expect((await stands())["1"]).toEqual({ level: 2, under: null, by: "reader", next: "Why so?" });
  });

  it("tells the AI which answer is asked about, when it is not the last one in the exchange", async () => {
    const seen: string[] = [];
    const listening: Provider = { ...createFake(), ask: (req, onEvent) => (seen.push(buildPrompt(req)), createFake().ask(req, onEvent)) };
    const service = new AskService(lib, { fake: listening }, () => new Date());
    const put = (question: string, n: number | null, about?: string) => new Promise<void>((resolve, reject) => void service.start({ docId: id, n, anchor: null, question, providerId: "fake", ...(about ? { about } : {}) }, (u) => u.type === "done" && resolve()).catch(reject));
    await put("What is it?", null);
    await put("What else?", 1, "1");
    await put("Why does this hold?", 1, "1");
    const told = "asked about your answer to: What is it?";
    expect(seen.map((p) => p.includes(told))).toEqual([false, false, true]);
  });

  it("places a collection's questions by the same rules, told which documents they are about, apart from any document's own", async () => {
    const other = (await lib.add(join(import.meta.dirname, "../fixtures/two-pages.pdf"), new Date())).id;
    const gone = (await lib.add(join(import.meta.dirname, "../fixtures/two-pages.pdf"), new Date())).id;
    await lib.rename(other, "The other one");
    await lib.rename(gone, "Taken out");
    const cols = new Collections(lib);
    const { id: col } = await cols.create("Pair", [id, other, gone], new Date());
    await cols.removeSource(col, 3);
    await new Promise<void>((resolve, reject) => void ask.start({ docId: col, collection: true, n: null, anchor: null, question: "How do they differ?", providerId: "fake" }, (u) => u.type === "done" && resolve()).catch(reject));
    replies.push(reply([{ id: "1", level: 0, under: null, next: "Why do they differ?" }]));
    await place.place(col, null, "ai", emit, true);
    const prompt = buildPrompt(requests[0]!);
    expect(prompt).toContain('The reader is reading these documents together: "two-pages"; "The other one".');
    expect(prompt).toContain("sets side by side");
    expect(prompt).not.toContain("Taken out");
    const standing = { level: 0, under: null, by: "ai", next: "Why do they differ?" };
    expect(told).toEqual([{ docId: col, collection: true, type: "placing" }, { docId: col, collection: true, type: "placed", stands: { "1": standing } }]);
    expect((await loadCollection(cols.dir(col))).questions[0]!.turns[0]!.stands).toEqual(standing);
    expect(await readFile(join(cols.dir(col), "record.md"), "utf8")).toContain("*What the texts say.*");
    expect(await place.move(col, "1", { level: 1, under: null }, true)).toEqual({ level: 1, under: null, by: "reader" });
    expect((await loadCollection(cols.dir(col))).questions[0]!.turns[0]!.stands).toMatchObject({ level: 1, by: "reader" });
    expect((await loadRecord(lib.dir(id))).questions).toEqual([]);
  });

  it("is not undone by an answer that is arriving, and stops when told to", async () => {
    await asks("What is it?");
    replies.push(new Promise(() => {}));
    const placing = place.place(id, null, "ai", emit);
    await asks("And this?", 1);
    await place.move(id, "1", { level: 1, under: null });
    await asks("And that?", 1);
    expect((await stands())["1"]).toEqual({ level: 1, under: null, by: "reader" });
    await place.stopAll();
    await placing;
    expect(told.filter((u) => u.type !== "placing")).toEqual([]);
  });
});
