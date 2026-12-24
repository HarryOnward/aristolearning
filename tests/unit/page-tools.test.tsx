// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { stubApp } from "./helpers/app-stub";

// A real recording needs a microphone; here it yields one second of silence.
vi.mock("../../src/renderer/src/recorder", () => ({ startRecording: async () => ({ stop: async () => new Float32Array(16000), cancel: () => {} }) }));
const { NoteCard, SelectionBar, isPassage, isTerm, meaningOf } = await import("../../src/renderer/src/PageTools");
const { NoteField } = await import("../../src/renderer/src/NoteField");

afterEach(cleanup);

describe("what is offered at a selection", () => {
  const show = (over: Partial<Parameters<typeof SelectionBar>[0]> = {}) => {
    const on = { onHighlight: vi.fn(), onNote: vi.fn(), onAsk: vi.fn() };
    render(<SelectionBar at={{ left: 120, top: 340 }} above color="green" {...on} {...over} />);
    return on;
  };

  it("offers to ask about it first, then to write a note on it or highlight it, where the selection is", async () => {
    const on = show();
    expect(screen.getAllByRole("button").slice(0, 3).map((b) => b.textContent)).toEqual(["Ask", "Note", "Highlight"]);
    const bar = screen.getByRole("toolbar", { name: "Selection" });
    expect([bar.style.left, bar.style.top]).toEqual(["120px", "340px"]);
    await userEvent.click(screen.getByRole("button", { name: "Highlight" }));
    await userEvent.click(screen.getByRole("button", { name: "Note" }));
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    // Highlight, with no colour chosen, is in the colour used last.
    expect(on.onHighlight).toHaveBeenCalledExactlyOnceWith("green");
    expect([on.onNote, on.onAsk].map((f) => f.mock.calls.length)).toEqual([1, 1]);
  });

  it("offers the colours, with the one used last marked, and highlights in the colour that is picked", async () => {
    const on = show();
    const colours = screen.getAllByRole("button", { name: /^Highlight in / });
    expect(colours.map((c) => c.getAttribute("aria-label"))).toEqual(["Highlight in rust", "Highlight in green", "Highlight in teal", "Highlight in blue", "Highlight in purple"]);
    expect(colours.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false", "false"]);
    await userEvent.click(screen.getByRole("button", { name: "Highlight in blue" }));
    expect(on.onHighlight).toHaveBeenCalledExactlyOnceWith("blue");
  });

  it("offers the meaning of a word only where it is told how to ask for it", async () => {
    show();
    expect(screen.queryByRole("button", { name: "Meaning" })).toBeNull();
    cleanup();
    const onMeaning = vi.fn();
    show({ onMeaning });
    await userEvent.click(screen.getByRole("button", { name: "Meaning" }));
    expect(onMeaning).toHaveBeenCalledOnce();
  });

  it("takes a word or an expression for something with a meaning to ask for, and not a passage or a number", () => {
    for (const term of ["crumb", "amylopectin ", "on standing", "multi-head attention", "注意力机制", "l’esprit de l’escalier"]) expect([term, isTerm(term)]).toEqual([term, true]);
    for (const other of ["", "42", "The crumb gets firm on standing", "end. Then", "这一段话说的是注意力为什么有效"]) expect([other, isTerm(other)]).toEqual([other, false]);
    expect(meaningOf("crumb ", "en")).toBe("What does “crumb” mean here?");
    expect(meaningOf("注意力", "zh")).toBe("“注意力”在这里是什么意思？");
  });

  it("offers a sentence in simpler words", async () => {
    const onMeaning = vi.fn();
    show({ onMeaning, term: false });
    await userEvent.click(screen.getByRole("button", { name: "Simpler" }));
    expect(onMeaning).toHaveBeenCalledOnce();
    expect(meaningOf("On standing, the longer branches line up again.", "en")).toBe("What does “On standing, the longer branches…” say, in simpler words?");
    expect(meaningOf("这一段话说的是注意力为什么有效", "zh")).toBe("“这一段话说的是注意力…”用更简单的话怎么说？");
    expect(isPassage("On standing, the longer branches line up again.")).toBe(true);
    expect(meaningOf("drying out.", "en")).toBe("What does “drying out” mean here?");
    expect([isPassage("42"), isPassage("word ".repeat(200))]).toEqual([false, false]);
  });

  it("sits above the selection or below it, as it is told", () => {
    show({ above: false });
    expect(screen.getByRole("toolbar").className).not.toContain("above");
    cleanup();
    show();
    expect(screen.getByRole("toolbar").className).toContain("above");
  });

  it("does not take the selection away when it is pressed", () => {
    show();
    // A press that is not prevented moves the selection to where it lands.
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Highlight" }))).toBe(false);
  });
});

describe("the reader's words on a note", () => {
  it("keeps what was typed when Enter is pressed, trimmed", async () => {
    const onSave = vi.fn(async (_text: string) => {});
    render(<NoteField of={1} label="Your note" placeholder="Add a note" value="" onSave={onSave} />);
    const field = screen.getByRole("textbox", { name: "Your note" }) as HTMLTextAreaElement;
    expect(field.placeholder).toBe("Add a note");
    await userEvent.type(field, " Why eight?{Shift>}{Enter}{/Shift}See appendix. {Enter}");
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Why eight?\nSee appendix.");
    expect(document.activeElement).not.toBe(field);
  });

  it("keeps what was typed when the reader moves on, and keeps nothing when nothing changed", async () => {
    const onSave = vi.fn(async (_text: string) => {});
    render(<NoteField of={1} label="Your note" placeholder="Add a note" value="Old words." onSave={onSave} />);
    const field = screen.getByRole("textbox") as HTMLTextAreaElement;
    await userEvent.click(field);
    await userEvent.tab();
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.type(field, " More.");
    await userEvent.tab();
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Old words. More.");
  });

  it("keeps what was typed when Escape is pressed: the key ends the writing, it does not take it away", async () => {
    const onSave = vi.fn(async (_text: string) => {});
    const onDone = vi.fn();
    render(<NoteField of={1} label="Your note" placeholder="Add a note" value="Old words." onSave={onSave} onDone={onDone} />);
    const field = screen.getByRole("textbox") as HTMLTextAreaElement;
    await userEvent.type(field, " More.{Escape}");
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Old words. More.");
    expect(onDone).toHaveBeenCalledOnce();
    expect(document.activeElement).not.toBe(field);
  });

  it("leaves Escape to an input method that is composing", () => {
    const onSave = vi.fn(async (_text: string) => {});
    render(<NoteField of={1} label="Your note" placeholder="Add a note" value="" onSave={onSave} />);
    const field = screen.getByRole("textbox") as HTMLTextAreaElement;
    field.focus();
    fireEvent.change(field, { target: { value: "ni" } });
    fireEvent.keyDown(field, { key: "Escape", keyCode: 229 });
    expect(document.activeElement).toBe(field);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("keeps what was typed when it is taken off the screen half written", async () => {
    const onSave = vi.fn(async (_text: string) => {});
    const view = render(<NoteField of={1} label="Your note" placeholder="Add a note" value="" onSave={onSave} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Half a" } });
    view.unmount();
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Half a");
    const still = render(<NoteField of={1} label="Your note" placeholder="Add a note" value="Kept." onSave={onSave} />);
    still.unmount();
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("does not take Enter as done while an input method is composing", () => {
    const onSave = vi.fn(async (_text: string) => {});
    render(<NoteField of={1} label="Your note" placeholder="Add a note" value="" onSave={onSave} />);
    const field = screen.getByRole("textbox") as HTMLTextAreaElement;
    field.focus();
    fireEvent.change(field, { target: { value: "ni" } });
    fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
    expect(document.activeElement).toBe(field);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("says why, and keeps what was typed, when it could not be kept", async () => {
    const onSave = vi.fn(async (_text: string) => Promise.reject(new Error("The disk is full.")));
    render(<NoteField of={1} label="Your note" placeholder="Add a note" value="" onSave={onSave} />);
    const field = screen.getByRole("textbox") as HTMLTextAreaElement;
    await userEvent.type(field, "Mine.{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
    expect(field.value).toBe("Mine.");
  });

  it("shows the words as they are kept when they change from outside", () => {
    const view = render(<NoteField of={1} label="Your note" placeholder="Add a note" value="One." onSave={async () => {}} />);
    view.rerender(<NoteField of={1} label="Your note" placeholder="Add a note" value="Two." onSave={async () => {}} />);
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Two.");
  });
});

describe("what a highlight shows when it is clicked", () => {
  function open(over: { text?: string; color?: "green"; focus?: boolean } = {}) {
    const stub = stubApp();
    const on = { onSave: vi.fn(async (_text: string) => {}), onColor: vi.fn(), onRemove: vi.fn(), onAsk: vi.fn(), onClose: vi.fn() };
    render(<NoteCard at={{ left: 80, top: 500 }} note={{ id: 3, text: over.text ?? "", ...(over.color ? { color: over.color } : {}) }} focus={over.focus ?? false} {...on} />);
    return { ...stub, ...on, field: () => screen.getByRole("textbox", { name: "Your note" }) as HTMLTextAreaElement };
  }

  it("shows the reader's note on it, to be changed, where the highlight is", () => {
    const { field } = open({ text: "Why eight?" });
    const card = screen.getByRole("dialog", { name: "Highlight" });
    expect([card.style.left, card.style.top]).toEqual(["80px", "500px"]);
    expect(field().value).toBe("Why eight?");
    expect(document.activeElement).not.toBe(field());
  });

  it("stays in sight as what is written makes it taller", () => {
    let grow = () => {};
    vi.stubGlobal("ResizeObserver", class { constructor(told: () => void) { grow = told; } observe() {} disconnect() {} });
    const seen = vi.fn();
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = seen;
    try {
      open();
      const before = seen.mock.calls.length;
      grow();
      expect(seen.mock.calls.length).toBe(before + 1);
      expect(seen.mock.contexts.at(-1)).toBe(screen.getByRole("dialog", { name: "Highlight" }));
    } finally {
      Element.prototype.scrollIntoView = was;
      vi.unstubAllGlobals();
    }
  });

  it("is ready to be typed into when it was opened to write a note", () => {
    const { field } = open({ focus: true });
    expect(document.activeElement).toBe(field());
  });

  it("goes on taking what is typed after a colour was chosen", async () => {
    const { field, onColor, onSave } = open({ text: "Why", focus: true });
    await userEvent.click(screen.getByRole("button", { name: "Green" }));
    expect(onColor).toHaveBeenCalledWith("green");
    await userEvent.keyboard(" eight?{Enter}");
    expect(field().value).toBe("Why eight?");
    expect(onSave).toHaveBeenLastCalledWith("Why eight?");
  });

  it("is ready to be typed into once a colour was chosen on a highlight that was only looked at", async () => {
    const { field } = open();
    await userEvent.click(screen.getByRole("button", { name: "Green" }));
    expect(document.activeElement).toBe(field());
  });

  it("keeps the note and closes when Save is pressed", async () => {
    const { field, onSave, onClose } = open({ text: "Why eight?" });
    await userEvent.type(field(), " Still unsure.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Why eight? Still unsure.");
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("keeps the note and closes when Enter is pressed", async () => {
    const { field, onSave, onClose } = open();
    await userEvent.type(field(), "Mine.{Enter}");
    expect(onSave).toHaveBeenCalledExactlyOnceWith("Mine.");
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it("closes on Save with nothing changed, keeping nothing anew", async () => {
    const { onSave, onClose } = open({ text: "Why eight?" });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onSave).not.toHaveBeenCalled();
  });

  it("stays open, says why, and keeps what was typed when the note could not be kept", async () => {
    const { field, onSave, onClose } = open();
    onSave.mockRejectedValue(new Error("The disk is full."));
    await userEvent.type(field(), "Mine.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe("Mine.");
  });

  it("writes what the reader says after what is already there, for them to read over before saving", async () => {
    const { app, field, onSave } = open({ text: "Why eight?" });
    app.speech.transcribe.mockResolvedValue("Check the appendix.");
    await userEvent.click(screen.getByRole("button", { name: "Voice input" }));
    await userEvent.click(await screen.findByRole("button", { name: "Finish recording" }));
    await waitFor(() => expect(field().value).toBe("Why eight? Check the appendix."));
    expect(document.activeElement).toBe(field());
    expect(onSave).not.toHaveBeenCalled();
  });

  it("says why when voice input could not be used", async () => {
    const { app } = open();
    app.speech.allowMicrophone.mockResolvedValue(false);
    await userEvent.click(screen.getByRole("button", { name: "Voice input" }));
    expect((await screen.findByRole("alert")).textContent).toContain("microphone");
  });

  it("shows the highlight's colour and changes it", async () => {
    const { onColor } = open({ color: "green" });
    expect(screen.getByRole("button", { name: "Green" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Rust" }).getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(screen.getByRole("button", { name: "Purple" }));
    expect(onColor).toHaveBeenCalledExactlyOnceWith("purple");
  });

  it("takes a highlight made before there were colours to be in the first of them", () => {
    open();
    expect(screen.getByRole("button", { name: "Rust" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("offers to ask about the passage and to remove the highlight", async () => {
    const { onAsk, onRemove } = open();
    await userEvent.click(screen.getByRole("button", { name: "Ask" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect([onAsk.mock.calls.length, onRemove.mock.calls.length]).toEqual([1, 1]);
  });
});
