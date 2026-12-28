// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Notebook } from "../../src/renderer/src/Notebook";
import { unsavedNotes } from "../../src/renderer/src/left";
import { Reading } from "../../src/renderer/src/reading";
import type { Section } from "../../src/shared/sections";
import type { Note, Place, Question } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** The questions have not been written up, and nothing here asks for it. */
const NO_WRAP_UP = { text: null, coming: null, problem: null, onWrite: () => {}, onStop: () => {} };
const box = (page: number, y: number) => [{ page, x: 0.1, y, w: 0.2, h: 0.02 }];
const mark = (id: number, page: number, y: number, text = ""): Note => ({ id, anchor: { page, quote: `passage ${id}` }, boxes: box(page, y), text, made: "2026-12-25T09:00:00.000Z" });
const wrote = (id: number, page: number, y: number, text: string, more: Partial<Note> = {}): Note => ({ id, anchor: null, boxes: [], at: { page, y }, text, made: "2026-12-25T09:00:00.000Z", ...more });
const asked: Question = { n: 1, anchor: { page: 2, quote: "x" }, boxes: box(2, 0.3), turns: [{ question: "Why eight?", answer: "It did best.", status: "done", provider: "fake", asked: "2026-12-25T09:00:00.000Z", stands: { level: 0, under: null, by: "ai" } }] };
const SECTIONS: Section[] = [{ title: "Method", page: 2, y: 0.1 }, { title: "Results", page: 5, y: 0.1 }, { title: "Discussion", page: 7, y: 0.1 }];
const LONG = "so pooled is one tube with many knockouts; the sequencing tells which cell got which guide; need to check how they count guides";

function opened(notes: Note[], { at = { page: 5, y: 0.5 } as Place | null, questions = [] as Question[], sections = SECTIONS as Section[] | null } = {}) {
  stubApp();
  let next = 40;
  const on = {
    onAdd: vi.fn(async (text: string, where?: Place): Promise<Note> => wrote(++next, where?.page ?? 0, where?.y ?? 0, text)),
    onSetOut: vi.fn(async (_id: number) => {}),
    onEdit: vi.fn(async (_id: number, _text: string) => {}),
    onRemove: vi.fn(async (_id: number) => {}),
    onReword: vi.fn(async () => {}),
    onSay: vi.fn(async () => {}),
    onGoTo: vi.fn(),
    onSection: vi.fn(),
    onCopy: vi.fn(async () => {}),
    onExport: vi.fn(async () => null),
    onOpenQuestion: vi.fn(),
    onClose: vi.fn(),
    onLarge: vi.fn(),
  };
  render(
    <Reading.Provider value={{ id: "doc" } as never}>
      <Notebook wrapUp={NO_WRAP_UP} notes={notes} questions={questions} sections={sections} pages={{}} large={false} place={() => at} {...on} />
    </Reading.Provider>,
  );
  return on;
}
const add = () => userEvent.click(screen.getByRole("button", { name: "Add note" }));
const place = () => screen.getByRole("textbox", { name: "Your note" }) as HTMLTextAreaElement;
const part = (name: string) => screen.getByRole("region", { name });

describe("writing a note in the notebook", () => {
  it("is begun with one button, and nothing waits to be filled in until then", async () => {
    opened([mark(1, 5, 0.3)]);
    expect(screen.queryByRole("textbox")).toBeNull();
    await add();
    expect(document.activeElement).toBe(place());
    expect((screen.getByRole("button", { name: "Add note" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is done where the reader is in the document, among what they marked there, and is kept there", async () => {
    const on = opened([mark(1, 5, 0.3), mark(2, 5, 0.8), mark(3, 2, 0.5)]);
    await add();
    const rows = [...part("Results").querySelectorAll(":scope > ol > li")];
    expect(rows.map((li) => (li.querySelector("textarea") ? "here" : li.textContent))).toEqual(["passage 1p. 5", "here", "passage 2p. 5"]);
    await userEvent.type(place(), "One guide to a cell.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(on.onAdd).toHaveBeenCalledWith("One guide to a cell.", { page: 5, y: 0.5 });
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(unsavedNotes("doc")).toEqual({});
  });

  it("is a note on the whole document where the app cannot tell where the reader is", async () => {
    const on = opened([], { at: null });
    await add();
    await userEvent.type(place(), "Read for the method.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(on.onAdd).toHaveBeenCalledWith("Read for the method.", undefined);
  });

  it("is not kept by looking elsewhere, and what is typed stays; Cancel keeps none of it", async () => {
    const on = opened([mark(1, 5, 0.3)]);
    await add();
    await userEvent.type(place(), "Half a thought");
    await userEvent.click(screen.getByRole("button", { name: "passage 1" }));
    expect(on.onAdd).not.toHaveBeenCalled();
    expect(place().value).toBe("Half a thought");
    expect(unsavedNotes("doc")).toEqual({ "about/5/0.5": "Half a thought" });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(on.onAdd).not.toHaveBeenCalled();
    expect(unsavedNotes("doc")).toEqual({});
  });

  it("closes when there is nothing in it to save", async () => {
    const on = opened([]);
    await add();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(on.onAdd).not.toHaveBeenCalled();
  });

  it("has the AI set out what is more than a line or two, unless the reader would rather not, and remembers that", async () => {
    const on = opened([]);
    await add();
    await userEvent.type(place(), LONG);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(on.onSetOut).toHaveBeenCalledWith(41));

    await add();
    await userEvent.type(place(), "Short.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(on.onAdd).toHaveBeenCalledTimes(2));

    await add();
    await userEvent.click(screen.getByRole("checkbox", { name: "Tidy with AI" }));
    await userEvent.type(place(), LONG);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(on.onAdd).toHaveBeenCalledTimes(3));
    expect(on.onSetOut).toHaveBeenCalledTimes(1);

    await add();
    expect((screen.getByRole("checkbox", { name: "Tidy with AI" }) as HTMLInputElement).checked).toBe(false);
  });

  it("says why when the AI could not set a note out, and the note is there as it was written", async () => {
    const on = opened([]);
    on.onSetOut.mockRejectedValueOnce(new Error("No AI has been chosen yet."));
    await add();
    await userEvent.type(place(), LONG);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Saved as you wrote it. No AI has been chosen yet.");
  });
});

describe("a note written in the notebook", () => {
  it("stands where it was written, with its page, a list in it as a list", () => {
    opened([mark(1, 5, 0.3), wrote(9, 5, 0.5, "Pooled is one tube.\n- Which cell got which guide.\n- One guide to a cell.\nThen more.")]);
    const row = part("Results").querySelector("li.jotted")!;
    expect([...row.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Which cell got which guide.", "One guide to a cell."]);
    expect([...row.querySelectorAll(".words")].map((p) => p.textContent)).toEqual(["Pooled is one tube.", "Then more."]);
    expect(row.querySelector(".where")!.textContent).toBe("p. 5");
    expect(within(row as HTMLElement).queryByText("Set out by the AI.")).toBeNull();
  });

  it("says when the AI set it out, and gives the reader their own words back when they ask", async () => {
    const on = opened([wrote(9, 5, 0.5, "Pooled is one tube.\n- One guide to a cell.", { wrote: "pooled is one tube one guide to a cell" })]);
    expect(screen.getByText("Set out by the AI.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Show as I wrote it" }));
    expect(on.onEdit).toHaveBeenCalledWith(9, "pooled is one tube one guide to a cell");
  });

  it("is changed and removed while the notebook is edited, with nothing empty waiting beside it", async () => {
    const on = opened([mark(1, 5, 0.3), wrote(9, 5, 0.5, "Mine.")], { questions: [asked] });
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getAllByRole("textbox").map((f) => (f as HTMLTextAreaElement).value)).toEqual(["Why eight?", "It did best.", "Mine."]);
    for (const name of ["Document note", "About this section"]) expect(screen.queryByRole("textbox", { name })).toBeNull();
    expect(screen.queryByRole("button", { name: "Write about another section" })).toBeNull();
    const row = part("Results").querySelector("li.jotted") as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: "Remove note" }));
    expect(on.onRemove).toHaveBeenCalledWith(9);
  });

  it("is added to a question or a highlight, while editing, by asking for it", async () => {
    const on = opened([mark(1, 5, 0.3)], { questions: [asked] });
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const [onQuestion, onHighlight] = screen.getAllByRole("button", { name: "Add a note" });
    expect(onQuestion && onHighlight).toBeTruthy();
    await userEvent.click(onHighlight!);
    expect(document.activeElement).toBe(place());
    await userEvent.type(place(), "Why here?");
    await userEvent.tab();
    await waitFor(() => expect(on.onEdit).toHaveBeenCalledWith(1, "Why here?"));
  });
});
