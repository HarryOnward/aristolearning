// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Library } from "../../src/renderer/src/Library";
import type { CollectionSummary, DocSummary, Topic, TopicsView } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

let app: ReturnType<typeof stubApp>["app"];
const doc = (id: string, title: string, over: Partial<DocSummary> = {}): DocSummary => ({ id, title, added: "2026-12-18T09:30:00.000Z", questions: 0, pages: 15, ...over });
/** Three documents, in no folder. */
const a = doc("a", "First paper");
const b = doc("b", "Second paper");
const c = doc("c", "Third paper");
/** A library with folders; d0 is the newest. */
const all: DocSummary[] = Array.from({ length: 16 }, (_, i) => doc(`d${i}`, `Title ${i}`, { file: `file-${i}.pdf`, added: `2026-12-${String(20 - i).padStart(2, "0")}T10:00:00.000Z` }));
const few = all.slice(0, 6);
/** A folder the reader made, and one the AI made. */
const mine: Topic = { id: "t1", name: "Reading group", docs: ["d1", "d2"], cover: 1, hand: true };
const money: Topic = { id: "t2", name: "Money", docs: ["d3", "d4"], cover: 5 };
const view = (over: Partial<TopicsView> = {}): TopicsView => ({ on: true, topics: [money, mine], left: 0, ...over });
const col = (over: Partial<CollectionSummary>): CollectionSummary => ({ id: "c9", title: "Two of them", added: "2026-12-19T09:30:00.000Z", docs: 2, books: ["c", "a"], questions: 0, ...over });
const onOpen = vi.fn();
const onOpenCollection = vi.fn();

function Shown({ at = null }: { at?: string | null }) {
  const [topic, setTopic] = useState<string | null>(at);
  return <Library topic={topic} onTopic={setTopic} answers="Claude" onOpen={onOpen} onOpenCollection={onOpenCollection} />;
}
/** The three documents and no folder; or the six, with the two folders. */
const flat = () => app.library.list.mockResolvedValue([a, b, c]);
const foldered = (docs = few, now = view()) => {
  app.library.list.mockResolvedValue(docs);
  app.topics.get.mockResolvedValue(now);
};
const select = () => screen.findByRole("button", { name: "Select" });
const begin = async () => userEvent.click(await select());
/** What Select says while documents are ticked, where it stood. */
const leave = () => within(document.querySelector<HTMLElement>(".find")!).getByRole("button", { name: "Cancel" });
/** What stands at the end of the title's line while documents are ticked. */
const tools = () => screen.getByRole("group", { name: "Select" });
const tool = (name: string) => within(tools()).getByRole<HTMLButtonElement>("button", { name });
const box = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const tick = (name: string) => userEvent.click(box(name));
const boxes = () => screen.queryAllByRole("checkbox").map((b) => b.getAttribute("aria-label"));
const headings = () => screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

beforeEach(() => {
  ({ app } = stubApp());
  onOpen.mockClear();
  onOpenCollection.mockClear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Select, beside the find box", () => {
  it("is not left by Escape pressed in something that lies over the library", async () => {
    flat();
    render(<Shown />);
    await begin();
    // A panel of the bar, say: it is no part of the library's sheet, and its Escape is its own.
    const over = document.createElement("button");
    document.body.append(over);
    over.focus();
    await userEvent.keyboard("{Escape}");
    expect(tools()).toBeTruthy();
    // With the keyboard on nothing in particular, the same key leaves.
    over.remove();
    expect(document.activeElement).toBe(document.body);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Select" })).toBeNull();
  });

  it("is offered beside the find box once two documents can be read", async () => {
    app.library.list.mockResolvedValue([a, doc("x", "Torn", { broken: "The record file is not valid JSON." })]);
    render(<Shown />);
    await screen.findByText("First paper");
    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    cleanup();
    app.library.list.mockResolvedValue([a, b]);
    render(<Shown />);
    const button = await select();
    expect(button.closest(".find")).toBeTruthy();
    // It is no switch that stays pressed: once pressed it says how to leave.
    expect(button.hasAttribute("aria-pressed")).toBe(false);
    // The top right only adds.
    expect(screen.queryByRole("button", { name: "New collection" })).toBeNull();
    expect([...document.querySelectorAll("header .tools button")].map((b) => b.textContent)).toEqual(["Add link", "Add file"]);
  });

  it("shows how many are ticked and what can be done with them where the buttons were, and keeps the height of the title's line", async () => {
    const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 72 });
    try {
      flat();
      render(<Shown />);
      await begin();
      // What began the ticking says Cancel now, in the same place, and keeps the room of both words: the find box does not move.
      expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
      expect(leave().className).toBe("quiet sel");
      expect([...leave().children].map((w) => [w.textContent, w.getAttribute("aria-hidden")])).toEqual([["Select", "true"], ["Cancel", null]]);
      // The title's line keeps the height it had, whatever stands in it now.
      expect(tools().closest("header")!.style.minHeight).toBe("72px");
      expect(tools().closest("header")!.hasAttribute("data-selecting")).toBe(true);
      expect(tools().textContent).toContain("0 chosen");
      // With no folder there is nowhere to move them, and no button for it.
      expect(within(tools()).queryByRole("button", { name: "Move" })).toBeNull();
      expect(tool("Ask these together").disabled).toBe(true);
      expect(screen.queryByRole("button", { name: "Add file" })).toBeNull();
      // No line of its own under the title: the find box stays where it was.
      expect(document.querySelector(".picking")).toBeNull();
      expect(screen.queryByText("Choose the documents to ask together.")).toBeNull();
      expect(boxes()).toEqual(["First paper", "Second paper", "Third paper"]);
      await tick("Third paper");
      expect(tools().textContent).toContain("1 chosen");
      expect(tool("Ask these together").disabled).toBe(true);
      await tick("First paper");
      expect(tools().textContent).toContain("2 chosen");
      expect(tool("Ask these together").disabled).toBe(false);
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", was);
    }
  });

  it("is left by Cancel, which stands where Select did, by Escape, and by going elsewhere in the library, and keeps no ticks", async () => {
    flat();
    render(<Shown />);
    await begin();
    await tick("First paper");
    await userEvent.click(leave());
    expect(boxes()).toEqual([]);
    expect([...(await select()).children].map((w) => [w.textContent, w.getAttribute("aria-hidden")])).toEqual([["Select", null], ["Cancel", "true"]]);
    expect(screen.getByRole("button", { name: "Add file" })).toBeTruthy();
    expect(tools).toThrow();
    await begin();
    expect(tools().textContent).toContain("0 chosen");
    await tick("Second paper");
    await userEvent.keyboard("{Escape}");
    expect(boxes()).toEqual([]);
    // The keyboard is where Select was begun.
    await waitFor(async () => expect(document.activeElement).toBe(await select()));
    expect(app.collection.create).not.toHaveBeenCalled();
    cleanup();
    foldered();
    render(<Shown at="t1" />);
    await begin();
    await tick("Title 1");
    expect(heading()).toBe("Library/Reading group");
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(heading()).toBe("Library");
    expect(boxes()).toEqual([]);
    expect(await select()).toBeTruthy();
  });

  it("lists folders as rows with a box that ticks all that is in them, and opens them out where they stand", async () => {
    foldered(all);
    app.collection.list.mockResolvedValue([col({ books: ["d0", "d5"] })]);
    render(<Shown />);
    await screen.findByRole("heading", { name: "Recent" });
    expect(headings()).toEqual(["Recent", "Collections", "Folders", "Documents"]);
    expect(screen.getByRole("button", { name: "All documents, 16 documents" })).toBeTruthy();
    await begin();
    // Only what can be ticked is listed.
    expect(headings()).toEqual(["Folders", "Documents"]);
    expect(screen.queryByRole("button", { name: "All documents, 16 documents" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop AI sorting" })).toBeNull();
    expect(boxes()).toEqual(["Money", "Reading group", "Title 0", ...all.slice(5).map((d) => d.title)]);
    await tick("Reading group");
    expect(tools().textContent).toContain("2 chosen");
    expect(box("Reading group").checked).toBe(true);
    const row = screen.getByRole("button", { name: "Reading group, 2 documents" });
    // A folder's row has its shelf here as in the library.
    expect([...row.querySelectorAll(".shelf i")].map((book) => book.className)).toEqual(["cover-1", "cover-1 lift-2", "cover-1 lift-1"]);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(row);
    // It is opened out where it stands: the reader is still at the library's top.
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(heading()).toBe("Library");
    expect(boxes().slice(0, 5)).toEqual(["Money", "Reading group", "Title 1", "Title 2", "Title 0"]);
    expect(box("Title 1").checked).toBe(true);
    expect(box("Title 2").checked).toBe(true);
    expect(box("Title 1").closest("li")!.className).toContain("inside");
    await tick("Title 1");
    expect(box("Reading group").indeterminate).toBe(true);
    expect(box("Reading group").checked).toBe(false);
    expect(tools().textContent).toContain("1 chosen");
    await tick("Reading group");
    expect(box("Reading group").indeterminate).toBe(false);
    expect(box("Reading group").checked).toBe(true);
    expect(tools().textContent).toContain("2 chosen");
    await tick("Reading group");
    expect(tools().textContent).toContain("0 chosen");
    expect(box("Title 2").checked).toBe(false);
    // Closed again, it keeps what was ticked in it.
    await tick("Title 2");
    await userEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("checkbox", { name: "Title 2" })).toBeNull();
    expect(tools().textContent).toContain("1 chosen");
    expect(box("Reading group").indeterminate).toBe(true);
  });

  it("does not ask about the AI's sorting while documents are ticked", async () => {
    foldered(all, view({ on: null, topics: [mine], left: 14 }));
    render(<Shown />);
    expect(await screen.findByRole("group", { name: "Let the AI sort" })).toBeTruthy();
    await begin();
    expect(screen.queryByRole("group", { name: "Let the AI sort" })).toBeNull();
    expect(boxes().slice(0, 2)).toEqual(["Reading group", "Title 0"]);
  });

  it("asks the ticked documents together, in the library's order, and makes no collection twice", async () => {
    flat();
    render(<Shown />);
    await begin();
    await tick("Third paper");
    await tick("First paper");
    await userEvent.click(tool("Ask these together"));
    // In the order they stand in the library, not the order they were ticked in.
    expect(app.collection.create).toHaveBeenCalledExactlyOnceWith("", ["a", "c"]);
    await waitFor(() => expect(onOpenCollection).toHaveBeenCalledExactlyOnceWith("c1"));
    expect(onOpen).not.toHaveBeenCalled();
    // Select is left once that is done.
    await waitFor(() => expect(boxes()).toEqual([]));
    cleanup();
    app.collection.create.mockClear();
    onOpenCollection.mockClear();
    app.collection.list.mockResolvedValue([col({})]);
    render(<Shown />);
    await begin();
    await tick("First paper");
    await tick("Third paper");
    await userEvent.click(tool("Ask these together"));
    await waitFor(() => expect(onOpenCollection).toHaveBeenCalledExactlyOnceWith("c9"));
    expect(app.collection.create).not.toHaveBeenCalled();
  });

  it("gives the collection the folder's name when what is ticked is all of one folder", async () => {
    foldered();
    render(<Shown />);
    await begin();
    await tick("Reading group");
    await userEvent.click(tool("Ask these together"));
    expect(app.collection.create).toHaveBeenCalledExactlyOnceWith("Reading group", ["d1", "d2"]);
    cleanup();
    app.collection.create.mockClear();
    render(<Shown />);
    await begin();
    await tick("Reading group");
    await tick("Title 0");
    await userEvent.click(tool("Ask these together"));
    expect(app.collection.create).toHaveBeenCalledExactlyOnceWith("", ["d0", "d1", "d2"]);
  });

  it("says what went wrong when the collection could not be made, and keeps the ticks", async () => {
    flat();
    app.collection.create.mockRejectedValue(new Error("disk full"));
    render(<Shown />);
    await begin();
    await tick("First paper");
    await tick("Second paper");
    await userEvent.click(tool("Ask these together"));
    expect((await screen.findByRole("alert")).textContent).toBe("disk full");
    expect(onOpenCollection).not.toHaveBeenCalled();
    expect(tools().textContent).toContain("2 chosen");
    expect(box("First paper").checked).toBe(true);
    await waitFor(() => expect(tool("Ask these together").disabled).toBe(false));
  });

  it("asks where to move them in place of the two buttons, and moves them all", async () => {
    foldered();
    render(<Shown />);
    await begin();
    expect(tool("Move").disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Reading group, 2 documents" }));
    await tick("Title 1");
    await tick("Title 0");
    expect(tool("Move").disabled).toBe(false);
    await userEvent.click(tool("Move"));
    const asked = () => screen.getByRole("group", { name: "Move" });
    expect(asked().closest("header")).toBeTruthy();
    const list = () => within(asked()).getByRole<HTMLSelectElement>("combobox", { name: "Folder" });
    // Only folders there are: none is made by moving.
    expect([...list().options].map((o) => o.textContent)).toEqual(["Choose a folder", "Library", "Money", "Reading group"]);
    expect(document.activeElement).toBe(list());
    expect(within(asked()).getByRole<HTMLButtonElement>("button", { name: "Move" }).disabled).toBe(true);
    // How many is not said again: what is ticked is seen in the list below.
    expect(screen.queryByText(/chosen/)).toBeNull();
    expect(tools).toThrow();
    // Given up, the two buttons are back with what was ticked, and the keyboard on the one that asked.
    await userEvent.click(within(asked()).getByRole("button", { name: "Cancel" }));
    expect(tools().textContent).toContain("2 chosen");
    await waitFor(() => expect(document.activeElement).toBe(tool("Move")));
    await userEvent.click(tool("Move"));
    await userEvent.selectOptions(list(), "Money");
    await userEvent.click(within(asked()).getByRole("button", { name: "Move" }));
    expect(app.topics.move).toHaveBeenCalledExactlyOnceWith(["d0", "d1"], { id: "t2" });
    // Select is left once they are moved.
    await waitFor(() => expect(boxes()).toEqual([]));
    expect(await select()).toBeTruthy();
  });

  it("moves them only where the list says: what was chosen no longer counts once it is not offered", async () => {
    foldered();
    render(<Shown />);
    await begin();
    await userEvent.click(screen.getByRole("button", { name: "Reading group, 2 documents" }));
    await tick("Title 1");
    await tick("Title 0");
    await userEvent.click(tool("Move"));
    const asked = () => screen.getByRole("group", { name: "Move" });
    const list = () => within(asked()).getByRole<HTMLSelectElement>("combobox", { name: "Folder" });
    const stands = () => [[...list().options].map((o) => o.textContent), list().selectedOptions[0]?.textContent, within(asked()).getByRole<HTMLButtonElement>("button", { name: "Move" }).disabled];
    // "Library" is chosen; then the one that was in a folder is unticked, and there is none to take the other out of.
    await userEvent.selectOptions(list(), "Library");
    await tick("Title 1");
    expect(stands()).toEqual([["Choose a folder", "Money", "Reading group"], "Choose a folder", true]);
    fireEvent.submit(asked());
    // With nothing chosen it is untouched again, and put away by a press elsewhere.
    await tick("Title 1");
    expect(screen.queryByRole("group", { name: "Move" })).toBeNull();
    // The same for a folder that by now holds all that is ticked.
    await userEvent.click(tool("Move"));
    await userEvent.selectOptions(list(), "Reading group");
    await tick("Title 0");
    expect(stands()).toEqual([["Choose a folder", "Library", "Money"], "Choose a folder", true]);
    fireEvent.submit(asked());
    expect(app.topics.move).not.toHaveBeenCalled();
    // What is chosen and still offered is kept through the ticking.
    await userEvent.selectOptions(list(), "Money");
    await tick("Title 0");
    expect(stands()).toEqual([["Choose a folder", "Library", "Money", "Reading group"], "Money", false]);
  });

  it("takes them out of their folders, and offers no folder that holds them all already", async () => {
    foldered();
    render(<Shown />);
    await begin();
    await tick("Reading group");
    await userEvent.click(tool("Move"));
    const asked = () => screen.getByRole("group", { name: "Move" });
    const list = () => within(asked()).getByRole<HTMLSelectElement>("combobox", { name: "Folder" });
    expect([...list().options].map((o) => o.textContent)).toEqual(["Choose a folder", "Library", "Money"]);
    await userEvent.click(within(asked()).getByRole("button", { name: "Cancel" }));
    await tick("Reading group");
    await tick("Money");
    await userEvent.click(tool("Move"));
    await userEvent.selectOptions(list(), "Library");
    await userEvent.click(within(asked()).getByRole("button", { name: "Move" }));
    expect(app.topics.move).toHaveBeenCalledExactlyOnceWith(["d3", "d4"], null);
  });

  it("puts the question where to move them away at Escape before Escape leaves Select", async () => {
    foldered();
    render(<Shown />);
    await begin();
    await tick("Title 0");
    await userEvent.click(tool("Move"));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Money");
    await userEvent.keyboard("{Escape}");
    // The question goes first, and what was ticked stays.
    expect(tools().textContent).toContain("1 chosen");
    expect(box("Title 0").checked).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(tool("Move")));
    await userEvent.keyboard("{Escape}");
    expect(boxes()).toEqual([]);
    expect(app.topics.move).not.toHaveBeenCalled();
  });

  it("makes a folder while documents are ticked, in the first row of the folders, and keeps the ticks", async () => {
    flat();
    render(<Shown />);
    await begin();
    await tick("First paper");
    // Escape puts the name away before it leaves Select: what was ticked stays.
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Name of the new folder" }), "Fri{Escape}");
    expect(screen.queryByRole("group", { name: "New folder" })).toBeNull();
    expect(tools().textContent).toContain("1 chosen");
    expect(box("First paper").checked).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    const asked = screen.getByRole("group", { name: "New folder" });
    expect(asked.closest("ul")!.getAttribute("aria-label")).toBe("Folders");
    expect(headings()).toEqual(["Folders", "Documents"]);
    const made = view({ on: null, topics: [{ id: "t5", name: "Friday", docs: [], cover: 2, hand: true }] });
    app.topics.create.mockResolvedValue(made);
    await userEvent.type(within(asked).getByRole("textbox", { name: "Name of the new folder" }), "Friday{Enter}");
    expect(app.topics.create).toHaveBeenCalledExactlyOnceWith("Friday");
    // The new folder has nothing to tick, and what was ticked can now be moved to it.
    await waitFor(() => expect(box("Friday").disabled).toBe(true));
    expect(box("First paper").checked).toBe(true);
    await userEvent.click(tool("Move"));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Friday");
    await userEvent.click(within(screen.getByRole("group", { name: "Move" })).getByRole("button", { name: "Move" }));
    expect(app.topics.move).toHaveBeenCalledExactlyOnceWith(["a"], { id: "t5" });
  });

  it("says why they could not be moved, and keeps the question and the ticks", async () => {
    foldered();
    app.topics.move.mockRejectedValue(new Error("The library folder cannot be written to."));
    render(<Shown />);
    await begin();
    await tick("Title 0");
    await userEvent.click(tool("Move"));
    const asked = screen.getByRole("group", { name: "Move" });
    await userEvent.selectOptions(within(asked).getByRole("combobox", { name: "Folder" }), "Money");
    await userEvent.click(within(asked).getByRole("button", { name: "Move" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The library folder cannot be written to.");
    expect(screen.getByRole("group", { name: "Move" })).toBeTruthy();
    expect(box("Title 0").checked).toBe(true);
  });

  it("asks no longer where to move them once nothing is ticked", async () => {
    foldered();
    render(<Shown />);
    await begin();
    await tick("Title 0");
    await userEvent.click(tool("Move"));
    // A folder is chosen: a press elsewhere no longer puts the question away.
    await userEvent.selectOptions(within(screen.getByRole("group", { name: "Move" })).getByRole("combobox", { name: "Folder" }), "Money");
    await tick("Title 5");
    expect(screen.getByRole("group", { name: "Move" })).toBeTruthy();
    await tick("Title 0");
    await tick("Title 5");
    expect(screen.queryByRole("group", { name: "Move" })).toBeNull();
    expect(tools().textContent).toContain("0 chosen");
    // It is asked again only when the reader asks.
    await tick("Title 0");
    expect(screen.queryByRole("group", { name: "Move" })).toBeNull();
    expect(tools().textContent).toContain("1 chosen");
    expect(app.topics.move).not.toHaveBeenCalled();
  });

  it("gives a document that cannot be read no box, and a folder's box does not count it", async () => {
    foldered(few.map((d) => (d.id === "d2" ? { ...d, broken: "The record file is not valid JSON." } : d)));
    render(<Shown />);
    await begin();
    await tick("Reading group");
    expect(tools().textContent).toContain("1 chosen");
    expect(box("Reading group").checked).toBe(true);
    expect(box("Reading group").indeterminate).toBe(false);
    // The row still says how many are in it.
    await userEvent.click(screen.getByRole("button", { name: "Reading group, 2 documents" }));
    expect(screen.getByText("Title 2").closest("li")!.textContent).toContain("The record file is not valid JSON.");
    expect(screen.queryByRole("checkbox", { name: "Title 2" })).toBeNull();
    expect(tool("Ask these together").disabled).toBe(true);
    // One that can be read and one from elsewhere are not that folder: the collection is not given its name.
    await tick("Title 0");
    await userEvent.click(tool("Ask these together"));
    expect(app.collection.create).toHaveBeenCalledExactlyOnceWith("", ["d0", "d1"]);
  });

  it("ticks within an open folder, and among all documents", async () => {
    foldered();
    render(<Shown at="t1" />);
    expect(await screen.findByRole("button", { name: "Ask these together" })).toBeTruthy();
    await begin();
    expect(heading()).toBe("Library/Reading group");
    expect(boxes()).toEqual(["Title 1", "Title 2"]);
    expect(document.querySelector(".topics")).toBeNull();
    // The folder's own button gives way to the one for what is ticked.
    expect(screen.getAllByRole("button", { name: "Ask these together" })).toHaveLength(1);
    expect(tool("Ask these together").disabled).toBe(true);
    await tick("Title 2");
    await tick("Title 1");
    await userEvent.click(tool("Ask these together"));
    expect(app.collection.create).toHaveBeenCalledExactlyOnceWith("Reading group", ["d1", "d2"]);
    cleanup();
    foldered(all);
    render(<Shown at="all" />);
    await begin();
    expect(heading()).toBe("Library/All documents");
    expect(boxes()).toEqual(all.map((d) => d.title));
    expect(document.querySelector(".topics")).toBeNull();
  });

  it("keeps the ticks while something is looked for, and opens nothing at Enter", async () => {
    foldered();
    app.library.search.mockImplementation(async (words) => (words === "title 3" ? [{ id: "d3", inTitle: true }] : words === "title 0" ? [{ id: "d0", inTitle: true }] : []));
    render(<Shown />);
    await begin();
    await tick("Title 0");
    const find = screen.getByRole("searchbox", { name: "Find" });
    await userEvent.type(find, "title 3");
    // What was found is listed flat, with its box, wherever it is filed.
    await waitFor(() => expect(boxes()).toEqual(["Title 3"]));
    expect(tools().textContent).toContain("1 chosen");
    await userEvent.keyboard("{Enter}");
    expect(onOpen).not.toHaveBeenCalled();
    await tick("Title 3");
    expect(tools().textContent).toContain("2 chosen");
    // A folder found by its name has its box too, and is opened out where it stands.
    await userEvent.clear(find);
    await userEvent.type(find, "money");
    await waitFor(() => expect(boxes()).toEqual(["Money"]));
    expect(box("Money").indeterminate).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Money, 2 documents" }));
    expect(boxes()).toEqual(["Money", "Title 3", "Title 4"]);
    expect(box("Title 3").checked).toBe(true);
    // Escape in the find box clears what was typed, and Select is not left.
    find.focus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(boxes()).toContain("Title 0"));
    expect((find as HTMLInputElement).value).toBe("");
    expect(tools().textContent).toContain("2 chosen");
    expect(box("Title 0").checked).toBe(true);
  });

  it("says so when nothing that can be ticked matches, though a collection would", async () => {
    flat();
    app.collection.list.mockResolvedValue([col({ title: "Zebra" })]);
    app.library.search.mockResolvedValue([{ id: "c9", inTitle: true, collection: true }]);
    render(<Shown />);
    await begin();
    await userEvent.type(screen.getByRole("searchbox", { name: "Find" }), "zebra");
    expect(await screen.findByText("Nothing in the library matches “zebra”.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Collections" })).toBeNull();
  });

  it("keeps a tick on a document the AI files meanwhile", async () => {
    let filed!: (now: TopicsView) => void;
    foldered(all, view({ topics: [mine], left: 3 }));
    app.topics.sort.mockReturnValue(new Promise((done) => (filed = done)));
    render(<Shown />);
    await begin();
    await tick("Title 0");
    expect(tools().textContent).toContain("1 chosen");
    expect(boxes().slice(0, 2)).toEqual(["Reading group", "Title 0"]);
    await act(async () => filed(view({ topics: [{ ...money, docs: ["d0", "d3"] }, mine], left: 0 })));
    // It is in a folder now, which is partly ticked; what was ticked is ticked still.
    expect(tools().textContent).toContain("1 chosen");
    expect(boxes().slice(0, 3)).toEqual(["Money", "Reading group", "Title 4"]);
    expect(box("Money").indeterminate).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Money, 2 documents" }));
    expect(box("Title 0").checked).toBe(true);
    expect(box("Title 3").checked).toBe(false);
  });
});
