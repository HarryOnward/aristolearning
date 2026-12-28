// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Notebook, type WrapUpOf } from "../../src/renderer/src/Notebook";
import type { Question, Turn, WrapUp } from "../../src/shared/types";
import { speak } from "../../src/shared/i18n";
import { stubApp } from "./helpers/app-stub";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const turn = (question: string, minute: number, more: Partial<Turn> = {}): Turn => ({ question, answer: `The answer to: ${question}`, status: "done", provider: "fake", asked: `2026-12-28T09:0${minute}:00.000Z`, stands: { level: 0, under: null, by: "ai" }, ...more });
/** Two questions, and one asked about the first one's answer after the second: the reader knows it as question 3. */
const QUESTIONS: Question[] = [
  { n: 1, anchor: null, turns: [turn("Why eight heads?", 1), turn("And why not four?", 3, { stands: { level: 1, under: "1", by: "ai" } })] },
  { n: 2, anchor: null, turns: [turn("What is a head?", 2)] },
];
const WRITTEN: WrapUp = {
  text: [
    [
      { says: "A head is one reader of the sentence.", on: ["2"] },
      { says: "Eight of them did best,", on: ["1"] },
      { says: "and four lost too much.", on: ["1", "1.1"] },
    ],
    [{ says: "So the paper keeps eight.", on: ["1"] }],
  ],
  from: ["1", "2", "1.1"],
  provider: "fake",
  made: "2026-12-28T09:05:00.000Z",
};

const show = (view: string) => userEvent.click(within(screen.getByRole("group", { name: "What the notebook shows" })).getByRole("button", { name: view }));
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const offered = (name: string) => screen.queryByRole("button", { name });
const leaf = () => document.querySelector<HTMLElement>(".wrap-up")!;
const paragraphs = () => [...leaf().querySelectorAll(".text p")].map((p) => p.textContent);

/** The notebook, looked at where the questions are written up. */
async function opened(wrapUp: Partial<WrapUpOf> = {}, questions: Question[] = QUESTIONS) {
  stubApp();
  const on = { onWrite: vi.fn(), onStop: vi.fn(), onOpenQuestion: vi.fn(), onAdd: vi.fn(async () => ({ id: 9, anchor: null, boxes: [], text: "", made: "" })) };
  const none = async () => {};
  const book = (its: Partial<WrapUpOf>) => (
    <Notebook wrapUp={{ text: null, coming: null, problem: null, onWrite: on.onWrite, onStop: on.onStop, ...its }} notes={[]} questions={questions} sections={[]} pages={{}} large={false} place={() => null} onAdd={on.onAdd} onSetOut={none} onEdit={none} onRemove={none} onReword={none} onSay={none} onGoTo={() => {}} onSection={() => {}} onCopy={none} onExport={async () => null} onOpenQuestion={on.onOpenQuestion} onClose={() => {}} onLarge={() => {}} />
  );
  const view = render(book(wrapUp));
  await show("Wrap-up");
  return { ...on, now: (its: Partial<WrapUpOf>) => view.rerender(book(its)) };
}

describe("the questions written up, in the notebook", () => {
  it("have a place of their own beside the three there were, which is where the notebook opens again", async () => {
    await opened();
    // The first has fewer words too, for a sheet that has no room for them all: it is known by the full ones.
    expect(within(screen.getByRole("group", { name: "What the notebook shows" })).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Everything", "Questions3", "Highlights", "Wrap-up"]);
    expect(localStorage.getItem("notebook shows")).toBe("wrap-up");
    cleanup();
    render(<Notebook wrapUp={{ text: WRITTEN, coming: null, problem: null, onWrite: () => {}, onStop: () => {} }} notes={[]} questions={QUESTIONS} sections={[]} pages={{}} large={false} place={() => null} onAdd={async () => ({ id: 9, anchor: null, boxes: [], text: "", made: "" })} onSetOut={async () => {}} onEdit={async () => {}} onRemove={async () => {}} onReword={async () => {}} onSay={async () => {}} onGoTo={() => {}} onSection={() => {}} onCopy={async () => {}} onExport={async () => null} onOpenQuestion={() => {}} onClose={() => {}} onLarge={() => {}} />);
    expect(paragraphs()).toHaveLength(2);
  });

  it("are written up when the reader asks for it, and not before: it says from how many", async () => {
    const { onWrite } = await opened();
    expect(leaf().textContent).toContain("Your 3 questions and their answers, written up as one text.");
    expect(paragraphs()).toEqual([]);
    await press("Generate");
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("say so of one question as of one", async () => {
    await opened({}, [QUESTIONS[1]!]);
    expect(leaf().textContent).toContain("Your question and its answer, written up as one text.");
    expect(offered("Generate")).toBeTruthy();
  });

  it("cannot be written up while none has been answered", async () => {
    await opened({}, [{ n: 1, anchor: null, turns: [turn("And two?", 1, { answer: "", status: "failed" })] }]);
    expect(leaf().textContent).toBe("Questions you ask about the document can be written up here as one text.");
    expect(offered("Generate")).toBeNull();
  });

  it("are shown as paragraphs, each statement followed by the questions it rests on, by the numbers they have now", async () => {
    const { onOpenQuestion } = await opened({ text: WRITTEN });
    expect(paragraphs()).toEqual(["A head is one reader of the sentence.2 Eight of them did best,1 and four lost too much.13", "So the paper keeps eight.1"]);
    const rests = within(leaf().querySelector<HTMLElement>(".text")!).getAllByRole("button");
    expect(rests.map((b) => [b.textContent, b.getAttribute("aria-label"), b.title])).toEqual([
      ["2", "2 What is a head?", "What is a head?"],
      ["1", "1 Why eight heads?", "Why eight heads?"],
      ["1", "1 Why eight heads?", "Why eight heads?"],
      ["3", "3 And why not four?", "And why not four?"],
      ["1", "1 Why eight heads?", "Why eight heads?"],
    ]);
    // A press on one goes to that question: here to the follow-up of question 1.
    await userEvent.click(rests[3]!);
    expect(onOpenQuestion).toHaveBeenCalledExactlyOnceWith(1, 1);
  });

  it("name no question that is gone since", async () => {
    await opened({ text: { ...WRITTEN, text: [[{ says: "Eight did best.", on: ["1", "7"] }]] } });
    expect(paragraphs()).toEqual(["Eight did best.1"]);
  });

  it("say from how many they were written, with nothing to press while there are no more", async () => {
    await opened({ text: WRITTEN });
    expect(leaf().querySelector(".about")!.textContent).toBe("Written from 3 questions.");
    expect(offered("Refresh")).toBeNull();
    expect(offered("Generate")).toBeNull();
  });

  it("say how many were answered since, and are written again from all of them when the reader asks", async () => {
    const { onWrite } = await opened({ text: { ...WRITTEN, from: ["1"] } });
    expect(leaf().querySelector(".about p")!.textContent).toBe("Written from 1 question. 2 asked since.");
    await press("Refresh");
    expect(onWrite).toHaveBeenCalledTimes(1);
  });

  it("say both in one run of words where a language is written with no spaces between sentences", async () => {
    const { now } = await opened({ text: { ...WRITTEN, from: ["1"] } });
    speak("zh");
    try {
      now({ text: { ...WRITTEN, from: ["1"] } });
      expect(leaf().querySelector(".about p")!.textContent).toBe("基于 1 个问题生成。之后又问了 2 个。");
    } finally {
      speak("en");
    }
  });

  it("have their quotation marks set as everything an AI wrote has, also where one opens in a statement and closes in the next", async () => {
    await opened({ text: { ...WRITTEN, text: [[{ says: 'For him "I think" is the first.', on: ["1"] }], [{ says: '他说："甲是乙。', on: ["1"] }, { says: '丙是丁。"', on: ["2"] }]] } });
    expect(paragraphs()).toEqual(["For him “I think” is the first.1", "他说：“甲是乙。1 丙是丁。”2"]);
  });

  it("keep a figure on one line with its unit, as an answer does", async () => {
    await opened({ text: { ...WRITTEN, text: [[{ says: "它被冷却到 45 °C 以下，然后变回液体。", on: ["1"] }]] } });
    expect(paragraphs()).toEqual(["它被冷却到 45\u00a0°C 以下，然后变回液体。1"]);
  });

  it("keep a statement's numbers in one piece with its last letters, so that no line begins with a number", async () => {
    await opened({ text: { ...WRITTEN, text: [[{ says: "Eight did best,", on: ["1"] }, { says: "and four lost too much.", on: ["1", "1.1"] }, { says: "注意力有八个头。", on: ["2"] }, { says: "That is all.", on: [] }]] } });
    const ends = [...leaf().querySelectorAll(".text .end")];
    // What a line is not broken in: the last two letters and every number after them.
    expect(ends.map((e) => e.textContent)).toEqual(["t,1", "h.13", "头。2"]);
    expect(ends.map((e) => e.querySelectorAll("button").length)).toEqual([1, 2, 1]);
    // The words are as they were written, and a space sets off what follows a number.
    expect(paragraphs()).toEqual(["Eight did best,1 and four lost too much.13 注意力有八个头。2 That is all."]);
  });

  it("say that they are being written, with lines where the text will stand, and can be called off", async () => {
    const { onStop } = await opened({ coming: [] });
    expect(screen.getByRole("status").textContent).toBe("Writing it up…");
    expect(leaf().querySelector(".arriving")).toBeTruthy();
    expect(paragraphs()).toEqual([]);
    expect(offered("Generate")).toBeNull();
    await press("Cancel");
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("are shown as they are written: a paragraph after the other, with the lines after them for what is still to come", async () => {
    const { now, onOpenQuestion } = await opened({ coming: [] });
    const [first, second] = ["A head is one reader of the sentence.2 Eight of them did best,1 and four lost too much.13", "So the paper keeps eight.1"];
    now({ coming: WRITTEN.text.slice(0, 1) });
    expect(paragraphs()).toEqual([first]);
    expect(leaf().querySelector(".text")!.nextElementSibling).toBe(leaf().querySelector(".arriving"));
    expect(screen.getByRole("status").textContent).toBe("Writing it up…");
    // What is there can be used: a number goes to its question.
    await press("2 What is a head?");
    expect(onOpenQuestion).toHaveBeenCalledTimes(1);
    // With the last of it, the paragraphs that stand there stay what they are: whoever is reading one, or has words of it selected, is not disturbed.
    const standing = leaf().querySelector(".text p");
    now({ text: WRITTEN });
    expect(paragraphs()).toEqual([first, second]);
    expect(leaf().querySelector(".text p")).toBe(standing);
    expect(leaf().querySelector(".arriving")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(offered("Cancel")).toBeNull();
  });

  it("make way for the new text from the moment they are written again, and are back when it does not come to that", async () => {
    const before = { ...WRITTEN, from: ["1"] };
    const { now } = await opened({ text: before });
    now({ text: before, coming: [] });
    expect(paragraphs()).toEqual([]);
    expect(leaf().querySelector(".arriving")).toBeTruthy();
    expect(offered("Refresh")).toBeNull();
    now({ text: before, coming: [[{ says: "Eight did best.", on: ["1"] }]] });
    expect(paragraphs()).toEqual(["Eight did best.1"]);
    // Called off, or failed.
    now({ text: before });
    expect(paragraphs()).toHaveLength(2);
    expect(offered("Refresh")).toBeTruthy();
  });

  it("say why they could not be written, with what there was still there and the way to ask again", async () => {
    await opened({ text: { ...WRITTEN, from: ["1"] }, problem: "Not signed in." });
    expect(screen.getByRole("alert").textContent).toBe("Not signed in.");
    expect(paragraphs()).toHaveLength(2);
    expect(offered("Refresh")).toBeTruthy();
    // It is said where they are written up, and nowhere else.
    await show("Questions");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("are not the reader's to change: there is nothing to edit there, and a note is written with everything else", async () => {
    await opened({ text: WRITTEN });
    expect((screen.getByRole("button", { name: "Edit" }) as HTMLButtonElement).disabled).toBe(true);
    await press("Add note");
    expect(localStorage.getItem("notebook shows")).toBe("everything");
    expect((screen.getByRole("button", { name: "Edit" }) as HTMLButtonElement).disabled).toBe(false);
    expect(document.querySelector(".wrap-up")).toBeNull();
  });
});
