// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Notebook } from "../../src/renderer/src/Notebook";
import { unsavedNotes } from "../../src/renderer/src/left";
import { Reading } from "../../src/renderer/src/reading";
import type { Section } from "../../src/shared/sections";
import type { ExportAs, ExportWhat, Mine, Note, Place, Question, Turn } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

afterEach(() => {
  cleanup();
  localStorage.clear();
});
/** The questions have not been written up, and nothing here asks for it. */
const NO_WRAP_UP = { text: null, coming: null, problem: null, onWrite: () => {}, onStop: () => {} };
const show = (view: string) => userEvent.click(within(screen.getByRole("group", { name: "What the notebook shows" })).getByRole("button", { name: view }));

const box = (page: number, y: number) => [{ page, x: 0.1, y, w: 0.2, h: 0.02 }];
const late: Note = { id: 1, anchor: { page: 7, quote: "made first, lies last" }, boxes: box(7, 0.2), text: "", made: "2026-12-18T09:01:00.000Z" };
const early: Note = { id: 2, anchor: { page: 2, quote: "eight heads" }, boxes: box(2, 0.6), text: "Why eight?", color: "blue", made: "2026-12-18T09:02:00.000Z" };
const whole: Note = { id: 3, anchor: null, boxes: [], text: "Read for the method.", made: "2026-12-18T09:03:00.000Z" };

const asked = (n: number, text: string, more: { page?: number; y?: number; turns?: Partial<Turn>[] } & Partial<Turn> = {}): Question => {
  const { page, y = 0.5, turns = [], ...first } = more;
  const turn = (t: Partial<Turn>, i: number): Turn => ({ question: "", answer: "An answer.", status: "done", provider: "fake", asked: `2026-12-18T09:0${n}:0${i}.000Z`, stands: i === 0 ? { level: 0, under: null, by: "ai" } : { level: 1, under: String(n), by: "ai" }, ...t });
  return { n, anchor: page ? { page, quote: "x" } : null, ...(page ? { boxes: box(page, y) } : {}), turns: [{ question: text, ...first }, ...turns].map(turn) };
};

const edit = () => userEvent.click(screen.getByRole("button", { name: "Edit" }));
const words = (of: ParentNode = document) => [...of.querySelectorAll(".words")].map((p) => p.textContent);

/** The notebook, being read. */
function opened(notes: Note[], questions: Question[] = [], sections: Section[] | null = null, large = false) {
  const on = {
    onAdd: vi.fn(async (text: string, at?: Place): Promise<Note> => ({ id: 99, anchor: null, boxes: [], text, ...(at ? { at } : {}), made: "2026-12-18T09:09:00.000Z" })),
    onSetOut: vi.fn(async (_id: number) => {}),
    onEdit: vi.fn(async (_id: number, _text: string) => {}),
    onRemove: vi.fn(async (_id: number) => {}),
    onReword: vi.fn(async (_id: string, _change: Mine) => {}),
    onSay: vi.fn(async (_id: string, _text: string) => {}),
    onGoTo: vi.fn(),
    onSection: vi.fn(),
    onCopy: vi.fn(async () => {}),
    onExport: vi.fn<(what: ExportWhat, as: ExportAs) => Promise<string | null>>(async () => "Doc, notes.pdf"),
    onOpenQuestion: vi.fn(),
    onClose: vi.fn(),
    onLarge: vi.fn(),
  };
  render(<Notebook wrapUp={NO_WRAP_UP} notes={notes} questions={questions} sections={sections} pages={{}} large={large} place={() => null} {...on} />);
  return on;
}
/** The notebook, being written in. */
async function setup(...of: Parameters<typeof opened>) {
  const on = opened(...of);
  await edit();
  return on;
}
const rows = () => [...document.querySelectorAll<HTMLElement>("li.marked")];
const field = (name: string, within_: HTMLElement = document.body) => within(within_).getByRole("textbox", { name }) as HTMLTextAreaElement;
const SECTIONS: Section[] = [{ title: "Method", page: 2, y: 0.1 }, { title: "Results", page: 5, y: 0.1 }, { title: "Discussion", page: 7, y: 0.1 }];

describe("the notebook", () => {
  it("is there to be read when it is opened: the words alone, with nothing to write in and nothing that waits to be filled in", () => {
    const written: Note = { id: 9, anchor: null, boxes: [], at: { page: 2, y: 0.1 }, text: "How it was done.\nTwice.", made: "2026-12-18T09:04:00.000Z" };
    opened([late, early, whole, written], [asked(1, "Why eight?", { page: 2, y: 0.3, core: { gist: "It did best.", rests: [] }, said: "Eight won", mine: { note: "Look this up." } }), asked(2, "And two?", { page: 7, y: 0.1, answer: "", status: "failed" })], SECTIONS);
    expect(screen.queryAllByRole("textbox")).toEqual([]);
    expect(words()).toEqual(["Read for the method.", "How it was done.\nTwice.", "It did best.", "Eight won", "Look this up.", "Why eight?"]);
    for (const name of ["Remove highlight", "Write about another section", "Done"]) expect(screen.queryByRole("button", { name })).toBeNull();
    // What leads somewhere still does.
    for (const name of ["Method", "1 Why eight?", "made first, lies last"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("has no place for a note on the document until there is one", async () => {
    opened([early]);
    expect(screen.queryByText("Document note")).toBeNull();
    await edit();
    expect(screen.queryByText("Document note")).toBeNull();
    cleanup();
    opened([early, whole]);
    expect(screen.getByText("Document note")).toBeTruthy();
  });

  it("is written in once the reader asks for it, and is read again when they are done, with what they wrote kept", async () => {
    const on = opened([early]);
    await edit();
    await userEvent.type(field("Your note"), " And why not nine?");
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(on.onEdit).toHaveBeenCalledExactlyOnceWith(2, "Why eight? And why not nine?");
    expect(screen.queryAllByRole("textbox")).toEqual([]);
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("shows to a reader what they wrote and could not be kept, and says why it was not", async () => {
    stubApp();
    render(
      <Reading.Provider value={{ id: "d" }}>
        <Notebook wrapUp={NO_WRAP_UP} notes={[early]} questions={[]} onAdd={async () => whole} onSetOut={async () => {}} place={() => null} onEdit={() => Promise.reject(new Error("The disk is full."))} onRemove={async () => {}} onReword={async () => {}} onSay={async () => {}} onSection={() => {}} sections={null} pages={{}} onGoTo={() => {}} onCopy={async () => {}} onExport={async () => null} onOpenQuestion={() => {}} onClose={() => {}} large={false} onLarge={() => {}} />
      </Reading.Provider>,
    );
    await edit();
    await userEvent.type(field("Your note"), " And why not nine?");
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
    expect(words()).toEqual(["Why eight? And why not nine?"]);
  });

  it("can be made large, and small again", async () => {
    const on = opened([early]);
    await userEvent.click(screen.getByRole("button", { name: "Enlarge the notebook" }));
    expect(on.onLarge).toHaveBeenCalledExactlyOnceWith(true);
    cleanup();
    const large = opened([early], [], null, true);
    await userEvent.click(screen.getByRole("button", { name: "Back beside the page" }));
    expect(large.onLarge).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("lists the highlights as they lie in the document, each with its page, its passage and the reader's note", async () => {
    opened([late, early, whole]);
    expect(rows().map((li) => li.querySelector(".where")!.textContent)).toEqual(["p. 2", "p. 7"]);
    expect(rows().map((li) => li.querySelector(".quote")!.textContent)).toEqual(["eight heads", "made first, lies last"]);
    expect(rows().map((li) => words(li))).toEqual([["Why eight?"], []]);
    expect(within(screen.getByRole("group", { name: "What the notebook shows" })).getByRole("button", { name: "Highlights" }).textContent).toBe("Highlights2");
    await edit();
    // A note there is can be changed; where there is none, nothing waits to be filled in.
    expect(field("Your note", rows()[0]!).value).toBe("Why eight?");
    expect(within(rows()[1]!).queryByRole("textbox")).toBeNull();
    expect(within(rows()[1]!).getByRole("button", { name: "Add a note" })).toBeTruthy();
    // Each passage is edged in its highlight's colour; one made before there were colours is in the first.
    expect(rows().map((li) => li.querySelector<HTMLElement>(".passage")!.dataset["color"])).toEqual(["blue", "rust"]);
  });

  it("says how a notebook is begun when there is nothing in it, and offers nothing to copy or export then", async () => {
    await setup([]);
    expect(screen.getByText("Your questions are listed here as you ask them.")).toBeTruthy();
    expect(screen.getByText("Select a passage on the page and choose Highlight.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy as Markdown" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });

  it("has the questions and the highlights together under the sections of the text, and goes to a section", async () => {
    const on = opened([late, early], [asked(1, "Who wrote it?", { page: 7, y: 0.1 }), asked(2, "Why eight?", { page: 2, y: 0.3, turns: [{ question: "Would four do?" }] })], SECTIONS);
    const parts = screen.getAllByRole("region").filter((r) => r.classList.contains("part"));
    expect(parts.map((p) => [p.getAttribute("aria-label"), ...[...p.querySelectorAll(".ask, .quote")].map((e) => e.textContent)])).toEqual([
      ["Method", "2Why eight?", "3Would four do?", "eight heads"],
      ["Discussion", "1Who wrote it?", "made first, lies last"],
    ]);
    await userEvent.click(screen.getByRole("button", { name: "Method" }));
    expect(on.onSection).toHaveBeenCalledExactlyOnceWith(SECTIONS[0]);
  });

  it("changes what was written at a place in the document, and takes it away when it is emptied", async () => {
    const written: Note = { id: 9, anchor: null, boxes: [], at: { page: 2, y: 0.1 }, text: "How it was done.", made: "2026-12-18T09:04:00.000Z" };
    const on = await setup([late, early, written], [], SECTIONS);
    const its = () => field("Your note", screen.getByRole("region", { name: "Method" }).querySelector("li.jotted") as HTMLElement);
    expect(its().value).toBe("How it was done.");
    await userEvent.type(its(), " Twice.");
    await userEvent.tab();
    expect(on.onEdit).toHaveBeenCalledExactlyOnceWith(9, "How it was done. Twice.");
    await userEvent.clear(its());
    await userEvent.tab();
    expect(on.onRemove).toHaveBeenCalledExactlyOnceWith(9);
    // The sections with nothing in them are not laid out to be filled in.
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    expect(on.onAdd).not.toHaveBeenCalled();
  });

  it("has what was asked about an answer under it, and opens the one chosen at its place", async () => {
    const on = opened([], [asked(1, "What is a head?", { page: 7, turns: [{ question: "Would four do?" }, { question: "And two?", stands: { level: 2, under: "1.1", by: "ai" } }] })]);
    const [first, second, third] = [...document.querySelectorAll<HTMLElement>("li.question")];
    expect([first!.contains(second!), second!.contains(third!)]).toEqual([true, true]);
    await userEvent.click(screen.getByRole("button", { name: "3 And two?" }));
    expect(on.onOpenQuestion).toHaveBeenCalledExactlyOnceWith(1, 2);
  });

  it("gives under each question what its answer comes to, its beginning where that is not known, and what put it right since", async () => {
    opened([], [asked(1, "What is a head?", { core: { gist: "One of several parallel attention functions", rests: [] }, turns: [{ question: "Surely not?", core: { gist: "Right, it is two.", rests: [], corrects: "1" } }] }), asked(2, "Why eight?", { answer: "It did best of those that were tried. Others came close." }), asked(3, "Never answered?", { answer: "", status: "failed" })]);
    expect(words()).toEqual(["One of several parallel attention functions.", "Right, it is two.", "It did best of those that were tried."]);
    expect(screen.getByText("Corrected in 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "4 Never answered?" })).toBeTruthy();
  });

  it("lets the reader change the answer in short, and go back to the one there was by emptying it", async () => {
    const core = { gist: "One of several.", rests: [] };
    const on = await setup([], [asked(1, "What is a head?", { core })]);
    await userEvent.type(field("Answer in short"), " Each looks elsewhere.{Enter}");
    expect(on.onReword).toHaveBeenCalledExactlyOnceWith("1", { gist: "One of several. Each looks elsewhere." });
    cleanup();
    const again = await setup([], [asked(1, "What is a head?", { core, mine: { gist: "My own." } })]);
    expect(field("Answer in short").value).toBe("My own.");
    expect(field("Answer in short").closest("[data-mine]")).toBeTruthy();
    await userEvent.clear(field("Answer in short"));
    await userEvent.tab();
    expect(again.onReword).toHaveBeenCalledExactlyOnceWith("1", { gist: "" });
    cleanup();
    // Nothing of theirs to take away: it is there again.
    const third = await setup([], [asked(1, "What is a head?", { core })]);
    await userEvent.clear(field("Answer in short"));
    await userEvent.tab();
    expect(field("Answer in short").value).toBe("One of several.");
    expect(third.onReword).not.toHaveBeenCalled();
  });

  it("lets the reader put a question otherwise, where it stands", async () => {
    const on = await setup([], [asked(1, "So what is it, if I may ask, that is called a head here?", { core: { gist: "", rests: [], short: "What is a head?" } })]);
    expect(field("Question").value).toBe("What is a head?");
    await userEvent.clear(field("Question"));
    await userEvent.type(field("Question"), "Head?{Enter}");
    expect(on.onReword).toHaveBeenCalledExactlyOnceWith("1", { question: "Head?" });
    cleanup();
    // Emptied, it is as it was before they changed it.
    const again = await setup([], [asked(1, "What is a head?", { mine: { question: "Head?" } })]);
    await userEvent.clear(field("Question"));
    await userEvent.type(field("Question"), "{Enter}");
    expect(again.onReword).toHaveBeenCalledExactlyOnceWith("1", { question: "" });
  });

  it("has a place for a note on each question, in as many lines as the reader likes", async () => {
    const on = await setup([], [asked(1, "What is a head?", { mine: { note: "Look this up." } })]);
    await userEvent.type(field("Your note"), "{Enter}Then ask again.");
    expect(on.onReword).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(on.onReword).toHaveBeenCalledExactlyOnceWith("1", { note: "Look this up.\nThen ask again." });
  });

  it("has what the reader said of an answer in their own words beneath the answer in short, to be changed there", async () => {
    const on = await setup([], [asked(1, "Why divide?", { core: { gist: "Large sums flatten it.", rests: [] }, said: "Sums get big, so we divide" }), asked(2, "Wrong?", { said: "No.", remark: { is: "differs", text: "It is." } })]);
    expect([...document.querySelectorAll(".own")].map((o) => o.textContent)).toEqual(["In your words:Sums get big, so we divide", "In your words:No."]);
    await userEvent.type(screen.getAllByRole("textbox", { name: "In your own words" })[0]!, ", by its root{Enter}");
    expect(on.onSay).toHaveBeenCalledExactlyOnceWith("1", "Sums get big, so we divide, by its root");
  });

  it("shows a marked word in the sentence it stands in", async () => {
    await setup([{ ...early, anchor: { page: 2, quote: "crumb" }, sentence: "After a day the crumb gets firm." }]);
    const passage = rows()[0]!.querySelector(".passage")!;
    expect(passage.textContent).toBe("After a day the crumb gets firm.");
    expect(passage.querySelector(".quote")!.textContent).toBe("crumb");
  });

  it("shows everything at first, or the questions or the highlights alone, and the one looked at last again", async () => {
    const both = [asked(1, "What is a head?", { page: 7 })];
    const there = () => [document.querySelectorAll("li.question").length, rows().length];
    await setup([early], both);
    expect(there()).toEqual([1, 1]);
    await show("Highlights");
    expect(there()).toEqual([0, 1]);
    cleanup();
    await setup([early], both);
    expect(there()).toEqual([0, 1]);
    await show("Questions");
    expect(there()).toEqual([1, 0]);
    cleanup();
    // An empty one says how it is filled.
    await setup([early], []);
    expect(screen.getByText("Your questions are listed here as you ask them.")).toBeTruthy();
    await show("Everything");
    expect(there()).toEqual([0, 1]);
  });

  it("offers the highlights alone for export where there are some", async () => {
    const on = await setup([early], [asked(1, "What is a head?", { page: 7 })]);
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    await userEvent.click(within(screen.getByRole("group", { name: "What to export" })).getByRole("button", { name: "Highlights" }));
    await userEvent.click(screen.getByRole("button", { name: "Save as PDF" }));
    expect(on.onExport).toHaveBeenLastCalledWith("highlights", "pdf");
  });

  it("can be closed", async () => {
    const on = await setup([]);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(on.onClose).toHaveBeenCalledOnce();
  });

  it("goes to a highlight's passage on the page", async () => {
    const on = await setup([late, early]);
    await userEvent.click(screen.getByRole("button", { name: /eight heads/ }));
    expect(on.onGoTo).toHaveBeenCalledExactlyOnceWith(early);
  });

  it("changes the note on a highlight, and removes a highlight", async () => {
    const on = await setup([late, early]);
    await userEvent.click(within(rows()[1]!).getByRole("button", { name: "Add a note" }));
    await userEvent.type(within(rows()[1]!).getByRole("textbox"), "Come back to this.{Escape}");
    expect(on.onEdit).toHaveBeenCalledExactlyOnceWith(1, "Come back to this.");
    await userEvent.click(within(rows()[0]!).getByRole("button", { name: "Remove highlight" }));
    expect(on.onRemove).toHaveBeenCalledExactlyOnceWith(2);
  });

  it("keeps a note on the whole document: changed while the notebook is edited, gone when emptied", async () => {
    const again = await setup([early, whole]);
    const field = within(document.querySelector(".whole") as HTMLElement).getByRole("textbox", { name: "Your note" }) as HTMLTextAreaElement;
    expect(field.value).toBe("Read for the method.");
    await userEvent.type(field, " Twice.{Escape}");
    expect(again.onEdit).toHaveBeenCalledExactlyOnceWith(3, "Read for the method. Twice.");
    await userEvent.clear(field);
    await userEvent.tab();
    expect(again.onRemove).toHaveBeenCalledExactlyOnceWith(3);
    expect(again.onAdd).not.toHaveBeenCalled();
  });

  it("exports everything as a PDF, or a summary, or Markdown, as the reader chooses, and says what it was saved as", async () => {
    const on = await setup([], [asked(1, "What is a head?", { page: 7 })]); // questions alone are worth taking along
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    await userEvent.click(screen.getByRole("button", { name: "Save as PDF" }));
    expect(on.onExport).toHaveBeenLastCalledWith("notes", "pdf");
    expect((await screen.findByRole("status")).textContent).toBe("Saved as “Doc, notes.pdf”.");
    stubApp();
    await userEvent.click(screen.getByRole("button", { name: "Show the file" }));
    expect(window.app.outside.showSaved).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Summary" }));
    expect(screen.queryByRole("status")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Markdown" }));
    await userEvent.click(screen.getByRole("button", { name: "Save as Markdown" }));
    expect(on.onExport).toHaveBeenLastCalledWith("summary", "markdown");
  });

  it("says nothing when the reader cancels an export, and why when it could not be saved", async () => {
    const on = await setup([whole]);
    on.onExport.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("The disk is full."));
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    await userEvent.click(screen.getByRole("button", { name: "Save as PDF" }));
    expect(screen.queryByRole("status")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Save as PDF" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
  });

  it("has what was typed again when it could not be kept, or the app was gone before it was, until it is kept", async () => {
    const book = (onEdit: (id: number, text: string) => Promise<void>) =>
      render(
        <Reading.Provider value={{ id: "d" }}>
          <Notebook wrapUp={NO_WRAP_UP} notes={[early]} questions={[]} onAdd={async () => whole} onSetOut={async () => {}} place={() => null} onEdit={onEdit} onRemove={async () => {}} onReword={async () => {}} onSay={async () => {}} onSection={() => {}} sections={null} pages={{}} onGoTo={() => {}} onCopy={async () => {}} onExport={async () => null} onOpenQuestion={() => {}} onClose={() => {}} large={false} onLarge={() => {}} />
        </Reading.Provider>,
      );
    const field = () => screen.getByRole("textbox", { name: "Your note" }) as HTMLTextAreaElement;
    const first = book(() => Promise.reject(new Error("disk full")));
    await edit();
    await userEvent.type(field(), " And why not nine?");
    expect(unsavedNotes("d")).toEqual({ 2: "Why eight? And why not nine?" });
    first.unmount();
    const onEdit = vi.fn(async (_id: number, _text: string) => {});
    book(onEdit);
    expect(words()).toEqual(["Why eight? And why not nine?"]);
    await edit();
    expect(field().value).toBe("Why eight? And why not nine?");
    await userEvent.type(field(), "{Escape}");
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(2, "Why eight? And why not nine?");
    await waitFor(() => expect(unsavedNotes("d")).toEqual({}));
  });

  it("keeps what is typed while the words before it are being kept", async () => {
    let done!: () => void;
    const onEdit = vi.fn(async (_id: number, _text: string) => new Promise<void>((r) => (done = r)));
    const at = (text: string) => <Notebook wrapUp={NO_WRAP_UP} notes={[{ ...early, text }]} questions={[]} onAdd={async () => whole} onSetOut={async () => {}} place={() => null} onEdit={onEdit} onRemove={async () => {}} onReword={async () => {}} onSay={async () => {}} onSection={() => {}} sections={null} pages={{}} onGoTo={() => {}} onCopy={async () => {}} onExport={async () => null} onOpenQuestion={() => {}} onClose={() => {}} large={false} onLarge={() => {}} />;
    const view = render(at("Why eight?"));
    await edit();
    const field = () => screen.getByRole("textbox", { name: "Your note" }) as HTMLTextAreaElement;
    await userEvent.type(field(), " First.{Escape}");
    await userEvent.type(field(), " And more.");
    done();
    view.rerender(at("Why eight? First."));
    expect(field().value).toBe("Why eight? First. And more.");
    await userEvent.type(field(), "{Escape}");
    expect(onEdit).toHaveBeenLastCalledWith(2, "Why eight? First. And more.");
  });

  it("copies the notebook, and says that it did", async () => {
    const on = await setup([whole]);
    await userEvent.click(screen.getByRole("button", { name: "Copy as Markdown" }));
    expect(on.onCopy).toHaveBeenCalledOnce();
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("says why when the notebook could not be copied", async () => {
    const on = await setup([whole]);
    on.onCopy.mockRejectedValueOnce(new Error("The clipboard is not there."));
    await userEvent.click(screen.getByRole("button", { name: "Copy as Markdown" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The clipboard is not there.");
  });
});
