// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Painting } from "../../src/renderer/src/Painting";
import { PAINTINGS } from "../../src/shared/paintings";
import { groundOf, small } from "../../src/renderer/src/own";
import { stubApp } from "./helpers/app-stub";
import { CHANGE_EVERY } from "../../src/renderer/src/turn";

// jsdom opens no pictures: what is done with one that was opened is seen in the app itself.
vi.mock("../../src/renderer/src/own", async (original) => ({ ...(await original<typeof import("../../src/renderer/src/own")>()), small: vi.fn(async (from: Blob | string) => `small ${typeof from === "string" ? from : (from as File).name}`) }));

/** Noon of a day where the reader is. */
const noon = (day: number) => new Date(1970, 0, 1 + day, 12).getTime();
const title = (n: number) => PAINTINGS[n % PAINTINGS.length]!.title;
const onError = vi.fn();
let app: ReturnType<typeof stubApp>["app"];
/** Lets what was asked of the app come back. */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const show = async () => {
  render(<Painting docs={null} onKept={async () => {}} onOpen={() => {}} onError={onError} />);
  await settle();
};
/** What is not needed at every look is behind "More". */
const more = (name: string) => {
  if (!screen.queryByRole("button", { name })) press("More");
  press(name);
};
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
let hidden = false;

beforeEach(() => {
  hidden = false;
  onError.mockClear();
  ({ app } = stubApp());
  localStorage.clear();
  localStorage.setItem("painting.seen", "yes");
  vi.useFakeTimers();
  // The first day the paintings are seen here is the first painting's day.
  vi.setSystemTime(noon(20_000));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("painting-shown");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reading about the painting", () => {
  const p = PAINTINGS[0]!;
  it("is one press: it is kept in the library and opened", async () => {
    const [onOpen, onKept] = [vi.fn(), vi.fn(async () => {})];
    render(<Painting docs={[]} onKept={onKept} onOpen={onOpen} onError={onError} />);
    await settle();
    more("Read about it");
    await settle();
    const { title, artist, date, medium, dimensions, credit, page, read } = p;
    expect(app.library.addPainting).toHaveBeenCalledExactlyOnceWith({ title, artist, date, medium, dimensions, credit, page, read, picture: `data:image/jpeg;base64,${p.key}` });
    expect(onKept).toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("painting");
  });
});

describe("another painting", () => {
  it("is the next one, each time it is asked for, and round to the first again", async () => {
    await show();
    expect(screen.getByRole("link").textContent).toBe(title(0));
    press("Another");
    expect(screen.getByRole("link").textContent).toBe(title(1));
    for (let n = 1; n < PAINTINGS.length; n++) press("Another");
    expect(screen.getByRole("link").textContent).toBe(title(0));
  });

  it("is still the one on the ground when the library is come back to that day", async () => {
    await show();
    press("Another");
    press("Another");
    cleanup();
    await show();
    expect(screen.getByRole("link").textContent).toBe(title(2));
  });

  it("gives way to the next day's own painting", async () => {
    await show();
    press("Another");
    press("Another");
    cleanup();
    vi.setSystemTime(noon(20_001));
    await show();
    expect(screen.getByRole("link").textContent).toBe(title(1));
  });
});

describe("paintings that keep changing", () => {
  it("change one after another, each in its time, until they are stopped", async () => {
    await show();
    more("Keep changing");
    expect(screen.getByRole("link").textContent).toBe(title(0));
    wait(CHANGE_EVERY);
    expect(screen.getByRole("link").textContent).toBe(title(1));
    wait(CHANGE_EVERY);
    expect(screen.getByRole("link").textContent).toBe(title(2));
    more("Stop changing");
    wait(5 * CHANGE_EVERY);
    expect(screen.getByRole("link").textContent).toBe(title(2));
    press("More");
    expect(screen.getByRole("button", { name: "Keep changing" })).toBeTruthy();
  });

  it("wait their whole time again after one that was asked for by hand", async () => {
    await show();
    more("Keep changing");
    wait(CHANGE_EVERY - 1000);
    press("Another");
    expect(screen.getByRole("link").textContent).toBe(title(1));
    wait(CHANGE_EVERY - 1000);
    expect(screen.getByRole("link").textContent).toBe(title(1));
    wait(1000);
    expect(screen.getByRole("link").textContent).toBe(title(2));
  });

  it("go on changing when the library is come back to", async () => {
    await show();
    more("Keep changing");
    cleanup();
    await show();
    press("More");
    expect(screen.getByRole("button", { name: "Stop changing" })).toBeTruthy();
    wait(CHANGE_EVERY);
    expect(screen.getByRole("link").textContent).toBe(title(1));
  });

  it("do not change while the window is not looked at, or while the painting itself is held up", async () => {
    await show();
    more("Keep changing");
    hidden = true;
    wait(3 * CHANGE_EVERY);
    expect(screen.getByRole("link").textContent).toBe(title(0));
    hidden = false;
    document.documentElement.classList.add("painting-shown");
    wait(3 * CHANGE_EVERY);
    expect(screen.getByRole("link").textContent).toBe(title(0));
    document.documentElement.classList.remove("painting-shown");
    wait(CHANGE_EVERY);
    expect(screen.getByRole("link").textContent).toBe(title(1));
  });
});

describe("the label", () => {
  it("says how to see the whole picture until that has been done once", async () => {
    await show();
    expect(screen.queryByText("Hold the background to see the picture")).toBeNull();
    cleanup();
    localStorage.removeItem("painting.seen");
    await show();
    expect(screen.getByText("Hold the background to see the picture")).toBeTruthy();
  });

  const menu = () => screen.queryByRole("group", { name: "This picture" });

  it("is the painting's name alone; who painted it, and what can be done, is behind More", async () => {
    await show();
    expect(document.querySelector(".painting-name a")!.textContent).toBe(title(0));
    // Who painted it is said beside it.
    expect(document.querySelector(".painting-name .artist")!.textContent).toBe(`, ${PAINTINGS[0]!.artist}`);
    expect(screen.getAllByRole("button").map((el) => el.getAttribute("aria-label"))).toEqual(["Another", "All pictures", "More"]);
    press("More");
    expect(menu()!.textContent).toContain(`${PAINTINGS[0]!.artist}, ${PAINTINGS[0]!.date}`);
    expect(screen.getByRole("button", { name: "More" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("puts what was behind More away with Escape, with a press elsewhere, and once something was chosen", async () => {
    await show();
    press("More");
    fireEvent.keyDown(menu()!, { key: "Escape" });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "More" }));
    press("More");
    fireEvent.pointerDown(document.body);
    expect(menu()).toBeNull();
    press("More");
    fireEvent.pointerDown(menu()!);
    expect(menu()).not.toBeNull();
    press("Keep changing");
    expect(menu()).toBeNull();
  });
});

describe("the reader's own pictures on the ground", () => {
  const lake = { id: "1 Lake", name: "Lake" };
  const boat = { id: "2 Boat", name: "Boat" };
  const label = () => document.querySelector(".painting-name a, .painting-name .own-name")!.textContent;
  /** The reader's own picture on the ground, by its name; none where a painting is there, whatever that is called. */
  const mine = () => document.querySelector(".painting-name .own-name")?.textContent ?? null;
  const pick = async (...names: string[]) => {
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: names.map((name) => new File(["x"], name)) } });
    await settle();
  };

  it("come round after the paintings, by their names, and lead nowhere", async () => {
    app.pictures.list.mockResolvedValue([lake, boat]);
    await show();
    const seen = [];
    for (let n = 0; n < PAINTINGS.length + 2; n++) {
      seen.push(label());
      press("Another");
    }
    expect([...seen].sort()).toEqual([...PAINTINGS.map((p) => p.title), "Lake", "Boat"].sort());
    expect(seen.indexOf("Boat")).toBe((seen.indexOf("Lake") + 1) % seen.length);
    while (mine() !== "Lake") press("Another");
    expect(screen.queryByRole("link")).toBeNull();
    await settle();
    expect(app.pictures.get).toHaveBeenCalledWith("1 Lake");
  });

  it("are there as soon as they are added, the first of them first", async () => {
    await show();
    press("More");
    expect(screen.getByRole("button", { name: "Add your own pictures" })).toBeTruthy();
    app.pictures.add.mockResolvedValueOnce(lake).mockResolvedValueOnce(boat);
    await pick("Lake.png", "Boat.jpg");
    expect(app.pictures.add.mock.calls).toEqual([["Lake.png", "small Lake.png"], ["Boat.jpg", "small Boat.jpg"]]);
    expect(mine()).toBe("Lake");
    press("Another");
    expect(mine()).toBe("Boat");
    press("Another");
    expect(screen.getByRole("link").textContent).toBe(title(0));
  });

  it("stay on the ground from the day they are added, on the days after it too", async () => {
    await show();
    app.pictures.add.mockResolvedValueOnce(lake);
    await pick("Lake.png");
    expect(mine()).toBe("Lake");
    cleanup();
    app.pictures.list.mockResolvedValue([lake]);
    vi.setSystemTime(noon(20_003));
    await show();
    expect(mine()).toBe("Lake");
  });

  it("stop the pictures changing when one is added, so that it is not gone a moment later", async () => {
    await show();
    more("Keep changing");
    app.pictures.add.mockResolvedValueOnce(lake);
    await pick("Lake.png");
    wait(3 * CHANGE_EVERY);
    expect(mine()).toBe("Lake");
  });

  it("can be a phone's pictures, which the system opens first", async () => {
    await show();
    await pick("IMG_1.HEIC");
    expect(app.pictures.convert.mock.calls[0]![0].name).toBe("IMG_1.HEIC");
    expect(app.pictures.add).toHaveBeenCalledExactlyOnceWith("IMG_1.HEIC", "small data:image/jpeg;base64,converted");
  });

  it("that cannot be opened are named, and the others are added all the same", async () => {
    await show();
    vi.mocked(small).mockRejectedValueOnce(new Error("no"));
    app.pictures.add.mockResolvedValueOnce(boat);
    await pick("letter.jpg", "Boat.jpg");
    expect(onError).toHaveBeenLastCalledWith("“letter.jpg” could not be opened as a picture.");
    expect(mine()).toBe("Boat");
  });

  it("can be removed, and the next is there; a painting cannot", async () => {
    app.pictures.list.mockResolvedValue([lake]);
    await show();
    while (mine() !== "Lake") {
      press("More");
      expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
      press("More");
      press("Another");
    }
    more("Remove");
    await settle();
    expect(app.pictures.remove).toHaveBeenCalledExactlyOnceWith("1 Lake");
    expect(screen.getByRole("link").textContent).toBe(title(0));
  });

  it("give the ground back to the day's painting when the one that was kept there is removed", async () => {
    await show();
    app.pictures.add.mockResolvedValueOnce(lake);
    await pick("Lake.png");
    cleanup();
    app.pictures.list.mockResolvedValue([lake]);
    vi.setSystemTime(noon(20_002));
    await show();
    more("Remove");
    await settle();
    expect(screen.getByRole("link").textContent).toBe(title(2));
  });

  it("that cannot be listed do not keep the paintings away", async () => {
    app.pictures.list.mockRejectedValue(new Error("The folder cannot be read."));
    await show();
    expect(screen.getByRole("link").textContent).toBe(title(0));
    expect(onError).toHaveBeenLastCalledWith("The folder cannot be read.");
  });
});

describe("the day's painting", () => {
  const name = () => screen.getByRole("link").textContent;

  it("is the first of them on the day they are first seen here, and one further on each day after it", async () => {
    await show();
    expect(name()).toBe(title(0));
    for (const later of [1, 2, 30]) {
      cleanup();
      vi.setSystemTime(noon(20_000 + later));
      await show();
      expect(name()).toBe(title(later));
    }
  });

  it("is the first of them again once all have had their day, and never one of the reader's own", async () => {
    app.pictures.list.mockResolvedValue([{ id: "1 Lake", name: "Lake" }]);
    await show();
    for (const later of [PAINTINGS.length, PAINTINGS.length + 1, 3 * PAINTINGS.length + 7]) {
      cleanup();
      vi.setSystemTime(noon(20_000 + later));
      await show();
      expect(name()).toBe(title(later));
    }
  });

  it("is counted from the day the paintings were first seen here, whenever that was", async () => {
    vi.setSystemTime(noon(20_537));
    await show();
    expect(name()).toBe(title(0));
    cleanup();
    vi.setSystemTime(noon(20_539));
    await show();
    expect(name()).toBe(title(2));
  });

  it("is one of them still where the computer's clock was set back", async () => {
    await show();
    cleanup();
    vi.setSystemTime(noon(19_999));
    await show();
    expect(name()).toBe(title(PAINTINGS.length - 1));
  });

  it("is shown from the picture the app came with", async () => {
    await show();
    expect(app.paintings.small).toHaveBeenCalledExactlyOnceWith(PAINTINGS[0]!.key);
  });

  it("says so where its picture cannot be had", async () => {
    app.paintings.small.mockRejectedValue(new Error("The picture of “A painting” is missing from the app."));
    await show();
    expect(onError).toHaveBeenLastCalledWith("The picture of “A painting” is missing from the app.");
  });

  it("changes with the day in a library that is left open, but not while it is being looked at", async () => {
    await show();
    vi.setSystemTime(noon(20_001));
    document.documentElement.classList.add("painting-shown");
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(name()).toBe(title(0));
    document.documentElement.classList.remove("painting-shown");
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    expect(name()).toBe(title(1));
  });

  it("says who painted it and at which museum it is", async () => {
    await show();
    for (let n = 0; n < 12; n++) {
      const p = PAINTINGS[n]!;
      const museum = p.key.startsWith("met-") ? "See it at The Met" : "See it at the Cleveland Museum of Art";
      expect(screen.getByRole("link").title).toBe(`${[p.artist, p.date].filter(Boolean).join(", ")}\n${museum}`);
      press("Another");
    }
  });

  it("is not fetched from anywhere, and nothing in the menu says it is", async () => {
    await show();
    press("More");
    const said = [...document.querySelectorAll(".painting-more button")].map((el) => el.textContent);
    expect(said).toEqual(["Keep changing", "Add your own pictures"]);
  });
});

describe("the ground under a picture", () => {
  it("is nearly paper, in a tint of the picture's own colour, however dark or light it is", () => {
    for (const mean of [[0, 0, 0], [255, 255, 255], [200, 40, 30], [20, 40, 90]] as const) {
      const [r, g, b] = groundOf(mean);
      expect((r + g + b) / 3).toBeGreaterThan(225);
      expect(Math.max(r, g, b)).toBeLessThanOrEqual(250);
    }
    const [r, , b] = groundOf([200, 160, 120]);
    expect(r).toBeGreaterThan(b);
  });
});
