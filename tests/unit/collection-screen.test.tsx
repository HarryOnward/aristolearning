// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CollectionView, DocSummary, SourceView } from "../../src/shared/types";
import { coverOf } from "../../src/renderer/src/cover";
import { stubApp } from "./helpers/app-stub";

// The questions panel has tests of its own; here it only says what it was given.
vi.mock("../../src/renderer/src/Conversation", () => ({
  TurnView: () => null,
  Conversation: (p: { docId: string; attention?: number; collection?: { sources: SourceView[]; onCite: (s: SourceView, page: number, from: { n?: number; quote?: string; claim?: string }) => void }; show?: { n: number } | null }) => (
    <div data-testid="conversation">
      <span data-testid="attention">{p.attention ?? 0}</span>
      {p.docId}:{p.collection?.sources.map((s) => s.n).join(",")}
      <span data-testid="show">{p.show?.n}</span>
      <button onClick={() => p.collection?.onCite(p.collection.sources[1]!, 7, { n: 3, claim: "One is quadratic" })}>follow a marker</button>
    </div>
  ),
}));
const { Collection } = await import("../../src/renderer/src/Collection");

afterEach(cleanup);

const sources: SourceView[] = [
  { n: 1, id: "doc-a", title: "First paper", pages: 15, hasText: true },
  { n: 2, id: "doc-b", title: "Second paper", pages: 1, hasText: true },
  { n: 3, id: "doc-x", title: "Taken out", pages: 4, hasText: true, removed: true },
  { n: 4, id: "doc-s", title: "A scan", pages: 4, hasText: false },
  { n: 5, id: "doc-g", title: "Gone paper", pages: 0, hasText: false, missing: true },
];
const view = (over: Partial<CollectionView> = {}): CollectionView => ({ id: "c", title: "Pair", added: "2026-12-19T09:30:00.000Z", sources, questions: [], ...over });
const summary = (id: string, title: string): DocSummary => ({ id, title, added: "2026-12-18T09:30:00.000Z", questions: 0, pages: 3 });

async function setup() {
  const stub = stubApp();
  stub.app.collection.get.mockResolvedValue(view());
  const onBack = vi.fn();
  const onOpenDoc = vi.fn();
  render(<Collection id="c" onBack={onBack} onOpenDoc={onOpenDoc} />);
  await screen.findByRole("heading", { name: "Pair" });
  return { ...stub, onBack, onOpenDoc, docs: () => screen.getByRole("list", { name: "Documents" }) };
}

describe("the books of a collection", () => {
  it("have the colours they have in the library", async () => {
    const { app } = stubApp();
    app.collection.get.mockResolvedValue(view({ sources: [{ ...sources[0]!, cover: 9 }, sources[1]!] }));
    app.topics.get.mockResolvedValue({ on: true, left: 0, topics: [{ id: "t1", name: "Papers", docs: ["doc-a", "doc-b"], cover: 7 }] });
    render(<Collection id="c" onBack={() => {}} onOpenDoc={() => {}} />);
    await screen.findByRole("heading", { name: "Pair" });
    await waitFor(() => expect([...document.querySelectorAll(".sources .book")].map((b) => b.className.match(/cover-\d+/)?.[0])).toEqual(["cover-9", "cover-7"]));
  });

  it("have their folder's colour when the reader made it, and their own when the AI's folders are put away", async () => {
    const { app } = stubApp();
    app.collection.get.mockResolvedValue(view());
    // A colour that the second book does not have by itself, so that it shows where it comes from.
    const other = coverOf("doc-b") === "cover-4" ? 5 : 4;
    app.topics.get.mockResolvedValue({ on: false, left: 0, topics: [{ id: "t1", name: "Papers", docs: ["doc-a"], cover: 7, hand: true }, { id: "t2", name: "Others", docs: ["doc-b"], cover: other }] });
    render(<Collection id="c" onBack={() => {}} onOpenDoc={() => {}} />);
    await screen.findByRole("heading", { name: "Pair" });
    const covers = () => [...document.querySelectorAll(".sources .book")].map((b) => b.className.match(/cover-\d+/)?.[0]);
    await waitFor(() => expect(covers()[0]).toBe("cover-7"));
    expect(covers()[1]).toBe(coverOf("doc-b"));
  });
});

describe("exporting a collection", () => {
  it("is behind one button, saves what was chosen, and is put away by a press elsewhere", async () => {
    const { app } = await setup();
    app.collection.export.mockResolvedValue("Pair, summary.md");
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    await userEvent.click(screen.getByRole("button", { name: "Summary" }));
    await userEvent.click(screen.getByRole("button", { name: "Markdown" }));
    await userEvent.click(screen.getByRole("button", { name: "Save as Markdown" }));
    expect(app.collection.export).toHaveBeenCalledExactlyOnceWith("c", "summary", "markdown");
    expect(screen.getByRole("status").textContent).toBe("Saved as “Pair, summary.md”.");
    await userEvent.click(screen.getByRole("heading", { name: "Pair" }));
    expect(screen.queryByRole("button", { name: "Save as Markdown" })).toBeNull();
  });
});

describe("the map of a collection's questions", () => {
  it("lies over the list, and has a new question begun there", async () => {
    await setup();
    expect(screen.queryByRole("main", { name: "Map of your questions" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    expect(screen.getByRole("main", { name: "Map of your questions" })).toBeTruthy();
    expect(screen.getByText("What the texts say")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Ask a question" }));
    expect(screen.getByRole("main", { name: "Map of your questions" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Ask your own question" }));
    expect(screen.getByTestId("attention").textContent).toBe("0");
  });

  it("hears only of its own questions, not of a document's with the same id", async () => {
    const { pushMap } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    act(() => pushMap({ docId: "c", type: "placing" }));
    expect(screen.queryByText("Finding where your questions belong…")).toBeNull();
    act(() => pushMap({ docId: "c", collection: true, type: "failed", message: "No credit." }));
    expect(screen.getByRole("alert").textContent).toBe("No credit.");
  });
});

describe("a collection's screen", () => {
  it("lists the documents in it now, each under its number, with what is known of it", async () => {
    const { docs } = await setup();
    const rows = within(docs()).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".n")!.textContent)).toEqual(["1", "2", "4", "5"]);
    expect(within(rows[0]!).getByText("15 pages")).toBeTruthy();
    expect(within(rows[1]!).getByText("1 page")).toBeTruthy();
    expect(within(rows[2]!).getByText("No text that can be read")).toBeTruthy();
    expect(within(rows[3]!).getByText("No longer in the library")).toBeTruthy();
    expect(screen.queryByText("Taken out")).toBeNull();
  });

  it("gives the questions panel every document, the removed ones too, so that earlier answers still lead somewhere", async () => {
    await setup();
    expect(screen.getByTestId("conversation").textContent).toContain("c:1,2,3,4,5");
  });

  it("opens a document from the list, and from a marker at its page; one that is gone cannot be opened", async () => {
    const { onOpenDoc, docs } = await setup();
    await userEvent.click(within(docs()).getByRole("button", { name: "First paper" }));
    expect(onOpenDoc).toHaveBeenLastCalledWith("doc-a", undefined);
    await userEvent.click(screen.getByRole("button", { name: "follow a marker" }));
    expect(onOpenDoc).toHaveBeenLastCalledWith("doc-b", 7, { listAt: 3, claim: "One is quadratic" });
    expect(within(docs()).queryByRole("button", { name: "Gone paper" })).toBeNull();
  });

  it("has the question open again that the reader left for one of its pages", async () => {
    stubApp().app.collection.get.mockResolvedValue({ id: "c", title: "Pair", added: "2026-12-19T09:30:00.000Z", sources: [], questions: [] });
    render(<Collection id="c" listAt={3} onBack={() => {}} onOpenDoc={() => {}} />);
    expect((await screen.findByTestId("show")).textContent).toBe("3");
  });

  it("begins a question when the reader chooses to ask", async () => {
    await setup();
    expect(screen.getByTestId("attention").textContent).toBe("0");
    await userEvent.click(screen.getByRole("button", { name: "Ask a question" }));
    expect(screen.getByTestId("attention").textContent).toBe("1");
  });

  it("goes back to the library", async () => {
    const { onBack } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("takes a document out, leaving the rest as they are", async () => {
    const { app, docs } = await setup();
    app.collection.removeDoc.mockResolvedValue(view({ sources: sources.map((s) => (s.n === 2 ? { ...s, removed: true } : s)) }));
    await userEvent.click(within(docs()).getByRole("button", { name: "Remove Second paper from this collection" }));
    expect(app.collection.removeDoc).toHaveBeenCalledExactlyOnceWith("c", 2);
    await waitFor(() => expect(within(docs()).queryByText("Second paper")).toBeNull());
    expect(within(docs()).getByText("First paper")).toBeTruthy();
  });

  it("adds documents chosen from those of the library that are not in it", async () => {
    const { app, docs } = await setup();
    app.library.list.mockResolvedValue([summary("doc-a", "First paper"), summary("doc-x", "Taken out"), summary("doc-n", "New paper"), { ...summary("doc-bad", "Broken"), broken: "unreadable" }]);
    app.collection.addDocs.mockResolvedValue(view({ sources: [...sources, { n: 6, id: "doc-n", title: "New paper", pages: 3, hasText: true }] }));
    await userEvent.click(screen.getByRole("button", { name: "Add documents" }));
    const choices = await screen.findByRole("group", { name: "Documents to add" });
    expect(within(choices).getAllByRole("checkbox").map((c) => c.getAttribute("aria-label") ?? c.parentElement!.textContent)).toEqual(["Taken out", "New paper"]);
    const add = within(choices).getByRole("button", { name: "Add" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    await userEvent.click(within(choices).getByRole("checkbox", { name: "New paper" }));
    await userEvent.click(add);
    expect(app.collection.addDocs).toHaveBeenCalledExactlyOnceWith("c", ["doc-n"]);
    await waitFor(() => expect(within(docs()).getByText("New paper")).toBeTruthy());
    expect(screen.queryByRole("group", { name: "Documents to add" })).toBeNull();
  });

  it("says so when every document of the library is already in it", async () => {
    const { app } = await setup();
    app.library.list.mockResolvedValue([summary("doc-a", "First paper")]);
    await userEvent.click(screen.getByRole("button", { name: "Add documents" }));
    expect(await screen.findByText("Every document in the library is already here.")).toBeTruthy();
  });

  it("can be renamed", async () => {
    const { app } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    const name = screen.getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Attention{Enter}");
    expect(app.collection.rename).toHaveBeenCalledExactlyOnceWith("c", "Attention");
    expect(await screen.findByRole("heading", { name: "Attention" })).toBeTruthy();
  });

  it("is moved to the Trash only once the reader has confirmed it, and the library is then shown", async () => {
    const { app, onBack } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    const sure = screen.getByRole("group", { name: "Delete this collection" });
    expect(sure.textContent).toContain("Move this collection and its questions to the Trash? Its documents stay in the library.");
    await userEvent.click(within(sure).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("group", { name: "Delete this collection" })).toBeNull();
    expect(app.collection.remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(app.collection.remove).toHaveBeenCalledExactlyOnceWith("c");
    await waitFor(() => expect(onBack).toHaveBeenCalledOnce());
  });

  it("stays, and says why, when it could not be moved to the Trash", async () => {
    const { app, onBack } = await setup();
    app.collection.remove.mockRejectedValue(new Error("The volume has no Trash."));
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The volume has no Trash.");
    expect(onBack).not.toHaveBeenCalled();
  });

  it("says what went wrong when the collection cannot be opened, or changed", async () => {
    const stub = stubApp();
    stub.app.collection.get.mockRejectedValue(new Error("The record file is not valid JSON."));
    render(<Collection id="c" onBack={() => {}} onOpenDoc={() => {}} />);
    expect((await screen.findByRole("alert")).textContent).toBe("The record file is not valid JSON.");
    cleanup();
    const { app, docs } = await setup();
    app.collection.removeDoc.mockRejectedValue(new Error("disk full"));
    await userEvent.click(within(docs()).getByRole("button", { name: "Remove First paper from this collection" }));
    expect((await screen.findByRole("alert")).textContent).toBe("disk full");
  });
});
