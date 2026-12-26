// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paintTwin, watchPointer, type Pointed } from "../../src/renderer/src/twin";

/** The pages as the reader's view lays them out: each with the layer its marks are drawn in, and some text over it. */
function pagesOf(count: number): HTMLElement {
  const host = document.createElement("div");
  for (let n = 1; n <= count; n++) {
    const page = document.createElement("div");
    page.className = "page";
    page.dataset["page"] = String(n);
    // Each page is 200 wide and 400 high, one under the other with 20 between them.
    page.getBoundingClientRect = () => ({ left: 100, top: (n - 1) * 420, width: 200, height: 400, right: 300, bottom: (n - 1) * 420 + 400, x: 100, y: (n - 1) * 420, toJSON: () => ({}) });
    const marks = document.createElement("div");
    marks.className = "marks";
    const text = document.createElement("span");
    text.textContent = `Words of page ${n}`;
    page.append(marks, text);
    host.append(page);
  }
  document.body.append(host);
  return host;
}
const twins = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>(".twin")];

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("the passage that answers to what the reader points at beside the pages", () => {
  it("is drawn on its page, in a layer of its own under the reader's marks", () => {
    const host = pagesOf(2);
    const marks = host.querySelector('[data-page="2"] > .marks')!;
    const mark = document.createElement("div");
    mark.className = "mark";
    marks.append(mark);
    paintTwin(host, [
      { page: 2, x: 0.1, y: 0.2, w: 0.8, h: 0.05 },
      { page: 2, x: 0.1, y: 0.25, w: 0.4, h: 0.05 },
    ]);
    const drawn = twins(host);
    expect(drawn).toHaveLength(2);
    const layer = drawn[0]!.parentElement as HTMLElement & { inert: boolean };
    expect(drawn.every((el) => el.parentElement === layer)).toBe(true);
    expect(layer.parentElement).toBe(host.querySelector('[data-page="2"]'));
    // What comes later on a page lies over what comes before it.
    expect(layer.nextElementSibling).toBe(marks);
    // No selection can come to rest in it.
    expect(layer.inert).toBe(true);
    expect(drawn.map((el) => [el.style.left, el.style.top, el.style.width, el.style.height])).toEqual([
      ["10%", "20%", "80%", "5%"],
      ["10%", "25%", "40%", "5%"],
    ]);
    // The reader's own marks are as they were.
    expect([...marks.children]).toEqual([mark]);
  });

  it("takes the place of the one before, and is gone when there is none", () => {
    const host = pagesOf(2);
    paintTwin(host, [{ page: 1, x: 0, y: 0, w: 1, h: 0.1 }]);
    paintTwin(host, [{ page: 2, x: 0, y: 0.5, w: 1, h: 0.1 }]);
    expect(twins(host).map((el) => el.closest<HTMLElement>("[data-page]")!.dataset["page"])).toEqual(["2"]);
    paintTwin(host, []);
    expect(twins(host)).toEqual([]);
    expect(host.querySelector(".twins")).toBeNull();
  });

  it("is left out on a page that is not there", () => {
    const host = pagesOf(1);
    paintTwin(host, [{ page: 7, x: 0, y: 0, w: 1, h: 0.1 }]);
    expect(twins(host)).toEqual([]);
  });
});

describe("where the pointer is on the pages", () => {
  let frames: (() => void)[] = [];
  /** Lets the frame that was asked for come. */
  const frame = () => frames.splice(0).forEach((f) => f());
  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => void (frames = []));
  });
  const move = (on: Element, x: number, y: number, buttons = 0) => on.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: x, clientY: y, buttons }));

  it("is told as the page and how far across and down it, once a frame", () => {
    const host = pagesOf(2);
    const told: (Pointed | null)[] = [];
    watchPointer(host, (at) => told.push(at));
    const words = host.querySelector('[data-page="2"] span')!;
    move(words, 150, 520);
    move(words, 200, 620);
    expect(told).toEqual([]);
    frame();
    // The second page begins 420 down: the pointer is half across it and half down it.
    expect(told).toEqual([{ page: 2, x: 0.5, y: 0.5 }]);
  });

  it("is told as nowhere once it has left the pages, or is between two of them", () => {
    const host = pagesOf(2);
    const told: (Pointed | null)[] = [];
    watchPointer(host, (at) => told.push(at));
    move(host.querySelector('[data-page="1"] span')!, 150, 100);
    frame();
    move(host, 150, 410);
    frame();
    expect(told).toEqual([{ page: 1, x: 0.25, y: 0.25 }, null]);
    move(host.querySelector('[data-page="1"] span')!, 150, 100);
    host.dispatchEvent(new MouseEvent("mouseleave"));
    // What was still to be told of is not told after that.
    frame();
    expect(told.slice(2)).toEqual([null]);
  });

  it("is not told while a mouse button is held, and a press says it is nowhere", () => {
    const host = pagesOf(1);
    const told: (Pointed | null)[] = [];
    watchPointer(host, (at) => told.push(at));
    const words = host.querySelector("span")!;
    move(words, 150, 100);
    frame();
    words.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 150, clientY: 100, buttons: 1 }));
    expect(told).toEqual([{ page: 1, x: 0.25, y: 0.25 }, null]);
    // A selection is being dragged out.
    move(words, 180, 120, 1);
    frame();
    expect(told).toHaveLength(2);
  });

  it("is no longer told once nobody wants to know", () => {
    const host = pagesOf(1);
    const told: (Pointed | null)[] = [];
    const stop = watchPointer(host, (at) => told.push(at));
    move(host.querySelector("span")!, 150, 100);
    stop();
    frame();
    move(host.querySelector("span")!, 160, 100);
    frame();
    host.dispatchEvent(new MouseEvent("mouseleave"));
    expect(told).toEqual([]);
  });
});
