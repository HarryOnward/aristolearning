// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Painting } from "../../src/renderer/src/Painting";
import { PAINTINGS } from "../../src/shared/paintings";
import { CHANGE_EVERY } from "../../src/renderer/src/turn";
import { stubApp } from "./helpers/app-stub";

// jsdom opens no pictures: what is done with one that was opened is seen in the app itself.
vi.mock("../../src/renderer/src/own", async (original) => ({ ...(await original<typeof import("../../src/renderer/src/own")>()), small: vi.fn(async (from: Blob | string) => `small ${typeof from === "string" ? from : (from as File).name}`) }));

/** Noon of a day where the reader is. */
const noon = (day: number) => new Date(1970, 0, 1 + day, 12).getTime();
const onError = vi.fn();
let app: ReturnType<typeof stubApp>["app"];
/** Lets what was asked of the app come back. */
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const show = async () => {
  render(<Painting docs={null} onKept={async () => {}} onOpen={() => {}} onError={onError} />);
  await settle();
};
const lake = { id: "1 Lake", name: "Lake" };
const boat = { id: "2 Boat", name: "Boat" };
const [first, fifth] = [PAINTINGS[0]!, PAINTINGS[4]!];
/** What is on the ground, as its label says. */
const onGround = () => document.querySelector(".painting-name a, .painting-name .own-name")!.textContent;
const card = () => screen.queryByRole("dialog", { name: "All pictures" });
/** Opens the gallery from the label, and gives its card. */
const open = async () => {
  fireEvent.click(screen.getByRole("button", { name: "All pictures" }));
  await settle();
  return card()!;
};
/** A picture's tile: a painting's by its key, one of the reader's own by what it is kept as. */
const tile = (id: string) => card()!.querySelector<HTMLElement>(`button[data-picture="${id}"]`)!;
/** Presses something on the card by its name. */
const press = async (name: string | RegExp) => {
  fireEvent.click(within(card()!).getByRole("button", { name }));
  await settle();
};
/** Opens a picture large. */
const look = async (id: string) => {
  fireEvent.click(tile(id));
  await settle();
};
const daily = () => within(card()!).getByRole("switch", { name: "A new painting every day" });

beforeEach(() => {
  onError.mockClear();
  ({ app } = stubApp());
  localStorage.clear();
  localStorage.setItem("painting.seen", "yes");
  vi.useFakeTimers();
  vi.setSystemTime(noon(20_000));
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("painting-shown", "gallery-open");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("all pictures", () => {
  it("are behind a sign on the label: the reader's own first, then every painting, each by its name", async () => {
    app.pictures.list.mockResolvedValue([lake, boat]);
    await show();
    expect(card()).toBeNull();
    const all = await open();
    expect(document.activeElement).toBe(all);
    const [yours, paintings] = [within(all).getByRole("region", { name: "Your pictures" }), within(all).getByRole("region", { name: "Paintings" })];
    expect([...yours.querySelectorAll("[data-picture]")].map((el) => el.getAttribute("aria-label"))).toEqual(["Lake", "Boat"]);
    // More are added from the first place, which is where it is while there are none.
    expect(within(yours).getAllByRole("button").map((el) => el.getAttribute("aria-label"))).toEqual(["Add your own pictures", "Lake", "Boat"]);
    expect([...paintings.querySelectorAll("[data-picture]")].map((el) => el.getAttribute("data-picture"))).toEqual(PAINTINGS.map((p) => p.key));
    expect(tile(first.key).getAttribute("aria-label")).toBe(`${first.title}, ${first.artist}`);
  });

  it("show each as a small picture, which is asked for once however often they are opened", async () => {
    app.pictures.list.mockResolvedValue([lake]);
    await show();
    await open();
    expect(tile(fifth.key).querySelector("img")!.getAttribute("src")).toBe(`data:image/jpeg;base64,${fifth.key}`);
    // One of the reader's own is kept large: it is made small for its tile.
    expect(tile(lake.id).querySelector("img")!.getAttribute("src")).toBe("small data:image/jpeg;base64,1 Lake");
    await press("Close");
    await open();
    expect(app.paintings.small.mock.calls.filter(([key]) => key === fifth.key)).toHaveLength(1);
    expect(app.pictures.get.mock.calls.filter(([id]) => id === lake.id)).toHaveLength(1);
  });

  it("mark the one that is on the ground", async () => {
    await show();
    await open();
    expect([...card()!.querySelectorAll("[aria-current]")].map((el) => el.getAttribute("data-picture"))).toEqual([first.key]);
  });

  it("are put away with the cross, with Escape, and with a press beside the card, but not by one that only ends there", async () => {
    await show();
    await open();
    await press("Close");
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "All pictures" }));

    fireEvent.keyDown(await open(), { key: "Escape" });
    expect(card()).toBeNull();

    const beside = (await open()).parentElement!;
    // Something on the card was taken hold of and let go beside it.
    fireEvent.pointerDown(card()!);
    fireEvent.click(beside);
    expect(card()).not.toBeNull();
    fireEvent.pointerDown(beside);
    fireEvent.click(beside);
    expect(card()).toBeNull();
  });

  it("are the paintings alone while the reader has none of their own, behind the place more are added from: no name stands over a row of nothing", async () => {
    await show();
    const all = await open();
    expect(within(all).queryByRole("region")).toBeNull();
    expect(within(all).queryAllByRole("heading").map((el) => el.textContent)).toEqual(["All pictures"]);
    const names = within(all).getAllByRole("button").map((el) => el.getAttribute("data-picture") ?? el.getAttribute("aria-label"));
    expect(names).toEqual(["Close", "Add your own pictures", ...PAINTINGS.map((painting) => painting.key)]);
  });

  it("keep the rest of the window out of reach and the library out of sight while they are open", async () => {
    const root = document.body.appendChild(Object.assign(document.createElement("div"), { id: "root" }));
    await show();
    await open();
    expect(root.hasAttribute("inert")).toBe(true);
    expect(document.documentElement.classList.contains("gallery-open")).toBe(true);
    expect(root.contains(card())).toBe(false);
    await press("Close");
    expect(root.hasAttribute("inert")).toBe(false);
    expect(document.documentElement.classList.contains("gallery-open")).toBe(false);
    root.remove();
  });

  it("leave the place pictures are chosen from within reach, so that more can be added while they are open", async () => {
    // As in the app: everything is inside its root, which is out of reach while the card is there.
    const root = document.body.appendChild(Object.assign(document.createElement("div"), { id: "root" }));
    render(<Painting docs={null} onKept={async () => {}} onOpen={() => {}} onError={onError} />, { container: root });
    await settle();
    await open();
    expect(root.hasAttribute("inert")).toBe(true);
    expect(document.querySelector("input[type=file]")!.closest("[inert]")).toBeNull();
    cleanup();
    root.remove();
  });
});

describe("a picture opened large", () => {
  it("is one press on it away: the picture, what it is, and who painted it", async () => {
    await show();
    await open();
    await look(fifth.key);
    const large = within(card()!).getByRole("img", { name: fifth.title });
    expect(large.getAttribute("src")).toBe(`data:image/webp;base64,${fifth.key}`);
    expect(app.paintings.large).toHaveBeenCalledExactlyOnceWith(fifth.key);
    const name = within(card()!).getByRole("link", { name: fifth.title });
    fireEvent.click(name);
    expect(app.outside.open).toHaveBeenCalledExactlyOnceWith(fifth.page);
    expect(card()!.textContent).toContain(`${fifth.artist}, ${fifth.date}`);
    expect(tile(fifth.key).closest("[inert]")).not.toBeNull();
  });

  it("shows the small picture until the large one is there, and says so where that cannot be had", async () => {
    let come!: (picture: string) => void;
    app.paintings.large.mockReturnValueOnce(new Promise((done) => (come = done)));
    await show();
    await open();
    await look(fifth.key);
    expect(within(card()!).getByRole("img", { name: fifth.title }).getAttribute("src")).toBe(`data:image/jpeg;base64,${fifth.key}`);
    await act(async () => come("data:image/webp;base64,large"));
    expect(within(card()!).getByRole("img", { name: fifth.title }).getAttribute("src")).toBe("data:image/webp;base64,large");

    await press("All pictures");
    app.paintings.large.mockRejectedValueOnce(new Error("The picture of “A painting” is missing from the app."));
    await look(first.key);
    expect(onError).toHaveBeenLastCalledWith("The picture of “A painting” is missing from the app.");
  });

  it("goes back to all pictures with its own button and with Escape, and to the picture it was opened from", async () => {
    await show();
    await open();
    await look(fifth.key);
    await press("All pictures");
    expect(within(card()!).queryByRole("img", { name: fifth.title })).toBeNull();
    expect(document.activeElement).toBe(tile(fifth.key));
    await look(fifth.key);
    fireEvent.keyDown(card()!, { key: "Escape" });
    await settle();
    expect(card()).not.toBeNull();
    expect(within(card()!).queryByRole("img", { name: fifth.title })).toBeNull();
    fireEvent.keyDown(card()!, { key: "Escape" });
    expect(card()).toBeNull();
  });

  it("is put on the ground with one button, which closes the gallery; and it is still there on the days after", async () => {
    await show();
    await open();
    await look(fifth.key);
    await press("Use as background");
    expect(card()).toBeNull();
    expect(onGround()).toBe(fifth.title);
    cleanup();
    vi.setSystemTime(noon(20_009));
    await show();
    expect(onGround()).toBe(fifth.title);
    await open();
    expect([...card()!.querySelectorAll("[aria-current]")].map((el) => el.getAttribute("data-picture"))).toEqual([fifth.key]);
  });

  it("is not chosen by the second press of a double press that opened it", async () => {
    await show();
    await open();
    await look(fifth.key);
    fireEvent.click(within(card()!).getByRole("button", { name: "Use as background" }), { detail: 2 });
    await settle();
    expect(card()).not.toBeNull();
    expect(onGround()).toBe(first.title);
  });

  it("says so where it is the one in use already", async () => {
    await show();
    await open();
    await look(first.key);
    expect(within(card()!).queryByRole("button", { name: "Use as background" })).toBeNull();
    expect((within(card()!).getByRole("button", { name: "In use" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("stops the pictures changing once it is chosen, so that it is not gone a moment later", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep changing" }));
    await open();
    await look(fifth.key);
    await press("Use as background");
    act(() => void vi.advanceTimersByTime(3 * CHANGE_EVERY));
    expect(onGround()).toBe(fifth.title);
  });

  it("moves on from the chosen one when another is asked for, and that one is then kept", async () => {
    await show();
    await open();
    await look(fifth.key);
    await press("Use as background");
    fireEvent.click(screen.getByRole("button", { name: "Another" }));
    expect(onGround()).toBe(PAINTINGS[5]!.title);
    cleanup();
    vi.setSystemTime(noon(20_002));
    await show();
    expect(onGround()).toBe(PAINTINGS[5]!.title);
  });
});

describe("a new painting every day", () => {
  it("is on until a picture is chosen, and brings the day's painting back when it is turned on again", async () => {
    await show();
    await open();
    expect(daily().getAttribute("aria-checked")).toBe("true");
    await look(fifth.key);
    await press("Use as background");
    cleanup();
    vi.setSystemTime(noon(20_002));
    await show();
    await open();
    expect(daily().getAttribute("aria-checked")).toBe("false");
    fireEvent.click(daily());
    expect(daily().getAttribute("aria-checked")).toBe("true");
    expect(onGround()).toBe(PAINTINGS[2]!.title);
    expect(card()).not.toBeNull();
  });

  it("keeps the picture that is on the ground when it is turned off", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Another" }));
    await open();
    fireEvent.click(daily());
    expect(daily().getAttribute("aria-checked")).toBe("false");
    cleanup();
    vi.setSystemTime(noon(20_004));
    await show();
    expect(onGround()).toBe(PAINTINGS[1]!.title);
  });

  it("is the day's own painting again, however far on the reader went that day before choosing", async () => {
    await show();
    for (let n = 0; n < 3; n++) fireEvent.click(screen.getByRole("button", { name: "Another" }));
    await open();
    await look(fifth.key);
    await press("Use as background");
    await open();
    fireEvent.click(daily());
    expect(onGround()).toBe(first.title);
  });
});

describe("the reader's own pictures among them", () => {
  it("are opened large by their names, and lead nowhere", async () => {
    app.pictures.list.mockResolvedValue([lake]);
    await show();
    await open();
    await look(lake.id);
    expect(within(card()!).getByRole("img", { name: "Lake" }).getAttribute("src")).toBe("data:image/jpeg;base64,1 Lake");
    expect(within(card()!).queryByRole("link")).toBeNull();
    await press("Use as background");
    expect(onGround()).toBe("Lake");
  });

  it("can be removed there, which goes back to all pictures; a painting cannot", async () => {
    app.pictures.list.mockResolvedValue([lake, boat]);
    await show();
    await open();
    await look(first.key);
    expect(within(card()!).queryByRole("button", { name: "Remove" })).toBeNull();
    await press("All pictures");
    await look(lake.id);
    await press("Remove");
    expect(app.pictures.remove).toHaveBeenCalledExactlyOnceWith(lake.id);
    expect(within(card()!).queryByRole("img", { name: "Lake" })).toBeNull();
    expect([...card()!.querySelectorAll("[data-picture]")].map((el) => el.getAttribute("data-picture")).slice(0, 2)).toEqual([boat.id, first.key]);
    expect(onGround()).toBe(first.title);
  });

  it("leave the one on the ground where it is when another of them is removed", async () => {
    app.pictures.list.mockResolvedValue([lake, boat]);
    await show();
    // Round to the second of the reader's own, without choosing it.
    for (let n = 0; n < PAINTINGS.length + 1; n++) fireEvent.click(screen.getByRole("button", { name: "Another" }));
    expect(onGround()).toBe("Boat");
    await open();
    await look(lake.id);
    await press("Remove");
    expect(onGround()).toBe("Boat");
  });

  it("are added from the first tile, are there at once, and the first of them is on the ground", async () => {
    await show();
    await open();
    const chosen = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    await press("Add your own pictures");
    expect(chosen).toHaveBeenCalledOnce();
    app.pictures.add.mockResolvedValueOnce(lake).mockResolvedValueOnce(boat);
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "Lake.png"), new File(["x"], "Boat.jpg")] } });
    await settle();
    expect(card()).not.toBeNull();
    expect([...within(card()!).getByRole("region", { name: "Your pictures" }).querySelectorAll("[data-picture]")].map((el) => el.getAttribute("aria-label"))).toEqual(["Lake", "Boat"]);
    expect([...card()!.querySelectorAll("[aria-current]")].map((el) => el.getAttribute("data-picture"))).toEqual([lake.id]);
    expect(onGround()).toBe("Lake");
  });
});
