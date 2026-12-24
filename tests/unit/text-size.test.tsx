// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TextSize, printOf } from "../../src/renderer/src/TextSize";
import type { DocRecord } from "../../src/shared/types";

beforeEach(() => localStorage.clear());
afterEach(() => (cleanup(), delete document.documentElement.dataset["paper"], delete document.documentElement.dataset["answers"]));

const open = async () => {
  render(<TextSize size={1} full={false} onStep={() => {}} />);
  await userEvent.click(screen.getByRole("button", { name: "Text size" }));
};

describe("how the reader has the text", () => {
  it("is put away by Escape, which then does nothing else", async () => {
    const under = vi.fn();
    document.addEventListener("keydown", under);
    await open();
    await userEvent.keyboard("{Escape}");
    document.removeEventListener("keydown", under);
    expect(screen.queryByRole("group", { name: "Text size" })).toBeNull();
    expect(under).not.toHaveBeenCalled();
  });

  it("has the paper white or warm, and the answers in a sans serif or a book's letters, and keeps both", async () => {
    await open();
    expect(document.documentElement.dataset["paper"]).toBeUndefined();
    await userEvent.click(screen.getByRole("button", { name: "Warm" }));
    await userEvent.click(screen.getByRole("button", { name: "Serif" }));
    expect({ ...document.documentElement.dataset }).toMatchObject({ paper: "warm", answers: "serif" });
    cleanup();
    await open();
    expect(screen.getByRole("button", { name: "Warm" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "White" }));
    expect(document.documentElement.dataset["paper"]).toBeUndefined();
  });

  it("makes the whole app larger, its bar, menus and library with it", async () => {
    const scale = vi.fn();
    (window as unknown as { app: unknown }).app = { whole: { scale } };
    await open();
    await userEvent.click(within(screen.getByRole("group", { name: "Whole app" })).getByRole("button", { name: "Large" }));
    expect(scale).toHaveBeenLastCalledWith(1.15);
    cleanup();
    await open();
    expect(within(screen.getByRole("group", { name: "Whole app" })).getByRole("button", { name: "Large" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("begins a little larger in a PDF, whose print is small, than in pages the app has set", () => {
    const of = (file?: string, url?: string) => printOf({ file, url } as unknown as DocRecord);
    expect([of("paper.pdf"), of("book.epub"), of(undefined, "https://a.example/")]).toEqual([1.1, 1, 1]);
  });
});
