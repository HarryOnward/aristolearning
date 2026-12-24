// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Conversation, OnePage, TurnView } from "../../src/renderer/src/Conversation";
import type { Margin } from "../../src/renderer/src/PdfView";
import type { Selected } from "../../src/renderer/src/selection";
import type { CollectionView, DocRecord, Question, SourceView, Turn } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

// A real recording needs a microphone; here it yields one second of silence.
vi.mock("../../src/renderer/src/recorder", () => ({ startRecording: async () => ({ stop: async () => new Float32Array(16000), cancel: () => {} }) }));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const turn = (t: Partial<Turn>): Turn => ({ question: "Q?", answer: "", status: "done", provider: "fake", asked: "2026-12-18T09:30:00.000Z", ...t });
const record = (questions: Question[] = []): DocRecord => ({ version: 1, id: "d", title: "Doc", added: "2026-12-18T09:30:00.000Z", pages: 2, hasText: true, questions });
const one: Question = { n: 1, anchor: { page: 4, quote: "scaled by the square root" }, turns: [turn({ question: "Why divide by the square root?", answer: "Because large dot products flatten the gradient." })] };
const two: Question = { n: 2, anchor: null, turns: [turn({ question: "What is a head?", answer: "One attention function among several." })] };
const BOX = { page: 2, x: 0.1, y: 0.4, w: 0.3, h: 0.02 };
const selection: Selected = { anchor: { page: 2, quote: "Beta page two" }, boxes: [BOX] };

/** A document's questions with a new one begun, as after "Ask a question". With `begun: false`, as they are when the document opens. */
async function setup(opts: { questions?: Question[]; selection?: Selected | null; rec?: Partial<DocRecord>; begun?: boolean; margin?: Margin } = {}) {
  const stub = stubApp();
  stub.app.doc.record.mockResolvedValue({ ...record(opts.questions ?? []), ...opts.rec });
  const onClear = vi.fn();
  const onAsked = vi.fn();
  const onQuestions = vi.fn();
  const panel = (attention: number, selected = opts.selection ?? null, show: { n: number; i?: number } | null = null) => (
    <Conversation docId="d" selection={selected} onClearSelection={onClear} attention={attention} onAsked={onAsked} onQuestions={onQuestions} show={show} {...(opts.margin ? { margin: opts.margin } : {})} />
  );
  const view = render(panel(0));
  await waitFor(() => expect(stub.app.ask.onUpdate).toHaveBeenCalled());
  await waitFor(() => expect(stub.app.providers.list).toHaveBeenCalled());
  await act(async () => {});
  if (opts.begun !== false) {
    view.rerender(panel(1));
    await waitFor(() => expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(false));
  }
  return { ...stub, onClear, onAsked, onQuestions, view, panel, box: () => screen.getByRole("textbox") as HTMLTextAreaElement };
}
const send = () => userEvent.click(screen.getByRole("button", { name: "Send" }));

describe("what is open", () => {
  it("has a control to fold it, and says that Escape does the same", async () => {
    await setup({ questions: [one], begun: false });
    expect(screen.queryByRole("button", { name: "Fold" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    const fold = screen.getByRole("button", { name: "Fold" });
    expect(fold.title).toBe("Fold (Esc)");
    await userEvent.click(fold);
    const flag = screen.getByRole("button", { name: /Why divide by the square root\?/ });
    expect(flag.getAttribute("aria-expanded")).toBe("false");
    // The keyboard is on the flag it was folded into, not at the top of the window.
    await waitFor(() => expect(document.activeElement).toBe(flag));
    await userEvent.click(flag);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(flag));
  });

  it("is out of the way while the notebook is, and comes back as it was; a flag pressed meanwhile opens that question", async () => {
    const { view } = await setup({ questions: [one, two], begun: false });
    const onUnfold = vi.fn();
    const panel = (folded: boolean) => <Conversation docId="d" folded={folded} onUnfold={onUnfold} />;
    view.rerender(panel(false));
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    await userEvent.type(screen.getByRole("textbox"), "And then?");
    view.rerender(panel(true));
    expect(screen.queryByRole("textbox")).toBeNull();
    view.rerender(panel(false));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("And then?");
    view.rerender(panel(true));
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    expect(onUnfold).toHaveBeenCalledOnce();
    view.rerender(panel(false));
    // It was open already, and pressing its flag asked for it: it is not folded by that.
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("tells the page which passage a flag is about while the flag is pointed at", async () => {
    const placed: Question = { ...one, anchor: { page: 2, quote: "scaled" }, boxes: [BOX] };
    const { onAsked } = await setup({ questions: [placed], begun: false });
    const flag = screen.getByRole("button", { name: /Why divide by the square root\?/ });
    expect(onAsked).toHaveBeenLastCalledWith([{ n: 1, boxes: [BOX], open: false }]);
    await userEvent.hover(flag);
    expect(onAsked).toHaveBeenLastCalledWith([{ n: 1, boxes: [BOX], open: true }]);
    await userEvent.unhover(flag);
    while (document.activeElement !== flag) await userEvent.tab();
    expect(onAsked).toHaveBeenLastCalledWith([{ n: 1, boxes: [BOX], open: true }]);
    await userEvent.tab();
    expect(onAsked).toHaveBeenLastCalledWith([{ n: 1, boxes: [BOX], open: false }]);
  });
});

describe("asking", () => {
  it("with a selection, starts a new question anchored to it and clears the selection", async () => {
    const { app, onClear, box } = await setup({ questions: [one], selection });
    app.ask.start.mockResolvedValue({ n: 2 });
    await userEvent.type(box(), "What is this?");
    await send();
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "d", n: null, anchor: selection.anchor, boxes: [BOX], question: "What is this?", providerId: "fake" });
    expect(onClear).toHaveBeenCalledOnce();
    expect(box().value).toBe("");
  });

  it("in an open question, adds a follow-up to it", async () => {
    const { app, onClear, onQuestions, box } = await setup({ questions: [one, two] });
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    expect(onQuestions.mock.lastCall![0][0]).toMatchObject({ n: 1, further: [] });
    await userEvent.type(box(), "Can you give an example?");
    await send();
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "d", n: 1, anchor: null, question: "Can you give an example?", providerId: "fake" });
    expect(onClear).not.toHaveBeenCalled();
    // Whoever lists the questions hears of it.
    expect(onQuestions.mock.lastCall![0][0]).toMatchObject({ n: 1, further: [{ num: 3, text: "Can you give an example?" }] });
  });

  it("has a long question whole above its answer, and only its beginning at its head", async () => {
    const long = `Is it that ${"the heads each look at another place, and ".repeat(5)}so no one of them has to see it all?`;
    await setup({ questions: [{ n: 1, anchor: null, turns: [turn({ question: long, answer: "Yes." }), turn({ question: "Why?", answer: "So." })] }, { n: 2, anchor: null, turns: [turn({ question: "Short?", answer: "Yes." })] }], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Is it that/ }));
    expect(document.querySelector(".thread .whole")!.textContent).toBe(long);
    expect(document.querySelector("[data-open]")!.getAttribute("data-lengthy")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: /Short/ }));
    expect(document.querySelector(".thread .whole")).toBeNull();
  });

  it("has one of a few lines whole at its head, and says it only there", async () => {
    const some = "Why would the sun turn clear glass violet years later, if the manganese was already there to cancel the green? Say it as a painter would.";
    await setup({ questions: [{ n: 1, anchor: null, turns: [turn({ question: some, answer: "Yes.", core: { gist: "Yes.", rests: [], short: "Why does it turn violet?" } })] }], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Why does it turn violet/ }));
    expect(document.querySelector("[data-open] > .flag .text")!.textContent).toBe(some);
    expect(document.querySelector(".thread .whole")).toBeNull();
  });

  it("has a long question by its name on the map at its head, once it has one: it is not said twice", async () => {
    const long = `Is it that ${"the heads each look at another place, and ".repeat(5)}so no one of them has to see it all?`;
    await setup({ questions: [{ n: 1, anchor: null, turns: [turn({ question: long, answer: "Yes.", core: { gist: "Yes.", rests: [], short: "Why several heads?" } })] }], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Why several heads/ }));
    expect(document.querySelector("[data-open] > .flag .text")!.textContent).toBe("Why several heads?");
    expect(document.querySelector(".thread .whole")!.textContent).toBe(long);
  });

  it("copies what was asked and answered, with the pages it names", async () => {
    const both: Question = { n: 1, anchor: null, turns: [turn({ question: "Why?", answer: "Because [p. 2]." }), turn({ question: "And then?", answer: "This." })] };
    const { app } = await setup({ questions: [both], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Why\?/ }));
    await userEvent.click(screen.getByRole("button", { name: "Copy question and answer" }));
    expect(app.outside.copy).toHaveBeenCalledExactlyOnceWith("Why?\n\nBecause [p. 2].\n\nAnd then?\n\nThis.");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("is listed elsewhere in a few words when it was long, as on the map", async () => {
    const long: Question = { n: 1, anchor: null, turns: [turn({ question: "So if I have it right, and I may not, is it that heads look at different places at once?", answer: "Yes.", core: { gist: "They do.", rests: [], short: "Do heads look at different places?" } })] };
    const { onQuestions } = await setup({ questions: [long], begun: false });
    expect(onQuestions.mock.lastCall![0][0]).toMatchObject({ text: "Do heads look at different places?" });
    // So it is called on its flag; opened, it is there as it was asked.
    await userEvent.click(screen.getByRole("button", { name: /Do heads look at different places\?/ }));
    expect(screen.getByRole("button", { name: /So if I have it right/ })).toBeTruthy();
  });

  it("is listed elsewhere with what each answer comes to as soon as that is known, a follow-up's too", async () => {
    const both: Question = { n: 1, anchor: null, turns: [turn({ question: "Why?", answer: "Because.", said: "I know why." }), turn({ question: "And then, if that is how it goes, what?", answer: "This." })] };
    const { onQuestions, pushMap } = await setup({ questions: [both], begun: false });
    expect(onQuestions.mock.lastCall![0][0].further[0]).toMatchObject({ gist: null });
    act(() => pushMap({ docId: "d", type: "placed", stands: {}, cores: { "1.1": { gist: "This follows.", rests: [], short: "What then?" } } }));
    expect(onQuestions.mock.lastCall![0][0].further[0]).toMatchObject({ text: "What then?", gist: "This follows." });
  });

  it("begun while another question is open, has the reader in the new one at once, not in the other's follow-up", async () => {
    const { view, panel } = await setup({ questions: [one], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    view.rerender(panel(1));
    expect(document.activeElement).toBe(screen.getByPlaceholderText("Ask a question"));
  });

  it("with no selection, starts a new question with no anchor", async () => {
    const { app, box } = await setup({ questions: [one] });
    await userEvent.type(box(), "What is the paper about?");
    await send();
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "d", n: null, anchor: null, question: "What is the paper about?", providerId: "fake" });
  });

  it("a new question folds the one that was open; a selection made meanwhile does not change what a follow-up follows", async () => {
    const { app, view, panel, box } = await setup({ questions: [one], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    view.rerender(panel(0, selection));
    await userEvent.type(box(), "And this?");
    await send();
    expect(app.ask.start.mock.calls[0]![0]).toMatchObject({ n: 1, anchor: null });
    view.rerender(panel(1, selection));
    expect(screen.getByRole("button", { name: /Why divide/ }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByPlaceholderText("Ask about the selection")).toBeTruthy();
  });

  it("stays about the passage it was begun on, though the reader goes on to click or select elsewhere on the page", async () => {
    const { app, view, panel, box } = await setup({ selection });
    await userEvent.type(box(), "What is this?");
    view.rerender(panel(1, null));
    expect(screen.getByPlaceholderText("Ask about the selection")).toBeTruthy();
    await send();
    expect(app.ask.start.mock.calls[0]![0]).toMatchObject({ anchor: selection.anchor, boxes: [BOX] });
  });

  it("keeps what was typed when the question is put away unsent, by its button or by Escape", async () => {
    const { view, panel, box } = await setup({ questions: [one] });
    await userEvent.type(box(), "Half a thought");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    view.rerender(panel(2));
    expect(box().value).toBe("Half a thought");
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows the new question at once, open, with its passage", async () => {
    const { app, box } = await setup({ questions: [one], selection });
    app.ask.start.mockResolvedValue({ n: 2 });
    await userEvent.type(box(), "What is this?");
    await send();
    const head = await screen.findByRole("button", { name: /What is this\?/ });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect(head.textContent).toContain("2");
    expect(within(head.closest("li")!).getByText(/Beta page two/)).toBeTruthy();
    expect(within(head.closest("li")!).getByText("p. 2")).toBeTruthy();
    // The reader is in the field for following up.
    expect(document.activeElement).toBe(screen.getByPlaceholderText("Ask a follow-up"));
    expect(screen.getByRole("button", { name: /Why divide/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("sends on Enter, not on Shift+Enter, and not while an input method is composing", async () => {
    const { app, box } = await setup();
    await userEvent.type(box(), "First line{Shift>}{Enter}{/Shift}second line");
    expect(app.ask.start).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(app.ask.start).not.toHaveBeenCalled();
    await userEvent.type(box(), "{Enter}");
    expect(app.ask.start.mock.calls[0]![0]).toMatchObject({ question: "First line\nsecond line" });
  });

  it("does not send an empty question", async () => {
    const { app, box } = await setup();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(box(), "   {Enter}");
    expect(app.ask.start).not.toHaveBeenCalled();
  });

  it("goes on from the end of what was typed when it is come back to", async () => {
    const { view, panel, box } = await setup();
    await userEvent.type(box(), "Why is it");
    await userEvent.keyboard("{Escape}");
    view.rerender(panel(2));
    expect(document.activeElement).toBe(box());
    await userEvent.keyboard(" so?");
    expect(box().value).toBe("Why is it so?");
  });

  it("is still there when the document is left and opened again, until it is sent", async () => {
    const first = await setup({ questions: [one] });
    await userEvent.type(first.box(), "Half a question");
    cleanup();
    const again = await setup({ questions: [one] });
    expect(again.box().value).toBe("Half a question");
    await send();
    cleanup();
    expect((await setup({ questions: [one] })).box().value).toBe("");
  });

  it("when asking is refused, says why, keeps what was typed and adds no question", async () => {
    const { app, box } = await setup({ selection });
    app.ask.start.mockRejectedValue(new Error("Claude Code was not found. Install it from https://claude.com/claude-code, then restart the app."));
    await userEvent.type(box(), "What is this?");
    await send();
    expect((await screen.findByRole("alert")).textContent).toBe("Claude Code was not found. Install it from https://claude.com/claude-code, then restart the app.");
    expect(box().value).toBe("What is this?");
    expect(screen.queryByRole("button", { name: /What is this\?/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });
});

describe("an answer arriving", () => {
  it("grows as updates arrive and returns the button to Send when done", async () => {
    const { push, box } = await setup();
    await userEvent.type(box(), "What is this?");
    await send();
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
    // Said to a screen reader: that an answer is on its way, and then that it is there, not each piece as it comes.
    const said = () => document.querySelector("[aria-live=polite]")!.textContent;
    expect(said()).toBe("Answering");
    act(() => push({ type: "text", delta: "Half", docId: "d", n: 1 }));
    act(() => push({ type: "text", delta: " more", docId: "d", n: 1 }));
    expect(screen.getByText("Half more")).toBeTruthy();
    expect(said()).toBe("Answering");
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    act(() => push({ type: "done", docId: "d", n: 1 }));
    expect(said()).toBe("The answer is there");
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    expect(screen.queryByText("Stopped.")).toBeNull();
  });

  it("says why nothing comes, until something does", async () => {
    const { push, box } = await setup();
    await userEvent.type(box(), "What is this?");
    await send();
    await screen.findByRole("button", { name: "Stop" });
    act(() => push({ type: "waiting", why: "Claude cannot be reached. Trying again…", docId: "d", n: 1 }));
    expect(screen.getByText("Claude cannot be reached. Trying again…")).toBeTruthy();
    expect(screen.queryByText("Thinking…")).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    act(() => push({ type: "text", delta: "Half", docId: "d", n: 1 }));
    expect(screen.queryByText("Claude cannot be reached. Trying again…")).toBeNull();
  });

  it("shows a failure beneath the text that arrived", async () => {
    const { push, box } = await setup();
    await userEvent.type(box(), "What is this?");
    await send();
    await screen.findByRole("button", { name: "Stop" });
    act(() => push({ type: "text", delta: "Half", docId: "d", n: 1 }));
    act(() => push({ type: "failed", message: "gone", docId: "d", n: 1 }));
    expect(screen.getByText("Half")).toBeTruthy();
    expect(screen.getByText("Failed: gone")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });

  it("stops on request and marks the turn stopped", async () => {
    const { app, push, box } = await setup();
    await userEvent.type(box(), "What is this?");
    await send();
    act(() => push({ type: "text", delta: "Half", docId: "d", n: 1 }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(app.ask.stop).toHaveBeenCalledExactlyOnceWith("d");
    expect(await screen.findByText("Stopped.")).toBeTruthy();
    expect(screen.getByText("Half")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });

  it("ignores updates for another document", async () => {
    const { push, box } = await setup();
    await userEvent.type(box(), "What is this?");
    await send();
    await screen.findByRole("button", { name: "Stop" });
    act(() => push({ type: "text", delta: "Not mine", docId: "other", n: 1 }));
    act(() => push({ type: "done", docId: "other", n: 1 }));
    expect(screen.queryByText("Not mine")).toBeNull();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("puts a follow-up's answer beneath the follow-up", async () => {
    const { push, box } = await setup({ questions: [one] });
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    await userEvent.type(box(), "Can you give an example?");
    await send();
    expect(await screen.findByText("Can you give an example?")).toBeTruthy();
    act(() => push({ type: "text", delta: "With d = 64 the scores are about 8.", docId: "d", n: 1 }));
    act(() => push({ type: "done", docId: "d", n: 1 }));
    expect(screen.getByText("Because large dot products flatten the gradient.")).toBeTruthy();
    expect(screen.getByText("With d = 64 the scores are about 8.")).toBeTruthy();
  });
});

describe("opening a document while an answer is still arriving", () => {
  it("joins the answer instead of calling it stopped, and shows the saved record when it ends", async () => {
    const stub = stubApp();
    const arriving: Question = { n: 1, anchor: null, turns: [turn({ question: "What is this?", answer: "Half", status: "stopped" })] };
    stub.app.doc.record.mockResolvedValue(record([arriving]));
    stub.app.ask.running.mockResolvedValue(1);
    render(<Conversation docId="d" />);

    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.getByText("Half")).toBeTruthy();
    expect(screen.queryByText("Stopped.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();

    stub.app.doc.record.mockResolvedValue(record([{ ...arriving, turns: [turn({ question: "What is this?", answer: "Half and the rest", status: "done" })] }]));
    act(() => stub.push({ type: "done", docId: "d", n: 1 }));
    expect(await screen.findByText("Half and the rest")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });
});

describe("voice input", () => {
  it("adds what was said to what is already typed, and leaves sending to the reader", async () => {
    const stub = stubApp();
    stub.app.doc.record.mockResolvedValue(record());
    render(<Conversation docId="d" />);
    const box = await screen.findByRole("textbox");
    await waitFor(() => expect(box.hasAttribute("disabled")).toBe(false));
    await userEvent.type(box, "About attention:");
    await userEvent.click(screen.getByRole("button", { name: "Voice input" }));
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe("About attention: What does this mean?"));
    expect(stub.app.ask.start).not.toHaveBeenCalled();
  });
});

describe("the record", () => {
  it("can be removed, answers and all, and put back for a while after", async () => {
    const { app } = await setup({ questions: [one, two], begun: false });
    const listed = () => screen.getAllByRole("listitem").map((li) => li.querySelector(".flag")!.textContent);
    expect(screen.queryByRole("button", { name: "Remove question" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    app.ask.remove.mockResolvedValue([two]);
    await userEvent.click(screen.getByRole("button", { name: "Remove question" }));
    await waitFor(() => expect(listed()).toEqual(["1What is a head?"]));
    expect(app.ask.remove).toHaveBeenCalledWith("d", 1, false);
    const told = screen.getByText("Question removed");
    app.ask.restore.mockResolvedValue([one, two]);
    await userEvent.click(within(told).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(listed()).toEqual(["1Why divide by the square root?", "2What is a head?"]));
    expect(app.ask.restore).toHaveBeenCalledWith("d", 1, false);
    expect(screen.queryByText("Question removed")).toBeNull();
  });

  it("stays, and says why, when it could not be removed", async () => {
    const { app } = await setup({ questions: [one], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    app.ask.remove.mockRejectedValue(new Error("The record could not be written."));
    await userEvent.click(screen.getByRole("button", { name: "Remove question" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The record could not be written.");
    expect(screen.getByText("Because large dot products flatten the gradient.")).toBeTruthy();
    expect(screen.queryByText("Question removed")).toBeNull();
  });

  it("lists earlier questions closed, and opens one at a time", async () => {
    await setup({ questions: [one, two] });
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1Why divide by the square root?", "2What is a head?"]);
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    expect(screen.getByText("Because large dot products flatten the gradient.")).toBeTruthy();
    expect(screen.getByText(/scaled by the square root/)).toBeTruthy();
    expect(screen.getByText("p. 4")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /What is a head/ }));
    expect(screen.queryByText("Because large dot products flatten the gradient.")).toBeNull();
    expect(screen.getByText("One attention function among several.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /What is a head/ }));
    expect(screen.queryByText("One attention function among several.")).toBeNull();
  });

  it("shows how an earlier turn ended", async () => {
    await setup({
      questions: [
        { n: 1, anchor: null, turns: [turn({ question: "A?", answer: "Half", status: "stopped" })] },
        { n: 2, anchor: null, turns: [turn({ question: "B?", answer: "", status: "failed", error: "Credit balance is too low" })] },
      ],
    });
    await userEvent.click(screen.getByRole("button", { name: /A\?/ }));
    expect(screen.getByText("Stopped.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /B\?/ }));
    expect(screen.getByText("Failed: Credit balance is too low")).toBeTruthy();
  });

  it("says why the record could not be loaded", async () => {
    const stub = stubApp();
    stub.app.doc.record.mockRejectedValue(new Error("The record file is not valid JSON. It was left unchanged."));
    render(<Conversation docId="d" />);
    expect((await screen.findByRole("alert")).textContent).toContain("not valid JSON");
  });
});

describe("the ask box", () => {
  it("says what sending will do", async () => {
    const { view, panel } = await setup({ questions: [one] });
    expect(screen.getByPlaceholderText("Ask a question")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    expect(screen.getByPlaceholderText("Ask a follow-up")).toBeTruthy();
    view.rerender(panel(2, selection));
    expect(screen.getByPlaceholderText("Ask about the selection")).toBeTruthy();
  });

  it("is not there until the reader asks, when there are questions to look at", async () => {
    await setup({ questions: [one], begun: false });
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("is there at once in an empty list", async () => {
    await setup({ begun: false });
    expect(screen.getByPlaceholderText("Ask a question")).toBeTruthy();
    expect(screen.getByText("Select a passage and ask about it, or just ask.")).toBeTruthy();
  });

  it("cannot send a new question while another is being answered, and does not offer to stop it there", async () => {
    const { view, panel, box } = await setup();
    await userEvent.type(box(), "First?");
    await send();
    view.rerender(panel(2));
    await userEvent.type(box(), "Second?");
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(screen.getByRole("img", { name: "Its answer is arriving" })).toBeTruthy();
  });
});

describe("beside the pages", () => {
  /** Pages of 1000 pixels, one under another, in a pane 700 high. */
  const margin = (over: Partial<Margin> = {}): Margin => {
    const pane = document.createElement("div");
    Object.defineProperty(pane, "clientHeight", { value: 700 });
    return { pane, edge: 800, slip: 440, flags: 240, wide: false, narrow: false, down: ({ page, y }) => (page - 1) * 1000 + y * 1000, here: () => ({ page: 3, y: 0.25 }), find: async () => [], ...over };
  };

  it("have the cursor once there is room for them, not while they cannot be seen", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record([one]));
    const beside = (attention: number, m: Margin | null) => <Conversation docId="d" selection={null} onClearSelection={vi.fn()} attention={attention} show={null} margin={m} />;
    const view = render(beside(0, null));
    await act(async () => {});
    view.rerender(beside(1, null));
    const box = view.container.querySelector("textarea")!;
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(document.activeElement).not.toBe(box);
    view.rerender(beside(1, margin()));
    expect(document.activeElement).toBe(box);
  });

  it("says when there is something the pages must make room for, and when there no longer is", async () => {
    const { view } = await setup({ questions: [one], begun: false });
    const onBeside = vi.fn();
    const at = margin();
    const panel = (folded: boolean) => <Conversation docId="d" margin={at} folded={folded} onBeside={onBeside} />;
    view.rerender(panel(false));
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    expect(onBeside).toHaveBeenLastCalledWith(true);
    view.rerender(panel(true));
    expect(onBeside).toHaveBeenLastCalledWith(false);
    view.rerender(panel(false));
    await userEvent.click(screen.getByRole("button", { name: "Fold" }));
    expect(onBeside).toHaveBeenLastCalledWith(false);
  });
  /** How far down one stands: an open one is held in sight, so it is stood lower instead of being moved. */
  const top = (n: number) => {
    const el = document.querySelector<HTMLElement>(`[data-flag="${n}"]`)!;
    return el.dataset["held"] ? `0px ${el.closest<HTMLElement>(".margin")!.style.getPropertyValue("--held")}` : el.style.translate;
  };

  it("stands each question level with its passage, and one with no passage where it was asked", async () => {
    await setup({ questions: [{ ...one, anchor: selection.anchor, boxes: [BOX] }, { ...two, at: { page: 3, y: 0.5 } }], begun: false, margin: margin() });
    expect([top(1), top(2)]).toEqual(["0px 1400px", "0px 2500px"]);
  });

  it("lying over the page with no room on either side of its passage, has the passage brought to the top and stands below it", async () => {
    const pane = document.createElement("div");
    Object.defineProperty(pane, "clientHeight", { value: 700 });
    Object.defineProperty(pane, "scrollHeight", { value: 5000 });
    pane.scrollTop = 1080;
    pane.scrollTo = vi.fn();
    await setup({ questions: [{ ...one, anchor: selection.anchor, boxes: [BOX] }], begun: false, margin: margin({ pane, narrow: true }) });
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    // The passage begins at 1400.
    expect(pane.scrollTo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ top: 1384 }));
    expect(top(1)).toBe(`0px ${Math.round(1400 + BOX.h * 1000 + 8)}px`);
  });

  it("does not leave half of a flag to be seen from under an open question", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset["open"] ? 500 : 40;
    });
    const at = (y: number) => ({ page: 1, y });
    await setup({ questions: [{ ...two, n: 1, at: at(0) }, { ...two, n: 2, at: at(0) }, { ...two, n: 3, at: at(0) }, { ...two, n: 4, at: at(0) }, { ...one, n: 5, at: at(0) }, { ...two, n: 6, at: at(0.9) }], begun: false, margin: margin() });
    const under = () => [...document.querySelectorAll<HTMLElement>("[data-flag]")].map((el) => el.dataset["under"] !== undefined);
    expect(under()).toEqual([false, false, false, false, false, false]);
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    // It ends 16 above the foot of what is seen, and so begins at 184, over the fourth, which is at 146.
    expect(under()).toEqual([false, false, false, true, false, false]);
    tall.mockRestore();
  });

  it("lying over the page, ends where the window does when the pages are scrolled back, so that the field at its foot stays in sight", async () => {
    const pane = document.createElement("div");
    Object.defineProperty(pane, "clientHeight", { value: 700 });
    Object.defineProperty(pane, "scrollHeight", { value: 5000 });
    pane.scrollTop = 1384;
    pane.scrollTo = vi.fn();
    await setup({ questions: [{ ...one, anchor: selection.anchor, boxes: [BOX] }], begun: false, margin: margin({ pane, narrow: true }) });
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    const slip = document.querySelector<HTMLElement>("[data-open]")!;
    const scroll = (top: number) => {
      pane.scrollTop = top;
      fireEvent.scroll(pane);
      return Number.parseFloat(slip.style.maxHeight);
    };
    const all = scroll(1384);
    expect(scroll(1324)).toBe(all - 60);
    expect(scroll(1384)).toBe(all);
    // It is not made too small to read in.
    expect(scroll(900)).toBe(260);
  });

  it("lying over the page and scrolled half out of sight with it, comes back whole when something more is asked in it, and not before", async () => {
    const pane = document.createElement("div");
    Object.defineProperty(pane, "clientHeight", { value: 700 });
    Object.defineProperty(pane, "scrollHeight", { value: 5000 });
    pane.scrollTop = 1384;
    pane.scrollTo = vi.fn();
    await setup({ questions: [{ ...one, anchor: selection.anchor, boxes: [BOX] }], begun: false, margin: margin({ pane, narrow: true }) });
    await userEvent.click(screen.getByRole("button", { name: /Why divide by the square root\?/ }));
    const stood = top(1);
    pane.scrollTop = 1700;
    fireEvent.scroll(pane);
    expect(top(1)).toBe(stood);
    await userEvent.type(screen.getByPlaceholderText("Ask a follow-up"), "And then?{Enter}");
    expect(top(1)).toBe("0px 1716px");
  });

  it("finds the passage of an earlier question again by its words, and repeats it in the answer only when it cannot", async () => {
    const find = vi.fn(async (a: { page: number }) => (a.page === 4 ? [{ page: 4, x: 0.1, y: 0.3, w: 0.2, h: 0.01 }] : []));
    const lost: Question = { ...two, anchor: { page: 2, quote: "words that are not there" } };
    const { onAsked } = await setup({ questions: [one, lost], begun: false, margin: margin({ find }) });
    await waitFor(() => expect([top(1), top(2)]).toEqual(["0px 3300px", "0px 1000px"]));
    expect(onAsked).toHaveBeenLastCalledWith([{ n: 1, boxes: [{ page: 4, x: 0.1, y: 0.3, w: 0.2, h: 0.01 }], open: false }]);
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    expect(screen.queryByText(/scaled by the square root/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /What is a head/ }));
    expect(screen.getByText("words that are not there")).toBeTruthy();
  });

  it("begins a question at the selected passage and marks it, or, with nothing selected, at what is being read; and records where", async () => {
    const m = margin();
    const { app, box, onAsked, view, panel } = await setup({ questions: [two], selection, margin: m });
    expect(top(0)).toBe("0px 1400px");
    expect(onAsked).toHaveBeenLastCalledWith([{ n: 0, boxes: [BOX], open: true }]);
    view.rerender(panel(2, null));
    expect(top(0)).toBe("0px 2250px");
    await userEvent.type(box(), "What is the paper about?");
    await send();
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "d", n: null, anchor: null, at: { page: 3, y: 0.25 }, question: "What is the paper about?", providerId: "fake" });
  });

  it("opens higher up when too little of the answer could be seen level with its passage", async () => {
    const m = margin();
    m.pane.scrollTop = 1000;
    await setup({ questions: [{ ...one, anchor: selection.anchor, boxes: [{ ...BOX, y: 0.6 }] }], begun: false, margin: m });
    expect(top(1)).toBe("0px 1600px");
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    // The pane shows 1000 to 1700: 588 of it, and 16 at its edge, are kept for the question and its answer.
    expect(top(1)).toBe("0px 1096px");
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    expect(top(1)).toBe("0px 1600px");
  });

  it("shows no field and no list until it is needed: an invitation when there is nothing yet", async () => {
    await setup({ begun: false, margin: margin() });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("Select a passage and ask about it, or just ask.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Suggest questions" })).toBeTruthy();
  });

  it("opens the question whose passage the reader clicks", async () => {
    const { view, panel } = await setup({ questions: [one, two], begun: false, margin: margin() });
    view.rerender(panel(0, null, { n: 2 }));
    expect(screen.getByRole("button", { name: /What is a head/ }).getAttribute("aria-expanded")).toBe("true");
  });
});


describe("suggested questions", () => {
  const starters = { questions: ["What is this document about?", "What is its main claim?", "What does the claim rest on?"], provider: "fake", made: "2026-12-19T10:00:00.000Z", core: true as const };
  const suggested = () => within(screen.getByRole("group", { name: "Suggested questions" }));

  it("are offered for a document with no questions yet, and made only when the reader asks for them", async () => {
    const { app } = await setup();
    expect(app.ask.suggest).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Suggest questions" }));
    expect(app.ask.suggest).toHaveBeenCalledExactlyOnceWith("d", "fake");
    expect(suggested().getAllByRole("button").map((b) => b.textContent)).toEqual(["What is this document about?", "What is its main claim?"]);
    expect(screen.queryByRole("button", { name: "Suggest questions" })).toBeNull();
    expect(app.ask.start).not.toHaveBeenCalled();
  });

  it("says that it is working while they are made, and why when they could not be", async () => {
    const { app } = await setup();
    let fail!: (e: Error) => void;
    app.ask.suggest.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await userEvent.click(screen.getByRole("button", { name: "Suggest questions" }));
    const busy = screen.getByRole("button", { name: "Reading the document…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    await act(async () => fail(new Error("Claude Code was not found.")));
    expect(screen.getByRole("alert").textContent).toBe("Claude Code was not found.");
    expect((screen.getByRole("button", { name: "Suggest questions" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("are not offered for a PDF with no text", async () => {
    await setup({ rec: { hasText: false } });
    expect(screen.queryByRole("button", { name: "Suggest questions" })).toBeNull();
  });

  it("are shown at once when the document already has them", async () => {
    const { app } = await setup({ rec: { starters } });
    expect(suggested().getAllByRole("button")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Suggest questions" })).toBeNull();
    expect(app.ask.suggest).not.toHaveBeenCalled();
  });

  it("says what they are for; ones kept from before they were chosen for the core are not shown, and can be made anew", async () => {
    await setup({ rec: { starters } });
    expect(screen.getByText("The answers to these give you the core of the document.")).toBeTruthy();
    cleanup();
    await setup({ rec: { starters: { questions: ["Who wrote it?"], provider: "fake", made: starters.made } } });
    expect(screen.queryByText("Who wrote it?")).toBeNull();
    expect(screen.getByRole("button", { name: "Suggest questions" })).toBeTruthy();
  });

  it("says that more are being written while they come", async () => {
    let tell: (so: { docId: string; collection: boolean; questions: string[] }) => void = () => {};
    let finish: (all: string[]) => void = () => {};
    const { app } = await setup({ begun: false });
    app.ask.onSuggesting.mockImplementation((cb) => ((tell = cb as typeof tell), () => {}));
    app.ask.suggest.mockReturnValueOnce(new Promise((r) => (finish = r)));
    await userEvent.click(screen.getByRole("button", { name: "Suggest questions" }));
    act(() => tell({ docId: "d", collection: false, questions: ["What is this document about?"] }));
    expect(screen.getByText("Writing the next one…")).toBeTruthy();
    await act(async () => finish(["What is this document about?", "What is its main claim?"]));
    expect(screen.queryByText("Writing the next one…")).toBeNull();
  });

  it("one that is chosen is asked at once, as a suggested question, and what was being typed is kept", async () => {
    const { app, box } = await setup({ rec: { starters } });
    app.ask.start.mockResolvedValue({ n: 1 });
    await userEvent.type(box(), "Mine");
    await userEvent.click(screen.getByRole("button", { name: "3 suggested questions" }));
    await userEvent.click(suggested().getByRole("button", { name: "What is its main claim?" }));
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "d", n: null, anchor: null, question: "What is its main claim?", providerId: "fake", suggested: true });
    // Asked, it is in the list, marked, and no longer among the suggestions.
    const asked = screen.getByRole("button", { name: /What is its main claim\?/, expanded: true });
    expect(within(asked.closest("li")!).getByText("Suggested by the app")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
    await userEvent.click(asked);
    expect(app.ask.start).toHaveBeenCalledOnce();
  });

  it("one that is chosen while a passage is selected is asked about that passage", async () => {
    const { app, onClear } = await setup({ questions: [two], selection, rec: { starters } });
    app.ask.start.mockResolvedValue({ n: 3 });
    await userEvent.click(screen.getByRole("button", { name: "3 suggested questions" }));
    await userEvent.click(suggested().getByRole("button", { name: "What is its main claim?" }));
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ n: null, anchor: selection.anchor, boxes: selection.boxes, question: "What is its main claim?", suggested: true }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("one that could not be asked is offered again, and why is said", async () => {
    const { app } = await setup({ rec: { starters } });
    app.ask.start.mockRejectedValueOnce(new Error("Claude Code was not found."));
    await userEvent.click(suggested().getByRole("button", { name: "What is its main claim?" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Claude Code was not found.");
    expect(suggested().getByRole("button", { name: "What is its main claim?" })).toBeTruthy();
  });

  it("once there are questions, the ones left are kept out of the way under one line, and those asked are not listed", async () => {
    const asked: Question = { n: 1, anchor: null, suggested: true, turns: [turn({ question: "What is this document about?", answer: "Two pages." })] };
    await setup({ questions: [asked], rec: { starters } });
    expect(screen.queryByRole("group", { name: "Suggested questions" })).toBeNull();
    const more = screen.getByRole("button", { name: "2 suggested questions" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(more);
    expect(suggested().getAllByRole("button").map((b) => b.textContent)).toEqual(["What is its main claim?", "What does the claim rest on?"]);
    await userEvent.click(screen.getByRole("button", { name: /What is this document about/ }));
    expect(screen.getByText("Suggested by the app")).toBeTruthy();
  });

  it("the one that goes deeper than an answer is asked at once, about that answer, and what was being typed is kept", async () => {
    const placed: Question = { n: 1, anchor: null, turns: [turn({ question: "What is it?", answer: "Two pages.", stands: { level: 0, under: null, by: "ai", next: "Why two?" } })] };
    const { app } = await setup({ questions: [placed], begun: false });
    app.ask.start.mockResolvedValue({ n: 1 });
    await userEvent.click(screen.getByRole("button", { name: /What is it/ }));
    await userEvent.type(screen.getByPlaceholderText("Ask a follow-up"), "Mine");
    await userEvent.click(screen.getByRole("button", { name: "Why two?" }));
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "d", n: 1, anchor: null, question: "Why two?", providerId: "fake", about: "1" });
    expect((screen.getByPlaceholderText("Ask a follow-up") as HTMLTextAreaElement).value).toBe("Mine");
  });

  it("offers no question below an answer that leads on from the one before it", async () => {
    const stands = { level: 0 as const, under: null, by: "ai" as const, next: "Why two?" };
    const talk: Question = { n: 1, anchor: null, turns: [{ ...turn({ question: "What is it?", answer: "Two pages." }), stands }, turn({ question: "Who says so?", answer: "The author." })] };
    const { pushMap } = await setup({ questions: [talk], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /What is it/ }));
    expect(screen.queryByText("One level deeper")).toBeNull();
    act(() => pushMap({ docId: "d", type: "placed", stands: { "1.1": { level: 0, under: "1", by: "ai", next: "Why the author?" } } }));
    expect(screen.getByRole("button", { name: "Why the author?" })).toBeTruthy();
  });

  it("what goes deeper is read after the answer, or, when it comes later, stands below the field so that it does not move that, and takes no press as it appears", async () => {
    const stands = { level: 0, under: null, by: "ai", next: "Why two?" } as const;
    const bare: Question = { n: 1, anchor: null, turns: [turn({ question: "What is it?", answer: "Two pages." })] };
    const after = () => Boolean(screen.getByPlaceholderText("Ask a follow-up").compareDocumentPosition(screen.getByRole("button", { name: "Why two?" })) & Node.DOCUMENT_POSITION_FOLLOWING);
    await setup({ questions: [{ ...bare, turns: [{ ...bare.turns[0]!, stands }] }], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /What is it/ }));
    expect(after()).toBe(false);
    cleanup();

    const { pushMap, app } = await setup({ questions: [bare], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /What is it/ }));
    act(() => pushMap({ docId: "d", type: "placed", stands: { "1": stands } }));
    expect(after()).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Why two?" }));
    expect(app.ask.start).not.toHaveBeenCalled();
    // It was meant for the field, and nothing typed after it is lost.
    await userEvent.keyboard("So if");
    expect((screen.getByPlaceholderText("Ask a follow-up") as HTMLTextAreaElement).value).toBe("So if");
    await userEvent.click(screen.getByText("One level deeper"));
    await userEvent.keyboard(" I");
    expect((screen.getByPlaceholderText("Ask a follow-up") as HTMLTextAreaElement).value).toBe("So if I");
  });

  it("while a long answer is read, its question takes one line, and names the follow-up that is read", async () => {
    const talk: Question = { n: 1, anchor: null, turns: [turn({ question: "Is the whole of it to be trusted, and why?", answer: "Yes." }), turn({ question: "Are you sure?", answer: "No." })] };
    await setup({ questions: [talk], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Is the whole of it/ }));
    const thread = document.querySelector<HTMLElement>(".thread")!;
    const item = thread.closest("li")!;
    Object.defineProperties(thread, { scrollHeight: { value: 2000 }, clientHeight: { value: 300 } });
    thread.scrollTop = 500;
    // The follow-up's own heading has gone by: this one takes its place.
    const heading = thread.querySelector<HTMLElement>(".follow-up .asked")!;
    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue({ top: -50, bottom: -10 } as DOMRect);
    fireEvent.scroll(thread);
    expect(item.hasAttribute("data-past")).toBe(true);
    expect(item.querySelector(".flag")!.textContent).toBe("2Are you sure?");
    vi.mocked(heading.getBoundingClientRect).mockReturnValue({ top: 170, bottom: 210 } as DOMRect);
    fireEvent.scroll(thread);
    expect(item.querySelector(".flag .text")!.textContent).toBe("Is the whole of it to be trusted, and why?");
    // As long as its own heading is to be seen it is not said twice.
    vi.mocked(heading.getBoundingClientRect).mockReturnValue({ top: 10, bottom: 50 } as DOMRect);
    fireEvent.scroll(thread);
    expect(item.querySelector(".flag .text")!.textContent).toBe("Is the whole of it to be trusted, and why?");
    vi.mocked(heading.getBoundingClientRect).mockReturnValue({ top: -60, bottom: -20 } as DOMRect);
    fireEvent.scroll(thread);
    expect(item.querySelector(".flag")!.textContent).toBe("2Are you sure?");
    thread.scrollTop = 0;
    fireEvent.scroll(thread);
    expect(item.hasAttribute("data-past")).toBe(false);
    expect(item.querySelector(".flag")!.textContent).toBe("1Is the whole of it to be trusted, and why?");
  });

  it("names the follow-up that is read also where there is little to read, and does not go back and forth over it", async () => {
    const talk: Question = { n: 1, anchor: null, turns: [turn({ question: "Is it so?", answer: "Yes." }), turn({ question: "Are you sure?", answer: "No." })] };
    await setup({ questions: [talk], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Is it so/ }));
    const thread = document.querySelector<HTMLElement>(".thread")!;
    const flag = () => thread.closest("li")!.querySelector(".flag")!.textContent;
    Object.defineProperties(thread, { scrollHeight: { value: 450 }, clientHeight: { value: 300 } });
    const heading = thread.querySelector<HTMLElement>(".follow-up .asked")!;
    const at = (top: number, scrolled: number) => {
      thread.scrollTop = scrolled;
      vi.spyOn(heading, "getBoundingClientRect").mockReturnValue({ top, bottom: top + 30 } as DOMRect);
      fireEvent.scroll(thread);
    };
    at(40, 60);
    expect(flag()).toBe("1Is it so?");
    at(-35, 135);
    expect(flag()).toBe("2Are you sure?");
    // The heading that is a line shorter for it moves the words by as much.
    at(-20, 120);
    expect(flag()).toBe("2Are you sure?");
    at(20, 80);
    expect(flag()).toBe("1Is it so?");
  });

  it("keeps the mark of a page on the line of the last words before it in Chinese, which breaks anywhere", async () => {
    render(<TurnView turn={turn({ question: "为什么？", answer: "热就散不出去了 [p. 1]。" })} arriving={false} collection={undefined} onPage={vi.fn()} />);
    expect(document.querySelector(".cited")!.textContent).toBe("去了 p. 1。");
    expect(document.querySelector(".answer")!.textContent).toBe("热就散不出去了 p. 1。");
  });

  it("goes from an empty field to the suggested questions and back with the arrow keys", async () => {
    const { box } = await setup({ rec: { starters: { questions: ["Why?", "How?"], provider: "fake", made: "", core: true } } });
    box().focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement!.textContent).toBe("Why?");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(document.activeElement!.textContent).toBe("How?");
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(box());
    await userEvent.type(box(), "Mine");
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(box());
  });

  it("tells the notebook the page an answer was found on, and not the one that happened to be open when it was asked", async () => {
    const at = { page: 81, y: 0.2 };
    const { onQuestions } = await setup({ begun: false, questions: [{ n: 1, anchor: null, at, turns: [turn({ question: "What of chapter 30?", answer: "It adds nothing [p. 146], as before [p. 5]." })] }, { n: 2, anchor: null, at, turns: [turn({ question: "And?", answer: "Nothing." })] }] });
    await waitFor(() => expect(onQuestions.mock.lastCall![0]).toHaveLength(2));
    expect(onQuestions.mock.lastCall![0].map((q: { page: number }) => q.page)).toEqual([146, 81]);
    // It opens where it stands beside the pages all the same.
    expect(onQuestions.mock.lastCall![0][0].place).toEqual(at);
  });

  it("brings a follow-up chosen elsewhere to the top of a question that is open already", async () => {
    const two: Question = { n: 1, anchor: null, turns: [turn({ question: "One?" }), turn({ question: "Two?" })] };
    const at = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { top: this.dataset["turn"] === "1.1" ? 700 : 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
    });
    const { panel, view } = await setup({ questions: [two], begun: false });
    view.rerender(panel(0, null, { n: 1 }));
    const scrolls = () => [...document.querySelectorAll<HTMLElement>("*")].map((el) => el.scrollTop).filter(Boolean);
    expect(scrolls()).toEqual([]);
    view.rerender(panel(0, null, { n: 1, i: 1 }));
    expect(scrolls()).toEqual([700]);
    at.mockRestore();
  });

  it("says under an answer about a long document how much of it the answer was drawn from", () => {
    render(<TurnView turn={turn({ question: "Is it anywhere?", answer: "Nowhere.", drawn: { pages: "1 to 24 and 145 to 156", count: 36, of: 210 } })} arriving={false} collection={undefined} />);
    expect(screen.getByText("Answered from 36 of the 210 pages: 1 to 24 and 145 to 156.")).toBeTruthy();
    cleanup();
    render(<TurnView turn={turn({ question: "Is it anywhere?", answer: "Nowhere.", drawn: { pages: "1 to 210", count: 210, of: 210 } })} arriving={false} collection={undefined} />);
    expect(screen.getByText("Answered from all 210 pages.")).toBeTruthy();
  });

  it("sets off an answer's first paragraph, but not where it is the first of several things alike", () => {
    const led = (answer: string) => (cleanup(), render(<TurnView turn={turn({ question: "So?", answer })} arriving={false} collection={undefined} />), document.querySelector("[data-lead]") !== null);
    expect(led("It holds.\n\nThe reason is this.")).toBe(true);
    expect(led("2.6 °C. Stated otherwise.\n\n0.6 °C. The same.\n\nFactor 2.4. The same.")).toBe(false);
    expect(led("1. Read it once.\n2. Close it.\n\nThe gap is what helps.")).toBe(false);
  });

  it("says under an answer that a later one put it right", async () => {
    const talk: Question = { n: 1, anchor: null, turns: [turn({ question: "Where does it cross?", answer: "At 10%." }), turn({ question: "Sure?", answer: "No, 27%.", core: { gist: "At 27%.", rests: [], corrects: "1" } })] };
    await setup({ questions: [talk], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Where does it cross/ }));
    expect(screen.getAllByText("Corrected in the answer to 2.")).toHaveLength(1);
  });

  it("a question the reader asked themselves carries no mark", async () => {
    await setup({ questions: [two] });
    // With questions of their own and no suggestions made, the offer stays where a question is begun.
    expect(screen.getByRole("button", { name: "Suggest questions" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /What is a head/ }));
    expect(screen.queryByText("Suggested by the app")).toBeNull();
  });
});

describe("in a collection", () => {
  const sources: SourceView[] = [
    { n: 1, id: "doc-a", title: "First paper", pages: 15, hasText: true },
    { n: 2, id: "doc-b", title: "Second paper", pages: 9, hasText: true },
    { n: 3, id: "doc-c", title: "Gone paper", pages: 0, hasText: false, missing: true },
  ];
  const cited: Question = { n: 1, anchor: null, turns: [turn({ question: "How do they differ?", answer: "One is quadratic [1, p. 6]. The other hashes [2, p. 3] and [9, p. 1] and [3, p. 2]." })] };

  async function setupCollection(questions: Question[] = [], over: Partial<CollectionView> = {}) {
    const stub = stubApp();
    const view: CollectionView = { id: "c", title: "Pair", added: "2026-12-19T09:30:00.000Z", sources, questions, ...over };
    stub.app.collection.get.mockResolvedValue(view);
    const onCite = vi.fn();
    const panel = (s: SourceView[]) => <Conversation docId="c" collection={{ sources: s, onCite }} />;
    const { rerender } = render(panel(view.sources));
    if (questions.length === 0) await waitFor(() => expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(false));
    else await screen.findAllByRole("listitem");
    return { ...stub, onCite, withSources: (s: SourceView[]) => rerender(panel(s)), box: () => screen.getByRole("textbox") as HTMLTextAreaElement };
  }

  it("shows the collection's questions, and asks the collection", async () => {
    const { app, box } = await setupCollection();
    expect(app.collection.get).toHaveBeenCalledWith("c");
    expect(app.doc.record).not.toHaveBeenCalled();
    expect(app.ask.running).toHaveBeenCalledWith("c", true);
    expect(box().placeholder).toBe("Ask these documents");
    await userEvent.type(box(), "How do they differ?");
    await send();
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "c", collection: true, n: null, anchor: null, question: "How do they differ?", providerId: "fake" });
  });

  it("shows only the answer that is the collection's, as it arrives, and stops it as a collection's", async () => {
    const { app, push, box } = await setupCollection();
    await userEvent.type(box(), "Both?");
    await send();
    // A document that happens to go by the same id is not this collection.
    act(() => push({ type: "text", delta: "Not this.", docId: "c", n: 1 }));
    act(() => push({ type: "text", delta: "This one.", docId: "c", n: 1, collection: true }));
    expect(screen.queryByText("Not this.")).toBeNull();
    expect(screen.getByText("This one.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(app.ask.stop).toHaveBeenCalledWith("c", true);
  });

  it("turns each source marker into a way to that page of that document", async () => {
    const { onCite } = await setupCollection([cited]);
    await userEvent.click(screen.getByRole("button", { name: /How do they differ/ }));
    const first = screen.getByRole("button", { name: "First paper, page 6" });
    expect(first.textContent).toBe("1, p. 6");
    expect(screen.queryByText(/\[1, p\. 6\]/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Second paper, page 3" }));
    expect(onCite).toHaveBeenCalledExactlyOnceWith(sources[1], 3, { n: 1, claim: "The other hashes" });
  });

  it("shows a marker that leads nowhere as text: a document it does not know, or one no longer in the library", async () => {
    await setupCollection([cited]);
    await userEvent.click(screen.getByRole("button", { name: /How do they differ/ }));
    expect(screen.queryByRole("button", { name: /page 1$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Gone paper/ })).toBeNull();
    expect(screen.getByText("9, p. 1").tagName).toBe("SPAN");
    expect(screen.getByText("3, p. 2").getAttribute("title")).toBe("Gone paper is no longer in the library.");
  });

  it("suggests questions about its documents together, when the reader asks for them", async () => {
    const { app } = await setupCollection();
    expect(screen.getByText("Ask a question of these documents.")).toBeTruthy();
    let finish!: (q: string[]) => void;
    app.ask.suggest.mockReturnValueOnce(new Promise((r) => (finish = r)));
    await userEvent.click(screen.getByRole("button", { name: "Suggest questions" }));
    expect(app.ask.suggest).toHaveBeenCalledExactlyOnceWith("c", "fake", true);
    expect(screen.getByRole("button", { name: "Reading the documents…" })).toBeTruthy();
    await act(async () => finish(["Where do they differ?"]));
    await userEvent.click(screen.getByRole("button", { name: "Where do they differ?" }));
    expect(app.ask.start).toHaveBeenCalledExactlyOnceWith({ docId: "c", collection: true, n: null, anchor: null, question: "Where do they differ?", providerId: "fake", suggested: true });
  });

  it("shows the suggestions it has, until its documents change", async () => {
    const { withSources } = await setupCollection([], { starters: { questions: ["Where do they differ?"], provider: "fake", made: "2026-12-19T09:30:00.000Z", core: true } });
    expect(screen.getByRole("button", { name: "Where do they differ?" })).toBeTruthy();
    withSources([...sources]);
    expect(screen.getByRole("button", { name: "Where do they differ?" })).toBeTruthy();
    withSources(sources.map((s) => (s.n === 2 ? { ...s, removed: true } : s)));
    expect(screen.queryByRole("button", { name: "Where do they differ?" })).toBeNull();
    expect(screen.getByRole("button", { name: "Suggest questions" })).toBeTruthy();
  });

  it("offers no suggestions when none of its documents can be read", async () => {
    await setupCollection([], { sources: sources.map((s) => (s.missing ? s : { ...s, hasText: false })) });
    expect(screen.queryByRole("button", { name: "Suggest questions" })).toBeNull();
  });

});

describe("in a document", () => {
  it("leaves square brackets in an answer as they are", async () => {
    await setup({ questions: [{ n: 1, anchor: null, turns: [turn({ question: "Where?", answer: "See [2, p. 5]." })] }] });
    await userEvent.click(screen.getByRole("button", { name: /Where/ }));
    expect(screen.getByText("See [2, p. 5].")).toBeTruthy();
  });
});

describe("a flag opening", () => {
  /** A folded flag is 212 by 34 here; anything else is larger. What is animated, and from what, is noted. */
  const watched = (reduced = false) => {
    const moved: { on: Element; from: Keyframe }[] = [];
    const folded = (el: HTMLElement) => el.matches("li:not([data-open]) > .flag");
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
      return folded(this) ? 212 : 440;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return folded(this) ? 34 : 300;
    });
    vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      value(this: Element, frames: Keyframe[]) {
        moved.push({ on: this, from: frames[0]! });
        return {} as Animation;
      },
    });
    return moved;
  };
  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("grows out of the flag it was folded as: from that size, not from nothing", async () => {
    const moved = watched();
    await setup({ questions: [one, two], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /What is a head/ }));
    const item = screen.getAllByRole("listitem")[1]!;
    const grown = moved.find((m) => m.on === item);
    expect(grown?.from.clipPath).toContain("calc(100% - 212px)");
    expect(grown?.from.clipPath).toContain("calc(100% - 34px)");
  });

  it("is simply open, with nothing moving, for a reader who asked for less motion", async () => {
    const moved = watched(true);
    await setup({ questions: [one], begun: false });
    await userEvent.click(screen.getByRole("button", { name: /Why divide/ }));
    expect(screen.getByText("Because large dot products flatten the gradient.")).toBeTruthy();
    expect(moved).toEqual([]);
  });
});

describe("in a document of one page", () => {
  it("an answer does not name the page after each statement", () => {
    const said = turn({ question: "Q", answer: "It firms “as they do” [p. 1]. Then it dries [p. 1]." });
    const { container } = render(
      <OnePage.Provider value>
        <TurnView turn={said} arriving={false} collection={undefined} onPage={vi.fn()} />
      </OnePage.Provider>,
    );
    expect(container.textContent).toBe("It firms “as they do”. Then it dries.");
  });
});
