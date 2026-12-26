// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Library } from "../../src/renderer/src/Library";
import { leavePlace, openedNow } from "../../src/renderer/src/left";
import type { DocSummary, Topic, TopicsView } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

let app: ReturnType<typeof stubApp>["app"];
/** d0 is the newest. */
const docs: DocSummary[] = Array.from({ length: 16 }, (_, i) => ({ id: `d${i}`, title: `Title ${i}`, file: `file-${i}.pdf`, added: `2026-12-${String(20 - i).padStart(2, "0")}T10:00:00.000Z`, questions: i === 2 ? 3 : 0, pages: 9 }));
const ids = (from: number, to: number) => docs.slice(from, to).map((d) => d.id);
const cities: Topic = { id: "t2", name: "Cities", docs: ids(1, 3), cover: 1 };
const money: Topic = { id: "t1", name: "Money", docs: ids(3, 16), cover: 5 };
const sorted = (over: Partial<TopicsView> = {}): TopicsView => ({ on: true, topics: [cities, money], left: 0, ...over });
const onOpen = vi.fn();
const onOpenCollection = vi.fn();

/** The app holds which topic is open, so that coming back from a document leads there. */
function Shown({ answers = "Claude", at = null }: { answers?: string | undefined; at?: string | null }) {
  const [topic, setTopic] = useState<string | null>(at);
  return <Library topic={topic} onTopic={setTopic} answers={answers} onOpen={onOpen} onOpenCollection={onOpenCollection} />;
}
const topicRows = () => [...document.querySelectorAll(".topics .topic")].map((r) => r.getAttribute("aria-label"));
const titles = (within: string) => [...document.querySelectorAll(`${within} .title`)].map((t) => t.textContent);

beforeEach(() => {
  ({ app } = stubApp());
  app.library.list.mockResolvedValue(docs);
  onOpen.mockClear();
  onOpenCollection.mockClear();
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("a library that is not sorted yet", () => {
  it("offers to sort, says what is sent and to whom, and sends nothing before the reader agrees", async () => {
    app.topics.get.mockResolvedValue(sorted({ on: null, topics: [], left: 16 }));
    app.topics.allow.mockResolvedValue(sorted({ topics: [], left: 16 }));
    app.topics.sort.mockResolvedValue(sorted());
    render(<Shown />);
    const offer = await screen.findByRole("group", { name: "Let the AI sort" });
    expect(offer.textContent).toContain("Let the AI sort your documents into folders?");
    expect(offer.textContent).toContain("Claude reads the title and the first lines of each document that is in no folder yet, and of each one you add later.");
    // Said only to a reader who has folders of their own.
    expect(offer.textContent).not.toContain("The folders you made yourself");
    expect(app.topics.sort).not.toHaveBeenCalled();
    expect(titles(".docs")).toHaveLength(16);
    await userEvent.click(within(offer).getByRole("button", { name: "Let the AI sort" }));
    expect(app.topics.allow).toHaveBeenCalledWith(true);
    await waitFor(() => expect(topicRows()).toEqual(["Cities, 2 documents", "Money, 13 documents", "All documents, 16 documents"]));
    expect(titles("[aria-label=Documents]")).toEqual(["Title 0"]);
    expect(screen.queryByRole("group", { name: "Let the AI sort" })).toBeNull();
  });

  it("stays one list when the reader would rather not, with a way to change their mind", async () => {
    app.topics.get.mockResolvedValue(sorted({ on: null, topics: [], left: 16 }));
    app.topics.allow.mockResolvedValue(sorted({ on: false, topics: [], left: 16 }));
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(app.topics.allow).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("group", { name: "Let the AI sort" })).toBeNull();
    expect(titles(".docs")).toHaveLength(16);
    await userEvent.click(screen.getByRole("button", { name: "Let the AI sort" }));
    expect(screen.getByRole("group", { name: "Let the AI sort" })).toBeTruthy();
    expect(app.topics.sort).not.toHaveBeenCalled();
  });

  it("offers nothing in a small library, nor when no AI has been chosen", async () => {
    app.topics.get.mockResolvedValue(sorted({ on: null, topics: [], left: 16 }));
    render(<Library onOpen={() => {}} />);
    await screen.findByText("Title 0");
    expect(screen.queryByRole("group", { name: "Let the AI sort" })).toBeNull();
    cleanup();
    app.library.list.mockResolvedValue(docs.slice(0, 14));
    app.topics.get.mockResolvedValue(sorted({ on: null, topics: [], left: 0 }));
    render(<Shown />);
    await screen.findByText("Title 0");
    expect(screen.queryByRole("button", { name: "Let the AI sort" })).toBeNull();
  });

  it("is still one list to read from when its topics cannot be read", async () => {
    app.topics.get.mockRejectedValue(new Error("The topics of this library could not be read."));
    render(<Shown />);
    expect((await screen.findByRole("alert")).textContent).toBe("The topics of this library could not be read.");
    expect(titles(".docs")).toHaveLength(16);
  });
});

describe("a library in topics", () => {
  it("goes on sorting until nothing is left, showing each part as it comes", async () => {
    app.topics.get.mockResolvedValue(sorted({ topics: [cities], left: 14 }));
    let finish!: (v: TopicsView) => void;
    app.topics.sort.mockResolvedValueOnce(sorted({ topics: [cities, { ...money, docs: ids(3, 10) }], left: 7 })).mockImplementationOnce(() => new Promise((r) => (finish = r)));
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toEqual(["Cities, 2 documents", "Money, 7 documents", "All documents, 16 documents"]));
    expect(screen.getByRole("status").textContent).toBe("Sorting 7 documents…");
    // Beside the heading, not under a list that may be longer than the window.
    expect(screen.getByRole("status").closest(".heading")?.textContent).toContain("Folders");
    finish(sorted());
    await waitFor(() => expect(topicRows()).toEqual(["Cities, 2 documents", "Money, 13 documents", "All documents, 16 documents"]));
    expect(screen.queryByText(/^Sorting/)).toBeNull();
    expect(app.topics.sort).toHaveBeenCalledTimes(2);
  });

  it("says why sorting failed, and tries again when asked", async () => {
    app.topics.get.mockResolvedValue(sorted({ topics: [cities], left: 14 }));
    app.topics.sort.mockRejectedValueOnce(new Error("Claude Code was not found."));
    render(<Shown />);
    expect((await screen.findByRole("alert")).textContent).toContain("Claude Code was not found.");
    expect(app.topics.sort).toHaveBeenCalledTimes(1);
    app.topics.sort.mockResolvedValue(sorted());
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(app.topics.sort).toHaveBeenLastCalledWith(true);
    await waitFor(() => expect(topicRows()).toContain("Money, 13 documents"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sorts what is added", async () => {
    app.topics.get.mockResolvedValueOnce(sorted()).mockResolvedValue(sorted({ left: 1 }));
    app.library.add.mockResolvedValue({ ...docs[0]!, id: "new" });
    render(<Shown />);
    await waitFor(() => expect(topicRows()).toHaveLength(3));
    expect(app.topics.sort).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Add file" }));
    await waitFor(() => expect(app.topics.sort).toHaveBeenCalledOnce());
  });

  it("has what was read last on top, with its topic and the page it was left at", async () => {
    app.topics.get.mockResolvedValue(sorted());
    openedNow("d9", new Date("2026-12-21T10:00:00Z"));
    openedNow("d1", new Date("2026-12-22T10:00:00Z"));
    leavePlace("d9", { page: 5, y: 0.98 }, 6); // the reader was told that this is page 6, as little of page 5 was left to see
    render(<Shown />);
    const recent = await screen.findByRole("list", { name: "Recent" });
    expect([...recent.querySelectorAll(".what")].map((w) => w.textContent)).toEqual(["Title 1Cities", "Title 9Money, page 6 of 9", "Title 0file-0.pdf"]);
    await userEvent.click(within(recent).getByText("Title 9"));
    expect(onOpen).toHaveBeenCalledWith("d9");
  });

  it("opens a topic to its documents, finds within it, and goes back", async () => {
    app.topics.get.mockResolvedValue(sorted());
    app.library.search.mockResolvedValue([{ id: "d2", inTitle: true }, { id: "d7", inTitle: true }]);
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Cities, 2 documents" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Library/Cities");
    expect(titles(".docs")).toEqual(["Title 1", "Title 2"]);
    await userEvent.type(screen.getByRole("searchbox"), "title");
    await waitFor(() => expect(titles(".docs")).toEqual(["Title 2"]));
    expect(screen.getByText("1 of 2")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(topicRows()).toHaveLength(3);
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  });

  it("finds a topic by its name, over the documents found", async () => {
    app.topics.get.mockResolvedValue(sorted());
    app.library.search.mockResolvedValue([]);
    render(<Shown />);
    await userEvent.type(await screen.findByRole("searchbox"), "cit");
    await waitFor(() => expect(topicRows()).toEqual(["Cities, 2 documents"]));
    expect(screen.queryByText(/Nothing in the library/)).toBeNull();
  });

  it("lists everything when asked to, and what is in no folder under the folders", async () => {
    app.topics.get.mockResolvedValue(sorted());
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "All documents, 16 documents" }));
    expect(titles(".docs")).toHaveLength(16);
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(titles("[aria-label=Documents]")).toEqual(["Title 0"]);
    expect(screen.queryByText("Not sorted yet")).toBeNull();
  });

  it("goes back to the library when the topic that was open has gone", async () => {
    app.topics.get.mockResolvedValue(sorted());
    render(<Shown at="t99" />);
    await waitFor(() => expect(topicRows()).toHaveLength(3));
  });

  it("goes back to one list, and sorts no more", async () => {
    app.topics.get.mockResolvedValue(sorted());
    app.topics.allow.mockResolvedValue(sorted({ on: false, left: 1 }));
    render(<Shown />);
    const stop = await screen.findByRole("button", { name: "Stop AI sorting" });
    expect(stop.title).toBe("No more documents are sent to the AI. The folders it made are put away, and are back when it sorts again.");
    await userEvent.click(stop);
    expect(app.topics.allow).toHaveBeenCalledWith(false);
    await waitFor(() => expect(topicRows()).toEqual([]));
    expect(titles("[aria-label=Documents]")).toHaveLength(16);
    expect(app.topics.sort).not.toHaveBeenCalled();
  });
});

describe("what the reader changes", () => {
  beforeEach(() => app.topics.get.mockResolvedValue(sorted()));

  it("moves a document to another topic, or out of its own", async () => {
    render(<Shown at="t2" />);
    await userEvent.click(await screen.findByRole("button", { name: "Move Title 1" }));
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "Folder" });
    expect([...select.options].map((o) => o.textContent)).toEqual(["Choose a folder", "Library", "Money"]);
    // Nothing is chosen for the reader: a press too soon moves nothing.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Move" }).disabled).toBe(true);
    await userEvent.selectOptions(select, "Money");
    app.topics.move.mockResolvedValue(sorted({ topics: [{ ...cities, docs: ["d2"] }, { ...money, docs: ["d1", ...money.docs] }] }));
    await userEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(app.topics.move).toHaveBeenCalledWith(["d1"], { id: "t1" });
    await waitFor(() => expect(titles(".docs")).toEqual(["Title 2"]));

    await userEvent.click(screen.getByRole("button", { name: "Move Title 2" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Library");
    await userEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(app.topics.move).toHaveBeenLastCalledWith(["d2"], null);
  });

  it("renames a topic", async () => {
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Rename Cities" }));
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    await userEvent.clear(name);
    app.topics.rename.mockResolvedValue(sorted({ topics: [money, { ...cities, name: "Towns" }] }));
    await userEvent.type(name, "Towns{Enter}");
    expect(app.topics.rename).toHaveBeenCalledWith("t2", "Towns");
    await waitFor(() => expect(topicRows()).toContain("Towns, 2 documents"));
  });

  it("merges a topic into another", async () => {
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Merge Cities" }));
    expect(screen.getByRole("group", { name: "Merge Cities" }).textContent).toContain("Put all of “Cities” in");
    app.topics.merge.mockResolvedValue(sorted({ topics: [{ ...money, docs: ids(1, 16) }] }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Merge" }).disabled).toBe(true);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Money");
    await userEvent.click(screen.getByRole("button", { name: "Merge" }));
    expect(app.topics.merge).toHaveBeenCalledWith("t2", "t1");
    await waitFor(() => expect(topicRows()).toEqual(["Money, 15 documents", "All documents, 16 documents"]));
  });

  it("has a wide topic split, and shows what became of it", async () => {
    render(<Shown at="t1" />);
    let finish!: (v: TopicsView) => void;
    app.topics.split.mockImplementation(() => new Promise((r) => (finish = r)));
    await userEvent.click(await screen.findByRole("button", { name: "Split" }));
    expect(app.topics.split).toHaveBeenCalledWith("t1");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Splitting…" }).disabled).toBe(true);
    finish(sorted({ topics: [{ id: "t3", name: "Banks", docs: ids(3, 9), cover: 4 }, cities, { id: "t4", name: "Prices", docs: ids(9, 16), cover: 0 }] }));
    await waitFor(() => expect(topicRows()).toEqual(["Banks, 6 documents", "Cities, 2 documents", "Prices, 7 documents", "All documents, 16 documents"]));
  });

  it("does not offer to split a topic with little in it", async () => {
    render(<Shown at="t2" />);
    await screen.findByText("Title 1");
    expect(screen.queryByRole("button", { name: "Split" })).toBeNull();
  });

  it("asks a topic's documents together, in a collection of its name, and in the same one the next time", async () => {
    render(<Shown at="t2" />);
    await userEvent.click(await screen.findByRole("button", { name: "Ask these together" }));
    expect(app.collection.create).toHaveBeenCalledWith("Cities", ["d1", "d2"]);
    expect(onOpenCollection).toHaveBeenCalledWith("c1");
    cleanup();
    app.collection.list.mockResolvedValue([{ id: "c7", title: "Cities", added: "", docs: 2, books: ["d2", "d1"], questions: 4 }]);
    render(<Shown at="t2" />);
    await userEvent.click(await screen.findByRole("button", { name: "Ask these together" }));
    expect(app.collection.create).toHaveBeenCalledOnce();
    expect(onOpenCollection).toHaveBeenLastCalledWith("c7");
  });

  it("says why a change could not be made, and changes nothing", async () => {
    render(<Shown />);
    app.topics.rename.mockRejectedValue(new Error('There is already a folder called "Money". Merge the two instead.'));
    await userEvent.click(await screen.findByRole("button", { name: "Rename Cities" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("Merge the two instead.");
    expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
  });
});

describe("the colours of the books", () => {
  const looks = (within: string) => [...document.querySelectorAll(within)].map((b) => b.className.match(/cover-\d+/)?.[0]);
  beforeEach(() => app.topics.get.mockResolvedValue(sorted()));

  it("are those of their topics, wherever a book is shown", async () => {
    app.collection.list.mockResolvedValue([{ id: "c7", title: "Both", added: "", docs: 2, books: ["d1", "d3"], questions: 0 }]);
    render(<Shown />);
    await screen.findByText("Folders");
    expect(new Set(looks('.topics [aria-label^="Cities"] i'))).toEqual(new Set(["cover-1"]));
    expect(new Set(looks('.topics [aria-label^="Money"] i'))).toEqual(new Set(["cover-5"]));
    expect(looks(".books i")).toEqual(["cover-1", "cover-5"]);
    await userEvent.click(screen.getByRole("button", { name: "Cities, 2 documents" }));
    expect(looks(".docs .book")).toEqual(["cover-1", "cover-1"]);
  });

  /** What opens round a book when it is pressed. */
  const round = (name: string) => screen.queryByRole("group", { name: `Colour of ${name}` });

  it("can be changed for a whole topic by one press; a folder always has one colour, and nothing but the colours is offered for it", async () => {
    render(<Shown />);
    const book = await screen.findByRole("button", { name: "Colour of Cities" });
    await userEvent.click(book);
    expect(within(round("Cities")!).getByRole("button", { name: "Blue" }).getAttribute("aria-pressed")).toBe("true");
    // The twelve colours, and no other choice under them.
    expect(within(round("Cities")!).getAllByRole("button")).toHaveLength(12);
    app.topics.setCover.mockResolvedValueOnce(sorted({ topics: [{ ...cities, cover: 6 }, money] }));
    await userEvent.click(within(round("Cities")!).getByRole("button", { name: "Plum" }));
    expect(app.topics.setCover).toHaveBeenCalledExactlyOnceWith("t2", 6);
    expect(round("Cities")).toBeNull();
    await userEvent.click(book);
    expect(within(round("Cities")!).getByRole("button", { name: "Plum" }).getAttribute("aria-pressed")).toBe("true");
    // Its row was there all along.
    expect(topicRows()).toHaveLength(3);
  });

  it("can be chosen for one book by pressing it, which does not open the document, and left to its topic again", async () => {
    render(<Shown at="t2" />);
    const book = await screen.findByRole("button", { name: "Colour of Title 1" });
    expect(book.querySelector(".book")).not.toBeNull();
    await userEvent.click(book);
    expect(book.getAttribute("aria-expanded")).toBe("true");
    // It has none of its own yet, so there is nothing to take back.
    expect(within(round("Title 1")!).queryByRole("button", { name: "Same as its folder" })).toBeNull();
    await userEvent.click(within(round("Title 1")!).getByRole("button", { name: "Rose" }));
    expect(app.doc.setCover).toHaveBeenLastCalledWith("d1", 10);
    expect(looks(".docs .book")).toEqual(["cover-10", "cover-1"]);
    expect(round("Title 1")).toBeNull();
    expect(document.activeElement).toBe(book);
    await userEvent.click(book);
    await userEvent.click(within(round("Title 1")!).getByRole("button", { name: "Same as its folder" }));
    expect(app.doc.setCover).toHaveBeenLastCalledWith("d1", null);
    expect(looks(".docs .book")).toEqual(["cover-1", "cover-1"]);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("are tried on the book in the middle while they are pointed at", async () => {
    render(<Shown at="t2" />);
    await userEvent.click(await screen.findByRole("button", { name: "Colour of Title 1" }));
    const middle = () => round("Title 1")!.querySelector(".book")!.className;
    expect(middle()).toContain("cover-1");
    await userEvent.hover(within(round("Title 1")!).getByRole("button", { name: "Sage" }));
    expect(middle()).toContain("cover-4");
    await userEvent.unhover(within(round("Title 1")!).getByRole("button", { name: "Sage" }));
    expect(middle()).toContain("cover-1");
    expect(app.doc.setCover).not.toHaveBeenCalled();
  });

  it("are put away by Escape, by a press of anything but a colour, and by going to another window, with nothing changed", async () => {
    render(<Shown at="t2" />);
    const book = await screen.findByRole("button", { name: "Colour of Title 1" });
    for (const away of [() => userEvent.keyboard("{Escape}"), () => userEvent.click(screen.getByRole("heading", { level: 1 })), () => userEvent.click(book), () => userEvent.click(round("Title 1")!.querySelector(".book")!), () => userEvent.click(round("Title 1")!), () => act(() => void window.dispatchEvent(new Event("blur")))]) {
      await userEvent.click(book);
      expect(round("Title 1")).not.toBeNull();
      await away();
      expect(round("Title 1")).toBeNull();
    }
    expect(app.doc.setCover).not.toHaveBeenCalled();
  });

  it("can be gone round with the arrow keys", async () => {
    render(<Shown />);
    await userEvent.click(await screen.findByRole("button", { name: "Colour of Cities" }));
    const all = within(round("Cities")!).getAllByRole("button");
    expect(all).toHaveLength(12);
    expect(document.activeElement).toBe(within(round("Cities")!).getByRole("button", { name: "Blue" }));
    const at = all.indexOf(document.activeElement as HTMLElement);
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(all[(at + 1) % 12]);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(document.activeElement).toBe(all[(at + 11) % 12]);
  });

  it("can be chosen in a library with no topics too", async () => {
    app.topics.get.mockResolvedValue(sorted({ on: null, topics: [] }));
    render(<Shown />);
    const book = await screen.findByRole("button", { name: "Colour of Title 1" });
    await userEvent.click(book);
    await userEvent.click(screen.getByRole("button", { name: "White" }));
    expect(app.doc.setCover).toHaveBeenLastCalledWith("d1", 3);
    await userEvent.click(book);
    expect(screen.getByRole("button", { name: "Automatic" })).toBeTruthy();
  });
});

describe("recent documents in one list", () => {
  it("are those that were opened; in a short list only the last few, and none in one seen at a glance", async () => {
    openedNow("d5", new Date("2026-12-22T10:00:00Z"));
    render(<Shown />);
    const recent = await screen.findByRole("list", { name: "Recent" });
    expect([...recent.querySelectorAll(".title")].map((t) => t.textContent)).toEqual(["Title 5"]);
    cleanup();
    app.library.list.mockResolvedValue(docs.slice(0, 7));
    render(<Shown />);
    let last = await screen.findByRole("list", { name: "Where you left off" });
    expect([...last.querySelectorAll(".title")].map((t) => t.textContent)).toEqual(["Title 5"]);
    expect(screen.queryByRole("list", { name: "Recent" })).toBeNull();
    openedNow("d6", new Date("2026-12-21T10:00:00Z"));
    openedNow("d2", new Date("2026-12-20T10:00:00Z"));
    openedNow("d3", new Date("2026-12-19T10:00:00Z"));
    cleanup();
    render(<Shown />);
    // The last few, as one that was only looked into for a moment is not the one that is being read.
    last = await screen.findByRole("list", { name: "Where you left off" });
    expect([...last.querySelectorAll(".title")].map((t) => t.textContent)).toEqual(["Title 5", "Title 6", "Title 2"]);
    // It is not there twice, and what can be done with it can be done where it is.
    expect(screen.getAllByText("Title 5")).toHaveLength(1);
    expect(within(last).getByRole("button", { name: "Delete Title 5" })).toBeTruthy();
    cleanup();
    app.library.list.mockResolvedValue(docs.slice(3, 6));
    render(<Shown />);
    await screen.findByText("Title 5");
    expect(screen.queryByRole("list", { name: "Where you left off" })).toBeNull();
  });
});
