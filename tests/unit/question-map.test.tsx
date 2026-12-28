// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QuestionMap } from "../../src/renderer/src/QuestionMap";
import { stopAt, typeFor } from "../../src/renderer/src/MapChart";
import type { Core, Question, Remark, Standing, Turn } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

// Recording itself is the browser's; what is done with the words is what matters here.
const recorder = vi.hoisted(() => ({ startRecording: vi.fn(async () => ({ stop: async () => new Float32Array(16000).fill(0.5), cancel: () => {} })) }));
vi.mock("../../src/renderer/src/recorder", () => recorder);

let app: ReturnType<typeof stubApp>["app"];
beforeEach(() => {
  // As the reader left it: most of what is tried here is said of the questions as they were asked.
  localStorage.setItem("reading-app.map", "questions");
  ({ app } = stubApp());
  window.app = app;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const at = (level: 0 | 1 | 2 | 3, under: string | null = null, next?: string): Standing => ({ level, under, by: "ai", ...(next ? { next } : {}) });
const turn = (question: string, minute: number, stands?: Standing, more: { about?: string; answer?: string; core?: Core; said?: string } = {}) => ({ question, answer: `About ${question}`, status: "done" as const, provider: "fake", asked: `2026-12-20T10:0${minute}:00.000Z`, ...(stands ? { stands } : {}), ...more });
const QUESTIONS: Question[] = [
  { n: 1, anchor: { page: 1, quote: "divide by the root" }, boxes: [{ page: 1, x: 0.1, y: 0.5, w: 0.5, h: 0.02 }], turns: [turn("Why divide?", 0, at(0), { core: { gist: "Large sums flatten it.", rests: ["Sums grow", "Large sums flatten"] } }), turn("Simpler?", 1, { same: true, by: "ai" }), turn("Why small?", 2, at(1, "1", "Why p(1 − p)?"), { core: { gist: "The slope shrinks.", rests: [], alike: ["2"] } })] },
  { n: 2, anchor: null, at: { page: 3, y: 0.5 }, turns: [turn("What is a head?", 3, at(0, null, "Why several heads?"))] },
];
const SECTIONS = [{ title: "Attention", page: 1, y: 0.2 }, { title: "Why it works", page: 2, y: 0.1 }, { title: "Heads", page: 3, y: 0.1 }];

describe("where a long map opens", () => {
  it("is at the beginning of a question, with the last one whole in sight", () => {
    expect(stopAt([0, 150, 300], 280, 290, 280)).toBe(0);
    expect(stopAt([0, 150, 300], 430, 290, 430)).toBe(150);
    // One longer than the pane begins at its top.
    expect(stopAt([0, 150, 300], 900, 290, 900)).toBe(300);
  });

  it("is at the question before, when the last one alone would leave the map empty under it", () => {
    expect(stopAt([0, 150, 300], 470, 290, 470)).toBe(150);
    // Not where that would put the last one out of sight.
    expect(stopAt([0, 400], 520, 290, 520)).toBe(400);
  });
});

function show(over: Partial<Parameters<typeof QuestionMap>[0]> = {}) {
  const props = { own: "map/d", questions: QUESTIONS, running: null, placing: false, problem: null, auto: true, ready: true, opened: undefined, onOpened: vi.fn(), asking: 0, starters: [], canSuggest: false, suggesting: false, sections: SECTIONS, onSection: vi.fn(), onAuto: vi.fn(), onAsk: vi.fn(async () => {}), onBegin: vi.fn(async () => {}), onSuggest: vi.fn(), onWriting: vi.fn(), onSay: vi.fn(async () => {}), comparing: {}, onCompare: vi.fn(), onPlace: vi.fn(), onMove: vi.fn(async () => {}), onRead: vi.fn(), ...over };
  const { rerender } = render(<QuestionMap {...props} />);
  return { ...props, again: (next: typeof over) => rerender(<QuestionMap {...props} {...next} />) };
}
const flags = () => within(screen.getByRole("list", { name: "Questions, each with its depth" }));
const flag = (words: string) => flags().getByRole("button", { name: new RegExp(`^${words.replace(/[?()]/g, "\\$&")}`) });
const next = () => within(screen.getByRole("list", { name: "Questions that could be asked next" }));
const panel = (name: string) => within(screen.getByRole("region", { name }));

describe("the size of the words on the map", () => {
  it("follows the width of a column, up to the size the reader has their text at, and stays readable", () => {
    expect([90, 166, 200, 340].map((zone) => typeFor(zone, 1))).toEqual([13, 14, 15, 15]);
    // Larger print is given where the columns have room for it, and only there.
    expect([90, 166, 200, 340].map((zone) => typeFor(zone, 1.3))).toEqual([13, 14, 16.5, 19.5]);
    // Before it has been laid out nothing is known of its width.
    expect(typeFor(0, 1)).toBe(15);
  });
});

describe("the question map", () => {
  it("offers to have titles written for long questions that stand on the overview as they were asked", async () => {
    localStorage.setItem("reading-app.map", "overview");
    const long = "Then what is it that the third step holds back, and what would happen without it?";
    const questions = [{ n: 1, anchor: null, turns: [turn(long, 0, at(0)), turn("Why so?", 1, at(1, "1")), turn(`${long} And why?`, 2, at(1, "1"), { core: { gist: "So.", rests: [], name: "What it holds back" } })] }];
    const { onPlace, again } = show({ questions });
    expect(screen.getByText("One question has no short title yet.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Write it" }));
    expect(onPlace).toHaveBeenCalledExactlyOnceWith(["1"]);
    again({ questions: [{ ...questions[0]!, turns: questions[0]!.turns.map((t) => ({ ...t, core: { gist: "So.", rests: [], name: "A title" } })) }] });
    expect(screen.queryByRole("button", { name: "Write it" })).toBeNull();
  });

  it("puts each question at its depth, beside the part of the text its line began at", () => {
    show();
    expect(flags().getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Why divide? What the text says, Attention", "Why small? How it works, asked about: Why divide?", "What is a head? What the text says, Heads"]);
    expect(["What the text says", "How it works", "Why it must be so", "Basic facts"].every((name) => screen.getByText(name))).toBe(true);
    expect(screen.getAllByRole("button", { expanded: true }).map((b) => b.textContent)).toEqual(["Attention", "Heads"]);
    expect(screen.getByRole("button", { name: "Why it works" })).toBeTruthy(); // nothing asked there yet
    expect(document.body.textContent).not.toMatch(/reached basic facts|stayed on the surface/);
  });

  it("says which way the depths go at their side, and over the map for a text without parts, whose questions have that room", () => {
    show();
    expect(screen.getByText("Deeper to the right").closest(".depths")).toBeTruthy();
    cleanup();
    show({ sections: null });
    expect(screen.getByText("Deeper to the right").closest(".keys")).toBeTruthy();
    expect(screen.getByText("What the text says").style.left).toBe("24px");
  });

  it("says how many questions stand above what is seen, and goes to the first of them", () => {
    show();
    const chart = document.querySelector<HTMLElement>(".chart")!;
    chart.scrollTo = vi.fn();
    expect(screen.queryByRole("button", { name: /above/ })).toBeNull();
    chart.scrollTop = 2000;
    fireEvent.scroll(chart);
    fireEvent.click(screen.getByRole("button", { name: "3 above" }));
    expect(chart.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    chart.scrollTop = 0;
    fireEvent.scroll(chart);
    expect(screen.queryByRole("button", { name: /above/ })).toBeNull();
  });

  it("does not say of a question asked at the top of the document, about no passage, that it is about the opening", () => {
    const q = (n: number, y: number): Question => ({ n, anchor: null, at: { page: 1, y }, turns: [turn(`Ask ${n}?`, n, at(0))] });
    show({ questions: [q(1, 0.03), q(2, 0.15)] });
    expect(flag("Ask 1?").getAttribute("aria-label")).toContain("The whole text");
    // Further on it is as near as can be told.
    expect(flag("Ask 2?").getAttribute("aria-label")).toContain("The opening");
  });

  it("draws a line back to a question less deep than the one it came of too, which says beside its flag what it leads on from", () => {
    const q = QUESTIONS[0]!;
    show({ questions: [{ ...q, turns: [turn("Why divide?", 0, at(2)), turn("What is a sum?", 1, at(0, "1")), turn("Why small?", 2, at(3, "1"))] }] });
    const lines = [...document.querySelectorAll("path.thread:not([d='M1 6H25'])")].map((p) => p.getAttribute("d")!);
    expect(lines).toHaveLength(2);
    // It goes down beside what the first question says, and comes to the other from above.
    expect(lines.filter((d) => /L([\d.]+) [\d.]+$/.test(d) && d.split("Q").length === 4)).toHaveLength(1);
    expect(flag("What is a sum?").querySelector(".from")!.textContent).toBe("from 1");
    expect(flag("Why small?").querySelector(".from")).toBeNull();
  });

  it("leads a line to one as deep from the foot of the flag it came of, clear of the line that comes to that flag", () => {
    const q = QUESTIONS[0]!;
    show({ questions: [{ ...q, turns: [turn("Why divide?", 0, at(0)), turn("Why small?", 1, at(1, "1")), turn("How small?", 2, at(1, "1.1"))] }] });
    const [into, from] = [...document.querySelectorAll("path.thread:not([d='M1 6H25'])")].map((p) => p.getAttribute("d")!.match(/^M([\d.]+) ([\d.]+).*?([\d.]+) ([\d.]+)$/)!.slice(1).map(Number)) as [number[], number[]];
    expect(from[0]).toBe(into[2]);
    expect(from[1]! - into[3]!).toBeGreaterThan(5);
  });

  it("leads the second line out of a question from the foot of its flag, so that it does not seem to come of the first one's end", () => {
    const q = QUESTIONS[0]!;
    show({ questions: [{ ...q, turns: [turn("Why divide?", 0, at(0)), turn("Why small?", 1, at(1, "1")), turn("How small?", 2, at(2, "1"))] }] });
    const [first, second] = [...document.querySelectorAll("path.thread:not([d='M1 6H25'])")].map((p) => p.getAttribute("d")!.match(/^M([\d.]+) ([\d.]+)/)!.slice(1).map(Number)) as [number[], number[]];
    expect(second[0]).toBeLessThan(first[0]!);
    expect(second[1]).toBeGreaterThan(first[1]!);
  });

  it("rules off each part that something was asked about from the one before it", () => {
    show();
    const named = document.querySelectorAll(".named").length;
    expect(named).toBeGreaterThan(1);
    expect(document.querySelectorAll(".water line.rule").length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".water line.rule").length).toBeLessThan(named);
  });

  it("opens a collection's document from its name beside the map, and has no button that does nothing", async () => {
    const onSource = vi.fn();
    const sources = [{ n: 1, id: "a", title: "Trees" }, { n: 2, id: "b", title: "Fridges" }] as never;
    show({ collection: { sources, onCite: vi.fn(), onSource } });
    await userEvent.click(screen.getByRole("button", { name: "2. Fridges" }));
    expect(onSource).toHaveBeenCalledWith(expect.objectContaining({ id: "b" }));
    expect(screen.queryByRole("button", { name: "Several documents" })?.getAttribute("title")).not.toBe("Read it on the page");
  });

  it("goes to a part of the text that nothing was asked about, without calling it left undone", async () => {
    const { onSection } = show();
    await userEvent.click(screen.getByRole("button", { name: "Why it works" }));
    expect(onSection).toHaveBeenLastCalledWith(SECTIONS[1]);
    const home = panel("Where you left off");
    expect(home.getByRole("button", { name: "What is a head?" })).toBeTruthy();
    expect(home.queryByText("You have not asked about this part yet.")).toBeNull();
    expect(home.queryByRole("checkbox")).toBeNull();
  });

  it("does not call a map empty whose questions are still being read", () => {
    const { again } = show({ questions: [], ready: false });
    expect(screen.queryByText("Start wherever you like")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Opening your questions…");
    again({ ready: true, questions: QUESTIONS });
    expect(screen.getByRole("region", { name: "Where you left off" })).toBeTruthy();
  });

  it("draws only the reader's own questions until one is opened, then where that one leads", async () => {
    show();
    const drawn = () => next().queryAllByRole("button", { hidden: true }).filter((b) => !b.hasAttribute("data-quiet")).map((b) => b.textContent);
    expect(drawn()).toEqual([]);
    // What the flags mean is said in the same words whatever is on the map.
    const key = () => within(screen.getByRole("list", { name: "What the flags mean" })).getAllByRole("listitem").map((l) => l.textContent);
    const said = key();
    // It is said beside the map, where they are offered.
    expect(said).not.toContain("+You could ask next");
    // They are offered beside the map meanwhile, the latest first.
    expect(panel("Where you left off").getAllByRole("button", { name: /^Ask this/ }).map((b) => b.textContent)).toEqual(["+Why several heads?", "+Why p(1 − p)?"]);
    await userEvent.click(flag("Why small?"));
    expect(drawn()).toEqual(["+Go further"]);
    expect(key().filter((k) => k !== "Same idea at work")).toEqual(said);
  });

  it("moves nothing on the map when a question is opened, and says beside it what can be asked", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute("data-ask") ? 160 : 40;
    });
    show();
    const places = () => flags().getAllByRole("button").map((b) => b.style.transform);
    const before = places();
    await userEvent.click(flag("What is a head?"));
    expect(places()).toEqual(before);
    const ask = next().getByRole("button", { name: "Ask this: Why several heads?" });
    expect(ask.querySelector(".words")!.textContent).toBe("Go further");
    expect(ask.title).toBe("Why several heads?");
    tall.mockRestore();
  });

  it("keeps the open question in sight when the map is shown another way, which is another length", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("q") ? (this.hasAttribute("data-brief") ? 40 : 200) : 20;
    });
    localStorage.setItem("reading-app.map", "overview");
    show({ questions: [1, 2, 3, 4, 5].map((n) => ({ n, anchor: null, at: { page: 3, y: 0.5 }, turns: [turn(`Question ${n}?`, n, at(0))] })) });
    await userEvent.click(flag("Question 5?"));
    await userEvent.click(screen.getByRole("button", { name: "Questions" }));
    const y = Number(/, ([\d.]+)px/.exec(flag("Question 5?").style.transform)![1]);
    expect(y).toBeGreaterThan(800);
    expect(y - document.querySelector(".chart")!.scrollTop).toBeLessThan(120);
    tall.mockRestore();
  });

  it("says of a question how many follow-ups are kept with it", () => {
    show();
    expect(flag("Why divide?").textContent).toContain("With 1 follow-up");
    expect(flag("What is a head?").textContent).not.toContain("follow-up");
  });

  it("marks the lines of the exchange that the pointer is on, or that the keys have gone to, and none for a question that is only open", async () => {
    const q = QUESTIONS[0]!;
    show({ questions: [{ ...q, turns: [turn("Why divide?", 0, at(0)), turn("Why small?", 1, at(1, "1")), turn("What is a sum?", 2, at(2, "1.1"))] }, { ...QUESTIONS[1]!, turns: [turn("What is a head?", 3, at(0)), turn("Why several?", 4, at(1, "2"))] }] });
    const lit = () => document.querySelectorAll(".lines .thread[data-lit]").length;
    expect(lit()).toBe(0);
    await userEvent.hover(flag("Why small?"));
    expect(lit()).toBe(2);
    await userEvent.unhover(flag("Why small?"));
    expect(lit()).toBe(0);
    // Open, and the pointer gone from it: it is known by its flag, and no line is heavier than another.
    await userEvent.click(flag("Why several?"));
    await userEvent.unhover(flag("Why several?"));
    expect(flag("Why several?").getAttribute("aria-pressed")).toBe("true");
    expect(lit()).toBe(0);
    // Gone to with the keys, a question is where the reader is, as it is under the pointer.
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(flag("What is a head?"));
    expect(lit()).toBe(1);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(flag("Why divide?"));
    expect(lit()).toBe(2);
    // The pointer used again, elsewhere, the keys are where the reader is no longer.
    await userEvent.click(screen.getByText("Deeper to the right"));
    expect(lit()).toBe(0);
  });

  it("puts a question about no passage beside the part its answer was found in", () => {
    const loose: Question[] = [{ n: 1, anchor: null, turns: [turn("Is it real?", 0, at(0))] }];
    const { again } = show({ questions: loose });
    expect(flag("Is it real?").getAttribute("aria-label")).toMatch(/^Is it real\? What the text says, The whole/);
    again({ questions: loose, rests: { 1: { page: 2, y: 0.5 } } });
    expect(flag("Is it real?").getAttribute("aria-label")).toBe("Is it real? What the text says, Why it works");
  });

  it("opens the question that was open when the reader left the map, and tells which one is", async () => {
    const { onOpened } = show({ opened: "2", openAt: "1" });
    expect(screen.getByRole("region", { name: "What is a head?" })).toBeTruthy();
    await userEvent.click(flag("Why small?"));
    expect(onOpened).toHaveBeenLastCalledWith("1.2");
    cleanup();
    show({ opened: null, openAt: "1" }); // closed on purpose
    expect(screen.getByRole("region", { name: "Where you left off" })).toBeTruthy();
  });

  it("begins a question of the reader's own here when told to, not about the open one", async () => {
    const { again } = show({ opened: "1" });
    again({ asking: 1 });
    expect(screen.getByRole("region", { name: "Where you left off" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Ask your own question" }));
  });

  it("gives what is read more room beside a map of a few questions, and says no page where all were asked on one", () => {
    const some = (n: number): Question[] => Array.from({ length: n }, (_, i) => ({ n: i + 1, anchor: { page: 1, quote: "x", prefix: "", suffix: "" }, turns: [turn(`Why ${i}?`, 0, at(0))] }));
    const { again } = show({ questions: some(3), sections: [] });
    const map = screen.getByRole("main");
    expect(map.hasAttribute("data-few")).toBe(true);
    expect(screen.queryByText("Page 1")).toBeNull();
    again({ questions: some(6), sections: [] });
    expect(map.hasAttribute("data-few")).toBe(false);
  });

  it("puts the answer away while the reader says it in their own words, and has it back at a press", async () => {
    show();
    await userEvent.click(flag("Why divide?"));
    const here = panel("Why divide?");
    const answer = here.getByText(QUESTIONS[0]!.turns[0]!.answer);
    await userEvent.click(here.getByRole("button", { name: "In your own words" }));
    expect(answer.isConnected).toBe(false);
    await userEvent.click(here.getByRole("button", { name: "Show the answer" }));
    expect(here.getByText(QUESTIONS[0]!.turns[0]!.answer)).toBeTruthy();
    await userEvent.click(here.getByRole("button", { name: "Ask about this" }));
    await userEvent.click(here.getByRole("button", { name: "In your own words" }));
    expect(here.queryByText(QUESTIONS[0]!.turns[0]!.answer)).toBeNull();
    await userEvent.click(here.getByRole("button", { name: "Ask about this" }));
    expect(here.getByText(QUESTIONS[0]!.turns[0]!.answer)).toBeTruthy();
  });

  it("does not name a list of references that nothing was asked about", () => {
    show({ sections: [{ title: "Attention", page: 1, y: 0 }, { title: "Results", page: 2, y: 0 }, { title: "References", page: 9, y: 0 }] });
    expect(screen.queryByText(/References/)).toBeNull();
    expect(screen.getByText("Results")).toBeTruthy();
  });

  it("does not put the answer in the reader's mouth: beside it stands what they themselves held", async () => {
    const held = (view?: string): Question[] => [{ n: 1, anchor: null, turns: [turn("I hold that every map argues. Attack that.", 0, at(0), { core: { gist: "Omission is too thin to be an argument.", rests: [], stance: "holds", name: "Maps as arguments", ...(view ? { view } : {}) } })] }];
    const { again } = show({ questions: held("Every map argues.") });
    await userEvent.click(screen.getByRole("button", { name: "Short answers" }));
    const said = () => [...document.querySelectorAll(".q[data-came] > :not(.mark)")].map((el) => el.textContent);
    expect(said()).toEqual(["Maps as arguments", "You: “Every map argues.”", "Omission is too thin to be an argument."]);
    again({ questions: held() });
    expect(said()).toEqual(["Maps as arguments", "Omission is too thin to be an argument."]);
    await userEvent.click(screen.getByRole("button", { name: "Questions" }));
    expect(screen.getByText("Your idea")).toBeTruthy();
  });

  it("says in the overview too that a question is still being placed", () => {
    localStorage.setItem("reading-app.map", "overview");
    show({ questions: [{ n: 1, anchor: null, turns: [turn("Why divide?", 0)] }], placing: true });
    expect(screen.getByText("Finding its place…")).toBeTruthy();
  });

  it("folds a part to its flags, and unfolds it", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Attention" }));
    expect(flag("Why divide?").hasAttribute("data-fold")).toBe(true);
    expect(flag("What is a head?").hasAttribute("data-fold")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Attention" }));
    expect(flag("Why divide?").hasAttribute("data-fold")).toBe(false);
  });

  it("opens in a small window with all the questions in sight, however few", () => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-height"), addEventListener() {}, removeEventListener() {} }));
    show();
    expect(screen.getByRole("button", { name: "Overview" }).getAttribute("aria-pressed")).toBe("true");
    vi.unstubAllGlobals();
  });

  it("opens with the answers in short while there are few, and stays so as more are asked", () => {
    localStorage.clear();
    const { again } = show();
    const on = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    expect(on("Short answers")).toBe("true");
    again({ questions: [...QUESTIONS, ...[4, 5, 6].map((n): Question => ({ n, anchor: null, turns: [turn(`And ${n}?`, n, at(0))] }))] });
    expect(on("Short answers")).toBe("true");
  });

  it("opens on the overview when there are more, until the reader has chosen otherwise", async () => {
    localStorage.clear();
    const many = { questions: [...QUESTIONS, ...[4, 5, 6].map((n): Question => ({ n, anchor: null, turns: [turn(`And ${n}?`, n, at(0))] }))] };
    show(many);
    expect(screen.getByRole("button", { name: "Overview" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "Short answers" }));
    cleanup();
    show(many);
    expect(screen.getByRole("button", { name: "Short answers" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the whole shape at once: each question in a line, whatever is open", async () => {
    show();
    await userEvent.click(flag("Why divide?"));
    await userEvent.click(screen.getByRole("button", { name: "Overview" }));
    expect(flags().getAllByRole("button").every((b) => b.hasAttribute("data-brief") && !b.hasAttribute("data-fold"))).toBe(true);
    // One that could be asked takes no more room than one that was.
    const offers = within(screen.getByRole("list", { name: "Questions that could be asked next" })).queryAllByRole("button", { hidden: true });
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.every((b) => b.hasAttribute("data-brief"))).toBe(true);
    // A part's name goes to where it begins in the text, as there is nothing to fold.
    expect(screen.getByRole("button", { name: "Attention" }).hasAttribute("aria-expanded")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Questions" }));
    expect(flags().getAllByRole("button").some((b) => b.hasAttribute("data-brief"))).toBe(false);
  });

  it("has a line or two of each question under its flag in the overview, where there is room for all of them", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
    show();
    await userEvent.click(screen.getByRole("button", { name: "Overview" }));
    expect(flags().getAllByRole("button").some((b) => b.hasAttribute("data-fold"))).toBe(false);
    expect(flags().getAllByRole("button").every((b) => b.hasAttribute("data-brief"))).toBe(true);
    tall.mockRestore();
  });

  it("leaves room in the overview for what says where a question came from", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
    const q = QUESTIONS[0]!;
    show({ sections: [], questions: [{ ...q, turns: [turn("Why divide?", 0, at(2)), turn("What is a sum?", 1, at(0, "1")), turn("Why small?", 2, at(0, "1"))] }] });
    await userEvent.click(screen.getByRole("button", { name: "Overview" }));
    const y = (words: string) => Number(/, (\d+)px/.exec(flag(words).style.transform)![1]);
    // A flag, the line that says "from 1", and its name.
    expect(y("Why small?") - y("What is a sum?")).toBeGreaterThanOrEqual(20 + 22 + 3 + 18);
    tall.mockRestore();
  });

  it("leaves out the suggested questions once the reader has gone their own way: these may well have been asked in other words", () => {
    const own = [1, 2, 3].map((n): Question => ({ n, anchor: null, turns: [turn(`Ask ${n}?`, n, at(0, null, `Why ${n}?`))] }));
    const offered = () => panel("Where you left off").getAllByRole("button", { name: /^Ask this/ }).map((b) => b.getAttribute("aria-label"));
    const { again } = show({ questions: own, starters: ["What is found?"] });
    expect(offered()).toEqual(["Ask this: Why 3?", "Ask this: Why 2?", "Ask this: Why 1?"]);
    // Begun from that list, or hardly begun, it goes on.
    again({ questions: [{ ...own[0]!, suggested: true }, ...own.slice(1)], starters: ["What is found?"] });
    expect(offered()).toContain("Ask this: What is found?");
    again({ questions: own.slice(0, 1), starters: ["What is found?"] });
    expect(offered()).toContain("Ask this: What is found?");
  });

  it("offers first what is in the language the reader asked in last", () => {
    show({ questions: [{ n: 1, anchor: null, turns: [turn("树为什么保温？", 0, at(0, null, "为什么树冠会留住热量？"))] }, { n: 2, anchor: null, turns: [turn("Why divide?", 1, at(0, null, "Why does a sum grow?"))] }, { n: 3, anchor: null, turns: [turn("那白天呢？", 2, at(3))] }] });
    expect(panel("Where you left off").getAllByRole("button", { name: /^Ask this/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Ask this: 为什么树冠会留住热量？", "Ask this: Why does a sum grow?"]);
  });

  it("calls a question by its name in the overview, and by its own words elsewhere", async () => {
    show({ questions: QUESTIONS.map((q) => (q.n === 2 ? { ...q, turns: [{ ...q.turns[0]!, core: { gist: "One of several.", rests: [], name: "Attention heads" } }] } : q)) });
    expect(flag("What is a head?").querySelector(".words")!.textContent).toBe("What is a head?");
    await userEvent.click(screen.getByRole("button", { name: "Overview" }));
    expect([...document.querySelectorAll("ol .words")].map((w) => w.textContent)).toContain("Attention heads");
    // Over its answer in short, it is known by that name too.
    await userEvent.click(screen.getByRole("button", { name: "Short answers" }));
    expect(flag("One of several.").querySelector(".over")!.textContent).toBe("Attention heads");
  });

  it("draws the parts nothing was asked about as one line in a long text, until that is opened", async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ title: `Part ${i + 1}`, page: i + 1, y: 0 }));
    show({ sections: many });
    expect(screen.queryByRole("button", { name: "Part 7" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Part 4\u00a0– Part 20" }));
    expect(screen.getByRole("button", { name: "Part 7" })).toBeTruthy();
  });

  it("names the pages in a text that has no headings", () => {
    show({ sections: [] });
    expect(screen.getAllByRole("button", { expanded: true }).map((b) => b.textContent)).toEqual(["Page 1", "Page 3"]);
  });

  it("opens an answer beside the map with its passage and the follow-ups that only repeat it, and closes it with Escape", async () => {
    const { onMove, onRead } = show();
    await userEvent.click(flag("Why divide?"));
    const open = panel("Why divide?");
    expect(open.getByText("divide by the root")).toBeTruthy();
    expect(open.getByText("About Why divide?")).toBeTruthy();
    expect(open.getByText("About Simpler?")).toBeTruthy();
    expect(open.queryByText("About Why small?")).toBeNull();
    await userEvent.click(open.getByRole("button", { name: "Give it its own place" }));
    expect(onMove).toHaveBeenCalledWith("1.1", { level: 0, under: "1" });
    await userEvent.click(open.getByRole("button", { name: "divide by the root Read it on page 1" }));
    expect(onRead).toHaveBeenCalledWith(1, 0);
    // A follow-up is gone to, and not the head of its thread.
    await userEvent.click(flag("Why small?"));
    await userEvent.click(screen.getByRole("button", { name: "Read it beside page 1" }));
    expect(onRead).toHaveBeenLastCalledWith(1, 2);
    await userEvent.click(flag("What is a head?"));
    await userEvent.click(screen.getByRole("button", { name: "Read it on the page" }));
    expect(onRead).toHaveBeenLastCalledWith(2, 0);
    await userEvent.click(flag("Why divide?"));
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("region", { name: "Where you left off" })).toBeTruthy();
    expect(document.activeElement).toBe(flag("Why divide?"));
    // Going back to it does not move the map, which would cut off what stands at its top.
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    focus.mockRestore();
  });

  it("asks the deeper question at one press, and draws it one level down at once", async () => {
    const { onAsk, again } = show();
    await userEvent.click(flag("Why small?"));
    await userEvent.click(next().getByRole("button", { name: "Ask this: Why p(1 − p)?" }));
    expect(onAsk).toHaveBeenCalledWith("Why p(1 − p)?", "1.2");
    const asked = QUESTIONS.map((q) => (q.n === 1 ? { ...q, turns: [...q.turns, turn("Why p(1 − p)?", 4, undefined, { about: "1.2", answer: "" })] } : q));
    again({ questions: asked, running: 1 });
    expect(flag("Why p(1 − p)?").getAttribute("aria-label")).toBe("Why p(1 − p)? Why it must be so, asked about: Why small?");
    expect(panel("Why p(1 − p)?").getByText("Thinking…")).toBeTruthy();
    // Nothing else can be asked until it is answered.
    await userEvent.click(flag("What is a head?"));
    expect((next().getByRole("button", { name: "Ask this: Why several heads?" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("draws one the reader thought of only where it belongs, and says meanwhile that this is awaited", async () => {
    const { again } = show();
    const asked = (stands?: Turn["stands"], answer = "") => QUESTIONS.map((q) => (q.n === 1 ? { ...q, turns: [...q.turns, turn("And who noticed?", 4, stands, { about: "1.2", answer })] } : q));
    const drawn = () => screen.queryByRole("button", { name: /^And who noticed\?.*asked about/ });
    again({ questions: asked(), running: 1 });
    expect(drawn()).toBeNull();
    // It is not lost meanwhile: it is what they left off at.
    expect(panel("Where you left off").getByRole("button", { name: /And who noticed\?/ })).toBeTruthy();
    expect(screen.getByText("The new question is put on the map once it is answered.")).toBeTruthy();
    again({ questions: asked(undefined, "Vaswani."), placing: true });
    expect(drawn()).toBeNull();
    expect(screen.getByRole("status").className).toBe("state");
    expect(screen.getByRole("status").textContent).toBe("Finding where your question belongs…");
    expect(panel("Where you left off").getByRole("button", { name: /And who noticed\?/ })).toBeTruthy();
    again({ questions: asked({ level: 0, under: "1.2", by: "ai" }, "Vaswani."), placing: false });
    expect(drawn()).not.toBeNull();
  });

  it("puts a question that could not be asked back in the field, and says why", async () => {
    show({ onAsk: vi.fn(async () => Promise.reject(new Error("No credit."))) });
    await userEvent.click(flag("What is a head?"));
    await userEvent.type(screen.getByRole("textbox", { name: "Ask your own question" }), "And why?{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("No credit.");
    expect((screen.getByRole("textbox", { name: "Ask your own question" }) as HTMLTextAreaElement).value).toBe("And why?");
  });

  it("asks why an answer holds at one press, in words that say what, only where there is no deeper question to offer", async () => {
    const core = { gist: "Heat goes one way.", rests: [] };
    const { onAsk } = show({ questions: [{ n: 1, anchor: null, turns: [turn("What is it?", 0, at(0), { core })] }, { n: 2, anchor: null, turns: [turn("And this?", 1, at(0, null, "Why this?"))] }] });
    await userEvent.click(flag("And this?"));
    expect(screen.queryByRole("button", { name: "Ask why this holds" })).toBeNull();
    await userEvent.click(flag("What is it?"));
    await userEvent.click(screen.getByRole("button", { name: "Ask why this holds" }));
    expect(onAsk).toHaveBeenCalledExactlyOnceWith("Why is this so: Heat goes one way?", "1");
  });

  it("lets the reader say it in their own words, typed or spoken, and holds them against what the answer rests on", async () => {
    app.speech.transcribe.mockResolvedValue("so we divide");
    const { onSay, onCompare, again } = show();
    await userEvent.click(flag("Why divide?"));
    // One field, always in sight, for a question or for the reader's own words.
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    const own = () => userEvent.click(screen.getByRole("button", { name: "In your own words" }));
    await own();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(document.activeElement).toBe(screen.getByRole("textbox")); // to be typed in at once
    const words = () => screen.getByRole("textbox", { name: "Say it in your own words" }) as HTMLTextAreaElement;
    const compare = () => screen.getByRole("button", { name: "Compare with the answer" }) as HTMLButtonElement;
    expect(compare().disabled).toBe(true);
    expect(screen.queryByText("Sums grow")).toBeNull();
    await userEvent.type(words(), "Sums get big,");
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    await vi.waitFor(() => expect(words().value).toBe("Sums get big, so we divide"));
    expect(onSay).not.toHaveBeenCalled(); // what was heard can be put right first
    await userEvent.click(compare());
    expect(onSay).toHaveBeenCalledExactlyOnceWith("1", "Sums get big, so we divide");
    expect(onCompare).toHaveBeenCalledExactlyOnceWith("1");
    const said = QUESTIONS.map((q) => (q.n === 1 ? { ...q, turns: q.turns.map((t, i) => (i === 0 ? { ...t, said: "Sums get big, so we divide", remark: { is: "fits" as const } } : t)) } : q));
    again({ questions: said });
    expect(screen.getByText("Sums get big, so we divide")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "What the answer rests on" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Sums grow", "Large sums flatten"]);
    expect(flag("Why divide?").hasAttribute("data-said")).toBe(true);
    // The field is for questions again. Going back to it, the reader's words are there to be changed.
    expect((screen.getByRole("textbox", { name: "Ask your own question" }) as HTMLTextAreaElement).value).toBe("");
    await own();
    expect(words().value).toBe("Sums get big, so we divide");
  });

  it("says in a sentence what of the reader's words is the wrong way round or left out, and marks nothing", async () => {
    const said = (remark?: Remark) => QUESTIONS.map((q) => (q.n === 1 ? { ...q, turns: q.turns.map((t, i) => (i === 0 ? { ...t, said: "Sums shrink.", ...(remark ? { remark } : {}) } : t)) } : q));
    const { again, onCompare } = show({ questions: said(), comparing: { "1": { failed: null } } });
    await userEvent.click(flag("Why divide?"));
    const here = panel("Why divide?");
    // Nothing beside it that could be taken for a finding already.
    expect(here.getByRole("status").textContent).toBe("Comparing it with the answer…");
    expect(here.queryByText("Sums grow")).toBeNull();
    again({ questions: said({ is: "differs", text: "You have them shrinking; the answer says they grow." }) });
    expect(here.getByRole("status").textContent).toBe("You have them shrinking; the answer says they grow.");
    expect(here.queryByText(/Is one missing/)).toBeNull();
    // Until they agree, its flag has no tick, and the answer in short is not the reader's sentence.
    expect(flag("Why divide?").hasAttribute("data-said")).toBe(false);
    expect(screen.queryByText("Said in your own words")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Short answers" }));
    expect(flag("Large sums flatten it.")).toBeTruthy();
    again({ questions: said({ is: "fits" }) });
    expect(flag("Sums shrink.").getAttribute("data-said")).toBe("true");
    expect(screen.getByText("Said in your own words")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Questions" }));
    expect(here.getByRole("status").textContent).toBe("This agrees with the answer.");
    // What they added to it themself is taken up.
    again({ questions: said({ is: "fits", yours: "That sums shrink again is yours." }) });
    expect(here.getByRole("status").textContent).toBe("Nothing in this goes against the text. That sums shrink again is yours.");
    // What their words gave of it is marked, and the rest named as what else there is.
    again({ questions: said({ is: "fits", given: ["Sums grow"] }) });
    expect(within(here.getByRole("list", { name: "What the answer rests on" })).getAllByRole("listitem").map((l) => [l.textContent, l.hasAttribute("data-given")])).toEqual([["Sums grow", true], ["Large sums flatten", false]]);
    expect(here.getByText("Your words give one of the two things the answer rests on.")).toBeTruthy();
    // So is what they said rightly that is not among those.
    expect(here.queryByRole("list", { name: "What else you said rightly" })).toBeNull();
    again({ questions: said({ is: "differs", text: "They grow.", given: [], also: ["Division keeps the sum's range"] }) });
    expect(within(here.getByRole("list", { name: "What else you said rightly" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Division keeps the sum’s range"]);
    // One said before this was done, and one that failed, can be compared.
    again({ questions: said(), comparing: {} });
    await userEvent.click(here.getByRole("button", { name: "Compare it with the answer" }));
    expect(onCompare).toHaveBeenLastCalledWith("1");
    again({ questions: said(), comparing: { "1": { failed: "No credit." } } });
    expect(here.getByRole("alert").textContent).toBe("No credit.");
    await userEvent.click(here.getByRole("button", { name: "Compare again" }));
    expect(onCompare).toHaveBeenCalledTimes(2);
  });

  it("marks a question in which the reader objects, or says what they think", () => {
    const stances = ["objects", "holds"] as const;
    show({ questions: QUESTIONS.map((q, i) => ({ ...q, turns: q.turns.map((t, k) => (k === 0 && i < 2 ? { ...t, core: { gist: "So.", rests: [], stance: stances[i]! } } : t)) })) });
    const [first, second] = QUESTIONS.map((q) => flag(q.turns[0]!.question).textContent);
    expect(first).toContain("Your doubt");
    expect(second).toContain("Your idea");
  });

  it("says of an answer that a later one put right where it was, on the map and beside it", async () => {
    show({ questions: QUESTIONS.map((q) => (q.n === 2 ? { ...q, turns: [{ ...q.turns[0]!, core: { gist: "It never flattened.", rests: [], corrects: "1" } }] } : q)) });
    expect(flag("Why divide?").textContent).toContain("Corrected in 3");
    expect(flag("Why small?").textContent).not.toContain("Corrected");
    await userEvent.click(flag("Why divide?"));
    expect(panel("Why divide?").getByText("Corrected in the answer to 3.")).toBeTruthy();
  });

  it("names the mark of a shared idea only while some have it", async () => {
    show();
    expect(screen.queryByText("Same idea at work")).toBeNull();
    await userEvent.click(flag("Why small?"));
    expect(screen.getByText("Same idea at work")).toBeTruthy();
  });

  it("keeps what was typed and not sent for when the reader comes back to the map", async () => {
    show();
    await userEvent.click(flag("Why divide?"));
    await userEvent.click(screen.getByRole("button", { name: "In your own words" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Say it in your own words" }), "Half a sentence");
    cleanup();
    show();
    await userEvent.click(flag("Why divide?"));
    await userEvent.click(screen.getByRole("button", { name: "In your own words" }));
    expect((screen.getByRole("textbox", { name: "Say it in your own words" }) as HTMLTextAreaElement).value).toBe("Half a sentence");
  });

  it("has what an answer rests on found when it was placed before that was kept, and offers to try again", async () => {
    const { onPlace, again } = show();
    await userEvent.click(flag("What is a head?"));
    await userEvent.click(screen.getByRole("button", { name: "In your own words" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Say it in your own words" }), "A view");
    await userEvent.click(screen.getByRole("button", { name: "Compare with the answer" }));
    expect(onPlace).toHaveBeenCalledExactlyOnceWith(["2"]);
    const said = QUESTIONS.map((q) => (q.n === 2 ? { ...q, turns: q.turns.map((t) => ({ ...t, said: "A view" })) } : q));
    again({ questions: said, placing: true });
    expect(screen.getByText("Finding what the answer rests on…")).toBeTruthy();
    again({ questions: said, problem: "No credit." });
    await userEvent.click(screen.getByRole("button", { name: "Find what the answer rests on" }));
    expect(onPlace).toHaveBeenCalledTimes(2);
  });

  it("shows what each answer came to in place of the question, the reader's own words before the AI's, and goes on doing so when one is asked", async () => {
    const said = QUESTIONS.map((q) => (q.n === 1 ? { ...q, turns: q.turns.map((t, i) => (i === 0 ? { ...t, said: "Sums get big." } : t)) } : q));
    const { onPlace } = show({ questions: said });
    await userEvent.click(screen.getByRole("button", { name: "Short answers" }));
    expect(flags().getAllByRole("button").map((b) => b.querySelector(".words")!.textContent)).toEqual(["Sums get big.", "The slope shrinks.", "What is a head?"]);
    await userEvent.click(screen.getByRole("button", { name: "Write it" })); // the one placed before this was kept
    expect(onPlace).toHaveBeenCalledWith(["2"]);
    await userEvent.click(flag("What is a head?"));
    await userEvent.click(next().getByRole("button", { name: "Ask this: Why several heads?" }));
    expect(flags().getAllByRole("button")[0]!.querySelector(".words")!.textContent).toBe("Sums get big.");
  });

  describe("with a question as long as what one says aloud", () => {
    const LONG = "So if I have understood it, the slope of the softmax is p times one minus p, and that gets close to nothing when p is close to one. Is that right?";
    const withLong = (short?: string): Question[] => [...QUESTIONS, { n: 3, anchor: null, turns: [turn(LONG, 4, at(0), { core: { gist: "Yes, it does.", rests: [], ...(short ? { short } : {}) } })] }];

    it("writes its short form on the map, and the whole of it beside the map when it is open", async () => {
      show({ questions: withLong("Does the slope vanish near one?") });
      const it = flag("Does the slope vanish near one?");
      expect(it.querySelector(".words")!.textContent).toBe("Does the slope vanish near one?");
      expect(it.title).toBe(LONG);
      expect(panel("Where you left off").getByRole("button", { name: "Does the slope vanish near one?" })).toBeTruthy();
      await userEvent.click(it);
      expect(panel(LONG).getByRole("heading", { level: 2 }).textContent).toBe("Does the slope vanish near one?");
      expect(panel(LONG).getByText(LONG)).toBeTruthy();
    });

    it("offers to have the short form written when there is none, and has the whole at hand meanwhile", async () => {
      const { onPlace, again } = show({ questions: withLong() });
      expect(flag(LONG.slice(0, 20)).title).toBe(LONG);
      expect(screen.getByText("One long question has no short form yet.")).toBeTruthy();
      await userEvent.click(screen.getByRole("button", { name: "Write it" }));
      expect(onPlace).toHaveBeenCalledWith(["3"]);
      again({ questions: withLong("Does the slope vanish near one?") });
      expect(screen.queryByRole("button", { name: "Write it" })).toBeNull();
    });
  });

  it("leads from an answer to another that turns on the same idea, and back", async () => {
    show();
    await userEvent.click(flag("What is a head?"));
    expect(screen.getByText("The same idea is at work here")).toBeTruthy();
    await userEvent.click(panel("What is a head?").getByRole("button", { name: "Why small?" }));
    expect(panel("Why small?").getByRole("button", { name: "What is a head?" })).toBeTruthy();
  });

  it("begins at the question asked last when an arrow key is pressed with nothing chosen", async () => {
    show();
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(flag("What is a head?"));
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("region", { name: "What is a head?" })).toBeTruthy();
  });

  it("begins there too when a button elsewhere was pressed last", async () => {
    show();
    await userEvent.click(screen.getByRole("button", { name: "Questions" }));
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(flag("What is a head?"));
  });

  it("goes along the lines with the arrow keys", async () => {
    show();
    await userEvent.click(flag("Why divide?"));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(flag("Why small?"));
    expect(screen.getByRole("region", { name: "Why small?" })).toBeTruthy();
    await userEvent.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(flag("Why divide?"));
  });

  it("lets the reader say how deep a question goes and what it is about", async () => {
    const { onMove, onAuto } = show();
    await userEvent.click(flag("Why small?"));
    await userEvent.click(screen.getByRole("button", { name: "Change its place on the map" }));
    await userEvent.click(screen.getByRole("button", { name: "Why it must be so" }));
    expect(onMove).toHaveBeenLastCalledWith("1.2", { level: 2, under: "1" });
    const about = screen.getByRole("combobox", { name: "Asked about" });
    expect(within(about).getAllByRole("option").map((o) => (o as HTMLOptionElement).value)).toEqual(["", "1", "same"]);
    await userEvent.selectOptions(about, "");
    expect(onMove).toHaveBeenLastCalledWith("1.2", { level: 1, under: null });
    await userEvent.selectOptions(about, "same");
    expect(onMove).toHaveBeenLastCalledWith("1.2", { same: true });
    // Whether questions are placed by themselves is a matter for one who is putting them in place.
    await userEvent.click(screen.getByRole("checkbox", { name: /^Place my questions by themselves/ }));
    expect(onAuto).toHaveBeenCalledWith(false);
  });

  it("says which questions have no place, offers to place them, and why that failed", async () => {
    const unplaced: Question[] = [{ n: 1, anchor: null, turns: [turn("a", 0), turn("b", 1)] }];
    const { onPlace, again } = show({ questions: unplaced, problem: "No credit." });
    expect(screen.getByText("2 questions have no place on the map yet.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("No credit.");
    await userEvent.click(screen.getByRole("button", { name: "Place them" }));
    expect(onPlace).toHaveBeenCalledWith(null);
    again({ questions: unplaced, placing: true });
    expect(screen.getByRole("status").textContent).toBe("Finding where your questions belong…");
  });

  it("does not speak of a question that was never answered as one to be placed", () => {
    show({ questions: [...QUESTIONS, { n: 3, anchor: null, turns: [{ ...turn("Lost?", 5, undefined, { answer: "" }), status: "failed", error: "No credit." }] }] });
    expect(screen.queryByText(/no place on the map/)).toBeNull();
  });

  it("draws a collection's questions beside the document each is answered from, whose source marks open it", async () => {
    const sources = [{ n: 1, id: "a", title: "A", pages: 3, hasText: true }, { n: 2, id: "b", title: "B", pages: 9, hasText: true }];
    const onCite = vi.fn();
    const { onRead } = show({ sections: null, questions: [{ n: 1, anchor: null, turns: [turn("Do they agree?", 0, at(0), { answer: "They do not [2, p. 5]." })] }, { n: 2, anchor: null, turns: [turn("And why?", 1, at(1), { answer: "One [1, p. 2], two [2, p. 5]." })] }], collection: { sources, onCite }, openAt: "1" });
    expect(flags().getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["And why? How it works, Several documents", "Do they agree? What the texts say, 2. B"]);
    // Those that nothing was answered from alone are there too, by the numbers the marks have; and which of them an answer drew on.
    expect(screen.getByText("1. A")).toBeTruthy();
    expect(flag("And why?").textContent).toContain("Documents 1 and 2");
    expect(flag("Do they agree?").textContent).not.toContain("Document");
    // Opened where the reader left off.
    const open = panel("Do they agree?");
    await userEvent.click(open.getByRole("button", { name: "B, page 5" }));
    expect(onCite).toHaveBeenCalledExactlyOnceWith(sources[1], 5, "1", { claim: "They do not" });
    await userEvent.click(open.getByRole("button", { name: "Read it in the list" }));
    expect(onRead).toHaveBeenCalledWith(1, 0);
  });

  it("begins a new text with the questions that carry its core, each asked at one press, or with the reader's own", async () => {
    const { onBegin, again } = show({ questions: [], starters: ["What is it?", "Why so?"] });
    await userEvent.click(panel("Start wherever you like").getByRole("button", { name: "Ask this: Why so?" }));
    expect(onBegin).toHaveBeenLastCalledWith("Why so?", true);
    again({ questions: [{ n: 1, anchor: null, suggested: true, turns: [turn("Why so?", 0, undefined, { answer: "" })] }], running: 1, starters: ["What is it?"] });
    expect(flag("Why so?").getAttribute("aria-label")).toBe("Why so? What the text says, The whole text");
    expect(screen.getByRole("region", { name: "Why so?" })).toBeTruthy();
    // Those not chosen are still there to be asked.
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(panel("Where you left off").getByRole("button", { name: "Ask this: What is it?" })).toBeTruthy();
  });

  it("has the starting questions chosen when there are none yet, and takes the reader's own meanwhile", async () => {
    const { onBegin, onSuggest } = show({ questions: [], canSuggest: true });
    await userEvent.click(panel("Start wherever you like").getByRole("button", { name: "Suggest questions" }));
    expect(onSuggest).toHaveBeenCalledOnce();
    await userEvent.type(screen.getByRole("textbox", { name: "Ask your own question" }), "Mine?{Enter}");
    expect(onBegin).toHaveBeenCalledExactlyOnceWith("Mine?", false);
  });
});
