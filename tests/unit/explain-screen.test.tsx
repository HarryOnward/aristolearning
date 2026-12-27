// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Explain } from "../../src/renderer/src/Explain";
import type { DocRecord, Explained, Finding } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

// A real recording needs a microphone; here it yields one second of silence.
vi.mock("../../src/renderer/src/recorder", () => ({ startRecording: async () => ({ stop: async () => new Float32Array(16000), cancel: () => {} }) }));

afterEach(cleanup);

const CORE = ["What is a trail?", "Why not an index?"];
const starters = { questions: CORE, provider: "fake", made: "2026-12-20T09:00:00.000Z", core: true as const };
const go = (text: string, findings?: Finding[]) => ({ begun: "2026-12-20T10:00:00.000Z", said: [{ by: "reader" as const, text }], ...(findings ? { findings } : {}) });
const differs: Finding = { is: "differs", title: "Where the Web came from", said: "the Web came from Bush", why: "It grew out of hypertext.", text: "The Web was not influenced by it.", page: 9 };
const gap: Finding = { is: "gap", title: "You said what, not why", said: "it is better", missing: "The reason.", ask: "Why does recall work by association?", text: "The mind works by association.", page: 4 };

async function open(over: Partial<DocRecord> = {}, first: (app: ReturnType<typeof stubApp>["app"]) => void = () => {}) {
  const stub = stubApp();
  first(stub.app);
  stub.app.doc.record.mockResolvedValue({ version: 1, id: "d", title: "Memex", added: "2026-12-20T09:00:00.000Z", pages: 12, hasText: true, questions: [], ...over });
  // The stand-in keeps what it is told, as the app does.
  const kept = new Map<string, Explained>((over.explained ?? []).map((e) => [e.question, e]));
  stub.app.explain.tell.mockImplementation(async (_id, question, text) => {
    const goes = kept.get(question)?.goes ?? [];
    const last = goes.at(-1);
    const next: Explained = { question, goes: last && !last.findings ? [...goes.slice(0, -1), { ...last, said: [...last.said, { by: "reader", text }] }] : [...goes, go(text)] };
    kept.set(question, next);
    return next;
  });
  const on = { onRead: vi.fn(), onAsk: vi.fn() };
  const view = render(<Explain docId="d" {...on} />);
  await act(async () => {});
  return { ...stub, ...on, view };
}
const box = () => screen.getByRole("textbox", { name: "Your explanation" }) as HTMLTextAreaElement;
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const question = () => screen.getByRole("heading", { level: 2 }).textContent;

describe("explaining a document in one's own words", () => {
  it("keeps the reader in the box when the arrow is pressed instead of Enter", async () => {
    await open({ starters });
    await press("Type");
    await userEvent.type(box(), "It is a trail.");
    await press("Send");
    await userEvent.keyboard("And more.");
    expect(box().value).toBe("And more.");
  });

  it("has the ways to begin above the questions, which may still be on their way", async () => {
    await open({ starters });
    const [way, list] = [screen.getByRole("button", { name: "Type" }), screen.getByRole("list", { name: "What you will explain" })];
    expect(way.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("does not call it all sound when the reader judges otherwise than the author, and says what that still owes", async () => {
    const parts: Finding = { is: "parts", title: "Omission is selection, not argument", said: "It is a trail.", open: "What would make a selection an argument." };
    await open({ starters, explained: [{ question: CORE[0]!, goes: [go("It is a trail.", [{ is: "clear", title: "What a trail is" }, parts])] }] });
    expect(screen.queryByText(/Nothing you said differs/)).toBeNull();
    const card = screen.getByRole("region", { name: "Omission is selection, not argument" });
    expect(card.textContent).toContain("You judge otherwise than the author");
    expect(card.textContent).toContain("Still to showWhat would make a selection an argument.");
    expect(card.textContent).not.toContain("Missing");
  });

  it("does not say that no reason was missing where one was asked for and not given", async () => {
    const left = go("It is a trail.", [{ is: "clear", title: "What a trail is" }]);
    (left.said as { by: string; text: string }[]).push({ by: "listener", text: "What makes you say it is a trail?" });
    await open({ starters, explained: [{ question: CORE[0]!, goes: [left] }, { question: CORE[1]!, goes: [go("It is.", [{ is: "clear", title: "Why no index" }])] }] });
    expect(screen.queryByText(/no reason was missing/)).toBeNull();
    const card = screen.getByRole("region", { name: "You left a question open" });
    expect(within(card).getByText("What makes you say it is a trail?")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Explain again" })).toBeTruthy();
    expect(question()).toBe("You explained one of the two core ideas.");
    cleanup();
    // Where something was found to differ, that is what to go back to, and the same is not said twice.
    const wrong = go("It is a trail.", [differs]);
    (wrong.said as { by: string; text: string }[]).push({ by: "listener", text: "What makes you say it is a trail?" });
    await open({ starters, explained: [{ question: CORE[0]!, goes: [wrong] }] });
    expect(screen.getByText("Where the Web came from")).toBeTruthy();
    expect(screen.queryByText("You left a question open")).toBeNull();
  });

  it("finds the core of the document as soon as the reader comes here, when that has not been done, shows it, and then asks for it a question at a time", async () => {
    let found!: (core: string[]) => void;
    const { app } = await open({}, (a) => a.ask.suggest.mockReturnValueOnce(new Promise((r) => (found = r))));
    expect(question()).toBe("Explain it in your own words");
    expect(screen.getByText("Choosing the questions…")).toBeTruthy();
    await press("Type");
    await act(async () => found(CORE));
    expect(app.ask.suggest).toHaveBeenCalledExactlyOnceWith("d", "fake");
    await waitFor(() => expect(question()).toBe("What is a trail?"));
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(document.activeElement).toBe(box());
  });

  it("keeps what was half typed when the app was closed, as soon as the document is opened again", async () => {
    const first = await open({ starters });
    await press("Type");
    await userEvent.type(box(), "It ties two");
    first.app.explain.tell.mockRejectedValue(new Error("disk full"));
    first.view.unmount();
    const { app } = await open({ starters });
    expect(app.explain.tell).toHaveBeenCalledExactlyOnceWith("d", CORE[0], "It ties two");
    cleanup();
    expect((await open({ starters })).app.explain.tell).not.toHaveBeenCalled();
  });

  it("keeps each thing said, shows what the listener asks, and checks a question when the reader goes on to the next", async () => {
    const { app } = await open({ starters });
    await press("Type");
    app.explain.listen.mockResolvedValueOnce("Why tie them?");
    await userEvent.type(box(), "It ties two items.{Enter}");
    expect(app.explain.tell).toHaveBeenCalledExactlyOnceWith("d", CORE[0], "It ties two items.");
    expect(app.explain.listen).toHaveBeenCalledExactlyOnceWith("d", CORE[0], "fake");
    // Nothing is said aloud, so a screen reader is told of what is asked.
    await waitFor(() => expect(screen.getByRole("log").textContent).toContain("Why tie them?"));
    expect(await screen.findByText("Why tie them?")).toBeTruthy();
    expect(screen.getByText("It ties two items.")).toBeTruthy();
    expect(box().value).toBe("");
    expect(screen.queryByText(/^No question/)).toBeNull();
    // It is told, too, that the listener has nothing to ask, which is not to say that it was right.
    app.explain.listen.mockResolvedValueOnce(null);
    await userEvent.type(box(), "It follows from use.{Enter}");
    expect(await screen.findByText("No question. It is checked at the end.")).toBeTruthy();
    // What is typed and not sent is part of it too.
    await userEvent.type(box(), "So one recalls the other.");
    await press("Next");
    await waitFor(() => expect(question()).toBe("Why not an index?"));
    expect(app.explain.tell).toHaveBeenLastCalledWith("d", CORE[0], "So one recalls the other.");
    expect(app.explain.check).toHaveBeenCalledExactlyOnceWith("d", CORE[0], "fake");
    expect(screen.queryByText("It ties two items.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    // Nothing was said about the second: there is nothing to check.
    await press("Finish");
    await waitFor(() => expect(question()).toBe("You explained one of the two core ideas."));
    expect(app.explain.check).toHaveBeenCalledOnce();
    expect(within(screen.getByRole("list", { name: "Other questions to explain" })).getByText("Why not an index?")).toBeTruthy();
  });

  it("shows what differs beside the document's words, and what is missing with the question to ask", async () => {
    const { onRead, onAsk } = await open({ starters, explained: [{ question: CORE[0]!, goes: [go("...", [{ is: "clear", title: "how a trail is made" }, differs])] }, { question: CORE[1]!, goes: [go("...", [gap])] }] });
    expect(screen.getByText("It grew out of hypertext.")).toBeTruthy();
    // What was right comes first in what is said of it.
    expect(question()).toBe("You had one thing right, and there are two to go back to.");
    const card = within(screen.getByRole("region", { name: "Where the Web came from" }));
    expect(card.getByText("“the Web came from Bush”")).toBeTruthy();
    expect(card.getByText("The Web was not influenced by it.")).toBeTruthy();
    await userEvent.click(card.getByRole("button", { name: "Open page 9" }));
    expect(onRead).toHaveBeenCalledExactlyOnceWith({ page: 9, quote: "The Web was not influenced by it." });
    const other = within(screen.getByRole("region", { name: "You said what, not why" }));
    expect(other.getByText("The reason.")).toBeTruthy();
    // What the document says is for the reader to look for.
    expect(other.queryByText("The mind works by association.")).toBeNull();
    await userEvent.click(other.getByRole("button", { name: gap.is === "gap" ? gap.ask! : "" }));
    expect(onAsk).toHaveBeenCalledExactlyOnceWith("Why does recall work by association?", { page: 4, quote: "The mind works by association." });
    expect(within(screen.getByRole("list", { name: "What you had right" })).getByText("how a trail is made")).toBeTruthy();
  });

  it("prints quotation marks and apostrophes as the pages do", async () => {
    await open({ starters: { ...starters, questions: ["What is a trail?", `Why isn't it an "index"?`] }, explained: [{ question: CORE[0]!, goes: [go("...", [{ is: "clear", title: "a trail's use" }])] }] });
    expect(screen.getByText("a trail’s use")).toBeTruthy();
    expect(screen.getByText("Why isn’t it an “index”?")).toBeTruthy();
  });

  it("explains one again by itself, and takes what was found before away once there is something new", async () => {
    const { app } = await open({ starters, explained: [{ question: CORE[0]!, goes: [go("Old words.", [differs])] }] });
    await press("Explain again");
    expect(question()).toBe("What is a trail?");
    expect(screen.queryByText("Old words.")).toBeNull();
    expect(screen.queryByText(/ of /)).toBeNull();
    await userEvent.type(box(), "New words.{Enter}");
    await press("Finish");
    await waitFor(() => expect(app.explain.check).toHaveBeenCalledOnce());
    await waitFor(() => expect(question()).toBe("You explained one of the two core ideas."));
    expect(screen.queryByRole("region", { name: "Where the Web came from" })).toBeNull();
  });

  it("says that it is comparing, and why when it could not; the reader can have it tried again", async () => {
    const { app } = await open({ starters });
    let fail!: (e: Error) => void;
    app.explain.check.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    await press("Type");
    await userEvent.type(box(), "Words.{Enter}");
    await press("Finish");
    await waitFor(() => expect(question()).toBe("Comparing your words with the document…"));
    // What is being compared stays before their eyes.
    expect(screen.getByRole("region", { name: "What you said" }).textContent).toBe(`${CORE[0]}Words.`);
    // One thing at a time.
    expect(screen.queryByRole("list", { name: "Other questions to explain" })).toBeNull();
    await act(async () => fail(new Error("No network.")));
    expect(screen.getByRole("alert").textContent).toContain("No network.");
    await press("Try again");
    await waitFor(() => expect(question()).toBe("You explained one of the two core ideas."));
  });

  it("waits again for a check that was going on when the document was opened, as if the reader had not left, and shows what came of it", async () => {
    let found!: (findings: Finding[]) => void;
    const { app } = await open({ starters, explained: [{ question: CORE[0]!, goes: [go("It is a trail.")] }] }, (app) => {
      app.explain.checking.mockResolvedValue([CORE[0]!]);
      app.explain.check.mockImplementation(() => new Promise<Finding[]>((yes) => (found = yes)));
    });
    await waitFor(() => expect(question()).toBe("Comparing your words with the document…"));
    expect(screen.getByRole("region", { name: "What you said" }).textContent).toBe(`${CORE[0]}It is a trail.`);
    // It is the check that is going on which is waited for: the reader is not offered to go on with what is being compared.
    expect(app.explain.check.mock.calls).toEqual([["d", CORE[0], "fake"]]);
    expect(screen.queryByRole("button", { name: "Go on where you stopped" })).toBeNull();
    await act(async () => found([{ is: "clear", title: "What a trail is" }]));
    expect(question()).toBe("You explained one of the two core ideas.");
  });

  it("asks for no check when none was going on as the document was opened", async () => {
    const { app } = await open({ starters, explained: [{ question: CORE[0]!, goes: [go("It is a trail.")] }] });
    expect(app.explain.checking).toHaveBeenCalledWith("d");
    expect(app.explain.check).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Go on where you stopped" })).toBeTruthy();
  });

  it("keeps half-typed words when the reader goes back to the pages, and offers to go on from there", async () => {
    const { app, view } = await open({ starters });
    await press("Type");
    await userEvent.type(box(), "Half a");
    view.unmount();
    expect(app.explain.tell).toHaveBeenCalledExactlyOnceWith("d", CORE[0], "Half a");
    cleanup();
    await open({ starters, explained: [{ question: CORE[0]!, goes: [go("Half a")] }] });
    expect(question()).toBe("You began to explain this.");
    await press("Go on: What is a trail?");
    expect(screen.getByText("Half a")).toBeTruthy();
  });

  it("goes on from the one chosen to the next that is not explained yet, saying which of all it is", async () => {
    const three = { ...starters, questions: [...CORE, "What came of it?"] };
    await open({ starters: three, explained: [{ question: CORE[1]!, goes: [go("...", [gap])] }] });
    await press("Explain the next one");
    expect(question()).toBe(CORE[0]);
    expect(screen.getByText("1 of 3")).toBeTruthy();
    await userEvent.type(box(), "Words.{Enter}");
    await press("Next");
    expect(question()).toBe("What came of it?");
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("shows each question as soon as it is chosen, while the rest are looked for", async () => {
    let made!: (so: { docId: string; collection: boolean; questions: string[] }) => void;
    let finish!: (all: string[]) => void;
    await open({}, (a) => {
      a.ask.onSuggesting.mockImplementation((cb) => ((made = cb), () => {}));
      a.ask.suggest.mockReturnValueOnce(new Promise((r) => (finish = r)));
    });
    expect(screen.getByText("Choosing the questions…")).toBeTruthy();
    act(() => made({ docId: "other", collection: false, questions: ["Not this?"] }));
    act(() => made({ docId: "d", collection: false, questions: [CORE[0]!] }));
    const listed = () => within(screen.getByRole("list", { name: "What you will explain" })).getAllByText(/./).map((li) => li.textContent);
    expect(listed()).toEqual([CORE[0], "Choosing the next…"]);
    await act(async () => finish(CORE));
    expect(listed()).toEqual(CORE);
  });

  it("begins with the first question as soon as that is chosen, and has the others when they are", async () => {
    let made!: (so: { docId: string; collection: boolean; questions: string[] }) => void;
    let finish!: (all: string[]) => void;
    await open({}, (a) => {
      a.ask.onSuggesting.mockImplementation((cb) => ((made = cb), () => {}));
      a.ask.suggest.mockReturnValueOnce(new Promise((r) => (finish = r)));
    });
    await press("Type");
    await act(async () => made({ docId: "d", collection: false, questions: [CORE[0]!] }));
    expect(question()).toBe(CORE[0]);
    await userEvent.type(box(), "A path");
    const next = () => screen.getByRole("button", { name: "Next" }) as HTMLButtonElement;
    expect(next().disabled).toBe(true);
    expect(screen.queryByText("1 of 1")).toBeNull();
    await act(async () => finish(CORE));
    expect(screen.getByText("1 of 2")).toBeTruthy();
    expect(box().value).toBe("A path");
    await userEvent.click(next());
    expect(question()).toBe(CORE[1]);
  });

  it("lets the reader finish with what there is when the rest cannot be found", async () => {
    let made!: (so: { docId: string; collection: boolean; questions: string[] }) => void;
    let fail!: (e: Error) => void;
    await open({}, (a) => {
      a.ask.onSuggesting.mockImplementation((cb) => ((made = cb), () => {}));
      a.ask.suggest.mockReturnValueOnce(new Promise((_r, no) => (fail = no)));
    });
    await act(async () => made({ docId: "d", collection: false, questions: [CORE[0]!] }));
    await press("Type");
    expect(question()).toBe(CORE[0]);
    await act(async () => fail(new Error("No network.")));
    expect(screen.getByRole("alert").textContent).toBe("No network.");
    expect(screen.getByRole("button", { name: "Finish" })).toBeTruthy();
  });

  it("says when a document has no text to check words against, or the core could not be found", async () => {
    await open({ hasText: false });
    expect(screen.getByText(/no text/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Type" })).toBeNull();
    cleanup();
    const { app } = await open({}, (a) => a.ask.suggest.mockRejectedValueOnce(new Error("No network.")));
    expect((await screen.findByRole("alert")).textContent).toBe("No network.");
    // Beginning tries again.
    app.ask.suggest.mockResolvedValueOnce(CORE);
    await press("Type");
    await waitFor(() => expect(question()).toBe("What is a trail?"));
    cleanup();
    await open({ starters });
    expect(within(screen.getByRole("list", { name: "What you will explain" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(CORE);
  });

  it("shows what there is at once, while it is still being found out which AI can be used", async () => {
    const stub = stubApp();
    stub.app.doc.record.mockResolvedValue({ version: 1, id: "d", title: "Memex", added: "2026-12-20T09:00:00.000Z", pages: 12, hasText: true, questions: [], starters });
    stub.app.providers.list.mockReturnValue(new Promise(() => {}));
    render(<Explain docId="d" onRead={vi.fn()} onAsk={vi.fn()} />);
    await waitFor(() => expect(question()).toBe("Explain it in your own words"));
    expect((screen.getByRole("button", { name: "Type" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("goes over to typing, and says why, when it cannot listen", async () => {
    const { app } = await open({ starters });
    app.speech.status.mockResolvedValueOnce({ ready: false, keepsUp: false, model: { name: "m", bytes: 1, source: "s" } });
    await press("Speak");
    expect((await screen.findByRole("alert")).textContent).toContain("speech model");
    expect(box()).toBeTruthy();
    // The button that offers the download is there only when it is needed.
    expect(screen.getByRole("button", { name: /voice|microphone|dictate|speech/i })).toBeTruthy();
  });

  it("adds what was dictated to what was typed meanwhile, and to the question it was said about", async () => {
    const { app } = await open({ starters });
    app.speech.status.mockResolvedValueOnce({ ready: false, keepsUp: false, model: { name: "m", bytes: 1, source: "s" } });
    await press("Speak");
    const dictate = async () => {
      let heard!: (text: string) => void;
      app.speech.transcribe.mockReturnValueOnce(new Promise((r) => (heard = r)));
      await press("Voice input");
      await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
      return async (text: string) => act(async () => heard(text));
    };
    const first = await dictate();
    await userEvent.type(box(), "Typed meanwhile.");
    await first("Spoken.");
    expect(box().value).toBe("Typed meanwhile. Spoken.");
    const second = await dictate();
    await press("Next");
    await second("Late.");
    expect(box().value).toBe("");
    expect(app.explain.tell).toHaveBeenLastCalledWith("d", CORE[0], "Late.");
  });
});
