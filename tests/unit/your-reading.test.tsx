// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { App } from "../../src/renderer/src/App";
import { YourReading, type Shown } from "../../src/renderer/src/your-reading/YourReading";
import type { ReadingSummary } from "../../src/shared/readings";
import { stubApp } from "./helpers/app-stub";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

/** Read on two days of this week, and a question asked on a day before the pages were counted. */
const READ: ReadingSummary = {
  today: "2026-12-24",
  days: [
    { day: "2026-12-20", words: 0, chars: 0 },
    { day: "2026-12-22", words: 1000, chars: 0 },
    { day: "2026-12-24", words: 3000, chars: 0 },
  ],
  words: 4000,
  chars: 0,
  documents: 2,
  questions: 5,
};
const NOTHING: ReadingSummary = { today: "2026-12-24", days: [], words: 0, chars: 0, documents: 0, questions: 0 };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** The button and its card, held as the library holds them. */
function Held({ picture }: { picture: (shown: Shown) => Promise<Uint8Array> }) {
  const [open, setOpen] = useState(false);
  return <YourReading open={open} onOpen={setOpen} picture={picture} />;
}
function shown(summary: ReadingSummary | Error = READ) {
  const { app } = stubApp();
  if (summary instanceof Error) app.reading.summary.mockRejectedValue(summary);
  else app.reading.summary.mockResolvedValue(summary);
  const picture = vi.fn(async (_: Shown) => PNG);
  render(<Held picture={picture} />);
  fireEvent.click(button());
  return { app, picture };
}
const button = () => screen.getByRole("button", { name: "Your reading" });
const card = () => screen.queryByRole("dialog", { name: "Your reading" });
const opened = () => screen.findByRole("dialog", { name: "Your reading" });

describe("the card that tells what was read", () => {
  it("shows half a year of days, the deeper the more was read on them", async () => {
    shown();
    const days = [...within(await opened()).getByRole("img").querySelectorAll<HTMLElement>("[data-day]")];
    expect(days).toHaveLength(26 * 7);
    const of = (day: string) => days.find((d) => d.dataset["day"] === day)!;
    expect(["2026-12-20", "2026-12-22", "2026-12-23", "2026-12-24"].map((day) => of(day).dataset["level"])).toEqual(["1", "2", undefined, "4"]);
    // Pointed at, a day tells its date and how much was read on it; a day with nothing says nothing.
    expect([of("2026-12-24").title, of("2026-12-20").title, of("2026-12-23").title]).toEqual(["Dec 24, 2026: about 3,000 words", "Dec 20, 2026", ""]);
    // The week the reader began in is the first one, and the months are named over the weeks they begin in.
    expect(days[0]!.dataset["day"]).toBe("2026-12-14");
    expect(within(await opened()).getByText("Jan")).toBeTruthy();
  });

  it("says how much that comes to, and of how many documents and questions it was", async () => {
    shown();
    const text = (await opened()).textContent;
    expect(text).toContain("You have read about 4,000 words");
    expect(text).toContain("2 documents read, 5 questions asked.");
  });

  it("writes its two sentences one after the other, with a space between them as English has one", async () => {
    // As many words as one of the books has, so that there is a second sentence.
    shown({ ...READ, words: 30_000 });
    const said = (await opened()).querySelector(".as")!;
    const sentences = [...said.querySelectorAll("span")].map((span) => span.textContent);
    expect(sentences).toHaveLength(2);
    expect(said.textContent).toBe(sentences.join(" "));
  });

  it("says where the count begins, while nothing has been counted", async () => {
    shown(NOTHING);
    const it = await opened();
    expect(it.textContent).toContain("Pages you read are counted here from now on.");
    expect(it.textContent).not.toContain("You have read");
    expect(within(it).queryByRole("button", { name: "Save as a picture" })).toBeNull();
  });

  it("is put away by Escape, by a press elsewhere and by its button, and not by a press on it", async () => {
    shown();
    expect(button().getAttribute("aria-expanded")).toBe("true");
    fireEvent.pointerDown(await opened());
    expect(card()).toBeTruthy();
    fireEvent.keyDown(card()!, { key: "Escape" });
    expect(card()).toBeNull();
    expect(button().getAttribute("aria-expanded")).toBe("false");
    // Where the keyboard was is where it is again.
    expect(document.activeElement).toBe(button());

    fireEvent.click(button());
    await opened();
    fireEvent.pointerDown(document.body);
    expect(card()).toBeNull();

    fireEvent.click(button());
    await opened();
    fireEvent.pointerDown(button());
    fireEvent.click(button());
    expect(card()).toBeNull();
  });

  it("is saved as a picture of what it shows, where the reader says, and the file can then be shown", async () => {
    const { app, picture } = shown();
    fireEvent.click(within(await opened()).getByRole("button", { name: "Save as a picture" }));
    expect((await screen.findByRole("status")).textContent).toContain("Saved as “Aristolearning, 2026-12-24.png”.");
    expect(app.reading.savePicture).toHaveBeenCalledWith(PNG);
    const [drawn] = picture.mock.calls[0]!;
    expect(drawn.title).toBe("Your reading");
    expect(drawn.lines[0]).toContain("You have read about 4,000 words");
    expect(drawn.spaced).toBe(true);
    expect(drawn.sum).toBe("2 documents read, 5 questions asked.");
    expect(drawn.squares).toHaveLength(26 * 7);
    expect(drawn.squares.filter((s) => s !== null)).toHaveLength(3);
    expect(drawn.months.slice(0, 2)).toEqual([{ week: 2, name: "Jan" }, { week: 7, name: "Feb" }]);
    fireEvent.click(screen.getByRole("button", { name: "Show the file" }));
    expect(app.outside.showSaved).toHaveBeenCalledTimes(1);
  });

  it("says nothing when the reader saves it nowhere, and why when it cannot be saved", async () => {
    const { app } = shown();
    const save = within(await opened()).getByRole("button", { name: "Save as a picture" });
    app.reading.savePicture.mockResolvedValueOnce(null);
    fireEvent.click(save);
    await waitFor(() => expect(app.reading.savePicture).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
    expect(screen.queryByRole("status")).toBeNull();
    app.reading.savePicture.mockRejectedValueOnce(new Error("EACCES: permission denied"));
    fireEvent.click(save);
    expect((await screen.findByRole("alert")).textContent).toContain("EACCES: permission denied");
  });

  it("says why, when what was read cannot be told", async () => {
    shown(new Error("The record file /lib/reading.json is not valid JSON. It was left unchanged."));
    expect((await screen.findByRole("alert")).textContent).toBe("The record file /lib/reading.json is not valid JSON. It was left unchanged.");
    expect(within(await opened()).queryByRole("img")).toBeNull();
  });

  it("comes back only once it has been told anew, and never as it was the time before", async () => {
    const { app } = shown();
    await opened();
    fireEvent.keyDown(card()!, { key: "Escape" });
    // Asked again, and not answered yet.
    app.reading.summary.mockReturnValue(new Promise<ReadingSummary>(() => {}));
    const seen = new MutationObserver(() => {});
    seen.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(button());
    const came = seen.takeRecords().flatMap((change) => [...change.addedNodes]);
    seen.disconnect();
    expect(came.filter((node) => node instanceof HTMLElement && node.matches("[role=dialog]"))).toEqual([]);
    expect(card()).toBeNull();
  });

  it("is put away by a file dragged over the window, which is for the library, and not by anything else that is dragged", async () => {
    shown();
    await opened();
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["text/plain"] } });
    expect(card()).toBeTruthy();
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["Files"] } });
    expect(card()).toBeNull();
    // An address dragged in is added as a file is.
    fireEvent.click(button());
    await opened();
    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["text/plain", "text/uri-list"] } });
    expect(card()).toBeNull();
  });

  it("is told anew each time it is opened", async () => {
    const { app } = shown();
    await opened();
    fireEvent.keyDown(card()!, { key: "Escape" });
    app.reading.summary.mockResolvedValue({ ...READ, words: 9000 });
    fireEvent.click(button());
    await waitFor(() => expect(card()?.textContent).toContain("You have read about 9,000 words"));
  });
});

describe("in the library", () => {
  it("stands in the corner, and the sheet of documents gives way to it while it is open", async () => {
    const { app } = stubApp();
    app.reading.summary.mockResolvedValue(READ);
    const { container } = render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Your reading" }));
    await opened();
    expect(container.querySelector(".reading-shown .library.sheet")).toBeTruthy();
    fireEvent.keyDown(card()!, { key: "Escape" });
    expect(container.querySelector(".reading-shown")).toBeNull();
    expect(container.querySelector(".library.sheet")).toBeTruthy();
  });

  it("is not there while the reader is asked who is to answer", async () => {
    const { app } = stubApp();
    app.providers.list.mockResolvedValue([
      { id: "claude-code", name: "Claude", chosen: false, model: null },
      { id: "chatgpt", name: "ChatGPT", chosen: false, model: null },
    ]);
    render(<App />);
    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "Your reading" })).toBeNull();
  });
});
