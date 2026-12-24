// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Library } from "../../src/renderer/src/Library";
import { TONES, coverOf } from "../../src/renderer/src/cover";
import type { DocSummary, Topic } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const doc = (over: Partial<DocSummary>): DocSummary => ({ id: "20261218-093000-a", title: "Attention Is All You Need", added: "2026-12-18T09:30:00.000Z", questions: 0, pages: 15, ...over });

describe("a document's cover", () => {
  it("is the same every time for the same document, so a book keeps its look", () => {
    for (const id of ["20261218-093000-a", "x", "信息论"]) expect(coverOf(id)).toBe(coverOf(id));
  });
  it("varies from one document to the next, through all the covers there are", () => {
    const covers = Array.from({ length: 60 }, (_, i) => coverOf(`20261218-0930${String(i).padStart(2, "0")}-doc ${i}`));
    expect(new Set(covers).size).toBe(TONES);
    for (const c of covers) expect(c).toMatch(/^cover-[0-5]$/);
  });
});

describe("the colour of a book", () => {
  const topic = (cover: Topic["cover"]): Topic => ({ id: "t1", name: "Cities", docs: ["a", "b"], cover });
  it("is its topic's, a little lighter or not from one book to the next, always the same for the same one", () => {
    const covers = Array.from({ length: 30 }, (_, i) => coverOf(`doc ${i}`, undefined, topic(7)));
    expect(covers.every((c) => /^cover-7( lift-[12])?$/.test(c))).toBe(true);
    expect(new Set(covers).size).toBe(3);
    expect(coverOf("doc 1", undefined, topic(7))).toBe(covers[1]);
  });
  it("is mixed where the topic is, as in a library with no topics", () => {
    expect(coverOf("a", undefined, topic("mixed"))).toBe(coverOf("a"));
  });
  it("is the one the reader chose, whatever the topic", () => {
    expect(coverOf("a", 9, topic(7))).toBe("cover-9");
    expect(coverOf("a", 9)).toBe("cover-9");
  });
});

describe("the library", () => {
  it("is one list, with no choice of views, even where a shelf was once chosen", async () => {
    const { app } = stubApp();
    app.library.list.mockResolvedValue([doc({ id: "c", title: "Third", questions: 3 }), doc({ id: "b", title: "Second", questions: 1 }), doc({ id: "a", title: "First" })]);
    // What an earlier version kept when the reader chose its shelf.
    localStorage.setItem("library.view", "shelf");
    render(<Library onOpen={() => {}} />);
    await screen.findByText("Third");
    expect(screen.queryByRole("group", { name: "View" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Shelf" })).toBeNull();
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector(".doc")?.textContent)).toEqual(["Third3 questions", "Second1 question", "FirstNo questions yet"]);
    expect(document.querySelector(".spine")).toBeNull();
  });
});
