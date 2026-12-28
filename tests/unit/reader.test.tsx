// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DocRecord, Question, WrapUp } from "../../src/shared/types";
import { leaveNote, leavePlace, unsavedNotes } from "../../src/renderer/src/left";
import { stubApp } from "./helpers/app-stub";

// The real viewer needs a browser's canvas; here it only reports that it was given the PDF.
const BOX = { page: 2, x: 0.1, y: 0.4, w: 0.3, h: 0.02 };
const SEL = { anchor: { page: 2, quote: "Beta page two" }, boxes: [BOX] };
interface ViewProps {
  bytes: Uint8Array;
  notice?: string;
  onSelect: (s: unknown) => void;
  marks: { id: number; text: string; color?: string }[];
  color: string;
  size: number;
  onFull: (full: boolean) => void;
  goTo: { page: number; y: number; top?: boolean } | null;
  onHighlight: (s: unknown, color: string) => Promise<number | null>;
  onColorNote: (id: number, color: string) => void;
  onAsk: () => void;
  onAskAbout: (id: number) => void;
  onEditNote: (id: number, text: string) => Promise<void>;
  onRemoveNote: (id: number) => Promise<void>;
  asked: { n: number; open: boolean }[];
  onOpenAsked: (n: number) => void;
  /** Told of a press as it comes; what it gives back is done when no second press follows. */
  onElsewhere: (onAsked: boolean) => (() => void) | undefined;
  onTitleGone: (gone: boolean) => void;
  onPlace: (place: { page: number; y: number }) => void;
  onSections?: (sections: { title: string; page: number; y: number }[]) => void;
  margin: (m: unknown) => ReactNode;
}
/** What a press on the pages comes to once no second one has followed it. */
let pressed: (() => void) | undefined;
// Pages of 1000 pixels, one under another.
const margin = { pane: document.createElement("div"), edge: 800, slip: 440, flags: 240, wide: false, narrow: false, down: (p: { page: number; y: number }) => (p.page - 1) * 1000 + p.y * 1000, here: () => ({ page: 1, y: 0.1 }), find: async () => [] };
vi.mock("../../src/renderer/src/PdfView", () => ({
  PdfView: (p: ViewProps) => (
    <div>
      {p.notice && <p>{p.notice}</p>}
      <div data-testid="pdf">{p.bytes.length} bytes</div>
      <button onClick={() => p.onSections?.([{ title: "Methods", page: 4, y: 0.3 }])}>{p.onSections ? "sections are wanted" : "sections are not wanted"}</button>
      <button onClick={() => p.onSelect(SEL)}>select a passage</button>
      <button onClick={() => void p.onHighlight(SEL, p.color).then((id) => (document.body.dataset["made"] = String(id)))}>highlight it</button>
      <button onClick={() => void p.onHighlight(SEL, "green")}>highlight it in green</button>
      <button onClick={() => p.onColorNote(3, "blue")}>make highlight 3 blue</button>
      <div data-testid="color">{p.color}</div>
      <div data-testid="size">{p.size}</div>
      <button onClick={() => p.onFull(true)}>there is no more room</button>
      <button onClick={() => p.onAsk()}>ask about it</button>
      <button onClick={() => p.onAskAbout(3)}>ask about highlight 3</button>
      <button onClick={() => void p.onEditNote(3, "Changed.").catch(() => {})}>change note 3</button>
      <button onClick={() => void p.onEditNote(9, "Words.")}>write in note 9</button>
      <button onClick={() => void p.onRemoveNote(3)}>remove highlight 3</button>
      <button
        onClick={() => {
          const then = p.onElsewhere(true);
          p.onOpenAsked(1);
          then?.();
        }}
      >
        click passage 1
      </button>
      <button onClick={() => p.onElsewhere(false)?.()}>click on nothing</button>
      <button onClick={() => (pressed = p.onElsewhere(false))}>press on nothing</button>
      <button onClick={() => pressed?.()}>no second press follows</button>
      <button onClick={() => p.onTitleGone(true)}>scroll down</button>
      <button onClick={() => p.onPlace({ page: 5, y: 0.25 })}>read on to page 5</button>
      <button onClick={() => p.onPlace({ page: 2, y: 0.1 })}>look about page 2</button>
      <button onClick={() => p.onPlace({ page: 1, y: 0 })}>go back to the beginning</button>
      <div data-testid="asked">{p.asked.map((q) => `${q.n}${q.open ? " open" : ""}`).join(",")}</div>
      {p.margin(margin)}
      <div data-testid="marks">{p.marks.map((m) => `${m.id}:${m.text}${m.color ? `:${m.color}` : ""}`).join(",")}</div>
      <div data-testid="at">{p.goTo ? `${p.goTo.page}@${p.goTo.y}${p.goTo.top ? " top" : ""}` : ""}</div>
    </div>
  ),
}));
// The translation needs pages laid out; here it only asks what a reader can ask from it.
vi.mock("../../src/renderer/src/Translation", () => ({
  Translation: (p: { onShow: (at: unknown) => void; onAsk: (about: unknown, quoted: string | null) => void; onMeaning: (about: unknown, term: string) => void }) => {
    /** As the sheet does: the passage is wanted before the reader, and then asked about. */
    const there = () => p.onShow({ page: 2, y: BOX.y, seen: { from: BOX.y, to: BOX.y + BOX.h } });
    return (
      <aside>
        <button onClick={() => (there(), p.onAsk(SEL, "“第二句” "))}>ask about words of the translation</button>
        <button onClick={() => p.onAsk(null, "“没有对应” ")}>ask about words whose passage is not known</button>
        <button onClick={() => (there(), p.onMeaning(SEL, "正则化"))}>ask what a word of the translation means</button>
        <button onClick={() => p.onMeaning(null, "正则化")}>ask what a word means whose passage is not known</button>
      </aside>
    );
  },
}));
const { Reader } = await import("../../src/renderer/src/Reader");

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const record = (over: Partial<DocRecord> = {}): DocRecord => ({ version: 1, id: "d", title: "Attention Is All You Need", added: "2026-12-18T09:30:00.000Z", pages: 15, hasText: true, questions: [], ...over });

describe("the reader", () => {
  it("shows the document's title and its pages", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record());
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    expect(await screen.findByRole("heading", { name: "Attention Is All You Need" })).toBeTruthy();
    expect((await screen.findByTestId("pdf")).textContent).toBe("7 bytes");
    expect(app.doc.record).toHaveBeenCalledWith("d");
    expect(screen.queryByText(/no selectable text/)).toBeNull();
  });

  it("goes back to the library", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record());
    const onBack = vi.fn();
    render(<Reader id="d" onBack={onBack} />);
    await userEvent.click(await screen.findByRole("button", { name: "Library" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("opens at a page when it is given one, and names where going back leads", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record());
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    const onBack = vi.fn();
    render(<Reader id="d" page={6} backLabel="Collection" onBack={onBack} />);
    await waitFor(() => expect(screen.getByTestId("at").textContent).toBe("6@0"));
    expect(screen.queryByRole("button", { name: "Library" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Collection" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("opens at the top when it is given no page", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record());
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    expect((await screen.findByTestId("at")).textContent).toBe("");
  });

  it("says so when the PDF has no selectable text", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record({ hasText: false }));
    render(<Reader id="d" onBack={() => {}} />);
    expect(await screen.findByText("This PDF has no selectable text. You can still ask questions about it.")).toBeTruthy();
  });

  it("says why a document cannot be opened and still offers the way back", async () => {
    const { app } = stubApp();
    app.doc.record.mockRejectedValue(new Error("The record file /lib/d/record.json is not valid JSON. It was left unchanged."));
    render(<Reader id="d" onBack={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toContain("is not valid JSON");
    expect(screen.getByRole("button", { name: "Library" })).toBeTruthy();
    expect(screen.queryByTestId("pdf")).toBeNull();
  });
});

describe("the map of a document's questions", () => {
  it("has the document's sections found once it is opened, and leads to one of them", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record());
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    await screen.findByText("sections are not wanted");
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    fireEvent.click(screen.getByText("sections are wanted"));
    expect(screen.getByText("sections are not wanted")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Methods" }));
    expect(screen.queryByRole("main", { name: "Map of your questions" })).toBeNull();
    expect(screen.getByTestId("at").textContent).toBe("4@0.3 top");
  });
});

describe("highlights and notes", () => {
  const kept = { id: 3, anchor: { page: 2, quote: "Gamma" }, boxes: [{ page: 2, x: 0.2, y: 0.7, w: 0.1, h: 0.02 }], text: "Mine.", made: "2026-12-18T09:40:00.000Z" };
  async function open(notes?: (typeof kept)[]) {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record(notes ? { notes } : {}));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    await screen.findByTestId("pdf");
    await waitFor(() => expect(app.providers.list).toHaveBeenCalled());
    return app;
  }
  const notebook = () => screen.getByRole("button", { name: /^Notebook/ });
  const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

  it("goes back to the map when a notebook opened from there is closed, and not when it led somewhere", async () => {
    await open([kept]);
    const at = (name: string) => screen.getByRole("button", { name }).getAttribute("aria-pressed");
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    await userEvent.click(notebook());
    expect(at("Read")).toBe("true");
    await userEvent.click(notebook());
    expect(at("Question map")).toBe("true");
    await userEvent.click(notebook());
    await userEvent.keyboard("{Escape}");
    expect(at("Question map")).toBe("true");
    await userEvent.click(notebook());
    await userEvent.click(screen.getByRole("button", { name: "Read" }));
    await userEvent.click(notebook());
    expect(at("Read")).toBe("true");
  });

  it("opens on the page alone, with the notebook a press away; asking puts the notebook away again", async () => {
    await open([kept]);
    expect(notebook().textContent).toBe("Notebook1");
    expect(notebook().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Gamma/ })).toBeNull();
    await userEvent.click(notebook());
    expect(notebook().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: /Gamma/ })).toBeTruthy();
    expect(screen.getByText("Mine.", { selector: ".words" })).toBeTruthy();
    await press("Ask a question");
    expect(screen.queryByRole("button", { name: /Gamma/ })).toBeNull();
    expect(document.activeElement).toBe(await screen.findByPlaceholderText("Ask a question"));
  });

  it("draws the notes kept with the document on its pages", async () => {
    await open([kept]);
    expect(screen.getByTestId("marks").textContent).toBe("3:Mine.");
  });

  it("keeps a highlight of the selected passage, draws it, and lets go of the selection", async () => {
    const app = await open();
    await press("select a passage");
    await press("highlight it");
    expect(app.doc.addNote).toHaveBeenCalledExactlyOnceWith("d", { anchor: { page: 2, quote: "Beta page two" }, boxes: [BOX], text: "", color: "rust" });
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe("1::rust"));
    // The page is told which highlight it made, so it can open it for a note.
    expect(document.body.dataset["made"]).toBe("1");
    await waitFor(() => expect(notebook().textContent).toBe("Notebook1"));
    // The selection is let go of: a question begun now is not about it.
    await press("Ask a question");
    expect(await screen.findByPlaceholderText("Ask a question")).toBeTruthy();
  });

  it("says why when a highlight could not be kept, and keeps the selection", async () => {
    const app = await open();
    app.doc.addNote.mockRejectedValueOnce(new Error("The disk is full."));
    await press("select a passage");
    await press("highlight it");
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
    expect(document.body.dataset["made"]).toBe("null");
    await press("Ask a question");
    expect(await screen.findByPlaceholderText("Ask about the selection")).toBeTruthy();
  });

  it("begins a question about the selection when the reader chooses to, on the page, and marks its passage", async () => {
    await open();
    await userEvent.click(notebook());
    await press("select a passage");
    await press("ask about it");
    expect(notebook().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(await screen.findByPlaceholderText("Ask about the selection"));
    expect(screen.getByTestId("asked").textContent).toBe("0 open");
  });

  it("begins a question from the translation about the passage it translates, opening with the words selected there", async () => {
    const app = await open();
    await press("Translate");
    await userEvent.click(notebook());
    await press("ask about words of the translation");
    // As a question about a passage selected on the page: beside it, the passage marked, the notebook out of the way.
    const field = (await screen.findByPlaceholderText("Ask about the selection")) as HTMLTextAreaElement;
    expect(notebook().getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("asked").textContent).toBe("0 open");
    expect(screen.getByTestId("at").textContent).toBe(`2@${BOX.y}`);
    expect(field.value).toBe("“第二句” ");
    expect(document.activeElement).toBe(field);
    await userEvent.keyboard("指什么？{Enter}");
    expect(app.ask.start.mock.calls[0]![0]).toMatchObject({ anchor: SEL.anchor, boxes: SEL.boxes, question: "“第二句” 指什么？" });
  });

  it("opens no other question with words of the translation, and one with no passage where none is known", async () => {
    await open();
    await press("Translate");
    await press("ask about words of the translation");
    expect(((await screen.findByPlaceholderText("Ask about the selection")) as HTMLTextAreaElement).value).toBe("“第二句” ");
    // The reader thinks better of it, and asks about the passage as they would from the page.
    await press("ask about it");
    expect((screen.getByPlaceholderText("Ask about the selection") as HTMLTextAreaElement).value).toBe("");
    await press("ask about words whose passage is not known");
    const field = (await screen.findByPlaceholderText("Ask a question")) as HTMLTextAreaElement;
    expect(field.value).toBe("“没有对应” ");
    expect(screen.getByTestId("asked").textContent).toBe("");
    await press("Ask a question");
    expect((screen.getByPlaceholderText("Ask a question") as HTMLTextAreaElement).value).toBe("");
  });

  it("asks at once what a word of the translation means, about the passage it is from", async () => {
    const app = await open();
    await press("Translate");
    await userEvent.click(notebook());
    await press("ask what a word of the translation means");
    await waitFor(() => expect(app.ask.start).toHaveBeenCalledTimes(1));
    expect(app.ask.start.mock.calls[0]![0]).toMatchObject({ anchor: SEL.anchor, boxes: SEL.boxes, question: "What does “正则化” mean here?" });
    expect(notebook().getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("at").textContent).toBe(`2@${BOX.y}`);
  });

  it("asks what a word of the translation means about the whole document where its passage is not known", async () => {
    const app = await open();
    await press("Translate");
    await press("ask what a word means whose passage is not known");
    await waitFor(() => expect(app.ask.start).toHaveBeenCalledTimes(1));
    expect(app.ask.start.mock.calls[0]![0]).toMatchObject({ anchor: null, question: "What does “正则化” mean here?" });
    expect(app.ask.start.mock.calls[0]![0]).not.toHaveProperty("boxes");
  });

  it("makes a highlight's passage what the next question is about", async () => {
    const app = await open([kept]);
    await press("ask about highlight 3");
    expect(document.activeElement).toBe(await screen.findByPlaceholderText("Ask about the selection"));
    await userEvent.keyboard("Why?{Enter}");
    expect(app.ask.start.mock.calls[0]![0]).toMatchObject({ anchor: kept.anchor, boxes: kept.boxes, question: "Why?" });
  });

  it("changes a note from the page, and removes a highlight from the page", async () => {
    const app = await open([kept]);
    app.doc.editNote.mockResolvedValueOnce({ ...kept, text: "Changed." });
    await press("change note 3");
    expect(app.doc.editNote).toHaveBeenCalledExactlyOnceWith("d", 3, { text: "Changed." });
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe("3:Changed."));
    await press("remove highlight 3");
    expect(app.doc.removeNote).toHaveBeenCalledExactlyOnceWith("d", 3);
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe(""));
  });

  it("offers to put back what was removed, words and all, and does so for Cmd+Z too", async () => {
    const app = await open([kept]);
    app.doc.restoreNote.mockResolvedValue(kept);
    await press("remove highlight 3");
    const said = await screen.findByRole("status");
    expect(said.textContent).toContain("Highlight and note removed");
    await userEvent.click(within(said).getByRole("button", { name: "Undo" }));
    expect(app.doc.restoreNote).toHaveBeenCalledExactlyOnceWith("d", 3);
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe("3:Mine."));
    expect(screen.queryByRole("status")).toBeNull();

    await press("remove highlight 3");
    await screen.findByRole("status");
    await userEvent.keyboard("{Meta>}z{/Meta}");
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe("3:Mine."));
    // There is nothing more to put back.
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(app.doc.restoreNote).toHaveBeenCalledTimes(2);
  });

  it("takes back a highlight just made for Cmd+Z, but never one with words in it", async () => {
    const app = await open();
    app.doc.addNote.mockResolvedValueOnce({ ...kept, id: 8, text: "" }).mockResolvedValueOnce({ ...kept, id: 9, text: "" });
    await press("highlight it");
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe("8:"));
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(app.doc.removeNote).toHaveBeenCalledExactlyOnceWith("d", 8);
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe(""));
    expect(screen.queryByRole("status")).toBeNull();
    // It is taken back once: the same keys do not then put it on the page again.
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(app.doc.restoreNote).not.toHaveBeenCalled();

    cleanup();
    const again = await open([kept]);
    again.doc.addNote.mockResolvedValueOnce({ ...kept, id: 9, text: "", anchor: { page: 2, quote: "Other" } });
    await press("highlight it");
    again.doc.editNote.mockResolvedValueOnce({ ...kept, id: 9, text: "Words." });
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toContain("9:"));
    await press("write in note 9");
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toContain("9:Words."));
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(again.doc.removeNote).not.toHaveBeenCalled();
  });

  it("does not lay a second highlight on one that is there: it gives that one the colour", async () => {
    const same = { ...kept, anchor: { page: 2, quote: "Beta page two" }, boxes: [BOX], text: "Mine.", color: "rust" as const };
    const app = await open([same]);
    await press("highlight it");
    expect(app.doc.addNote).not.toHaveBeenCalled();
    expect(app.doc.editNote).not.toHaveBeenCalled();
    app.doc.editNote.mockResolvedValueOnce({ ...same, color: "green" });
    await press("highlight it in green");
    expect(app.doc.editNote).toHaveBeenCalledExactlyOnceWith("d", 3, { color: "green" });
    expect(app.doc.addNote).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe("3:Mine.:green"));
  });

  it("begins a question at its key straight after a highlight was made at its own", async () => {
    const taken = (e: KeyboardEvent) => e.key === "h" && e.preventDefault();
    document.addEventListener("keydown", taken, true);
    await open();
    await userEvent.keyboard("ha");
    document.removeEventListener("keydown", taken, true);
    expect(await screen.findByPlaceholderText("Ask a question")).toBeTruthy();
  });

  it("keeps the notes that were being typed when the app was closed, as soon as the document is opened again", async () => {
    leaveNote("d", 3, "Typed and not kept.");
    leaveNote("d", "new", "On the whole.");
    const app = await open([kept]);
    await waitFor(() => expect(unsavedNotes("d")).toEqual({}));
    expect(app.doc.editNote).toHaveBeenCalledExactlyOnceWith("d", 3, { text: "Typed and not kept." });
    expect(app.doc.addNote).toHaveBeenCalledExactlyOnceWith("d", { anchor: null, boxes: [], text: "On the whole." });
  });

  it("opens the notebook large when asked to; Escape has it beside the page again, and so does going to a passage", async () => {
    await open([kept]);
    const large = () => document.querySelector(".leaf")?.hasAttribute("data-large");
    await userEvent.click(notebook());
    expect(large()).toBe(false);
    await press("Enlarge the notebook");
    expect(large()).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(large()).toBe(false);
    await press("Enlarge the notebook");
    await userEvent.click(screen.getByRole("button", { name: /Gamma/ }));
    expect(large()).toBe(false);
    expect(screen.getByTestId("at").textContent).toBe("2@0.7");
    // Put away while it is large, it is beside the page the next time.
    await press("Enlarge the notebook");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(large()).toBeUndefined();
    await userEvent.click(notebook());
    expect(large()).toBe(false);
  });

  it("gives the keyboard back to the button that opened the notebook when it is closed", async () => {
    await open([kept]);
    await userEvent.click(notebook());
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(notebook()));
  });

  it("leaves Cmd+Z to a field that is being typed in", async () => {
    const app = await open([kept]);
    await press("remove highlight 3");
    await screen.findByRole("status");
    await userEvent.click(notebook());
    await press("Add note");
    await userEvent.click(screen.getByRole("textbox", { name: "Your note" }));
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(app.doc.restoreNote).not.toHaveBeenCalled();
  });

  it("highlights in the colour the reader picks, and goes on using it, in the next document too", async () => {
    const app = await open();
    expect(screen.getByTestId("color").textContent).toBe("rust");
    await press("select a passage");
    await press("highlight it in green");
    expect(app.doc.addNote).toHaveBeenCalledExactlyOnceWith("d", { anchor: { page: 2, quote: "Beta page two" }, boxes: [BOX], text: "", color: "green" });
    await waitFor(() => expect(screen.getByTestId("color").textContent).toBe("green"));
    cleanup();
    await open();
    expect(screen.getByTestId("color").textContent).toBe("green");
  });

  it("changes a highlight's colour from the page", async () => {
    const app = await open([kept]);
    app.doc.editNote.mockResolvedValueOnce({ ...kept, color: "blue" });
    await press("make highlight 3 blue");
    expect(app.doc.editNote).toHaveBeenCalledExactlyOnceWith("d", 3, { color: "blue" });
    await waitFor(() => expect(screen.getByTestId("marks").textContent).toBe("3:Mine.:blue"));
    // The colour of a highlight already made is its own: it is not what the next one is made in.
    expect(screen.getByTestId("color").textContent).toBe("rust");
  });

  it("from the notebook: goes to a passage, keeps a note on the whole document, copies, and removes", async () => {
    const app = await open([kept]);
    await userEvent.click(notebook());
    await userEvent.click(screen.getByRole("button", { name: /Gamma/ }));
    expect(screen.getByTestId("at").textContent).toBe("2@0.7");

    // Where the reader is cannot be told here, so what they write is a note on the whole document.
    await press("Add note");
    await userEvent.type(screen.getByRole("textbox", { name: "Your note" }), "Read for the method.");
    await press("Save");
    expect(app.doc.addNote).toHaveBeenCalledExactlyOnceWith("d", { anchor: null, boxes: [], text: "Read for the method." });
    await waitFor(() => expect(document.querySelector(".whole .words")?.textContent).toBe("Read for the method."));
    // Short enough to stand as it is: the AI is not asked to set it out.
    expect(app.doc.setOutNote).not.toHaveBeenCalled();
    // A note on the whole document is not a highlight: nothing more is drawn or counted.
    expect(notebook().textContent).toBe("Notebook1");

    await press("Copy as Markdown");
    expect(app.doc.copyNotebook).toHaveBeenCalledExactlyOnceWith("d", []);

    await press("Edit");
    await press("Remove highlight");
    expect(app.doc.removeNote).toHaveBeenCalledExactlyOnceWith("d", 3);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Gamma/ })).toBeNull());
  });

  it("has the AI that answers set out a longer note written in the notebook, and shows it as it was set out", async () => {
    const app = await open([kept]);
    const said = "so pooled is one tube with many knockouts; the sequencing tells which cell got which guide; need to check how they count guides";
    app.doc.setOutNote.mockImplementationOnce(async (_id, noteId) => ({ id: noteId, anchor: null, boxes: [], text: "Pooled is one tube.\n- Which cell got which guide.", wrote: said, made: "2026-12-18T10:00:00.000Z" }));
    await userEvent.click(notebook());
    await press("Add note");
    await userEvent.type(screen.getByRole("textbox", { name: "Your note" }), said);
    await press("Save");
    await waitFor(() => expect(app.doc.setOutNote).toHaveBeenCalledExactlyOnceWith("d", 1, "fake"));
    expect(await screen.findByText("Set out by the AI.")).toBeTruthy();
    expect([...document.querySelectorAll(".whole .jotted li")].map((li) => li.textContent)).toEqual(["Which cell got which guide."]);
  });

  it("keeps a longer note as it was written, and says so, when no AI has been chosen", async () => {
    const app = await open([kept]);
    app.providers.list.mockResolvedValue([{ id: "fake", name: "Fake", chosen: false, model: null }]);
    const said = "so pooled is one tube with many knockouts; the sequencing tells which cell got which guide; need to check how they count guides";
    await userEvent.click(notebook());
    await press("Add note");
    await userEvent.type(screen.getByRole("textbox", { name: "Your note" }), said);
    await press("Save");
    expect((await screen.findByRole("alert")).textContent).toBe("Saved as you wrote it. No AI has been chosen yet.");
    expect(app.doc.setOutNote).not.toHaveBeenCalled();
    expect(document.querySelector(".whole .words")?.textContent).toBe(said);
  });
});

describe("opened from what was found in the library", () => {
  it("goes to the passage a note is on, and offers the way back to where the reader had been", async () => {
    const { app } = stubApp();
    leavePlace("d", { page: 5, y: 0.25 });
    app.doc.record.mockResolvedValue(record({ notes: [{ id: 3, anchor: { page: 2, quote: "Gamma" }, boxes: [{ ...BOX, page: 2, y: 0.7 }], text: "Mine.", made: "2026-12-19T08:00:00.000Z" }] }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" page={2} note={3} onBack={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("at").textContent).toBe("2@0.7"));
    await userEvent.click(await screen.findByRole("button", { name: "Back to page 5" }));
    expect(screen.getByTestId("at").textContent).toBe("5@0.25 top");
  });
});

describe("where the reader was", () => {
  const visit = async (page?: number) => {
    cleanup();
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record());
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" {...(page ? { page } : {})} onBack={() => {}} />);
    await screen.findByTestId("pdf");
    return screen.getByTestId("at").textContent;
  };
  const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

  it("is where the document opens the next time", async () => {
    expect(await visit()).toBe("");
    await press("read on to page 5");
    expect(await visit()).toBe("5@0.25 top");
    await press("go back to the beginning");
    expect(await visit()).toBe("");
  });

  it("is also the view: the map or the explanation, unless it is opened at a page", async () => {
    await visit();
    await press("Question map");
    await visit();
    expect(screen.getByRole("button", { name: "Question map" }).getAttribute("aria-pressed")).toBe("true");
    await visit(3);
    expect(screen.getByRole("button", { name: "Read" }).getAttribute("aria-pressed")).toBe("true");
    await visit();
    expect(screen.getByRole("button", { name: "Read" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("is not lost by looking something up on another page, unless the reader reads on from there", async () => {
    await visit();
    await press("read on to page 5");
    expect(await visit(2)).toBe("2@0");
    await press("look about page 2");
    expect(await visit()).toBe("5@0.25 top");
    expect(await visit(2)).toBe("2@0");
    await press("read on to page 5");
    await press("look about page 2");
    expect(await visit()).toBe("2@0.1 top");
  });
});

describe("the questions at the page's edge", () => {
  const q: Question = { n: 1, anchor: { page: 2, quote: "Gamma" }, boxes: [BOX], turns: [{ question: "What is Gamma?", answer: "A letter.", status: "done", provider: "fake", asked: "2026-12-18T09:30:00.000Z" }] };
  it("are folded, with their passages marked, until one is clicked: the flag or the passage", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record({ questions: [q] }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    const flag = await screen.findByRole("button", { name: /What is Gamma\?/ });
    expect(flag.getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(screen.getByTestId("asked").textContent).toBe("1"));
    await userEvent.click(screen.getByRole("button", { name: "click passage 1" }));
    expect(flag.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("A letter.")).toBeTruthy();
    expect(screen.getByTestId("asked").textContent).toBe("1 open");
  });

  it("are folded again by a click on the pages that is on nothing, and a new one that nothing was written in is put away by it", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record({ questions: [q] }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    const flag = await screen.findByRole("button", { name: /What is Gamma\?/ });
    await waitFor(() => expect(screen.getByTestId("asked").textContent).toBe("1"));
    await userEvent.click(screen.getByRole("button", { name: "click passage 1" }));
    expect(flag.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "click on nothing" }));
    expect(flag.getAttribute("aria-expanded")).toBe("false");

    await userEvent.click(screen.getByRole("button", { name: "Ask a question" }));
    expect(screen.getByPlaceholderText("Ask a question")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "click on nothing" }));
    expect(screen.queryByPlaceholderText("Ask a question")).toBeNull();
    // The button that brought it takes it away again, too.
    await userEvent.click(screen.getByRole("button", { name: "Ask a question" }));
    await userEvent.click(screen.getByRole("button", { name: "Ask a question" }));
    expect(screen.queryByPlaceholderText("Ask a question")).toBeNull();
  });

  it("are not put away by a press on the pages that came before they were begun or opened", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record({ questions: [q] }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    const flag = await screen.findByRole("button", { name: /What is Gamma\?/ });
    await waitFor(() => expect(screen.getByTestId("asked").textContent).toBe("1"));
    // A press on nothing, and before it has come to anything the reader begins a question: that question was not what they pressed away from.
    await userEvent.click(screen.getByRole("button", { name: "press on nothing" }));
    await userEvent.click(screen.getByRole("button", { name: "Ask a question" }));
    await userEvent.click(screen.getByRole("button", { name: "no second press follows" }));
    expect(screen.getByPlaceholderText("Ask a question")).toBeTruthy();
    // The same with that new question open when they pressed, and one that was asked opened since.
    await userEvent.click(screen.getByRole("button", { name: "press on nothing" }));
    await userEvent.click(flag);
    expect(flag.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "no second press follows" }));
    expect(flag.getAttribute("aria-expanded")).toBe("true");
  });

  it("are begun, and none put away, when asking is chosen from under the notebook or from another view: the one begun before could not be seen there", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record({ questions: [q] }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    await screen.findByRole("button", { name: /What is Gamma\?/ });
    const ask = () => userEvent.click(screen.getByRole("button", { name: "Ask a question" }));
    await ask();
    expect(screen.getByPlaceholderText("Ask a question")).toBeTruthy();
    // Under the notebook it cannot be seen: asking takes the notebook away and the question is there.
    await userEvent.click(screen.getByRole("button", { name: /^Notebook/ }));
    await ask();
    expect(screen.getByPlaceholderText("Ask a question")).toBeTruthy();
    // Nor can it be seen behind another view.
    await userEvent.click(screen.getByRole("button", { name: "Explain" }));
    await ask();
    expect(screen.getByRole("button", { name: "Read" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByPlaceholderText("Ask a question")).toBeTruthy();
    // In sight, the same press puts it away.
    await ask();
    expect(screen.queryByPlaceholderText("Ask a question")).toBeNull();
  });

  it("are listed in the notebook, which counts them; one chosen there is gone to and opened", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record({ questions: [q] }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    const notebook = await screen.findByRole("button", { name: /^Notebook/ });
    await waitFor(() => expect(notebook.textContent).toBe("Notebook1"));
    await userEvent.click(notebook);
    await userEvent.click(within(screen.getByRole("region", { name: "Notebook" })).getByRole("button", { name: /^1 / }));
    expect(notebook.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("A letter.")).toBeTruthy();
    expect(screen.getByTestId("at").textContent).toBe(`2@${BOX.y}`);
  });

  it("Escape closes the notebook before it folds a question", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record({ questions: [q] }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: /What is Gamma\?/ }));
    const notebook = screen.getByRole("button", { name: /^Notebook/ });
    await userEvent.click(notebook);
    await userEvent.keyboard("{Escape}");
    expect(notebook.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("A letter.")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByText("A letter.")).toBeNull();
  });

  it("the bar gives the title once the document's own is out of sight", async () => {
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record());
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    await screen.findByTestId("pdf");
    const title = screen.getByRole("heading", { name: "Attention Is All You Need" });
    expect(title.dataset["away"]).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "scroll down" }));
    expect(title.dataset["away"]).toBeUndefined();
  });
});

describe("the size of the text", () => {
  const show = async (over: Partial<DocRecord>) => {
    cleanup();
    const { app } = stubApp();
    app.doc.record.mockResolvedValue(record(over));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    render(<Reader id="d" onBack={() => {}} />);
    await screen.findByTestId("pdf");
  };
  const size = () => screen.getByTestId("size").textContent;
  const print = () => document.querySelector<HTMLElement>(".reader")!.style.getPropertyValue("--print");
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("is made smaller and larger a step at a time, from behind one button, and put back", async () => {
    await show({ url: "https://example.org/a" });
    expect(size()).toBe("1");
    expect(screen.queryByRole("button", { name: "Smaller" })).toBeNull();
    press("Text size");
    press("Smaller");
    press("Smaller");
    expect(size()).toBe("0.8");
    // The answers beside a page are never set smaller than usual.
    expect(print()).toBe("1");
    press("80%, back to 100%");
    expect(size()).toBe("1");
    press("Larger");
    expect(size()).toBe("1.1");
    expect(print()).toBe("1.1");
    press("there is no more room");
    expect((screen.getByRole("button", { name: "Larger" }) as HTMLButtonElement).disabled).toBe(true);
    for (let n = 0; n < 3; n++) press("Smaller");
    for (let n = 0; n < 9; n++) fireEvent.click(screen.getByRole("button", { name: "Smaller" }));
    expect(size()).toBe("0.6");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Smaller" })).toBeNull();
  });

  it("is kept for all the app has set in pages itself, and apart from that for PDFs", async () => {
    await show({ url: "https://example.org/a" });
    press("Text size");
    press("Smaller");
    await show({ file: "book.epub" });
    expect(size()).toBe("0.9");
    await show({ file: "paper.PDF" });
    expect(size()).toBe("1");
    await show({});
    expect(size()).toBe("1");
  });

  it("answers to the keys that do this everywhere", async () => {
    await show({ url: "https://example.org/a" });
    expect(fireEvent.keyDown(document.body, { key: "-", metaKey: true })).toBe(false);
    expect(size()).toBe("0.9");
    fireEvent.keyDown(document.body, { key: "=", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "+", metaKey: true, shiftKey: true });
    expect(size()).toBe("1.1");
    fireEvent.keyDown(document.body, { key: "0", metaKey: true });
    expect(size()).toBe("1");
    expect(fireEvent.keyDown(document.body, { key: "-" })).toBe(true);
    expect(size()).toBe("1");
  });
});

describe("the questions written up", () => {
  const asked = (n: number, question: string, answer: string): Question => ({ n, anchor: null, turns: [{ question, answer, status: "done", provider: "fake", asked: `2026-12-28T09:0${n}:00.000Z`, stands: { level: 0, under: null, by: "ai" } }] });
  const QUESTIONS = [asked(1, "Why eight heads?", "Eight did best."), asked(2, "What is a head?", "One reader of the sentence.")];
  const WRITTEN: WrapUp = { text: [[{ says: "A head reads the sentence once,", on: ["2"] }, { says: "and eight of them did best.", on: ["1"] }]], from: ["1", "2"], provider: "fake", made: "2026-12-28T09:05:00.000Z" };
  async function open(over: Partial<DocRecord> = {}) {
    const { app, pushWrapUp } = stubApp();
    app.doc.record.mockResolvedValue(record({ questions: QUESTIONS, ...over }));
    app.doc.bytes.mockResolvedValue(new Uint8Array(7));
    return Object.assign(app, { pushWrapUp });
  }
  /** The document, with its notebook open where the questions are written up. */
  async function shown() {
    render(<Reader id="d" onBack={() => {}} />);
    await screen.findByTestId("pdf");
    await userEvent.click(screen.getByRole("button", { name: /^Notebook/ }));
    await userEvent.click(within(screen.getByRole("group", { name: "What the notebook shows" })).getByRole("button", { name: "Wrap-up" }));
  }
  const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
  const text = () => document.querySelector(".wrap-up .text")?.textContent ?? null;

  it("are written up by the AI that answers when the reader asks for it, which goes on while the notebook is put away", async () => {
    const app = await open();
    let come!: (made: WrapUp) => void;
    app.doc.wrapUp.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
    await shown();
    expect(text()).toBeNull();
    await press("Generate");
    await waitFor(() => expect(app.doc.wrapUp).toHaveBeenCalledExactlyOnceWith("d", "fake"));
    expect(screen.getByRole("status").textContent).toBe("Writing it up…");
    // Put away and taken out again, it is still being written, and is not asked for again.
    await userEvent.click(within(document.querySelector<HTMLElement>("#notebook")!).getByRole("button", { name: "Close" }));
    expect(document.querySelector("#notebook")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Notebook/ }));
    expect(screen.getByRole("status").textContent).toBe("Writing it up…");
    come(WRITTEN);
    await waitFor(() => expect(text()).toBe("A head reads the sentence once,2 and eight of them did best.1"));
    expect(app.doc.wrapUp).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".wrap-up .about")!.textContent).toBe("Written from 2 questions.");
  });

  it("are shown as they were kept, when the document is opened again", async () => {
    const app = await open({ wrapUp: WRITTEN });
    await shown();
    expect(text()).toBe("A head reads the sentence once,2 and eight of them did best.1");
    expect(app.doc.wrapUp).not.toHaveBeenCalled();
  });

  it("are waited for again when they were being written while the document was left, with what there is of them already", async () => {
    const app = await open();
    let come!: (made: WrapUp) => void;
    app.doc.wrappingUp.mockResolvedValue([[{ says: "A head reads the sentence once.", on: ["2"] }]]);
    app.doc.wrapUp.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
    await shown();
    await waitFor(() => expect(text()).toBe("A head reads the sentence once.2"));
    expect(screen.getByRole("status").textContent).toBe("Writing it up…");
    expect(app.doc.wrapUp).toHaveBeenCalledExactlyOnceWith("d", "fake");
    come(WRITTEN);
    await waitFor(() => expect(text()).toBe("A head reads the sentence once,2 and eight of them did best.1"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("are shown as they are written, this document's alone, and what comes of them is what was written last", async () => {
    const app = await open();
    let come!: (made: WrapUp) => void;
    app.doc.wrapUp.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
    await shown();
    await press("Generate");
    await waitFor(() => expect(app.doc.wrapUp).toHaveBeenCalled());
    const first = [{ says: "A head reads the sentence once.", on: ["2"] }];
    act(() => app.pushWrapUp({ docId: "another", text: [[{ says: "Of another document.", on: ["1"] }]] }));
    expect(text()).toBeNull();
    act(() => app.pushWrapUp({ docId: "d", text: [first] }));
    expect(text()).toBe("A head reads the sentence once.2");
    act(() => app.pushWrapUp({ docId: "d", text: [first, [{ says: "Eight did best.", on: ["1"] }]] }));
    expect(text()).toBe("A head reads the sentence once.2Eight did best.1");
    come(WRITTEN);
    await waitFor(() => expect(text()).toBe("A head reads the sentence once,2 and eight of them did best.1"));
    // One that is told of late does not begin it again.
    act(() => app.pushWrapUp({ docId: "d", text: [first] }));
    expect(text()).toBe("A head reads the sentence once,2 and eight of them did best.1");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("can be called off while they are written, which leaves the text there was, and nothing to be told of", async () => {
    const app = await open({ wrapUp: { ...WRITTEN, from: ["1"] } });
    let over!: (made: null) => void;
    app.doc.wrapUp.mockReturnValueOnce(new Promise((resolve) => (over = resolve)));
    app.doc.stopWrapUp.mockImplementation(async () => over(null));
    await shown();
    await press("Refresh");
    await waitFor(() => expect(app.doc.wrapUp).toHaveBeenCalled());
    expect(text()).toBeNull();
    await press("Cancel");
    expect(app.doc.stopWrapUp).toHaveBeenCalledExactlyOnceWith("d");
    await waitFor(() => expect(text()).toBe("A head reads the sentence once,2 and eight of them did best.1"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  it("stay as they were when they cannot be written again, and the notebook says why", async () => {
    const app = await open({ wrapUp: { ...WRITTEN, from: ["1"] } });
    app.doc.wrapUp.mockRejectedValueOnce(new Error("Claude is not signed in."));
    await shown();
    await press("Refresh");
    expect((await screen.findByRole("alert")).textContent).toBe("Claude is not signed in.");
    expect(text()).toBe("A head reads the sentence once,2 and eight of them did best.1");
    // Asked for again, what went wrong the time before is no longer said.
    app.doc.wrapUp.mockResolvedValueOnce(WRITTEN);
    await press("Refresh");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(document.querySelector(".wrap-up .about")!.textContent).toBe("Written from 2 questions.");
  });

  it("are not asked for while no AI has been chosen, and the notebook says so", async () => {
    const app = await open();
    app.providers.list.mockResolvedValue([{ id: "fake", name: "Fake", chosen: false, model: null }]);
    await shown();
    await press("Generate");
    expect((await screen.findByRole("alert")).textContent).toBe("No AI has been chosen yet.");
    expect(app.doc.wrapUp).not.toHaveBeenCalled();
  });
});
