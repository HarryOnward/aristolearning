// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Language } from "../../src/shared/i18n";
import type { Box } from "../../src/shared/types";
import type { Translated, TranslatedBlock, TranslatedPage } from "../../src/shared/translation";
import { Translation, type FromPages } from "../../src/renderer/src/Translation";
import * as seek from "../../src/renderer/src/seek";
import type { Selected } from "../../src/renderer/src/selection";
import { stubApp } from "./helpers/app-stub";

// What a page's print is, and where it lies, is given by each test: no PDF is read here.
vi.mock("../../src/renderer/src/seek", async (original) => ({ ...(await original<typeof import("../../src/renderer/src/seek")>()), textOf: vi.fn() }));
const textOf = vi.mocked(seek.textOf);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  textOf.mockReset();
  window.getSelection()?.removeAllRanges();
});

const blocksOf = (n: number): TranslatedBlock[] => [
  { kind: "heading", opens: `Section ${n}`, closes: "", text: `第 ${n} 节` },
  { kind: "text", opens: "The first words of it", closes: "and its last words.", text: `第 ${n} 页的一段。` },
];
const pageOf = (n: number, over: Partial<TranslatedPage> = {}): TranslatedPage => ({ blocks: blocksOf(n), by: "fake", made: "2026-12-25T00:00:00.000Z", ...over });

interface Asked {
  page: number;
  language: Language;
  how: { again?: boolean } | undefined;
  answer(out: Translated): Promise<void>;
  fail(message: string): Promise<void>;
}

/**
 * The app, with a reader who translates into `to` and has `kept` some pages already. The sheet tells it of each page the
 * reader comes to, kept or not: each such asking waits to be answered by the test. What the app translates before the
 * reader is there is the app's own business, and comes to the sheet as the test pushes it.
 */
function app(to: Language = "zh", kept: Record<number, TranslatedPage> = {}) {
  const stub = stubApp();
  const asked: Asked[] = [];
  stub.app.translate.language.mockResolvedValue(to);
  stub.app.translate.kept.mockImplementation(async (_doc, language) => (language === to ? kept : {}));
  stub.app.translate.page.mockImplementation(
    (_doc, page, language, how) =>
      new Promise<Translated>((resolve, reject) => {
        asked.push({ page, language, how, answer: async (out) => act(async () => resolve(out)), fail: async (message) => act(async () => reject(new Error(message))) });
      }),
  );
  const wanted = () => asked;
  return { ...stub, asked, wanted };
}

const show = (over: Partial<Parameters<typeof Translation>[0]> = {}) => {
  const [onTurn, onTwin, onShow] = [vi.fn(), vi.fn<(boxes: Box[] | null) => void>(), vi.fn()];
  const [onAsk, onMeaning] = [vi.fn<(about: Selected | null, quoted: string | null) => void>(), vi.fn<(about: Selected | null, term: string) => void>()];
  /** What the pages tell the sheet of. */
  const fromPages: { current: FromPages | null } = { current: null };
  const props = { docId: "d", page: 3, pages: 9, width: 557, onWidth: () => {}, onClose: () => {}, onTurn, onTwin, onShow, onAsk, onMeaning, fromPages, ...over };
  const shown = render(<Translation {...props} />);
  return { onTurn, onTwin, onShow, onAsk, onMeaning, fromPages, ...shown, to: (page: number | null) => shown.rerender(<Translation {...props} page={page} />) };
};
const sheet = () => document.querySelector<HTMLElement>("aside.translation")!;
/** What scrolls, and in it the page's blocks. */
const words = () => sheet().querySelector<HTMLElement>(".words")!;
const blocks = () => [...sheet().querySelectorAll<HTMLElement>(".blocks > *")];
const waiting = () => sheet().querySelector(".arriving");
const label = () => sheet().querySelector("header .page")!.textContent;
/** How far it says the translating is. */
const far = () => sheet().querySelector("header .far")!.textContent;
/** Every alert that comes before the reader from here on, also one that is there only for a moment. */
const alerts = () => {
  const seen: string[] = [];
  const note = (records: MutationRecord[]) =>
    records.forEach((r) =>
      r.addedNodes.forEach((n) => {
        if (n instanceof HTMLElement) [n, ...n.querySelectorAll<HTMLElement>("[role=alert]")].filter((el) => el.matches("[role=alert]")).forEach((el) => seen.push(el.textContent ?? ""));
      }),
    );
  const watch = new MutationObserver(note);
  watch.observe(document.body, { childList: true, subtree: true });
  return () => (note(watch.takeRecords()), seen);
};
/** Lets what was asked of the app come back, and the sheet take it in. */
const settle = () => act(async () => {});

describe("the translation's sheet", () => {
  it("shows a page that is kept at once, and tells the app that the reader is at it", async () => {
    const { app: api, wanted } = app("zh", { 3: pageOf(3) });
    show();
    expect(await screen.findByText("第 3 页的一段。")).toBeTruthy();
    expect(label()).toBe("Page 3");
    expect(api.translate.kept).toHaveBeenCalledWith("d", "zh");
    // The app translates the pages after the one the reader is at: it is told of that one though nothing is wanted of it.
    expect(wanted().map((a) => [a.page, a.language, a.how?.again ?? false])).toEqual([[3, "zh", false]]);
    expect(waiting()).toBeNull();
    await wanted()[0]!.answer({ state: "done", page: pageOf(3) });
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
    expect(waiting()).toBeNull();
    // What is a heading on the page is one here, and the words are marked as being in the language they are in.
    expect(screen.getByRole("heading", { name: "第 3 节" })).toBeTruthy();
    expect(blocks().map((b) => b.tagName)).toEqual(["H3", "P"]);
    expect(screen.getByText("第 3 页的一段。").closest("[lang]")!.getAttribute("lang")).toBe("zh-Hans");
    // What the interface itself says there is not in that language.
    expect(screen.getByRole("button", { name: "Next page" }).closest("[lang]")).toBeNull();
  });

  it("has a button of its own to be put away with, after everything else at its head", async () => {
    app("zh", { 3: pageOf(3) });
    const onClose = vi.fn();
    show({ onClose });
    await screen.findByText("第 3 页的一段。");
    const close = screen.getByRole("button", { name: "Close" });
    // In the corner: after the page's number and the language.
    expect([...sheet().querySelectorAll("header > *")].at(-1)).toBe(close);
    expect(close.title).toBe("Close");
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sets each block as what it is on the page", async () => {
    const kinds: TranslatedBlock[] = [
      { kind: "title", opens: "", closes: "", text: "题目" },
      { kind: "heading", opens: "", closes: "", text: "小节" },
      { kind: "text", opens: "", closes: "", text: "第一行\n第二行" },
      { kind: "caption", opens: "", closes: "", text: "图 1 的说明" },
      { kind: "note", opens: "", closes: "", text: "脚注" },
    ];
    app("zh", { 3: pageOf(3, { blocks: kinds }) });
    show();
    await screen.findByText("题目");
    expect(blocks().map((b) => [b.tagName, b.className])).toEqual([
      ["H2", ""],
      ["H3", ""],
      ["P", ""],
      ["P", "caption"],
      ["P", "note"],
    ]);
    // The lines of a block are kept as lines.
    expect(blocks()[2]!.textContent).toBe("第一行\n第二行");
  });

  it("asks once for a page that is not kept, with one shape for the words to come, and shows them as they arrive", async () => {
    const { wanted, pushTranslating } = app();
    show();
    await waitFor(() => expect(wanted()).toHaveLength(1));
    expect(wanted()[0]).toMatchObject({ page: 3, language: "zh" });
    expect(wanted()[0]!.how?.again).toBeFalsy();
    expect(waiting()).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Translating…");
    expect(blocks()).toHaveLength(0);

    act(() => pushTranslating({ docId: "d", language: "zh", page: 3, blocks: blocksOf(3).slice(0, 1) }));
    expect(screen.getByRole("heading", { name: "第 3 节" })).toBeTruthy();
    expect(screen.queryByText("第 3 页的一段。")).toBeNull();
    // What has not come yet keeps its shape below what has, until the page is whole.
    expect(waiting()).toBeTruthy();
    expect(blocks().map((b) => b.tagName)).toEqual(["H3"]);
    expect(waiting()!.compareDocumentPosition(blocks()[0]!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();

    await wanted()[0]!.answer({ state: "done", page: pageOf(3) });
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
    expect(waiting()).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("");
    expect(wanted()).toHaveLength(1);
  });

  it("shows nothing of another page, another language or another document that is being translated", async () => {
    const { wanted, pushTranslating } = app();
    show();
    await waitFor(() => expect(wanted()).toHaveLength(1));
    const other = [{ kind: "text" as const, opens: "", closes: "", text: "不是这一页的。" }];
    act(() => pushTranslating({ docId: "d", language: "zh", page: 4, blocks: other }));
    act(() => pushTranslating({ docId: "d", language: "ja", page: 3, blocks: other }));
    act(() => pushTranslating({ docId: "e", language: "zh", page: 3, blocks: other }));
    expect(screen.queryByText("不是这一页的。")).toBeNull();
    expect(waiting()).toBeTruthy();
  });

  it("asks for nothing until it is told which page is being read", async () => {
    const { app: api, asked } = app();
    const { to } = show({ page: null });
    await settle();
    expect(api.translate.kept).toHaveBeenCalledWith("d", "zh");
    expect(asked).toEqual([]);
    expect(label()).toBe("");
    expect(waiting()).toBeNull();
    to(7);
    await waitFor(() => expect(asked.map((a) => a.page)).toEqual([7]));
    expect(label()).toBe("Page 7");
  });

  it("follows the page being read once it has been the same for a moment, and translates none that was only passed", async () => {
    vi.useFakeTimers();
    const { wanted } = app("zh", { 3: pageOf(3) });
    const { to } = show();
    await settle();
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(300));
    to(5);
    await act(() => vi.advanceTimersByTimeAsync(399));
    expect(label()).toBe("Page 3");
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
    expect(wanted().map((a) => a.page)).toEqual([3]);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(label()).toBe("Page 5");
    expect(screen.queryByText("第 3 页的一段。")).toBeNull();
    expect(wanted().map((a) => a.page)).toEqual([3, 5]);
    // Back before the moment is over: it stays where it is.
    to(6);
    await act(() => vi.advanceTimersByTimeAsync(200));
    to(5);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(label()).toBe("Page 5");
    expect(wanted().map((a) => a.page)).toEqual([3, 5]);
  });

  it("says so where a page has nothing to translate, and where it is in the reader's language already", async () => {
    const { wanted } = app("zh", { 4: pageOf(4, { blocks: [], same: true }) });
    const { to } = show();
    await waitFor(() => expect(wanted()).toHaveLength(1));
    await wanted()[0]!.answer({ state: "none" });
    expect(screen.getByText("This page has no text to translate.")).toBeTruthy();
    expect(waiting()).toBeNull();
    vi.useFakeTimers();
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.getByText("This page is already in 中文.")).toBeTruthy();
    expect(screen.queryByText("This page has no text to translate.")).toBeNull();
    // And says so at once when the reader comes back to it, with nothing to wait for.
    to(3);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.getByText("This page has no text to translate.")).toBeTruthy();
    expect(waiting()).toBeNull();
    expect(wanted().map((a) => a.page)).toEqual([3, 4, 3]);
  });

  it("says what went wrong with a page, and asks for it anew when told to try again", async () => {
    const { wanted } = app();
    show();
    await waitFor(() => expect(wanted()).toHaveLength(1));
    await wanted()[0]!.fail("No translation came back. Try again.");
    expect(screen.getByRole("alert").textContent).toBe("No translation came back. Try again.");
    expect(waiting()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(wanted()).toHaveLength(2);
    expect(waiting()).toBeTruthy();
    await wanted()[1]!.answer({ state: "done", page: pageOf(3) });
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
  });

  it("lets an AI be chosen where none has been, and asks it for the page at once", async () => {
    const { app: api, wanted } = app();
    let chosen: string | null = null;
    api.providers.list.mockImplementation(async () => [{ id: "claude-code", name: "Claude", chosen: chosen === "claude-code", model: null }, { id: "gemini", name: "Gemini", chosen: chosen === "gemini", model: null }]);
    api.providers.choose.mockImplementation(async (id) => void (chosen = id));
    api.providers.check.mockResolvedValue({ state: "ready" });
    show();
    await waitFor(() => expect(wanted()).toHaveLength(1));
    await wanted()[0]!.fail("No AI has been chosen yet.");
    expect(screen.getByRole("alert").textContent).toBe("No AI has been chosen yet.");
    // Trying again would only say the same: what helps is offered, and nothing else.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choose an AI" }));
    await screen.findByRole("dialog");
    await screen.findByText("Ready on this computer.");
    fireEvent.click(screen.getByRole("button", { name: "Start reading" }));
    await waitFor(() => expect(wanted()).toHaveLength(2));
    expect(wanted()[1]).toMatchObject({ page: 3, language: "zh" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(waiting()).toBeTruthy();
  });

  it("makes nothing of a page that was stopped", async () => {
    const { wanted } = app();
    show();
    await waitFor(() => expect(wanted()).toHaveLength(1));
    await wanted()[0]!.fail("Stopped.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Stopped.")).toBeNull();
    expect(waiting()).toBeNull();
    // It can be asked for again.
    await userEvent.click(screen.getByRole("button", { name: "Translate this page again" }));
    expect(wanted()).toHaveLength(2);
  });

  it("turns to the next page at its end, at once, and has no next page after the last", async () => {
    vi.useFakeTimers();
    const { wanted } = app("zh", { 3: pageOf(3), 9: pageOf(9) });
    const { onTurn, to } = show();
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(onTurn).toHaveBeenCalledWith(4);
    expect(label()).toBe("Page 4");
    await settle();
    expect(wanted().map((a) => a.page)).toEqual([3, 4]);
    // The pages have not come to it yet; when they have, it is where it already was.
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(label()).toBe("Page 4");
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(label()).toBe("Page 4");
    // Read on from there, it follows again.
    to(9);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(label()).toBe("Page 9");
    expect(screen.getByText("第 9 页的一段。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    expect(screen.getByRole("button", { name: "Translate this page again" })).toBeTruthy();
  });

  it("translates a page again when asked to, and shows the new one when it has come", async () => {
    const { wanted } = app("zh", { 3: pageOf(3) });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Translate this page again" }));
    expect(wanted()).toHaveLength(2);
    expect(wanted()[1]).toMatchObject({ page: 3, language: "zh", how: { again: true } });
    expect(screen.queryByText("第 3 页的一段。")).toBeNull();
    expect(waiting()).toBeTruthy();
    await wanted()[1]!.answer({ state: "done", page: pageOf(3, { made: "2026-12-27T00:00:00.000Z", blocks: [{ kind: "text", opens: "", closes: "", text: "新的译文。" }] }) });
    expect(screen.getByText("新的译文。")).toBeTruthy();
  });

  it("has the page that was kept back when it could not be translated again and the reader tries again", async () => {
    const { wanted } = app("zh", { 3: pageOf(3) });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Translate this page again" }));
    await wanted()[1]!.fail("You have reached your limit for now.");
    expect(screen.getByRole("alert").textContent).toBe("You have reached your limit for now.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    // Asked for like any page: what is kept of it is still there, and is what comes.
    expect(wanted()).toHaveLength(3);
    expect(wanted()[2]!.how?.again).toBeFalsy();
    await wanted()[2]!.answer({ state: "done", page: pageOf(3) });
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows what has come of a page that was begun before the reader is there, and the page whole once the app says it is", async () => {
    vi.useFakeTimers();
    const { wanted, pushTranslating, pushProgress } = app();
    const { to } = show();
    await settle();
    await wanted()[0]!.answer({ state: "done", page: pageOf(3) });
    // The app translates the pages after this one by itself: nothing but the page the reader is at is asked of it.
    expect(wanted().map((a) => a.page)).toEqual([3]);
    act(() => pushProgress({ docId: "d", language: "zh", working: [4, 5, 6], ready: 1, pages: 9 }));
    act(() => pushTranslating({ docId: "d", language: "zh", page: 4, blocks: blocksOf(4).slice(0, 1) }));
    expect(screen.queryByRole("heading", { name: "第 4 节" })).toBeNull();
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.getByRole("heading", { name: "第 4 节" })).toBeTruthy();
    expect(waiting()).toBeTruthy();
    expect(wanted().map((a) => a.page)).toEqual([3, 4]);
    // Whole for the app is whole here, before the asking has been answered.
    act(() => pushProgress({ docId: "d", language: "zh", working: [5, 6, 7], ready: 2, pages: 9, made: { page: 4, translated: pageOf(4) } }));
    expect(screen.getByText("第 4 页的一段。")).toBeTruthy();
    expect(waiting()).toBeNull();
    await wanted()[1]!.answer({ state: "done", page: pageOf(4) });
    expect(screen.getByText("第 4 页的一段。")).toBeTruthy();
  });

  it("has a page that came whole while the reader was elsewhere at once when they come to it, with nothing to wait for", async () => {
    vi.useFakeTimers();
    const { wanted, pushProgress } = app("zh", { 3: pageOf(3) });
    const { to } = show();
    await settle();
    act(() => pushProgress({ docId: "d", language: "zh", working: [6], ready: 3, pages: 9, made: { page: 5, translated: pageOf(5) } }));
    // Of another language or another document, it is none of this sheet's.
    act(() => pushProgress({ docId: "d", language: "ja", working: [], ready: 1, pages: 9, made: { page: 6, translated: pageOf(6) } }));
    act(() => pushProgress({ docId: "e", language: "zh", working: [], ready: 1, pages: 9, made: { page: 6, translated: pageOf(6) } }));
    to(5);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.getByText("第 5 页的一段。")).toBeTruthy();
    expect(waiting()).toBeNull();
    to(6);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.queryByText("第 6 页的一段。")).toBeNull();
    expect(waiting()).toBeTruthy();
    expect(wanted().map((a) => a.page)).toEqual([3, 5, 6]);
  });

  it("shows nothing of what had come of a page that is no longer being translated", async () => {
    vi.useFakeTimers();
    const { pushTranslating, pushProgress } = app("zh", { 3: pageOf(3) });
    const { to } = show();
    await settle();
    act(() => pushProgress({ docId: "d", language: "zh", working: [4], ready: 1, pages: 9 }));
    act(() => pushTranslating({ docId: "d", language: "zh", page: 4, blocks: blocksOf(4).slice(0, 1) }));
    // It went wrong before the reader came to it: it is asked for anew, and its words are those that then come.
    act(() => pushProgress({ docId: "d", language: "zh", working: [], ready: 1, pages: 9 }));
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.queryByRole("heading", { name: "第 4 节" })).toBeNull();
    expect(waiting()).toBeTruthy();
  });

  it("says in its head how many pages are ready while any is being translated, and nothing once none is", async () => {
    const { pushProgress } = app("zh", { 3: pageOf(3) });
    show();
    await settle();
    expect(far()).toBe("");
    act(() => pushProgress({ docId: "d", language: "zh", working: [4, 5, 6, 7], ready: 1, pages: 9 }));
    expect(far()).toBe("1 of 9 translated");
    act(() => pushProgress({ docId: "d", language: "zh", working: [8, 9], ready: 7, pages: 9, made: { page: 7, translated: pageOf(7) } }));
    expect(far()).toBe("7 of 9 translated");
    // How far another language or another document is, is not this sheet's to say.
    act(() => pushProgress({ docId: "d", language: "ja", working: [2], ready: 0, pages: 9 }));
    act(() => pushProgress({ docId: "e", language: "zh", working: [2], ready: 0, pages: 30 }));
    expect(far()).toBe("7 of 9 translated");
    act(() => pushProgress({ docId: "d", language: "zh", working: [], ready: 9, pages: 9, made: { page: 9, translated: pageOf(9) } }));
    expect(far()).toBe("");
    // It is in the head between the page and the language, which keep their places: it is there whether it says anything or not.
    expect([...sheet().querySelector("header")!.children].map((el) => el.className)).toEqual(["page", "far", "into", "btn icon close"]);
  });

  it("goes on waiting for a page the reader has left, and asks anew, saying nothing, for one that went wrong while they were elsewhere", async () => {
    vi.useFakeTimers();
    const { wanted } = app("zh", { 4: pageOf(4), 5: pageOf(5) });
    const { to } = show();
    await settle();
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    // Page 3 comes whole while the reader is at page 4: it is there when they are back.
    await wanted()[0]!.answer({ state: "done", page: pageOf(3) });
    to(3);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
    expect(waiting()).toBeNull();
    to(6);
    await act(() => vi.advanceTimersByTimeAsync(400));
    to(5);
    await act(() => vi.advanceTimersByTimeAsync(400));
    const sixth = wanted().find((a) => a.page === 6)!;
    const said = alerts();
    await sixth.fail("Claude Code is not available.");
    expect(screen.queryByRole("alert")).toBeNull();
    to(6);
    await act(() => vi.advanceTimersByTimeAsync(400));
    // Not for a moment either: what went wrong while they were elsewhere is nothing to tell them of.
    expect(said()).toEqual([]);
    expect(waiting()).toBeTruthy();
    expect(wanted().filter((a) => a.page === 6)).toHaveLength(2);
    // What goes wrong with it now is theirs to hear.
    await wanted().at(-1)!.fail("Claude Code is not available.");
    expect(screen.getByRole("alert").textContent).toBe("Claude Code is not available.");
  });

  it("says what went wrong with a page only while the reader is at it: back at it later, it is asked for anew and nothing of the earlier failure is said, not for a moment", async () => {
    vi.useFakeTimers();
    const { wanted } = app("zh", { 4: pageOf(4) });
    const { to } = show();
    await settle();
    await wanted()[0]!.fail("No translation came back. Try again.");
    expect(screen.getByRole("alert").textContent).toBe("No translation came back. Try again.");
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.queryByRole("alert")).toBeNull();
    const said = alerts();
    to(3);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(said()).toEqual([]);
    expect(waiting()).toBeTruthy();
    expect(wanted().map((a) => a.page)).toEqual([3, 4, 3]);
  });

  it("takes nothing that went wrong with an asking that gave way for the one made after it", async () => {
    vi.useFakeTimers();
    const { wanted } = app();
    const { to } = show();
    await settle();
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    to(3);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(wanted().map((a) => a.page)).toEqual([3, 4, 3]);
    // An asking that was stopped, as the app does at most to make room, says so late: of page 3 the later asking is the one waited for.
    await wanted()[0]!.fail("Stopped.");
    await wanted()[1]!.fail("Stopped.");
    expect(waiting()).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Translate this page again" })).toBeNull();
    await wanted()[2]!.answer({ state: "done", page: pageOf(3) });
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
  });

  it("keeps a page that came whole after the reader had left it", async () => {
    vi.useFakeTimers();
    const { wanted } = app();
    const { to } = show();
    await settle();
    to(5);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(wanted().map((a) => a.page)).toEqual([3, 5]);
    await wanted()[0]!.answer({ state: "done", page: pageOf(3) });
    to(3);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
    expect(waiting()).toBeNull();
    expect(wanted().map((a) => a.page)).toEqual([3, 5, 3]);
  });

  it("offers the languages by their own names, in a menu that closes at a choice, a press elsewhere, Escape and a second press", async () => {
    const { app: api, wanted } = app("en", {});
    const inChinese: Record<number, TranslatedPage> = { 3: pageOf(3) };
    api.translate.kept.mockImplementation(async (_doc, language) => (language === "zh" ? inChinese : {}));
    show();
    const opener = await screen.findByRole("button", { name: "Translate into English, change" });
    expect(opener.getAttribute("aria-haspopup")).toBe("menu");
    expect(opener.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("menu")).toBeNull();

    await userEvent.click(opener);
    expect(opener.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["English", "中文", "Español", "Français", "Deutsch", "Português", "日本語", "한국어"]);
    expect(screen.getByRole("menuitemradio", { name: "English" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemradio", { name: "中文" }).getAttribute("aria-checked")).toBe("false");
    await userEvent.click(opener);
    expect(screen.queryByRole("menu")).toBeNull();

    await userEvent.click(opener);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(opener);

    await userEvent.click(opener);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();

    await waitFor(() => expect(wanted().map((a) => a.language)).toEqual(["en"]));
    await userEvent.click(opener);
    await userEvent.click(screen.getByRole("menuitemradio", { name: "中文" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(api.translate.choose).toHaveBeenCalledWith("zh");
    expect(api.translate.stop).toHaveBeenCalledWith("d");
    expect(api.translate.kept).toHaveBeenLastCalledWith("d", "zh");
    expect(await screen.findByText("第 3 页的一段。")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Translate into 中文, change" })).toBeTruthy();
    expect(screen.getByText("第 3 页的一段。").closest("[lang]")!.getAttribute("lang")).toBe("zh-Hans");
    // What the page was in the language before comes too late to be shown, or to be taken for this one.
    await wanted()[0]!.answer({ state: "done", page: pageOf(3, { blocks: [{ kind: "text", opens: "", closes: "", text: "The page in English." }] }) });
    expect(screen.queryByText("The page in English.")).toBeNull();
    expect(screen.getByText("第 3 页的一段。")).toBeTruthy();
  });

  it("moves through the menu with the arrow keys, from the language that is chosen", async () => {
    app("fr", {});
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Translate into Français, change" }));
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "Français" }));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "Deutsch" }));
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "Español" }));
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "한국어" }));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "English" }));
  });

  it("says why the language could not be changed, and stays in the one it was", async () => {
    const { app: api } = app("en", {});
    api.translate.choose.mockRejectedValue(new Error("The app does not know that language."));
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Translate into English, change" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "中文" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The app does not know that language.");
    expect(screen.getByRole("button", { name: "Translate into English, change" })).toBeTruthy();
  });

  it("is where the reader left it on a page they come back to, and at the top of one they have not seen", async () => {
    vi.useFakeTimers();
    app("zh", { 3: pageOf(3), 4: pageOf(4) });
    const { to } = show();
    await settle();
    words().scrollTop = 240;
    fireEvent.scroll(words());
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(words().scrollTop).toBe(0);
    words().scrollTop = 80;
    fireEvent.scroll(words());
    to(3);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(words().scrollTop).toBe(240);
    to(4);
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(words().scrollTop).toBe(80);
  });
});

/** A line of print on a page 1000 wide and 1000 high, each letter 10 wide. */
const line = (text: string, top: number, left = 100) => ({ text, rect: { left, top, width: text.length * 10, height: 20 } });
/** A page with a heading and two passages, and what an AI made of it: a block for each, and one whose words are nowhere on the page. */
const print = {
  runs: [line("Section 3", 100), line("The first words of it are here,", 200), line("and it goes on for a line more", 230), line("until it comes to its end and its last words.", 260), line("Another passage begins now", 400), line("and this is where it ends.", 430)],
  width: 1000,
  height: 1000,
};
const linked: TranslatedBlock[] = [
  { kind: "heading", opens: "Section 3", closes: "", text: "第 3 节" },
  { kind: "text", opens: "The first words of it", closes: "and its last words.", text: "第一段。" },
  { kind: "text", opens: "Another passage begins", closes: "where it ends.", text: "第二段。" },
  { kind: "text", opens: "Words that are nowhere on the page", closes: "at all.", text: "没有对应的一段。" },
];
const doc = {} as PDFDocumentProxy;
/** The lines of a page that are tinted: the page, and how far down it each begins. */
const lines = (boxes: readonly Box[] | null | undefined) => boxes?.map((b) => [b.page, b.y]);
const tinted = () => blocks().filter((b) => b.hasAttribute("data-twin"));
const list = () => sheet().querySelector<HTMLElement>(".blocks")!;

describe("a block of the translation and the passage it translates", () => {
  /** The blocks that were brought into the sheet's view. */
  const brought = vi.fn<(this: Element, how?: boolean | ScrollIntoViewOptions) => void>();
  beforeEach(() => {
    brought.mockClear();
    Element.prototype.scrollIntoView = brought;
    textOf.mockResolvedValue(print);
  });
  afterEach(() => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
  /** The sheet with a kept page of the document, its print read. */
  const open = async (blocksOfIt: TranslatedBlock[] = linked) => {
    vi.useFakeTimers();
    const api = app("zh", { 3: pageOf(3, { blocks: blocksOfIt }), 4: pageOf(4) });
    const shown = show({ doc });
    await settle();
    expect(textOf).toHaveBeenCalledWith(doc, 3);
    return { ...api, ...shown };
  };
  const rest = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it("are tinted together once the pointer has rested on the block, and no longer the moment it has left", async () => {
    const { onTwin } = await open();
    const first = screen.getByText("第一段。");
    fireEvent.mouseMove(first);
    await rest(100);
    expect(tinted()).toEqual([]);
    expect(onTwin).not.toHaveBeenCalled();
    await rest(20);
    expect(tinted()).toEqual([first]);
    // Its three lines on the page.
    expect(lines(onTwin.mock.lastCall![0])).toEqual([
      [3, 0.2],
      [3, 0.23],
      [3, 0.26],
    ]);
    // Moved on within the block, it stays as it is.
    fireEvent.mouseMove(first);
    expect(tinted()).toEqual([first]);
    expect(onTwin).toHaveBeenCalledTimes(1);
    // Between two blocks it is on neither.
    fireEvent.mouseMove(list());
    expect(tinted()).toEqual([]);
    expect(onTwin).toHaveBeenLastCalledWith(null);
    // And one that was only passed over is not tinted.
    fireEvent.mouseMove(first);
    await rest(100);
    fireEvent.mouseLeave(list());
    await rest(500);
    expect(tinted()).toEqual([]);
    expect(onTwin).toHaveBeenCalledTimes(2);
  });

  it("are not tinted while a mouse button is held, and a press takes the tint away", async () => {
    const { onTwin } = await open();
    const first = screen.getByText("第一段。");
    fireEvent.mouseMove(first, { buttons: 1 });
    await rest(500);
    expect(tinted()).toEqual([]);
    fireEvent.mouseMove(first);
    await rest(120);
    expect(tinted()).toEqual([first]);
    fireEvent.mouseDown(first, { buttons: 1 });
    expect(tinted()).toEqual([]);
    expect(onTwin).toHaveBeenLastCalledWith(null);
  });

  it("are tinted together once the pointer has rested on the passage, on the pages", async () => {
    const { onTwin, fromPages } = await open();
    const second = screen.getByText("第二段。");
    // On the first line of the second passage.
    act(() => fromPages.current!.point({ page: 3, x: 0.2, y: 0.41 }));
    await rest(119);
    expect(tinted()).toEqual([]);
    await rest(1);
    expect(tinted()).toEqual([second]);
    expect(lines(onTwin.mock.lastCall![0])).toEqual([
      [3, 0.4],
      [3, 0.43],
    ]);
    // Between its two lines the pointer is still on the passage.
    act(() => fromPages.current!.point({ page: 3, x: 0.2, y: 0.425 }));
    expect(tinted()).toEqual([second]);
    expect(onTwin).toHaveBeenCalledTimes(1);
    // On another passage, this one is let go at once and the other tinted after its moment.
    act(() => fromPages.current!.point({ page: 3, x: 0.2, y: 0.21 }));
    expect(tinted()).toEqual([]);
    await rest(120);
    expect(tinted()).toEqual([screen.getByText("第一段。")]);
    act(() => fromPages.current!.point(null));
    expect(tinted()).toEqual([]);
    expect(onTwin).toHaveBeenLastCalledWith(null);
    // Where no passage is, and on another page, there is nothing to tint.
    act(() => fromPages.current!.point({ page: 3, x: 0.2, y: 0.7 }));
    act(() => fromPages.current!.point({ page: 4, x: 0.2, y: 0.41 }));
    await rest(500);
    expect(tinted()).toEqual([]);
  });

  it("are the smaller of two where one passage holds another", async () => {
    // The caption of a figure stands in the middle of the paragraph it was set into.
    textOf.mockResolvedValue({ ...print, runs: [line("A long passage starts here", 500), line("Figure 2: what the model does.", 530), line("and the passage ends after it.", 560)] });
    const { onTwin, fromPages } = await open([
      { kind: "text", opens: "A long passage starts", closes: "ends after it.", text: "一长段。" },
      { kind: "caption", opens: "Figure 2:", closes: "the model does.", text: "图 2：模型做的事。" },
    ]);
    act(() => fromPages.current!.point({ page: 3, x: 0.2, y: 0.54 }));
    await rest(120);
    expect(tinted()).toEqual([screen.getByText("图 2：模型做的事。")]);
    expect(lines(onTwin.mock.lastCall![0])).toEqual([[3, 0.53]]);
    act(() => fromPages.current!.point({ page: 3, x: 0.2, y: 0.51 }));
    await rest(120);
    expect(tinted()).toEqual([screen.getByText("一长段。")]);
  });

  it("show nothing for a block whose words are not found on the page, which stands there all the same", async () => {
    const { onTwin, onShow } = await open();
    const lost = screen.getByText("没有对应的一段。");
    fireEvent.mouseMove(lost);
    await rest(500);
    fireEvent.click(lost);
    expect(tinted()).toEqual([]);
    expect(onTwin).not.toHaveBeenCalled();
    expect(onShow).not.toHaveBeenCalled();
  });

  it("show nothing when the page's print cannot be read, and say nothing of it", async () => {
    textOf.mockRejectedValue(new Error("The page could not be read."));
    const { onTwin } = await open();
    fireEvent.mouseMove(screen.getByText("第一段。"));
    await rest(500);
    expect(tinted()).toEqual([]);
    expect(onTwin).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(blocks()).toHaveLength(4);
  });

  it("bring the passage before the reader at a click on the block, unless words were selected by it", async () => {
    const { onShow } = await open();
    const first = screen.getByText("第一段。");
    fireEvent.click(first);
    // Where it begins, and from where to where it reaches: it is left alone when that is in view already.
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onShow.mock.lastCall![0]).toEqual({ page: 3, y: 0.2, seen: { from: 0.2, to: expect.closeTo(0.28, 5) } });
    const range = document.createRange();
    range.selectNodeContents(first);
    window.getSelection()!.addRange(range);
    fireEvent.click(first);
    expect(onShow).toHaveBeenCalledTimes(1);
  });

  it("bring the block into the sheet's view at a click on the passage", async () => {
    const { fromPages } = await open();
    act(() => fromPages.current!.press({ page: 3, x: 0.2, y: 0.44 }));
    expect(brought.mock.contexts).toEqual([screen.getByText("第二段。")]);
    expect(brought).toHaveBeenLastCalledWith({ block: "nearest" });
    // A click where no passage is brings nothing.
    act(() => fromPages.current!.press({ page: 3, x: 0.2, y: 0.7 }));
    expect(brought).toHaveBeenCalledTimes(1);
  });

  it("can be gone through with the arrow keys, each block as if the pointer rested on it, and Enter as a click", async () => {
    const { onTwin, onShow } = await open();
    expect(list().tabIndex).toBe(0);
    const [heading, first, , lost] = blocks();
    list().focus();
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    expect(tinted()).toEqual([heading]);
    expect(list().getAttribute("aria-activedescendant")).toBe(heading!.id);
    expect(lines(onTwin.mock.lastCall![0])).toEqual([[3, 0.1]]);
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    expect(tinted()).toEqual([first]);
    expect(list().getAttribute("aria-activedescendant")).toBe(first!.id);
    expect(brought.mock.contexts.at(-1)).toBe(first);
    fireEvent.keyDown(list(), { key: "Enter" });
    expect(onShow.mock.lastCall![0]).toMatchObject({ page: 3, y: 0.2 });
    // A block with no passage can be come to, and shows nothing on the pages.
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    fireEvent.keyDown(list(), { key: "ArrowDown" });
    expect(tinted()).toEqual([lost]);
    expect(onTwin).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(list(), { key: "Enter" });
    expect(onShow).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(list(), { key: "ArrowUp" });
    fireEvent.keyDown(list(), { key: "ArrowUp" });
    fireEvent.keyDown(list(), { key: "ArrowUp" });
    fireEvent.keyDown(list(), { key: "ArrowUp" });
    expect(tinted()).toEqual([heading]);
    // Keys held with Shift go on with a selection, and are left to do that.
    fireEvent.keyDown(list(), { key: "ArrowDown", shiftKey: true });
    expect(tinted()).toEqual([heading]);
    // Once the reader is elsewhere, nothing is marked any more.
    fireEvent.blur(list());
    expect(tinted()).toEqual([]);
    expect(list().hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("are let go when the sheet turns to another page, and when it is closed", async () => {
    const { onTwin, to, unmount } = await open();
    fireEvent.mouseMove(screen.getByText("第一段。"));
    await rest(120);
    expect(onTwin).toHaveBeenCalledTimes(1);
    to(4);
    await rest(400);
    expect(label()).toBe("Page 4");
    expect(onTwin).toHaveBeenLastCalledWith(null);
    expect(tinted()).toEqual([]);
    expect(textOf).toHaveBeenLastCalledWith(doc, 4);
    // Of that page the second block has a passage in this print.
    fireEvent.mouseMove(blocks()[1]!);
    await rest(120);
    expect(onTwin.mock.lastCall![0]).not.toBeNull();
    unmount();
    expect(onTwin).toHaveBeenLastCalledWith(null);
  });

  it("say so where much of a finished page has no block, at the place it has on the page", async () => {
    // A table of six rows stands between the two passages, and the AI left it out.
    const rows = Array.from({ length: 6 }, (_, i) => line(`Row ${i + 1} of a table that no block of the translation covers, with figures in it`, 285 + i * 18));
    textOf.mockResolvedValue({ ...print, runs: [...print.runs.slice(0, 4), ...rows, ...print.runs.slice(4)] });
    vi.useFakeTimers();
    const { asked, pushTranslating } = app();
    const { onTwin } = show({ doc });
    await settle();
    act(() => pushTranslating({ docId: "d", language: "zh", page: 3, blocks: linked.slice(0, 3) }));
    await settle();
    expect(blocks()).toHaveLength(3);
    // While the page is arriving, what is still to come is not said to be missing.
    expect(screen.queryByText("This passage has no translation.")).toBeNull();
    await asked[0]!.answer({ state: "done", page: pageOf(3, { blocks: linked.slice(0, 3) }) });
    const gap = screen.getByText("This passage has no translation.");
    expect(blocks().map((b) => b.textContent)).toEqual(["第 3 节", "第一段。", "This passage has no translation.", "第二段。"]);
    // The interface says it, in its own language.
    expect(gap.getAttribute("lang")).toBe("en");
    fireEvent.mouseMove(gap);
    await rest(120);
    expect(tinted()).toEqual([gap]);
    expect(lines(onTwin.mock.lastCall![0])).toEqual(rows.map((_, i) => [3, (285 + i * 18) / 1000]));
  });
});

/** A page as `print` has it, in sentences that can be selected in part. */
const sentences: TranslatedBlock[] = [
  { kind: "heading", opens: "Section 3", closes: "", text: "方法" },
  { kind: "text", opens: "The first words of it", closes: "and its last words.", text: "第一段的第一句。它的第二句在这里。" },
  { kind: "text", opens: "Another passage begins", closes: "where it ends.", text: "第二段说的是别的事。" },
  { kind: "text", opens: "Words that are nowhere on the page", closes: "at all.", text: "没有对应的一段。" },
];

describe("words selected in the translation", () => {
  /** Where the selection lies in the window, and the frame the sheet's words scroll in: jsdom lays nothing out. */
  let lies = { left: 800, top: 300, width: 100, height: 20 };
  const FRAME = { left: 700, top: 100, width: 550, height: 700 };
  const rect = (r: { left: number; top: number; width: number; height: number }) => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => r });
  beforeEach(() => {
    lies = { left: 800, top: 300, width: 100, height: 20 };
    textOf.mockResolvedValue(print);
    Range.prototype.getBoundingClientRect = () => rect(lies);
  });
  afterEach(() => {
    delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
    document.body.className = "";
  });
  const open = async (blocksOfIt: TranslatedBlock[] = sentences) => {
    vi.useFakeTimers();
    const api = app("zh", { 3: pageOf(3, { blocks: blocksOfIt }), 4: pageOf(4) });
    const shown = show({ doc });
    await settle();
    words().getBoundingClientRect = () => rect(FRAME);
    Object.defineProperty(words(), "clientWidth", { configurable: true, value: FRAME.width });
    return { ...api, ...shown };
  };
  const rest = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  /** Selects as with the pointer, pressed in one block and let go in another or the same: from the `from`th character of the first up to the `to`th of the last. */
  const select = async (first: HTMLElement, from: number, last: HTMLElement = first, to: number = last.textContent!.length) => {
    fireEvent.mouseDown(first);
    const range = document.createRange();
    range.setStart(first.firstChild!, from);
    range.setEnd(last.firstChild!, to);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.mouseUp(last);
    await rest(0);
  };
  const bar = () => screen.queryByRole("toolbar", { name: "Selection" });
  const offered = () => [...(bar()?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
  /** The passage of the page the first paragraph translates, as a selection of it on the page would be. */
  const FIRST = { anchor: { page: 3, quote: "The first words of it are here, and it goes on for a line more until it comes to its end and its last words." }, boxes: [expect.objectContaining({ page: 3, y: 0.2 }), expect.objectContaining({ page: 3, y: 0.23 }), expect.objectContaining({ page: 3, y: 0.26 })] };

  it("can be asked about: the passage their block translates, and the words themselves in quotation marks", async () => {
    const { onAsk, onMeaning, onShow } = await open();
    const first = blocks()[1]!;
    expect(bar()).toBeNull();
    // 它的第二句在这里
    await select(first, 8, first, 16);
    // The pages' own bar, with what can be done with a translation: it is not marked, and nothing is written on it.
    expect(bar()!.className).toBe("page-tool selection-bar");
    expect(offered()).toEqual(["Ask", "Meaning"]);
    expect(bar()!.querySelector(".swatches, .rule")).toBeNull();
    expect(screen.getByRole("button", { name: "Ask" }).title).toBe("Ask about this passage (A)");
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenCalledExactlyOnceWith(FIRST, "“它的第二句在这里” ");
    expect(onMeaning).not.toHaveBeenCalled();
    // The passage is wanted before the reader first: the question will stand beside it.
    expect(onShow).toHaveBeenCalledExactlyOnceWith({ page: 3, y: 0.2, seen: { from: 0.2, to: expect.closeTo(0.28, 5) } });
    expect(onShow.mock.invocationCallOrder[0]!).toBeLessThan(onAsk.mock.invocationCallOrder[0]!);
    // It is done with: the bar goes, and so does the selection.
    expect(bar()).toBeNull();
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });

  it("are not repeated in the question when they are the whole of their block", async () => {
    const { onAsk } = await open();
    await select(blocks()[1]!, 0);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenCalledExactlyOnceWith(FIRST, null);
    // A selection of the block as two presses make it, which ends at the head of the next one, is of that block alone.
    const range = document.createRange();
    range.selectNodeContents(blocks()[1]!);
    range.setEnd(blocks()[2]!, 0);
    fireEvent.mouseDown(blocks()[1]!);
    window.getSelection()!.addRange(range);
    fireEvent.mouseUp(blocks()[1]!);
    await rest(0);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenLastCalledWith(FIRST, null);
  });

  it("are asked about with the passage from the first block's beginning to the last one's end, when they are of several", async () => {
    const { onAsk, onMeaning, onShow } = await open();
    // From the heading's second character into the second paragraph.
    await select(blocks()[0]!, 1, blocks()[2]!, 3);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const [about, quoted] = onAsk.mock.lastCall!;
    expect(about!.anchor).toEqual({ page: 3, quote: "Section 3 The first words of it are here, and it goes on for a line more until it comes to its end and its last words. Another passage begins now and this is where it ends." });
    expect(lines(about!.boxes)).toEqual([
      [3, 0.1],
      [3, 0.2],
      [3, 0.23],
      [3, 0.26],
      [3, 0.4],
      [3, 0.43],
    ]);
    expect(quoted).toBe("“法 第一段的第一句。它的第二句在这里。 第二段” ");
    expect(onShow).toHaveBeenLastCalledWith({ page: 3, y: 0.1, seen: { from: 0.1, to: expect.closeTo(0.45, 5) } });
    // A few characters of two blocks are no word: their meaning is not offered, nor asked for with the key.
    await select(blocks()[0]!, 1, blocks()[1]!, 2);
    expect(offered()).toEqual(["Ask"]);
    fireEvent.keyDown(document.body, { key: "m" });
    expect(onMeaning).not.toHaveBeenCalled();
    // Whole blocks, however many, are the passage and no more.
    await select(blocks()[1]!, 0, blocks()[2]!);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk.mock.lastCall![1]).toBeNull();
    expect(lines(onAsk.mock.lastCall![0]!.boxes)).toEqual([
      [3, 0.2],
      [3, 0.23],
      [3, 0.26],
      [3, 0.4],
      [3, 0.43],
    ]);
  });

  it("are asked about with no passage where it is not known what their block translates, and are then always given", async () => {
    const { onAsk, onShow } = await open();
    const last = blocks()[3]!;
    await select(last, 0, last, 4);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenLastCalledWith(null, "“没有对应” ");
    await select(last, 0);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenLastCalledWith(null, "“没有对应的一段。” ");
    // One end known and the other not is not known.
    await select(blocks()[2]!, 2, last, 4);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenLastCalledWith(null, "“段说的是别的事。 没有对应” ");
    // There is no passage to bring before the reader.
    expect(onShow).not.toHaveBeenCalled();
  });

  it("can be asked the meaning of when they are a word or an expression, and not when they are a sentence", async () => {
    const { onAsk, onMeaning, onShow } = await open();
    const first = blocks()[1]!;
    // 第二句
    await select(first, 10, first, 13);
    expect(offered()).toEqual(["Ask", "Meaning"]);
    expect(screen.getByRole("button", { name: "Meaning" }).title).toBe("Ask what it means here (M)");
    fireEvent.click(screen.getByRole("button", { name: "Meaning" }));
    expect(onMeaning).toHaveBeenCalledExactlyOnceWith(FIRST, "第二句");
    expect(onAsk).not.toHaveBeenCalled();
    expect(onShow).toHaveBeenCalledExactlyOnceWith({ page: 3, y: 0.2, seen: { from: 0.2, to: expect.closeTo(0.28, 5) } });
    expect(onShow.mock.invocationCallOrder[0]!).toBeLessThan(onMeaning.mock.invocationCallOrder[0]!);
    expect(bar()).toBeNull();
    expect(window.getSelection()!.isCollapsed).toBe(true);
    // 第一段的第一句。它的第二句
    await select(first, 0, first, 13);
    expect(offered()).toEqual(["Ask"]);
    // A word of a block whose passage is not known: the word is asked of, about no passage.
    await select(blocks()[3]!, 2, blocks()[3]!, 4);
    fireEvent.click(screen.getByRole("button", { name: "Meaning" }));
    expect(onMeaning).toHaveBeenLastCalledWith(null, "对应");
  });

  it("are asked about with A, and of with M, while the bar is there", async () => {
    const { onAsk, onMeaning } = await open();
    const first = blocks()[1]!;
    fireEvent.keyDown(document.body, { key: "a" });
    expect(onAsk).not.toHaveBeenCalled();
    await select(first, 10, first, 13);
    // In a field they are letters, and with Command or Control they are something else.
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "a" });
    fireEvent.keyDown(document.body, { key: "a", metaKey: true });
    fireEvent.keyDown(document.body, { key: "m", ctrlKey: true });
    field.remove();
    expect(onAsk).not.toHaveBeenCalled();
    expect(onMeaning).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(document.body, { key: "M" })).toBe(false);
    expect(onMeaning).toHaveBeenCalledExactlyOnceWith(FIRST, "第二句");
    expect(bar()).toBeNull();
    await select(first, 0, first, 13);
    // A sentence has no meaning to ask for.
    expect(fireEvent.keyDown(document.body, { key: "m" })).toBe(true);
    expect(onMeaning).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(document.body, { key: "a" })).toBe(false);
    expect(onAsk).toHaveBeenCalledExactlyOnceWith(FIRST, "“第一段的第一句。它的第二句” ");
  });

  it("have the bar under them, over them where there is no room under, and never past the sheet's edge", async () => {
    await open();
    const first = blocks()[1]!;
    await select(first, 8, first, 16);
    // Centred under the selection, 8 from it, in the frame the words scroll in.
    expect(bar()!.style.left).toBe("150px");
    expect(bar()!.style.top).toBe("228px");
    expect(bar()!.className).not.toContain("above");
    // It is with the words, and scrolls with them.
    expect(bar()!.parentElement).toBe(words());
    // Low in the sheet: standing on the selection. The sheet's foot fades out, and the bar is kept clear of that.
    lies = { ...lies, top: 720 };
    await select(first, 8, first, 16);
    expect(bar()!.className).toContain("above");
    expect(bar()!.style.top).toBe("612px");
    // Scrolled, it is that much further down the words.
    words().scrollTop = 40;
    lies = { ...lies, top: 300 };
    await select(first, 8, first, 16);
    expect(bar()!.style.top).toBe("268px");
    // At the sheet's left edge it is moved in.
    lies = { ...lies, left: 690, width: 10 };
    await select(first, 0, first, 1);
    expect(bar()!.style.left).toBe("8px");
    // With room neither under nor over what is selected, it is at the top of what is in sight.
    lies = { left: 800, top: 110, width: 100, height: 680 };
    await select(blocks()[0]!, 0, blocks()[2]!);
    expect(bar()!.className).not.toContain("above");
    expect(bar()!.style.top).toBe("48px");
  });

  it("have the bar for as long as they are selected, and are asked about as they then are", async () => {
    const { onAsk } = await open();
    const first = blocks()[1]!;
    await select(first, 8, first, 16);
    expect(bar()).toBeTruthy();
    // Let go of by whatever means.
    act(() => {
      window.getSelection()!.removeAllRanges();
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(bar()).toBeNull();
    await select(first, 8, first, 16);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(bar()).toBeNull();
    // A press on the blocks begins another: the bar goes with it, not when the button is let go.
    await select(first, 8, first, 16);
    fireEvent.mouseDown(blocks()[2]!);
    expect(bar()).toBeNull();
    fireEvent.mouseUp(blocks()[2]!);
    // Changed with the keys, it is what is then selected that is asked about.
    await select(first, 8, first, 16);
    act(() => {
      const range = window.getSelection()!.getRangeAt(0);
      range.setEnd(first.firstChild!, 13);
      document.dispatchEvent(new Event("selectionchange"));
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk).toHaveBeenLastCalledWith(FIRST, "“它的第二句” ");
  });

  it("have no bar any more once the sheet has turned to another page", async () => {
    const { to } = await open();
    const first = blocks()[1]!;
    await select(first, 8, first, 16);
    expect(bar()).toBeTruthy();
    to(4);
    await rest(400);
    expect(label()).toBe("Page 4");
    expect(bar()).toBeNull();
  });

  it("are not offered anything while they are still being selected, nor where they are not of the translation", async () => {
    await open();
    const first = blocks()[1]!;
    // The other button opens a menu, and may never be let go here.
    fireEvent.mouseDown(first, { button: 2 });
    expect(document.body.classList.contains("selecting-translation")).toBe(false);
    fireEvent.mouseUp(first, { button: 2 });
    fireEvent.mouseDown(first);
    // Until the button is let go, the selection stays in the translation: the rest of the window cannot be selected (see reader.css).
    expect(document.body.classList.contains("selecting-translation")).toBe(true);
    const range = document.createRange();
    range.setStart(first.firstChild!, 8);
    range.setEnd(first.firstChild!, 16);
    act(() => {
      window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await rest(50);
    expect(bar()).toBeNull();
    fireEvent.mouseUp(document.body);
    expect(document.body.classList.contains("selecting-translation")).toBe(false);
    await rest(0);
    expect(bar()).toBeTruthy();
    // What the sheet itself says is not the translation.
    const label = sheet().querySelector<HTMLElement>("header .page")!;
    const other = document.createRange();
    other.selectNodeContents(label);
    act(() => {
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(other);
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(bar()).toBeNull();
    // Nor is everything in the window, selected at once.
    const everything = document.createRange();
    everything.selectNodeContents(document.body);
    act(() => {
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(everything);
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(bar()).toBeNull();
  });

  it("are followed at once while a button is held elsewhere in the window, and when it is let go where it was pressed in the sheet", async () => {
    await open();
    const first = blocks()[1]!;
    await select(first, 3, first, 8);
    expect(bar()).not.toBeNull();
    // A press on the pages, which let go of what was selected: the bar does not wait for the button.
    fireEvent.mouseDown(document.body);
    window.getSelection()!.removeAllRanges();
    fireEvent(document, new Event("selectionchange"));
    expect(bar()).toBeNull();
    fireEvent.mouseUp(document.body);
    await rest(0);
    // A press in the sheet outside its blocks, from where a selection is dragged into them: nothing until it is let go.
    fireEvent.mouseDown(sheet().querySelector("header")!);
    const range = document.createRange();
    range.setStart(first.firstChild!, 0);
    range.setEnd(first.firstChild!, 5);
    window.getSelection()!.addRange(range);
    fireEvent(document, new Event("selectionchange"));
    expect(bar()).toBeNull();
    fireEvent.mouseUp(document.body);
    await rest(0);
    expect(bar()).not.toBeNull();
  });

  it("are kept to the translation when a selection begun in it was dragged out of it", async () => {
    const { onAsk } = await open();
    const [first, said] = [blocks()[1]!, sheet().querySelector<HTMLElement>("header .page")!];
    const drag = (from: HTMLElement) => {
      fireEvent.mouseDown(from);
      // Back over the heading and on to what the sheet says above its blocks.
      const range = document.createRange();
      range.setStart(said.firstChild!, 2);
      range.setEnd(first.firstChild!, 7);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      fireEvent.mouseUp(document.body);
      return rest(0);
    };
    await drag(first);
    const kept = window.getSelection()!.getRangeAt(0);
    expect([kept.startContainer, kept.startOffset]).toEqual([list(), 0]);
    expect(kept.toString()).toBe("方法第一段的第一句");
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(onAsk.mock.lastCall![1]).toBe("“方法 第一段的第一句” ");
    // One begun elsewhere is the reader's as it is.
    await drag(said);
    expect(window.getSelection()!.getRangeAt(0).startContainer).toBe(said.firstChild);
  });

  it("are let go of with the sheet", async () => {
    const { unmount } = await open();
    fireEvent.mouseDown(blocks()[1]!);
    expect(document.body.classList.contains("selecting-translation")).toBe(true);
    unmount();
    expect(document.body.classList.contains("selecting-translation")).toBe(false);
  });
});
