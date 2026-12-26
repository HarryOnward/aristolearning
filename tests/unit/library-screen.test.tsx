// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { coverOf } from "../../src/renderer/src/cover";
import { Library } from "../../src/renderer/src/Library";
import type { CollectionSummary, DocSummary } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const doc = (over: Partial<DocSummary>): DocSummary => ({ id: "20261218-093000-a", title: "Attention Is All You Need", added: "2026-12-18T09:30:00.000Z", questions: 0, pages: 15, ...over });

describe("the library screen", () => {
  it("asks for a folder when none has been chosen", async () => {
    const { app } = stubApp();
    app.library.root.mockResolvedValue(null);
    render(<Library onOpen={() => {}} />);
    expect(await screen.findByText("Choose a folder to keep your documents and questions in.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Library" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose folder" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add file" })).toBeNull();
  });

  it("looks for what is typed anywhere on it, goes through the list with the arrows, and opens the first with Enter", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "a", title: "First" }), doc({ id: "b", title: "Second" })]);
    app.library.search.mockResolvedValue([{ id: "b", page: 4, snippet: "", words: "se" } as never]);
    const onOpen = vi.fn();
    render(<Library onOpen={onOpen} />);
    await screen.findByText("First");
    await userEvent.keyboard("se");
    const field = screen.getByRole("searchbox", { name: "Find" }) as HTMLInputElement;
    expect([document.activeElement, field.value]).toEqual([field, "se"]);
    await waitFor(() => expect(screen.queryByText("First")).toBeNull());
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toContain("Second");
    await userEvent.keyboard("{ArrowUp}{Enter}");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("b", { page: 4, words: "se" });
  });

  it("shows what the reader asked and noted that was found, in documents and in collections, and opens it", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "a", title: "First" }), doc({ id: "b", title: "Second" })]);
    app.collection.list.mockResolvedValue([{ id: "c", title: "Both", added: "", docs: 2, books: ["a", "b"], questions: 1 }, { id: "e", title: "Neither", added: "", docs: 2, books: ["a", "b"], questions: 0 }]);
    app.library.search.mockResolvedValue([
      { id: "b", inTitle: false, in: "question", asked: { n: 4, i: 1 }, page: 2, snippet: "What should a council do?" },
      { id: "a", inTitle: false, in: "note", note: 7, page: 3, snippet: "For the council memo." },
      { id: "c", collection: true, inTitle: false, in: "answer", asked: { n: 1, i: 0 }, snippet: "Only on the council." },
    ]);
    const [onOpen, onOpenCollection] = [vi.fn(), vi.fn()];
    render(<Library onOpen={onOpen} onOpenCollection={onOpenCollection} />);
    await screen.findByText("Neither");
    await userEvent.keyboard("council");
    expect(await screen.findByText("Your question: What should a council do?")).toBeTruthy();
    expect(screen.getByText("An answer: Only on the council.")).toBeTruthy();
    expect(screen.queryByText("Neither")).toBeNull();
    await userEvent.click(screen.getByText("Second"));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("b", { page: 2, asked: { n: 4, i: 1 } });
    await userEvent.click(screen.getByText("First"));
    expect(onOpen).toHaveBeenLastCalledWith("a", { page: 3, note: 7 });
    await userEvent.click(screen.getByText("Both"));
    expect(onOpenCollection).toHaveBeenCalledExactlyOnceWith("c", 1);
  });

  it("moves on to the empty library once a folder is chosen", async () => {
    const { app } = stubApp();
    app.library.root.mockResolvedValue(null);
    render(<Library onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Choose folder" }));
    expect(app.library.choose).toHaveBeenCalledOnce();
    expect(await screen.findByText("Add a file or a web page to start reading.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose folder" })).toBeNull();
  });

  it("stays put when choosing a folder is cancelled", async () => {
    const { app } = stubApp();
    app.library.root.mockResolvedValue(null);
    app.library.choose.mockResolvedValue(null);
    render(<Library onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Choose folder" }));
    expect(screen.getByRole("button", { name: "Choose folder" })).toBeTruthy();
  });

  it("invites a first PDF when the library is empty", async () => {
    stubApp();
    render(<Library onOpen={() => {}} />);
    expect(await screen.findByText("Add a file or a web page to start reading.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add file" })).toBeTruthy();
  });

  it("says the library folder cannot be found, instead of looking empty, and offers another folder", async () => {
    const { app } = stubApp();
    const gone = "The library folder /lib cannot be found. It may have been moved or renamed, or be on a drive that is not connected.";
    app.library.list.mockRejectedValue(new Error(gone));
    render(<Library onOpen={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toBe(gone);
    expect(screen.queryByText("Add a file or a web page to start reading.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add file" })).toBeNull();

    app.library.choose.mockResolvedValue("/elsewhere");
    app.library.list.mockResolvedValue([doc({ title: "Found again" })]);
    await userEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    expect(await screen.findByText("Found again")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lists documents with how many questions each has", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "c", title: "Third", questions: 3 }), doc({ id: "b", title: "Second", questions: 1 }), doc({ id: "a", title: "First", questions: 0 })]);
    render(<Library onOpen={() => {}} />);
    await screen.findByText("Third");
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector(".doc")?.textContent)).toEqual(["Third3 questions", "Second1 question", "FirstNo questions yet"]);
    expect(screen.queryByText("Add a file or a web page to start reading.")).toBeNull();
  });

  it("opens a document when it is clicked", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "the-id", title: "Third" })]);
    const onOpen = vi.fn();
    render(<Library onOpen={onOpen} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Third/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("the-id");
  });

  describe("finding by keyword", () => {
    const three = [doc({ id: "c", title: "Third", questions: 3 }), doc({ id: "b", title: "Second", questions: 1 }), doc({ id: "a", title: "First" })];
    const titles = () => [...document.querySelectorAll(".doc .title")].map((el) => el.textContent);

    it("lists only what is found, with the words around a match in the text, and everything again once cleared", async () => {
      const { app } = stubApp();
      app.library.list.mockResolvedValue(three);
      app.library.search.mockResolvedValue([{ id: "a", inTitle: true }, { id: "c", inTitle: false, page: 4, snippet: "…the first law of motion…" }]);
      render(<Library onOpen={() => {}} />);
      const box = await screen.findByRole("searchbox", { name: "Find" });
      await userEvent.type(box, "first");
      await waitFor(() => expect(titles()).toEqual(["First", "Third"]));
      expect(app.library.search).toHaveBeenLastCalledWith("first");
      expect(document.querySelector(".doc .found")?.textContent).toBe("p. 4: …the first law of motion…");
      await userEvent.type(box, "{Escape}");
      await waitFor(() => expect(titles()).toEqual(["Third", "Second", "First"]));
      expect((box as HTMLInputElement).value).toBe("");
    });

    it("does not put a document that is found under the heading of the collections", async () => {
      const { app } = stubApp();
      app.library.list.mockResolvedValue(three);
      app.collection.list.mockResolvedValue([{ id: "k", title: "Firsts", added: "2026-12-19T09:30:00.000Z", docs: 1, books: ["a"], questions: 0 }]);
      app.library.search.mockResolvedValue([{ id: "k", collection: true, inTitle: true }, { id: "a", inTitle: true }]);
      render(<Library onOpen={() => {}} />);
      await userEvent.type(await screen.findByRole("searchbox", { name: "Find" }), "first");
      await waitFor(() => expect(titles()).toEqual(["Firsts", "First"]));
      expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Collections", "Documents"]);
    });

    it("says so when nothing is found", async () => {
      const { app } = stubApp();
      app.library.list.mockResolvedValue(three);
      app.library.search.mockResolvedValue([]);
      render(<Library onOpen={() => {}} />);
      await userEvent.type(await screen.findByRole("searchbox", { name: "Find" }), "zebra ");
      await screen.findByText("Nothing in the library matches “zebra”.");
      expect(titles()).toEqual([]);
    });
  });

  it("does not say again what file a document came from when the file is called what the document is", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Why Bread Goes Stale", file: "why-bread-goes-stale.md" })]);
    render(<Library onOpen={() => {}} />);
    await screen.findByRole("button", { name: /^Why Bread/ });
    expect(screen.queryByText("why-bread-goes-stale.md")).toBeNull();
  });

  it("shows, under a document's name, the PDF it was made from", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Attention Is All You Need", file: "1706.03762v7.pdf" })]);
    render(<Library onOpen={() => {}} />);
    await screen.findByText("Attention Is All You Need");
    expect(document.querySelector(".doc .attached")?.textContent).toBe("1706.03762v7.pdf");
  });

  it("lets the reader rename a document where it is listed", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "the-id", title: "scan0001" })]);
    const onOpen = vi.fn();
    render(<Library onOpen={onOpen} />);
    await userEvent.click(await screen.findByRole("button", { name: "Rename scan0001" }));
    const box = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    expect(box.value).toBe("scan0001");
    expect(document.activeElement).toBe(box);
    app.library.list.mockResolvedValue([doc({ id: "the-id", title: "How We Read Now" })]);
    await userEvent.clear(box);
    await userEvent.type(box, "How We Read Now{Enter}");
    expect(app.doc.rename).toHaveBeenCalledExactlyOnceWith("the-id", "How We Read Now");
    await screen.findByRole("button", { name: /^How We Read Now/ });
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("leaves the name as it was when renaming is given up with Escape", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(<Library onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Rename Third" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), " changed{Escape}");
    expect(app.doc.rename).not.toHaveBeenCalled();
    screen.getByRole("button", { name: /^Third/ });
    // The keyboard is back where it was, not at the top of the window.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename Third" })));
  });

  it("adds the files dropped anywhere on the window, and says which could not be added", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(<Library onOpen={() => {}} />);
    const main = await screen.findByRole("main");
    const files = [new File(["%PDF"], "paper.pdf"), new File(["x"], "notes.txt")];
    // Beside the sheet, not on it: the whole window is where they land.
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["Files"], files } });
    const veil = screen.getByText("Drop here");
    // It lies over the window and takes no room in the sheet: nothing there moves.
    expect(main.contains(veil)).toBe(false);
    app.library.addDropped.mockResolvedValue({ added: [doc({ id: "new", title: "Paper" })], problems: ['"notes.txt" could not be read.'] });
    app.library.list.mockResolvedValue([doc({ id: "new", title: "Paper" }), doc({ title: "Third" })]);
    fireEvent.drop(document.body, { dataTransfer: { types: ["Files"], files } });
    expect(app.library.addDropped).toHaveBeenCalledExactlyOnceWith(files);
    await screen.findByRole("button", { name: /^Paper/ });
    expect(screen.getByRole("alert").textContent).toBe('"notes.txt" could not be read.');
    expect(screen.queryByText("Drop here")).toBeNull();
  });

  it("says where to drop only while files are held over the window", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(<Library onOpen={() => {}} />);
    const main = await screen.findByRole("main");
    const dataTransfer = { types: ["Files"], files: [] };
    // Every element crossed reports its own enter and leave: only the last leave is the window's.
    fireEvent.dragEnter(document.body, { dataTransfer });
    fireEvent.dragEnter(main, { dataTransfer });
    fireEvent.dragLeave(document.body, { dataTransfer });
    screen.getByText("Drop here");
    fireEvent.dragLeave(main, { dataTransfer });
    expect(screen.queryByText("Drop here")).toBeNull();
  });

  it("takes no notice of text or links dragged over it", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(<Library onOpen={() => {}} />);
    await screen.findByRole("main");
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["text/plain"], files: [] } });
    expect(screen.queryByText("Drop here")).toBeNull();
  });

  it("takes no notice of a link or a picture of its own that is dragged within the window", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(<Library onOpen={() => {}} />);
    const main = await screen.findByRole("main");
    // A link of the window's own carries an address, and a picture a file, as what comes from outside does.
    const dataTransfer = { types: ["text/uri-list", "text/html", "Files"], files: [], getData: () => "https://example.org/a-painting" };
    fireEvent.dragStart(main, { dataTransfer });
    fireEvent.dragEnter(document.body, { dataTransfer });
    expect(screen.queryByText("Drop here")).toBeNull();
    await act(async () => void fireEvent.drop(document.body, { dataTransfer }));
    expect(app.library.addLink).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Web address" })).toBeNull();
    fireEvent.dragEnd(main, { dataTransfer });
    // What comes from outside after that is taken as before.
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["Files"], files: [] } });
    screen.getByText("Drop here");
  });

  it("stops saying where to drop when what the files first came over was taken away under them", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(<Library onOpen={() => {}} />);
    const main = await screen.findByRole("main");
    const dataTransfer = { types: ["Files"], files: [] };
    const gone = document.body.appendChild(document.createElement("div"));
    fireEvent.dragEnter(gone, { dataTransfer });
    screen.getByText("Drop here");
    // The window hears of the next thing they are over, and never that they left what is gone.
    gone.remove();
    fireEvent.dragEnter(main, { dataTransfer });
    screen.getByText("Drop here");
    fireEvent.dragLeave(main, { dataTransfer });
    expect(screen.queryByText("Drop here")).toBeNull();
  });

  it("stops saying where to drop once the pointer moves over the window: nothing is carried while it does", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(<Library onOpen={() => {}} />);
    const main = await screen.findByRole("main");
    const gone = document.body.appendChild(document.createElement("div"));
    fireEvent.dragEnter(gone, { dataTransfer: { types: ["Files"], files: [] } });
    screen.getByText("Drop here");
    // Taken away under the files, it never says that they left.
    gone.remove();
    fireEvent.pointerMove(main);
    expect(screen.queryByText("Drop here")).toBeNull();
    // Nor is a drag that began in the window, and whose end was never heard of, still held against what comes from outside.
    const own = main.appendChild(document.createElement("a"));
    fireEvent.dragStart(own, { dataTransfer: { types: ["text/uri-list"], files: [] } });
    own.remove();
    fireEvent.pointerMove(main);
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["Files"], files: [] } });
    screen.getByText("Drop here");
  });

  it("takes nothing dropped while something lies over it", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    render(
      <div inert>
        <Library onOpen={() => {}} />
      </div>,
    );
    await waitFor(() => expect(document.querySelector("main")).toBeTruthy());
    const files = [new File(["%PDF"], "paper.pdf")];
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["Files"], files } });
    expect(screen.queryByText("Drop here")).toBeNull();
    fireEvent.drop(document.body, { dataTransfer: { types: ["Files"], files } });
    expect(app.library.addDropped).not.toHaveBeenCalled();
  });

  it("shows why a broken document cannot be opened, and does not open it", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "bad", title: "bad", broken: "The record file /lib/bad/record.json is not valid JSON. It was left unchanged." })]);
    const onOpen = vi.fn();
    render(<Library onOpen={onOpen} />);
    const message = await screen.findByText(/is not valid JSON\. It was left unchanged\./);
    await userEvent.click(message);
    await userEvent.click(screen.getByText("bad"));
    expect(onOpen).not.toHaveBeenCalled();
    // It can be deleted (and put in a folder where there is one): its name is not to be changed while its record cannot be read.
    expect(screen.getAllByRole("button", { name: /bad/ }).map((el) => el.textContent)).toEqual(["Delete"]);
  });

  it("adds a web page by its address, saying that it is at work, and shows where it is from", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "a", title: "Old" })]);
    let done = (_: DocSummary) => {};
    app.library.addLink.mockReturnValue(new Promise((r) => (done = r)));
    render(<Library onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add link" }));
    const box = screen.getByRole("textbox", { name: "Web address" });
    expect(document.activeElement).toBe(box);
    await userEvent.type(box, "https://www.example.org/a{Enter}");
    expect(app.library.addLink).toHaveBeenCalledExactlyOnceWith("https://www.example.org/a");
    expect((screen.getByRole("button", { name: "Adding…" }) as HTMLButtonElement).disabled).toBe(true);
    const page = { ...doc({ id: "b", title: "On Margins" }), url: "https://www.example.org/a" };
    app.library.list.mockResolvedValue([page]);
    await act(async () => done(page));
    await screen.findByRole("button", { name: /On Margins.*example\.org/ });
    expect(screen.queryByRole("textbox", { name: "Web address" })).toBeNull();
  });

  it("keeps the address to be mended when nothing could be read there, and puts it away on Escape", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "a", title: "Old" })]);
    app.library.addLink.mockRejectedValue(new Error("There is no site called exmaple.org."));
    render(<Library onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add link" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Web address" }), "https://exmaple.org{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("There is no site called exmaple.org.");
    expect((screen.getByRole("textbox", { name: "Web address" }) as HTMLInputElement).value).toBe("https://exmaple.org");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: "Web address" })).toBeNull();
  });

  it("takes an address that is pasted on the library, but not one pasted in a box, and goes nowhere until told to", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "a", title: "Old" })]);
    render(<Library onOpen={() => {}} />);
    const find = await screen.findByRole("searchbox");
    // It listens for what is pasted only once it has been drawn, which on a busy computer is a moment later.
    await act(async () => {});
    const paste = (on: Element, text: string) => fireEvent.paste(on, { clipboardData: { getData: () => text } });
    paste(find, "https://example.org/a");
    paste(document.body, "just some words");
    expect(screen.queryByRole("textbox", { name: "Web address" })).toBeNull();
    paste(document.body, " https://example.org/a\n");
    expect((screen.getByRole("textbox", { name: "Web address" }) as HTMLInputElement).value).toBe("https://example.org/a");
    expect(app.library.addLink).not.toHaveBeenCalled();
  });

  it("adds a link dragged out of a browser", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "a", title: "Old" })]);
    render(<Library onOpen={() => {}} />);
    await screen.findByText("Old");
    const dataTransfer = { types: ["text/uri-list", "text/plain"], files: [], getData: () => "# a note\r\nhttps://example.org/a" };
    fireEvent.dragEnter(document.body, { dataTransfer });
    screen.getByText("Drop here");
    await act(async () => void fireEvent.drop(document.body, { dataTransfer }));
    expect(app.library.addLink).toHaveBeenCalledExactlyOnceWith("https://example.org/a");
  });

  it("adds a PDF and shows it in the list", async () => {
    const { app } = stubApp();
    const added = doc({ id: "new", title: "New paper" });
    app.library.add.mockImplementation(async () => {
      app.library.list.mockResolvedValue([added]);
      return added;
    });
    render(<Library onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add file" }));
    expect(await screen.findByText("New paper")).toBeTruthy();
  });

  it("says why a file could not be added and keeps the list", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ title: "Third" })]);
    app.library.add.mockRejectedValue(new Error('"notes.pdf" could not be read as a PDF.'));
    render(<Library onOpen={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Add file" }));
    expect((await screen.findByRole("alert")).textContent).toBe('"notes.pdf" could not be read as a PDF.');
    expect(screen.getByText("Third")).toBeTruthy();
    await waitFor(() => expect((screen.getByRole("button", { name: "Add file" }) as HTMLButtonElement).disabled).toBe(false));
  });
});

describe("collections on the library screen", () => {
  const a = doc({ id: "a", title: "First paper" });
  const b = doc({ id: "b", title: "Second paper" });
  const c = doc({ id: "c", title: "Third paper" });
  const col = (over: Partial<CollectionSummary>): CollectionSummary => ({ id: "c1", title: "Attention", added: "2026-12-19T09:30:00.000Z", docs: 3, books: ["a", "b", "c"], questions: 2, ...over });

  it("lists the collections above the documents, and opens one", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([a, b]);
    app.collection.list.mockResolvedValue([col({}), col({ id: "c2", title: "Alone", docs: 1, questions: 0 }), col({ id: "c3", title: "c3", docs: 0, questions: 0, broken: "The record file is not valid JSON." })]);
    const onOpenCollection = vi.fn();
    render(<Library onOpen={() => {}} onOpenCollection={onOpenCollection} />);
    const list = await screen.findByRole("list", { name: "Collections" });
    expect(list.textContent).toContain("3 documents, 2 questions");
    expect(list.textContent).toContain("1 document, No questions yet");
    // Beside its name, the books it holds, each with its own cover.
    expect([...list.querySelector("li")!.querySelectorAll(".books i")].map((el) => el.className)).toEqual([coverOf("a"), coverOf("b"), coverOf("c")]);
    expect(list.textContent).toContain("The record file is not valid JSON.");
    await userEvent.click(screen.getByRole("button", { name: /^Attention/ }));
    expect(onOpenCollection).toHaveBeenCalledExactlyOnceWith("c1");
    expect(list.compareDocumentPosition(screen.getByText("First paper")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renames a collection where it is listed", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([a, b]);
    app.collection.list.mockResolvedValueOnce([col({})]).mockResolvedValue([col({ title: "Transformers" })]);
    render(<Library onOpen={() => {}} onOpenCollection={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Rename Attention" }));
    const name = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(name.value).toBe("Attention");
    await userEvent.clear(name);
    await userEvent.type(name, "Transformers{Enter}");
    expect(app.collection.rename).toHaveBeenCalledExactlyOnceWith("c1", "Transformers");
    expect(app.doc.rename).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: /^Transformers/ })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  });

  it("deletes a document once the reader has said so, naming what goes with it", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValueOnce([a, b]).mockResolvedValue([b]);
    render(<Library onOpen={() => {}} onOpenCollection={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete First paper" }));
    const sure = screen.getByRole("group", { name: "Delete First paper" });
    expect(sure.textContent).toContain("Move “First paper” to the Trash, with its questions and notes?");
    expect(document.activeElement?.textContent).toBe("Cancel");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group", { name: "Delete First paper" })).toBeNull();
    expect(app.doc.remove).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete First paper" })));
    await userEvent.click(screen.getByRole("button", { name: "Delete First paper" }));
    await userEvent.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(app.doc.remove).toHaveBeenCalledExactlyOnceWith("a");
    await waitFor(() => expect(screen.queryByText("First paper")).toBeNull());
    expect(screen.getByText("Second paper")).toBeTruthy();
  });

  it("puts away a renaming and the question before deleting at a press elsewhere, but no name that was changed", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([a, b]);
    app.collection.list.mockResolvedValue([col({})]);
    render(<Library onOpen={() => {}} onOpenCollection={() => {}} />);
    const elsewhere = () => userEvent.click(screen.getByRole("heading", { level: 1 }));
    for (const name of ["First paper", "Attention"]) {
      await userEvent.click(await screen.findByRole("button", { name: `Rename ${name}` }));
      await elsewhere();
      expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: `Rename ${name}` }));
      await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "!");
      await elsewhere();
      expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe(`${name}!`);
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await userEvent.click(screen.getByRole("button", { name: `Delete ${name}` }));
      await elsewhere();
      expect(screen.queryByRole("group", { name: `Delete ${name}` })).toBeNull();
    }
    expect(app.doc.rename).not.toHaveBeenCalled();
    expect(app.collection.rename).not.toHaveBeenCalled();
    expect(app.doc.remove).not.toHaveBeenCalled();
    expect(app.collection.remove).not.toHaveBeenCalled();
  });

  it("says before deleting a document that a collection will miss it", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([a, b]);
    app.collection.list.mockResolvedValue([col({ books: ["a", "b"] })]);
    render(<Library onOpen={() => {}} onOpenCollection={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete First paper" }));
    expect(screen.getByRole("group", { name: "Delete First paper" }).textContent).toContain("The collection “Attention” can no longer read it.");
  });

  it("deletes a document that cannot be read, and a collection, and says why when it cannot", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([a, doc({ id: "x", title: "broken-one", broken: "The record file is not valid JSON." })]);
    app.collection.list.mockResolvedValue([col({})]);
    app.doc.remove.mockRejectedValue(new Error("The volume has no Trash."));
    render(<Library onOpen={() => {}} onOpenCollection={() => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Delete broken-one" }));
    await userEvent.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(app.doc.remove).toHaveBeenCalledExactlyOnceWith("x");
    expect((await screen.findByRole("alert")).textContent).toBe("The volume has no Trash.");
    await userEvent.click(screen.getByRole("button", { name: "Delete Attention" }));
    expect(screen.getByRole("group", { name: "Delete Attention" }).textContent).toContain("Its documents stay in the library.");
    await userEvent.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(app.collection.remove).toHaveBeenCalledExactlyOnceWith("c1");
  });

  it("shows no collections heading when there are none", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([a]);
    render(<Library onOpen={() => {}} onOpenCollection={() => {}} />);
    await screen.findByText("First paper");
    expect(screen.queryByRole("list", { name: "Collections" })).toBeNull();
  });
});
