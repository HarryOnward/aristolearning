// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findAll } from "../../src/renderer/src/beside";
import { Finder } from "../../src/renderer/src/Finder";
import { excerptsOn } from "../../src/renderer/src/seek";

const line = (text: string, top: number) => ({ text, rect: { left: 0, top, width: text.length * 10, height: 10 } });
/** A document of one line a page. */
const book = (...pages: string[]) => ({
  numPages: pages.length,
  getPage: async (n: number) => ({
    getViewport: () => ({ width: 1000, height: 1000, convertToViewportPoint: (x: number, y: number) => [x, y] }),
    getTextContent: async () => ({ items: [{ str: pages[n - 1]!, transform: [1, 0, 0, 1, 0, 100], width: pages[n - 1]!.length * 10, height: 10 }] }),
  }),
});
afterEach(cleanup);

describe("finding words in the document", () => {
  it("finds every place, capitals or not, and where a line ends in the words", () => {
    const found = findAll([line("The heat of a", 0), line("street. Heat of", 20), line("ages", 40)], "heat of a");
    expect(found.map((rects) => rects.map((r) => [r.left, r.top, r.width].map(Math.round)))).toEqual([[[45, 0, 85]], [[73, 20, 77], [0, 40, 10]]]);
    expect(findAll([line("aaaa", 0)], "aa")).toHaveLength(2);
    expect(findAll([line("aaaa", 0)], " ")).toEqual([]);
  });

  it("begins at the page that is read, goes on and back and round, and lets go when it is closed", async () => {
    const onShow = vi.fn();
    const onClose = vi.fn();
    const view = render(<Finder doc={book("heat", "none", "heat and heat") as never} from={() => 2} raised={1} onShow={onShow} onClose={onClose} />);
    const field = screen.getByRole("textbox", { name: "Find in this document" });
    expect(document.activeElement).toBe(field);
    await userEvent.type(field, "heat");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("2 of 3, p. 3"));
    expect(onShow.mock.lastCall![0].now[0].page).toBe(3);
    expect(onShow.mock.lastCall![0].rest).toHaveLength(2);
    await userEvent.keyboard("{Enter}{Enter}");
    expect(screen.getByRole("status").textContent).toBe("1 of 3, p. 1");
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(screen.getByRole("status").textContent).toBe("3 of 3, p. 3");
    await userEvent.clear(field);
    await userEvent.type(field, "absent");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Not found"));
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    view.unmount();
    expect(onShow).toHaveBeenLastCalledWith(null);
  });

  it("lists every place with the words around it when asked, and goes to the one chosen", async () => {
    render(<Finder doc={book("The heat of a street is stored in its stone", "none", "Heat, and then more heat") as never} from={() => 1} raised={1} onShow={vi.fn()} onClose={vi.fn()} />);
    await userEvent.type(screen.getByRole("textbox"), "heat");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("1 of 3, p. 1"));
    expect(screen.queryByRole("list")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "List all" }));
    const rows = () => within(screen.getByRole("list", { name: "Every place found" })).getAllByRole("button");
    expect(rows().map((b) => b.textContent)).toEqual(["The heat of a street is stored in its stone1", "Heat, and then more heat3", "Heat, and then more heat3"]);
    expect(rows().map((b) => b.querySelector("mark")!.previousSibling?.textContent ?? "")).toEqual(["The ", "", "Heat, and then more "]);
    await userEvent.click(rows()[2]!);
    expect(screen.getByRole("status").textContent).toBe("3 of 3, p. 3");
    expect(rows()[2]!.getAttribute("aria-current")).toBe("true");
  });

  it("cuts what stands around a place at whole words, and finds words that a line or a quotation mark parts", () => {
    const long = "one two three four five six seven eight nine ten eleven twelve";
    const page = (...runs: ReturnType<typeof line>[]) => ({ runs, width: 1000, height: 1000 });
    const [e] = excerptsOn(page(line(`${long} the heat`, 0), line(`island’s ${long}`, 20)), "heat island's");
    expect(e).toEqual({ before: "…six seven eight nine ten eleven twelve the ", words: "heat island’s", after: " one two three four five six seven eight nine…" });
    expect(excerptsOn(page(line("a multi-head/b", 0)), "multi-head/b")[0]!.words).toBe("multi-head/b");
    expect(excerptsOn(page(line("a (b) c", 0)), "(b)")).toEqual([{ before: "a ", words: "(b)", after: " c" }]);
  });
});
