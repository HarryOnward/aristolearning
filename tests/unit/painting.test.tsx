// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Painting } from "../../src/renderer/src/Painting";
import { PAINTINGS } from "../../src/renderer/src/paintings.sample";
import { groundOf, small } from "../../src/renderer/src/own";
import { CAME, dailyOn, setDaily } from "../../src/renderer/src/daily";
import { onDay } from "../../src/shared/daily";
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
  // Day 20000 is the first painting's day.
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
    expect(app.library.addPainting).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: p.title }));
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
    expect(screen.getAllByRole("button").map((el) => el.getAttribute("aria-label"))).toEqual(["Another", "More"]);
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
    while (!label()!.startsWith("Lake")) press("Another");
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
    expect(label()).toMatch(/^Lake/);
    press("Another");
    expect(label()).toMatch(/^Boat/);
    press("Another");
    expect(screen.getByRole("link").textContent).toBe(title(0));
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
    expect(label()).toMatch(/^Boat/);
  });

  it("can be removed, and the next is there; a painting cannot", async () => {
    app.pictures.list.mockResolvedValue([lake]);
    await show();
    while (!label()!.startsWith("Lake")) {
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

  it("that cannot be listed do not keep the paintings away", async () => {
    app.pictures.list.mockRejectedValue(new Error("The folder cannot be read."));
    await show();
    expect(screen.getByRole("link").textContent).toBe(title(0));
    expect(onError).toHaveBeenLastCalledWith("The folder cannot be read.");
  });
});

describe("the paintings that come day by day", () => {
  const [today, yesterday, tomorrow] = [onDay(20_000), onDay(19_999), onDay(20_001)];
  const name = () => screen.getByRole("link").textContent;
  const comes = async (...keys: string[]) => {
    app.paintings.kept.mockResolvedValue(keys);
    window.dispatchEvent(new Event(CAME));
    await settle();
  };

  it("are what is on the ground: the day's own first, then those before it, the ones the app came with, and the reader's", async () => {
    app.paintings.kept.mockResolvedValue([yesterday.key, tomorrow.key, today.key]);
    app.pictures.list.mockResolvedValue([{ id: "1 Lake", name: "Lake" }]);
    await show();
    expect(name()).toBe(today.title);
    expect(app.paintings.get).toHaveBeenLastCalledWith(today.key);
    press("Another");
    expect(name()).toBe(yesterday.title);
    for (let n = 0; n < PAINTINGS.length; n++) {
      press("Another");
      expect(name()).toBe(title(n));
    }
    press("Another");
    expect(document.querySelector(".own-name")!.textContent).toBe("Lake");
    press("Another");
    expect(name()).toBe(today.title);
  });

  it("give way to the ones the app came with while the day's has not come", async () => {
    await show();
    expect(name()).toBe(title(0));
  });

  it("take their place as they come, unless the reader has asked for another that day", async () => {
    await show();
    await comes(today.key);
    expect(name()).toBe(today.title);
    cleanup();
    localStorage.removeItem("painting.turn");
    app.paintings.kept.mockResolvedValue([]);
    await show();
    press("Another");
    await comes(today.key);
    expect(name()).toBe(title(1));
    press("Another");
    expect(name()).toBe(title(2));
  });

  it("do not take the place of one that is being looked at until it is let go", async () => {
    await show();
    document.documentElement.classList.add("painting-shown");
    await comes(today.key);
    expect(name()).toBe(title(0));
    document.documentElement.classList.remove("painting-shown");
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    expect(name()).toBe(today.title);
  });

  it("change with the day in a library that is left open", async () => {
    app.paintings.kept.mockResolvedValue([today.key, tomorrow.key]);
    await show();
    vi.setSystemTime(noon(20_001));
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(name()).toBe(tomorrow.title);
  });

  it("are passed over when one can no longer be read", async () => {
    app.paintings.kept.mockResolvedValue([today.key]);
    app.paintings.get.mockRejectedValue(new Error("gone"));
    await show();
    expect(PAINTINGS.map((p) => p.title)).toContain(name());
    expect(onError).not.toHaveBeenCalledWith("gone");
  });

  it("say who painted them and at which museum they are", async () => {
    const keys = [today.key, yesterday.key];
    app.paintings.kept.mockResolvedValue(keys);
    await show();
    for (const p of [today, yesterday]) {
      const museum = p.key.startsWith("met-") ? "See it at The Met" : "See it at the Cleveland Museum of Art";
      expect(screen.getByRole("link").title).toBe(`${[p.artist, p.date].filter(Boolean).join(", ")}\n${museum}`);
      press("Another");
    }
  });

  it("can be read about, with the picture that was kept", async () => {
    app.paintings.kept.mockResolvedValue([today.key]);
    render(<Painting docs={[]} onKept={async () => {}} onOpen={() => {}} onError={onError} />);
    await settle();
    more("Read about it");
    await settle();
    const { title, artist, date, medium, dimensions, credit, page, read } = today;
    expect(app.library.addPainting).toHaveBeenCalledExactlyOnceWith({ title, artist, date, medium, dimensions, credit, page, read, picture: `data:image/jpeg;base64,${today.key}` });
  });

  it("can be switched off and on", async () => {
    await show();
    more("Stop downloading new paintings");
    expect(dailyOn()).toBe(false);
    more("Download a new painting every day");
    expect(dailyOn()).toBe(true);
    setDaily(true);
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
