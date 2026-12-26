// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Library } from "../../src/renderer/src/Library";
import { openedNow } from "../../src/renderer/src/left";
import type { DocSummary, Topic, TopicsView } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

let app: ReturnType<typeof stubApp>["app"];
/** d0 is the newest. */
const all: DocSummary[] = Array.from({ length: 16 }, (_, i) => ({ id: `d${i}`, title: `Title ${i}`, file: `file-${i}.pdf`, added: `2026-12-${String(20 - i).padStart(2, "0")}T10:00:00.000Z`, questions: 0, pages: 9 }));
/** A library that is taken in at a glance. */
const few = all.slice(0, 6);
/** A folder the reader made, and one the AI made. */
const mine: Topic = { id: "t1", name: "Reading group", docs: ["d1", "d2"], cover: 1, hand: true };
const money: Topic = { id: "t2", name: "Money", docs: ["d3", "d4"], cover: 5 };
/** The reader has their folder, and has said nothing of the AI's sorting. */
const view = (over: Partial<TopicsView> = {}): TopicsView => ({ on: null, topics: [mine], left: 0, ...over });
const onOpen = vi.fn();
const onOpenCollection = vi.fn();

function Shown({ answers = "Claude", at = null }: { answers?: string | undefined; at?: string | null }) {
  const [topic, setTopic] = useState<string | null>(at);
  return <Library topic={topic} onTopic={setTopic} answers={answers} onOpen={onOpen} onOpenCollection={onOpenCollection} />;
}
const topicRows = () => [...document.querySelectorAll(".topics .topic")].map((r) => r.getAttribute("aria-label"));
const titles = (within: string) => [...document.querySelectorAll(`${within} .title`)].map((t) => t.textContent);
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const headings = () => screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);

beforeEach(() => {
  ({ app } = stubApp());
  app.library.list.mockResolvedValue(few);
  app.topics.get.mockResolvedValue(view());
  onOpen.mockClear();
  onOpenCollection.mockClear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("a library with folders the reader made", () => {
  it("shows them whatever was said of the AI's sorting, and lists under them what is in no folder", async () => {
    for (const on of [null, false]) {
      app.topics.get.mockResolvedValue(view({ on }));
      render(<Shown />);
      await waitFor(() => expect(topicRows()).toEqual(["Reading group, 2 documents"]));
      expect(screen.getByRole("heading", { name: "Folders" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Documents" })).toBeTruthy();
      expect(titles("[aria-label=Documents]")).toEqual(["Title 0", "Title 3", "Title 4", "Title 5"]);
      // No row stands for what is in no folder: it is listed.
      expect(screen.queryByText("Not sorted yet")).toBeNull();
      expect(app.topics.sort).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("keeps the AI's folders out of sight while it may not sort, with what is in them among the documents", async () => {
    app.topics.get.mockResolvedValue(view({ on: false, topics: [mine, money] }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Reading group, 2 documents"]));
    expect(titles("[aria-label=Documents]")).toEqual(["Title 0", "Title 3", "Title 4", "Title 5"]);
    cleanup();
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Money, 2 documents", "Reading group, 2 documents"]));
    // Where the AI files what is added, the newest stand on top (see below), and in a library seen at a glance not under "Documents" too.
    expect(titles('[aria-label="Where you left off"]')).toEqual(["Title 0", "Title 1", "Title 2"]);
    expect(titles("[aria-label=Documents]")).toEqual(["Title 5"]);
  });

  it("is one list, as the reader left it, when the AI's sorting is off and no folder is their own", async () => {
    app.topics.get.mockResolvedValue(view({ on: false, topics: [money] }));
    render(<Shown />);
    await screen.findByText("Title 0");
    expect(screen.queryByRole("heading", { name: "Folders" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Documents" })).toBeNull();
    expect(titles(".docs")).toHaveLength(6);
    expect(screen.getByRole<HTMLInputElement>("searchbox").placeholder).toBe("Find in titles, texts and your questions");
  });

  it("has a row for everything once the library is no longer seen whole", async () => {
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Reading group, 2 documents"]));
    cleanup();
    app.library.list.mockResolvedValue(all);
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Reading group, 2 documents", "All documents, 16 documents"]));
    expect(titles("[aria-label=Documents]")).toHaveLength(14);
    await userEvent.click(screen.getByRole("button", { name: "All documents, 16 documents" }));
    expect(heading()).toBe("Library/All documents");
    expect(titles(".docs")).toHaveLength(16);
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(topicRows()).toHaveLength(2);
  });

  it("shows a folder by its name and its books, and counts them only for a reader who cannot see them", async () => {
    app.library.list.mockResolvedValue(all);
    app.topics.get.mockResolvedValue(view({ topics: [{ id: "t5", name: "Later", docs: [], cover: 2, hand: true }, mine] }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Later, No documents", "Reading group, 2 documents", "All documents, 16 documents"]));
    // What is read in a row is its name. Its books are drawn, not counted, and a folder with none has no nought.
    const rows = [...document.querySelectorAll(".topics .topic")];
    expect(rows.map((r) => r.textContent)).toEqual(["Later", "Reading group", "All documents"]);
    expect(rows.map((r) => r.querySelector(".run")!.children.length)).toEqual([0, 2, 0]);
  });

  it("begins a folder's row with a small shelf of three books in the folder's colour, before its name", async () => {
    // The reader gave one book in the AI's folder a colour of its own.
    app.library.list.mockResolvedValue(all.map((d) => (d.id === "d3" ? { ...d, cover: 4 } : d)));
    // Each folder has one colour; the row of every document has none.
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Money, 2 documents", "Reading group, 2 documents", "All documents, 16 documents"]));
    const rows = [...document.querySelectorAll(".topics .topic")];
    const books = (row: Element, where: string) => [...row.querySelectorAll(`${where} i`)].map((book) => book.className);
    expect(rows.map((r) => books(r, ".shelf"))).toEqual([
      ["cover-5", "cover-5 lift-2", "cover-5 lift-1"],
      ["cover-1", "cover-1 lift-2", "cover-1 lift-1"],
      ["plain", "plain lift-2", "plain lift-1"],
    ]);
    // The shelf is the folder's, whatever one of its books was given.
    expect(books(rows[0]!, ".run")[0]).toBe("cover-4");
    // It is a picture: nothing of it is read out, and what is read in the row is still the name alone.
    for (const row of rows) {
      const shelf = row.querySelector(".shelf")!;
      expect(shelf.getAttribute("aria-hidden")).toBe("true");
      expect(row.querySelector(".name")!.firstElementChild).toBe(shelf);
    }
    expect(rows.map((r) => r.textContent)).toEqual(["Money", "Reading group", "All documents"]);
  });

  it("opens one to its documents, and finds it by its name", async () => {
    app.library.search.mockResolvedValue([]);
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Reading group, 2 documents" }));
    expect(heading()).toBe("Library/Reading group");
    expect(titles(".docs")).toEqual(["Title 1", "Title 2"]);
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(screen.getByRole<HTMLInputElement>("searchbox").placeholder).toBe("Find in folders, titles, texts and your questions");
    await userEvent.type(screen.getByRole("searchbox"), "group");
    await waitFor(() => expect(titles(".docs")).toEqual([]));
    expect(topicRows()).toEqual(["Reading group, 2 documents"]);
    expect(screen.queryByText(/Nothing in the library/)).toBeNull();
  });

  it("does not list twice what was read last in a small library, and says which folder it is in", async () => {
    openedNow("d1", new Date("2026-12-21T10:00:00Z"));
    openedNow("d3", new Date("2026-12-22T10:00:00Z"));
    render(<Shown />);
    const last = await screen.findByRole("list", { name: "Where you left off" });
    expect([...last.querySelectorAll(".what")].map((w) => w.textContent)).toEqual(["Title 3file-3.pdf", "Title 1Reading group"]);
    expect(titles("[aria-label=Documents]")).toEqual(["Title 0", "Title 4", "Title 5"]);
    // Its folder holds it all the same, and what can be done with it can be done where it stands.
    expect(topicRows()).toEqual(["Reading group, 2 documents"]);
    expect(within(last).getByRole("button", { name: "Delete Title 3" })).toBeTruthy();
    expect(screen.getAllByText("Title 3")).toHaveLength(1);
  });

  it("counts what was just added as recent only where the AI files it out of sight", async () => {
    app.library.list.mockResolvedValue(all);
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toHaveLength(2));
    expect(screen.queryByRole("list", { name: "Recent" })).toBeNull();
    cleanup();
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    render(<Shown />);
    const recent = await screen.findByRole("list", { name: "Recent" });
    expect([...recent.querySelectorAll(".title")].map((t) => t.textContent)).toEqual(["Title 0", "Title 1", "Title 2"]);
  });

  it("is at the library's top once the folder that was open has gone, and stays there when one of its number comes back", async () => {
    const one = { ...money, docs: ["d3"] };
    app.topics.get.mockResolvedValue(view({ on: true, topics: [one, mine] }));
    render(<Shown at="t2" />);
    await waitFor(() => expect(heading()).toBe("Library/Money"));
    // Its one document goes to another folder: one of the AI's that has none left is no more.
    app.topics.move.mockResolvedValue(view({ on: true, topics: [{ ...mine, docs: ["d1", "d2", "d3"] }] }));
    await userEvent.click(screen.getByRole("button", { name: "Move Title 3" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Reading group");
    await userEvent.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() => expect(heading()).toBe("Library"));
    // A folder of that number is there again (the AI filed something under it): the library is not left for it unasked.
    app.topics.get.mockResolvedValue(view({ on: true, topics: [one, mine] }));
    await userEvent.click(screen.getByRole("button", { name: "Rename Title 0" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "!{Enter}");
    await waitFor(() => expect(topicRows()).toEqual(["Money, 1 document", "Reading group, 2 documents"]));
    expect(heading()).toBe("Library");
  });
});

describe("the AI's sorting, beside folders the reader made", () => {
  const offer = () => screen.queryByRole("group", { name: "Let the AI sort" });
  beforeEach(() => app.library.list.mockResolvedValue(all));

  it("is offered with the word that their folders stay as they are", async () => {
    app.topics.get.mockResolvedValue(view({ left: 14 }));
    render(<Shown />);
    await waitFor(() => expect(offer()).not.toBeNull());
    expect(offer()!.textContent).toContain("of each document that is in no folder yet");
    expect(offer()!.textContent).toContain("The folders you made yourself stay as they are.");
    expect(app.topics.sort).not.toHaveBeenCalled();
  });

  it("is not offered when there is nothing the AI could place", async () => {
    app.topics.get.mockResolvedValue(view({ left: 0 }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toHaveLength(2));
    expect(offer()).toBeNull();
    expect(screen.queryByRole("button", { name: "Let the AI sort" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop AI sorting" })).toBeNull();
  });

  it("is stopped at the folders' heading: the AI's folders are put away, the reader's stay, and it can be let again there", async () => {
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    app.topics.allow.mockResolvedValue(view({ on: false, topics: [money, mine] }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Money, 2 documents", "Reading group, 2 documents", "All documents, 16 documents"]));
    const stop = screen.getByRole("button", { name: "Stop AI sorting" });
    expect(stop.closest(".heading")?.textContent).toContain("Folders");
    await userEvent.click(stop);
    expect(app.topics.allow).toHaveBeenCalledWith(false);
    await waitFor(() => expect(topicRows()).toEqual(["Reading group, 2 documents", "All documents, 16 documents"]));
    expect(titles("[aria-label=Documents]")).toContain("Title 3");
    expect(screen.queryByRole("button", { name: "Stop AI sorting" })).toBeNull();
    const again = screen.getByRole("button", { name: "Let the AI sort" });
    expect(again.closest(".heading")?.textContent).toContain("Folders");
    await userEvent.click(again);
    expect(offer()!.textContent).toContain("The folders you made yourself stay as they are.");
    app.topics.allow.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    app.topics.sort.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    await userEvent.click(within(offer()!).getByRole("button", { name: "Let the AI sort" }));
    expect(app.topics.allow).toHaveBeenLastCalledWith(true);
    await waitFor(() => expect(topicRows()).toEqual(["Money, 2 documents", "Reading group, 2 documents", "All documents, 16 documents"]));
  });

  it("is stopped at the documents' heading while it may sort and no folder is in sight, and let again there", async () => {
    // As after the reader removed every folder the AI made: it would still be sent what is added next.
    app.topics.get.mockResolvedValue(view({ on: true, topics: [] }));
    app.topics.allow.mockResolvedValue(view({ on: false, topics: [] }));
    render(<Shown />);
    const stop = await screen.findByRole("button", { name: "Stop AI sorting" });
    expect(stop.closest(".heading")?.textContent).toContain("Documents");
    expect(screen.queryByRole("heading", { name: "Folders" })).toBeNull();
    await userEvent.click(stop);
    expect(app.topics.allow).toHaveBeenCalledExactlyOnceWith(false);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop AI sorting" })).toBeNull());
    expect(screen.getByRole("button", { name: "Let the AI sort" }).closest(".heading")?.textContent).toContain("Documents");
    // It stays there, once, while a first folder is named over it.
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    expect(headings()).toEqual(["Folders", "Documents"]);
    expect(screen.getByRole("button", { name: "Let the AI sort" }).closest(".heading")?.textContent).toContain("Documents");
    cleanup();
    // In a library seen at a glance nothing is sent to it, and nothing is added to the list the reader knows.
    app.library.list.mockResolvedValue(few);
    app.topics.get.mockResolvedValue(view({ on: true, topics: [] }));
    render(<Shown />);
    await screen.findByRole("button", { name: "Rename Title 5" });
    expect(screen.queryByRole("button", { name: "Stop AI sorting" })).toBeNull();
  });

  it("splits only a folder that the AI made", async () => {
    const wide: Topic = { id: "t3", name: "Wide", docs: all.slice(3, 16).map((d) => d.id), cover: 2 };
    app.topics.get.mockResolvedValue(view({ on: true, topics: [mine, wide] }));
    render(<Shown at="t3" />);
    await waitFor(() => expect(heading()).toBe("Library/Wide"));
    expect(screen.getByRole("button", { name: "Split" }).title).toBe("Sort these into narrower folders");
    cleanup();
    app.topics.get.mockResolvedValue(view({ on: true, topics: [mine, { ...wide, hand: true }] }));
    render(<Shown at="t3" />);
    await waitFor(() => expect(heading()).toBe("Library/Wide"));
    expect(screen.queryByRole("button", { name: "Split" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ask these together" })).toBeTruthy();
  });
});

describe("what the reader does to folders by hand", () => {
  /** A press on the name of the library: somewhere that is none of the rows. */
  const elsewhere = () => userEvent.click(screen.getByRole("heading", { level: 1 }));
  const options = () => [...screen.getByRole<HTMLSelectElement>("combobox", { name: "Folder" }).options].map((o) => o.textContent);

  const newFolder = () => screen.findByRole("button", { name: "New folder" });
  const naming = () => screen.queryByRole("group", { name: "New folder" });
  const itsName = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name of the new folder" });

  it("makes a folder by its name alone, from beside the find box, in a library that has none", async () => {
    app.topics.get.mockResolvedValue(view({ topics: [] }));
    render(<Shown />);
    const button = await newFolder();
    expect(button.closest(".find")).toBeTruthy();
    // Nothing is said of folders until one is being made.
    expect(screen.queryByRole("heading", { name: "Folders" })).toBeNull();
    await userEvent.click(button);
    const asked = naming()!;
    expect(asked.closest("ul")!.getAttribute("aria-label")).toBe("Folders");
    expect(headings()).toEqual(["Folders", "Documents"]);
    expect([document.activeElement, itsName().maxLength]).toEqual([itsName(), 60]);
    expect(within(asked).getByRole<HTMLButtonElement>("button", { name: "Create" }).disabled).toBe(true);
    app.topics.create.mockResolvedValue(view({ topics: [{ id: "t5", name: "Friday", docs: [], cover: 2, hand: true }] }));
    await userEvent.type(itsName(), "Friday{Enter}");
    expect(app.topics.create).toHaveBeenCalledExactlyOnceWith("Friday");
    // It stands in the list with nothing in it; no document was moved to make it.
    await waitFor(() => expect(topicRows()).toEqual(["Friday, No documents"]));
    expect(naming()).toBeNull();
    expect(titles("[aria-label=Documents]")).toEqual(["Title 0", "Title 1", "Title 2", "Title 3", "Title 4", "Title 5"]);
    expect(app.topics.move).not.toHaveBeenCalled();
    // The keyboard is on the new folder.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Friday, No documents" })));
  });

  it("names a new folder in the first row of the folders, put away by Escape, by Cancel, and by a press elsewhere while nothing is typed", async () => {
    render(<Shown />);
    await userEvent.click(await newFolder());
    expect(naming()!.closest("li")).toBe(document.querySelector("[aria-label=Folders] li"));
    expect(topicRows()).toEqual(["Reading group, 2 documents"]);
    await elsewhere();
    expect(naming()).toBeNull();
    await userEvent.click(await newFolder());
    await userEvent.type(itsName(), "F");
    await elsewhere();
    expect(itsName().value).toBe("F");
    await userEvent.type(itsName(), "{Escape}");
    expect(naming()).toBeNull();
    // The keyboard is back on the button that was pressed.
    await waitFor(async () => expect(document.activeElement).toBe(await newFolder()));
    await userEvent.click(await newFolder());
    await userEvent.click(within(naming()!).getByRole("button", { name: "Cancel" }));
    expect(naming()).toBeNull();
    expect(app.topics.create).not.toHaveBeenCalled();
  });

  it("says why a folder could not be made, and keeps the name as it was typed", async () => {
    app.topics.create.mockRejectedValue(new Error('There is already a folder called "Reading group".'));
    render(<Shown />);
    await userEvent.click(await newFolder());
    await userEvent.type(itsName(), "reading group{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe('There is already a folder called "Reading group".');
    expect(itsName().value).toBe("reading group");
  });

  it("asks one thing at a time: making a folder puts away what a row asks, and a row's action the making", async () => {
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Rename Title 4" }));
    await userEvent.click(await newFolder());
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    await userEvent.type(itsName(), "Fri");
    await userEvent.click(screen.getByRole("button", { name: "Rename Reading group" }));
    expect(naming()).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Reading group");
  });

  it("makes a folder at the library's top: what was looked for is given up, and inside a folder none is offered", async () => {
    render(<Shown />);
    await userEvent.type(await screen.findByRole("searchbox", { name: "Find" }), "Title 1");
    await userEvent.click(await newFolder());
    expect(screen.getByRole<HTMLInputElement>("searchbox", { name: "Find" }).value).toBe("");
    expect(naming()).not.toBeNull();
    cleanup();
    render(<Shown at="t1" />);
    await screen.findByText("Title 1");
    expect(screen.queryByRole("button", { name: "New folder" })).toBeNull();
  });

  it("shows a folder that has nothing in it, and says so when it is opened", async () => {
    app.topics.get.mockResolvedValue(view({ topics: [{ id: "t7", name: "Later", docs: [], cover: 3, hand: true }, mine] }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Later, No documents", "Reading group, 2 documents"]));
    await userEvent.click(screen.getByRole("button", { name: "Later, No documents" }));
    expect(heading()).toBe("Library/Later");
    expect(screen.getByText("This folder is empty.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Documents" })).toBeNull();
    cleanup();
    // One of the reader's whose last document is taken out is still there, and still open.
    app.topics.get.mockResolvedValue(view({ topics: [{ ...mine, docs: ["d1"] }] }));
    app.topics.move.mockResolvedValue(view({ topics: [{ ...mine, docs: [] }] }));
    render(<Shown at="t1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Move Title 1" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Library");
    await userEvent.click(screen.getByRole("button", { name: "Move" }));
    await screen.findByText("This folder is empty.");
    expect(heading()).toBe("Library/Reading group");
    cleanup();
    // In a larger library all documents are offered as one list once some of them are in a folder, and not before: with only empty folders every document is still listed.
    app.library.list.mockResolvedValue(all);
    app.topics.get.mockResolvedValue(view({ topics: [{ ...mine, docs: [] }] }));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Reading group, No documents"]));
    expect(titles("[aria-label=Documents]")).toHaveLength(16);
  });

  it("offers to move a document only where there is somewhere to move it, and makes no folder by moving", async () => {
    app.topics.get.mockResolvedValue(view({ topics: [] }));
    render(<Shown />);
    await screen.findByRole("button", { name: "Rename Title 1" });
    // With no folder, a document's row is as it was before there were folders.
    expect(screen.queryByRole("button", { name: /^Move / })).toBeNull();
    cleanup();
    app.topics.get.mockResolvedValue(view());
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Move Title 0" }));
    expect(options()).toEqual(["Choose a folder", "Reading group"]);
    expect(screen.queryByRole("textbox", { name: "Name of the new folder" })).toBeNull();
  });

  it("offers the other folders, and none to a document that is in one", async () => {
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    render(<Shown at="t1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Move Title 1" }));
    expect(options()).toEqual(["Choose a folder", "Library", "Money"]);
    expect(screen.getByRole("group", { name: "Move Title 1" }).textContent).toContain("Move “Title 1” to");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Move" }).disabled).toBe(true);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Library");
    app.topics.move.mockResolvedValue(view({ on: true, topics: [money, { ...mine, docs: ["d2"] }] }));
    await userEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(app.topics.move).toHaveBeenCalledExactlyOnceWith(["d1"], null);
    await waitFor(() => expect(titles(".docs")).toEqual(["Title 2"]));
    // One that is in none cannot be taken out of one.
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    await userEvent.click(screen.getByRole("button", { name: "Move Title 0" }));
    expect(options()).toEqual(["Choose a folder", "Money", "Reading group"]);
  });

  it("offers only to take it out to a document in the only folder there is", async () => {
    render(<Shown at="t1" />);
    await userEvent.click(await screen.findByRole("button", { name: "Move Title 1" }));
    expect(options()).toEqual(["Choose a folder", "Library"]);
    expect(screen.getByRole("group", { name: "Move Title 1" }).textContent).toContain("Move “Title 1” to");
  });

  it("lets a document that cannot be read be moved and deleted, not renamed", async () => {
    app.library.list.mockResolvedValue([{ ...few[0]!, broken: "The record file is not valid JSON." }, ...few.slice(1)]);
    render(<Shown />);
    await screen.findByText("The record file is not valid JSON.");
    expect(screen.getByRole("button", { name: "Delete Title 0" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Rename Title 0" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Move Title 0" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Reading group");
    await userEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(app.topics.move).toHaveBeenCalledExactlyOnceWith(["d0"], { id: "t1" });
  });

  it("removes a folder once the reader has said so, and its documents stay", async () => {
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove the folder Reading group" }));
    const sure = screen.getByRole("group", { name: "Remove the folder Reading group" });
    expect(sure.textContent).toContain("Remove the folder “Reading group”? Its documents stay in the library.");
    expect(document.activeElement).toBe(within(sure).getByRole("button", { name: "Cancel" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Remove the folder Reading group" })).toBeNull();
    expect(app.topics.remove).not.toHaveBeenCalled();
    // The keyboard is back where it was.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Remove the folder Reading group" })));
    app.topics.remove.mockResolvedValue(view({ topics: [] }));
    await userEvent.click(screen.getByRole("button", { name: "Remove the folder Reading group" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove folder" }));
    expect(app.topics.remove).toHaveBeenCalledExactlyOnceWith("t1");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Folders" })).toBeNull());
    expect(titles(".docs")).toEqual(["Title 0", "Title 1", "Title 2", "Title 3", "Title 4", "Title 5"]);
  });

  it("says why a folder could not be removed, and keeps it", async () => {
    app.topics.remove.mockRejectedValue(new Error("There is no such folder."));
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove the folder Reading group" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove folder" }));
    expect((await screen.findByRole("alert")).textContent).toBe("There is no such folder.");
    expect(topicRows()).toEqual(["Reading group, 2 documents"]);
  });

  it("offers to merge only where there is another folder, and to remove always", async () => {
    render(<Shown />);
    await screen.findByRole("button", { name: "Remove the folder Reading group" });
    expect(screen.queryByRole("button", { name: "Merge Reading group" })).toBeNull();
    expect(screen.getByRole("button", { name: "Rename Reading group" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Colour of Reading group" })).toBeTruthy();
  });

  it("puts away where a document is to go at a press elsewhere, unless a folder was chosen", async () => {
    render(<Shown />);
    const move = () => userEvent.click(screen.getByRole("button", { name: "Move Title 5" }));
    const asked = () => screen.queryByRole("group", { name: "Move Title 5" });
    await screen.findByRole("button", { name: "Move Title 5" });
    await move();
    expect(asked()).not.toBeNull();
    await elsewhere();
    expect(asked()).toBeNull();
    // Another row's button does what it says at the same press.
    await move();
    await userEvent.click(screen.getByRole("button", { name: "Move Title 4" }));
    expect(asked()).toBeNull();
    expect(screen.getByRole("group", { name: "Move Title 4" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await move();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Reading group");
    await elsewhere();
    expect(asked()).not.toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(asked()).toBeNull();
    // The keyboard is back on the button that was pressed.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move Title 5" })));
    await move();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Reading group");
    // One thing is asked at a time: another row's action puts this one away, whatever was chosen in it.
    await userEvent.click(screen.getByRole("button", { name: "Rename Title 4" }));
    expect(asked()).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Title 4");
    expect(app.topics.move).not.toHaveBeenCalled();
  });

  it("puts away a folder's renaming, merging and removing at a press elsewhere, unless its name was changed or another chosen", async () => {
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Rename Reading group" }));
    await elsewhere();
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Rename Reading group" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "s");
    await elsewhere();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Reading groups");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Merge Reading group" }));
    await elsewhere();
    expect(screen.queryByRole("group", { name: "Merge Reading group" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Merge Reading group" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Money");
    await elsewhere();
    expect(screen.getByRole("group", { name: "Merge Reading group" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await userEvent.click(screen.getByRole("button", { name: "Remove the folder Reading group" }));
    await elsewhere();
    expect(screen.queryByRole("group", { name: "Remove the folder Reading group" })).toBeNull();
    expect(app.topics.remove).not.toHaveBeenCalled();
    expect(app.topics.rename).not.toHaveBeenCalled();
    expect(app.topics.merge).not.toHaveBeenCalled();
  });

  it("takes a folder as chosen only while it is offered: nothing goes to one of the AI's that was put away meanwhile", async () => {
    const stopped = () => {
      app.library.list.mockResolvedValue(all);
      app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
      app.topics.allow.mockResolvedValue(view({ on: false, topics: [money, mine] }));
      render(<Shown />);
    };
    stopped();
    // The reader's folder is to be merged with the AI's, which is chosen; then the AI's sorting is stopped.
    await userEvent.click(await screen.findByRole("button", { name: "Merge Reading group" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Money");
    await userEvent.click(screen.getByRole("button", { name: "Stop AI sorting" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop AI sorting" })).toBeNull());
    // With no folder left to merge it with, nothing is asked any more: the row is the folder's again.
    await waitFor(() => expect(screen.queryByRole("group", { name: "Merge Reading group" })).toBeNull());
    expect(topicRows()).toEqual(["Reading group, 2 documents", "All documents, 16 documents"]);
    expect(app.topics.merge).not.toHaveBeenCalled();
    cleanup();

    stopped();
    await userEvent.click(await screen.findByRole("button", { name: "Move Title 0" }));
    const asked = () => screen.getByRole("group", { name: "Move Title 0" });
    const list = () => within(asked()).getByRole<HTMLSelectElement>("combobox", { name: "Folder" });
    await userEvent.selectOptions(list(), "Money");
    await userEvent.click(screen.getByRole("button", { name: "Stop AI sorting" }));
    await waitFor(() => expect(options()).toEqual(["Choose a folder", "Reading group"]));
    // The list shows what would be sent: nothing is chosen any more, and nothing can be sent.
    expect(list().selectedOptions[0]!.textContent).toBe("Choose a folder");
    expect(within(asked()).getByRole<HTMLButtonElement>("button", { name: "Move" }).disabled).toBe(true);
    fireEvent.submit(asked());
    expect(app.topics.move).not.toHaveBeenCalled();
    // Untouched again, it is put away by a press elsewhere.
    await elsewhere();
    expect(screen.queryByRole("group", { name: "Move Title 0" })).toBeNull();
  });

  it("keeps a row's height for whatever is asked in its place", async () => {
    // The page says how tall a row is; here the test does, each row by what it holds.
    const tall = (li: Element) => (li.closest(".topics") ? 46 : li.querySelector(".books") ? 52 : 90);
    vi.spyOn(HTMLLIElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLLIElement) {
      return { x: 0, y: 0, top: 0, left: 0, right: 700, bottom: tall(this), width: 700, height: tall(this), toJSON: () => ({}) };
    });
    app.collection.list.mockResolvedValue([{ id: "c1", title: "Both", added: "", docs: 2, books: ["d0", "d3"], questions: 0 }]);
    render(<Shown />);
    const rowOf = async (action: string) => (await screen.findByRole("button", { name: action })).closest("li")!;
    for (const [action, height] of [["Move Title 3", "90px"], ["Rename Title 3", "90px"], ["Delete Title 3", "90px"], ["Rename Reading group", "46px"], ["Remove the folder Reading group", "46px"], ["Rename Both", "52px"], ["Delete Both", "52px"]] as const) {
      const row = await rowOf(action);
      // At rest a row is as tall as what it holds.
      expect([action, row.style.minHeight, row.hasAttribute("data-kept")]).toEqual([action, "", false]);
      await userEvent.click(screen.getByRole("button", { name: action }));
      expect(row.querySelector(":scope > .naming, :scope > .leaving")).not.toBeNull();
      expect([action, row.style.minHeight, row.hasAttribute("data-kept")]).toEqual([action, height, true]);
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(row.querySelector(":scope > .naming, :scope > .leaving")).toBeNull());
      expect([action, row.style.minHeight, row.hasAttribute("data-kept")]).toEqual([action, "", false]);
    }
    vi.restoreAllMocks();
  });

  it("says where a document is to go with its name apart from the sentence, to be cut short alone", async () => {
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Move Title 0" }));
    const asked = document.querySelector(".naming .asked")!;
    expect(asked.textContent).toBe("Move “Title 0” to");
    expect(asked.querySelector(".its")!.textContent).toBe("Title 0");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove the folder Reading group" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    cleanup();
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Merge Reading group" }));
    expect([...document.querySelectorAll(".naming .asked, .naming .asked .its")].map((e) => e.textContent)).toEqual(["Put all of “Reading group” in", "Reading group"]);
  });
});

describe("a document dragged to a folder", () => {
  /** What a drag carries, as the page sees it. */
  const carrying = () => {
    const kept = new Map<string, string>();
    return { setData: (kind: string, value: string) => void kept.set(kind, value), getData: (kind: string) => kept.get(kind) ?? "", get types() { return [...kept.keys()]; }, effectAllowed: "", dropEffect: "", setDragImage: vi.fn(), files: [] as File[] };
  };
  const rowOf = async (title: string) => (await screen.findByText(title)).closest("li")!;
  const folder = (name: string) => screen.getByRole("button", { name }).closest("li")!;

  it("is put in the folder it is dropped on, which says that it takes it while it is held over it", async () => {
    render(<Shown />);
    const row = await rowOf("Title 3");
    const group = folder("Reading group, 2 documents");
    expect(row.draggable).toBe(true);
    const dataTransfer = carrying();
    fireEvent.dragStart(row, { dataTransfer });
    // It is carried as itself: its book and what is read beside it, without its count and what can be done to it. It is no file for the library to add.
    const picture: HTMLElement = dataTransfer.setDragImage.mock.calls[0]![0];
    expect([picture.querySelector(".book")!.className, picture.querySelector(".title")!.textContent, picture.querySelector(".attached")!.textContent]).toEqual([row.querySelector(".book")!.className, "Title 3", "file-3.pdf"]);
    expect(picture.textContent).toBe("Title 3file-3.pdf");
    expect(picture.querySelector("button, .count, .doings")).toBeNull();
    // The row itself is left whole.
    expect([row.querySelector(".book"), row.querySelector(".title"), row.querySelector(".count")].every(Boolean)).toBe(true);
    expect(dataTransfer.types).not.toContain("Files");
    expect(row.hasAttribute("data-carried")).toBe(true);
    expect(group.hasAttribute("data-over")).toBe(false);
    // Taken: the page says so by not leaving the drag to the system.
    expect(fireEvent.dragOver(group, { dataTransfer })).toBe(false);
    expect(group.hasAttribute("data-over")).toBe(true);
    fireEvent.dragLeave(group, { dataTransfer, relatedTarget: document.body });
    expect(group.hasAttribute("data-over")).toBe(false);
    fireEvent.dragOver(group, { dataTransfer });
    app.topics.move.mockResolvedValue(view({ topics: [{ ...mine, docs: ["d1", "d2", "d3"] }] }));
    fireEvent.drop(group, { dataTransfer });
    expect(app.topics.move).toHaveBeenCalledExactlyOnceWith(["d3"], { id: "t1" });
    await waitFor(() => expect(topicRows()).toEqual(["Reading group, 3 documents"]));
    expect(titles("[aria-label=Documents]")).toEqual(["Title 0", "Title 4", "Title 5"]);
    expect(document.querySelector("[data-over], [data-carried]")).toBeNull();
    expect(screen.queryByText("Drop here")).toBeNull();
  });

  it("is carried from where it was taken hold of, and under the pointer where its picture is narrower than its row", async () => {
    render(<Shown />);
    const row = await rowOf("Title 3");
    // The row is 900 wide. Its picture is a card 300 wide and 62 high, with room around it for its shadow: 28 at its sides and 8 above it.
    const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this === row) return box(100, 300, 900, 62);
      if (this.matches(".carried")) return box(0, -1000, 356, 114);
      if (this.matches(".carried > *")) return box(28, -992, 300, 62);
      return box(0, 0, 0, 0);
    });
    const taken = (clientX: number, clientY: number) => {
      const dataTransfer = carrying();
      const start = createEvent.dragStart(row, { dataTransfer });
      Object.defineProperties(start, { clientX: { value: clientX }, clientY: { value: clientY } });
      fireEvent(row, start);
      fireEvent.dragEnd(row, { dataTransfer });
      return dataTransfer.setDragImage.mock.calls[0]!.slice(1);
    };
    try {
      // Taken by its name: the card lies where the row lay, so the pointer is as far into the card as it was into the row.
      expect(taken(180, 320)).toEqual([80 + 28, 20 + 8]);
      // Taken further along than the card reaches: the card comes under the pointer, which holds it by its end, past the last of its words.
      expect(taken(900, 320)).toEqual([300 - 8 + 28, 20 + 8]);
      // Taken lower than the card reaches (a row whose name runs to more lines than the card has): the same, from below.
      expect(taken(180, 361)).toEqual([80 + 28, 62 - 8 + 8]);
      // Nothing of a picture is left in the page once the system has taken it.
      await waitFor(() => expect(document.querySelector(".carried")).toBeNull());
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("is taken neither by the folder it is in already nor by the row of all documents, and is let go of when the drag ends", async () => {
    openedNow("d1");
    render(<Shown />);
    // What was read last stands in a row of its own, though it is in a folder.
    const last = await rowOf("Title 1");
    expect(last.closest("ul")!.getAttribute("aria-label")).toBe("Where you left off");
    let dataTransfer = carrying();
    fireEvent.dragStart(last, { dataTransfer });
    expect(fireEvent.dragOver(folder("Reading group, 2 documents"), { dataTransfer })).toBe(true);
    expect(document.querySelector("[data-over]")).toBeNull();
    cleanup();
    localStorage.clear();

    app.library.list.mockResolvedValue(all);
    app.topics.get.mockResolvedValue(view({ on: true, topics: [money, mine] }));
    render(<Shown />);
    const row = await rowOf("Title 5");
    dataTransfer = carrying();
    fireEvent.dragStart(row, { dataTransfer });
    expect(fireEvent.dragOver(folder("All documents, 16 documents"), { dataTransfer })).toBe(true);
    expect(document.querySelector("[data-over]")).toBeNull();
    expect(fireEvent.dragOver(folder("Money, 2 documents"), { dataTransfer })).toBe(false);
    fireEvent.dragEnd(row, { dataTransfer });
    expect(document.querySelector("[data-over], [data-carried]")).toBeNull();
    fireEvent.drop(folder("Money, 2 documents"), { dataTransfer });
    expect(app.topics.move).not.toHaveBeenCalled();
  });

  it("leaves a file that is dragged over a folder to the library, even when a document was last seen carried", async () => {
    render(<Shown />);
    // As when the row that was carried has gone before the drag ended: nothing said that it ended.
    fireEvent.dragStart(await rowOf("Title 3"), { dataTransfer: carrying() });
    const files = { types: ["Files"], files: [new File(["%PDF"], "a.pdf")], getData: () => "", dropEffect: "" };
    const group = folder("Reading group, 2 documents");
    // The folder takes a document only: a file is not the document that was last seen carried.
    expect(fireEvent.dragOver(group, { dataTransfer: files })).toBe(true);
    expect(group.hasAttribute("data-over")).toBe(false);
    fireEvent.drop(group, { dataTransfer: files });
    expect(app.topics.move).not.toHaveBeenCalled();
    // Once the pointer speaks again no drag of the window's own is going on, and a file is the library's, over a folder as anywhere.
    fireEvent.pointerMove(window);
    expect(fireEvent.dragOver(group, { dataTransfer: files })).toBe(false);
    expect(group.hasAttribute("data-over")).toBe(false);
    fireEvent.drop(group, { dataTransfer: files });
    expect(app.topics.move).not.toHaveBeenCalled();
    await waitFor(() => expect(app.library.addDropped).toHaveBeenCalledTimes(1));
  });

  it("is not carried where no folder is listed to drop it on, nor while something is asked in its row", async () => {
    app.topics.get.mockResolvedValue(view({ topics: [] }));
    render(<Shown />);
    expect((await rowOf("Title 3")).draggable).toBe(false);
    cleanup();
    app.topics.get.mockResolvedValue(view());
    render(<Shown at="t1" />);
    expect((await rowOf("Title 1")).draggable).toBe(false);
    cleanup();
    render(<Shown />);
    const row = await rowOf("Title 3");
    await userEvent.click(screen.getByRole("button", { name: "Rename Title 3" }));
    expect(row.draggable).toBe(false);
  });

  it("says why it could not be moved", async () => {
    app.topics.move.mockRejectedValue(new Error("There is no such folder."));
    render(<Shown />);
    const dataTransfer = carrying();
    fireEvent.dragStart(await rowOf("Title 3"), { dataTransfer });
    fireEvent.dragOver(folder("Reading group, 2 documents"), { dataTransfer });
    fireEvent.drop(folder("Reading group, 2 documents"), { dataTransfer });
    expect((await screen.findByRole("alert")).textContent).toBe("There is no such folder.");
    expect(topicRows()).toEqual(["Reading group, 2 documents"]);
  });
});
