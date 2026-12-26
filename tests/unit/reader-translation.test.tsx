// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DocRecord } from "../../src/shared/types";
import { translationWidth } from "../../src/renderer/src/beside";
import { stubApp } from "./helpers/app-stub";

// The pages need a browser's canvas; here they say how wide what is opened beside them was chosen to be, and let it be chosen.
vi.mock("../../src/renderer/src/PdfView", () => ({
  PdfView: (p: { chosen: number | null; onChoose: (width: number | null) => void; onPoint?: unknown; onPress?: unknown; turned?: number }) => (
    <div className="pdf">
      <div data-testid="chosen">{String(p.chosen)}</div>
      <div data-testid="told">{[p.onPoint && "the pointer", p.onPress && "a click"].filter(Boolean).join(", ")}</div>
      <div data-testid="turned">{String(p.turned)}</div>
      <button onClick={() => p.onChoose(500)}>make it 500 wide</button>
    </div>
  ),
}));
const { Reader } = await import("../../src/renderer/src/Reader");

const record = (over: Partial<DocRecord> = {}): DocRecord => ({ version: 1, id: "d", title: "Attention Is All You Need", added: "2026-12-18T09:30:00.000Z", pages: 15, hasText: true, questions: [], ...over });

/** The window's width, and what is told when it changes. */
let wide = 1920;
let told: (() => void)[] = [];
const resize = (to: number) => {
  wide = to;
  act(() => told.forEach((tell) => tell()));
};

beforeEach(() => {
  wide = 1920;
  told = [];
  // One that is no longer wanted is told nothing more, as the real one.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly tell: () => void) {}
      observe() {
        told.push(this.tell);
      }
      disconnect() {
        told = told.filter((tell) => tell !== this.tell);
      }
    },
  );
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get(this: HTMLElement) { return this.classList.contains("reader") ? wide : 0; } });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
});

const open = async (id = "d", over: Partial<DocRecord> = {}) => {
  const { app } = stubApp();
  app.doc.record.mockImplementation(async (of) => record({ id: of, ...over }));
  app.doc.bytes.mockResolvedValue(new Uint8Array(7));
  const shown = render(<Reader id={id} onBack={() => {}} />);
  await screen.findByRole("button", { name: "Notebook" });
  return { app, ...shown };
};
const reader = () => document.querySelector<HTMLElement>(".reader")!;
const column = () => reader().style.getPropertyValue("--t");
const sheet = () => document.querySelector("aside.translation");
const button = () => screen.getByRole("button", { name: "Translate" });

describe("the translation, in the reader", () => {
  it("is offered where there are pages with text, and not in another view of the document", async () => {
    const first = await open("d", { hasText: false });
    expect(screen.queryByRole("button", { name: "Translate" })).toBeNull();
    first.unmount();
    await open();
    expect(button().getAttribute("aria-pressed")).toBe("false");
    // Between the size of the text and the notebook.
    const bar = [...document.querySelectorAll(".bar > *")];
    expect(bar.indexOf(button())).toBe(bar.indexOf(screen.getByRole("button", { name: "Notebook" })) - 1);
    expect(bar[bar.indexOf(button()) - 1]!.className).toContain("text-size");
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    expect(screen.queryByRole("button", { name: "Translate" })).toBeNull();
  });

  it("opens a column for it beside the pages, and is found on again in that document, though not in another", async () => {
    const first = await open();
    expect(sheet()).toBeNull();
    expect(reader().dataset["translating"]).toBeUndefined();
    // The pages say where the pointer is on them only while something wants to know.
    expect(screen.getByTestId("told").textContent).toBe("");
    await userEvent.click(button());
    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(sheet()).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Translation" })).toBe(sheet());
    expect(reader().dataset["translating"]).toBe("true");
    expect(screen.getByTestId("told").textContent).toBe("the pointer, a click");
    first.unmount();

    const again = await open();
    expect(button().getAttribute("aria-pressed")).toBe("true");
    expect(sheet()).toBeTruthy();
    // Another document in the same reader: nothing of the first is taken for its own, not even for a moment.
    const seen: boolean[] = [];
    const look = new MutationObserver(() => seen.push(sheet() !== null));
    look.observe(document.body, { childList: true, subtree: true });
    again.rerender(<Reader id="e" onBack={() => {}} />);
    await screen.findByRole("button", { name: "Translate" });
    look.disconnect();
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(sheet()).toBeNull();
    expect(seen.slice(1)).not.toContain(true);
    again.unmount();

    await open();
    await userEvent.click(button());
    expect(sheet()).toBeNull();
    cleanup();
    await open();
    expect(button().getAttribute("aria-pressed")).toBe("false");
  });

  it("is put away by the sheet's own Close button as by Translate, the keyboard going back to where it is turned on", async () => {
    const first = await open();
    await userEvent.click(button());
    const close = within(sheet() as HTMLElement).getByRole("button", { name: "Close" });
    await userEvent.click(close);
    expect(sheet()).toBeNull();
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(column()).toBe("0px");
    await waitFor(() => expect(document.activeElement).toBe(button()));
    // And it stays away, as when Translate was pressed again.
    first.unmount();
    await open();
    expect(button().getAttribute("aria-pressed")).toBe("false");
    expect(sheet()).toBeNull();
  });

  it("tells the pages each time the reader turns it on or off, and at no other time", async () => {
    await open();
    const turned = () => Number(screen.getByTestId("turned").textContent);
    const at = turned();
    expect(Number.isInteger(at)).toBe(true);
    await userEvent.click(button());
    expect(turned()).toBe(at + 1);
    // The window is made narrower, and the column with it: that is not the reader turning it.
    resize(1400);
    expect(turned()).toBe(at + 1);
    await userEvent.click(within(sheet() as HTMLElement).getByRole("button", { name: "Close" }));
    expect(turned()).toBe(at + 2);
    // Nor is going to another view, where there is no column, and coming back.
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    await userEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(sheet()).toBeTruthy();
    expect(turned()).toBe(at + 3);
  });

  it("gives the column a share of the window, and the pages the rest", async () => {
    await open();
    expect(column()).toBe("0px");
    await userEvent.click(button());
    expect(translationWidth(1920)).toBe(557);
    expect(column()).toBe("557px");
    resize(1280);
    expect(column()).toBe("440px");
    resize(900);
    expect(column()).toBe("340px");
    resize(2560);
    expect(column()).toBe("600px");
    // In another view there is no column, and back at the pages there is one again.
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    expect(column()).toBe("0px");
    expect(sheet()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(column()).toBe("600px");
    expect(sheet()).toBeTruthy();
    await userEvent.click(button());
    expect(column()).toBe("0px");
  });

  it("has the column as wide as the reader makes it, here and when the app is opened again", async () => {
    const first = await open();
    await userEvent.click(button());
    const line = screen.getByRole("separator", { name: "Width of the translation" });
    expect(line.getAttribute("aria-valuenow")).toBe("557");
    fireEvent.keyDown(line, { key: "ArrowLeft" });
    expect(column()).toBe("581px");
    expect(localStorage.getItem("reading-app.translation-width")).toBe("581");
    first.unmount();
    await open();
    expect(column()).toBe("581px");
    // No wider than leaves the pages their room, and the usual width again at a double click.
    resize(1200);
    expect(column()).toBe("540px");
    resize(1920);
    await userEvent.dblClick(screen.getByRole("separator", { name: "Width of the translation" }));
    expect(column()).toBe("557px");
    expect(localStorage.getItem("reading-app.translation-width")).toBeNull();
  });

  it("keeps apart how wide what is opened beside the pages is while they share the window with it", async () => {
    localStorage.setItem("reading-app.beside-width", "600");
    await open();
    expect(screen.getByTestId("chosen").textContent).toBe("600");
    await userEvent.click(button());
    expect(screen.getByTestId("chosen").textContent).toBe("null");
    await userEvent.click(screen.getByRole("button", { name: "make it 500 wide" }));
    expect(screen.getByTestId("chosen").textContent).toBe("500");
    expect(localStorage.getItem("reading-app.beside-width.translating")).toBe("500");
    expect(localStorage.getItem("reading-app.beside-width")).toBe("600");
    await userEvent.click(button());
    expect(screen.getByTestId("chosen").textContent).toBe("600");
    await userEvent.click(screen.getByRole("button", { name: "make it 500 wide" }));
    expect(localStorage.getItem("reading-app.beside-width")).toBe("500");
    cleanup();
    await open();
    await userEvent.click(button());
    expect(screen.getByTestId("chosen").textContent).toBe("500");
  });

  it("stops the page being translated when it is turned off, when the reader goes to another view, and when they leave the document", async () => {
    const { app, unmount } = await open();
    await userEvent.click(button());
    expect(app.translate.stop).not.toHaveBeenCalled();
    await userEvent.click(button());
    expect(app.translate.stop.mock.calls).toEqual([["d"]]);
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("button", { name: "Question map" }));
    expect(app.translate.stop).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole("button", { name: "Read" }));
    expect(app.translate.stop).toHaveBeenCalledTimes(2);
    unmount();
    expect(app.translate.stop).toHaveBeenCalledTimes(3);
  });
});
