// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Views } from "../../src/renderer/src/Views";

type View = "read" | "map" | "explain";
const OPTIONS = [
  { value: "read", label: "Read" },
  { value: "map", label: "Question map" },
  { value: "explain", label: "Explain" },
] as const;
/** Where each name lies in the switch: its left edge and its width. */
const LAID: Record<string, [number, number]> = { Read: [2, 60], "Question map": [62, 120], Explain: [182, 76] };

let reduced = false;
beforeEach(() => {
  reduced = false;
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const [left, width] = (this.tagName === "BUTTON" && LAID[this.textContent ?? ""]) || [0, 0];
    return { left, width, right: left + width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => ({}) };
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(value: View | null = "read") {
  const onChange = vi.fn();
  const shown = (v: View | null) => <Views label="View" value={v} options={OPTIONS} onChange={onChange} />;
  const view = render(shown(value));
  const group = screen.getByRole("group", { name: "View" });
  const thumb = group.querySelector<HTMLElement>(".views-thumb")!;
  /** The thumb's left edge and width, as drawn. */
  const at = () => [Number(/translateX\(([-\d.]+)px\)/.exec(thumb.style.transform)?.[1]), parseFloat(thumb.style.width)];
  const size = () => Number(/scale\(([\d.]+)\)/.exec(thumb.style.transform)?.[1]);
  return { onChange, group, thumb, at, size, show: (v: View | null) => view.rerender(shown(v)), name: (n: string) => screen.getByRole("button", { name: n }) };
}

describe("the switch between views", () => {
  it("says which view is on, and asks for another when its name is pressed", () => {
    const { onChange, name } = setup("map");
    expect(OPTIONS.map((o) => name(o.label).getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    fireEvent.click(name("Explain"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("explain");
  });

  it("has its thumb under the view that is on from the first, without sliding there", () => {
    const { at, size } = setup("map");
    expect(at()).toEqual([62, 120]);
    expect(size()).toBe(1);
  });

  it("has no thumb while no view is on", () => {
    const { thumb, show } = setup(null);
    expect(thumb.hidden).toBe(true);
    show("read");
    expect(thumb.hidden).toBe(false);
  });

  it("slides its thumb to the view that is chosen, taking a moment, instead of jumping", () => {
    const { at, show } = setup("read");
    show("explain");
    vi.advanceTimersByTime(48);
    const [left] = at();
    expect(left).toBeGreaterThan(2);
    expect(left).toBeLessThan(182);
    vi.advanceTimersByTime(1500);
    expect(at()).toEqual([182, 76]);
  });

  it("puts the thumb there at once for a reader who asked for less motion", () => {
    reduced = true;
    const { at, show } = setup("read");
    show("explain");
    expect(at()).toEqual([182, 76]);
  });

  it("gives a little under a press, and comes back when it is let go", () => {
    const { group, size } = setup("read");
    fireEvent.pointerDown(group, { clientX: 30, button: 0, pointerId: 1 });
    vi.advanceTimersByTime(400);
    expect(size()).toBeCloseTo(0.95, 2);
    fireEvent.pointerUp(group, { clientX: 30, pointerId: 1 });
    vi.advanceTimersByTime(600);
    expect(size()).toBe(1);
  });

  it("can be dragged: the thumb goes with the pointer, the view it is nearest is marked, and letting go chooses it", () => {
    const { onChange, group, at, name } = setup("read");
    fireEvent.pointerDown(group, { clientX: 30, button: 0, pointerId: 1 });
    fireEvent.pointerMove(group, { clientX: 130, pointerId: 1 });
    vi.advanceTimersByTime(400);
    // Its middle is under the pointer, and it is as wide as the name it is over.
    const [left, width] = at();
    expect(left! + width! / 2).toBeCloseTo(130, 0);
    expect(width).toBeGreaterThan(110);
    expect(name("Question map").hasAttribute("data-near")).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerMove(group, { clientX: 205, pointerId: 1 });
    fireEvent.pointerUp(group, { clientX: 205, pointerId: 1 });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("explain");
    expect(name("Explain").hasAttribute("data-near")).toBe(false);
  });

  it("does not take the end of a drag for a press on the name under it as well", () => {
    const { onChange, group, name } = setup("read");
    fireEvent.pointerDown(group, { clientX: 30, button: 0, pointerId: 1 });
    fireEvent.pointerMove(group, { clientX: 120, pointerId: 1 });
    fireEvent.pointerUp(group, { clientX: 120, pointerId: 1 });
    fireEvent.click(name("Explain"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("map");
    // The press after that is a press again.
    vi.advanceTimersByTime(50);
    fireEvent.click(name("Explain"));
    expect(onChange).toHaveBeenLastCalledWith("explain");
  });

  it("goes back to where it was when it is let go over the view that is already on, or the drag is broken off", () => {
    const { onChange, group, at } = setup("read");
    fireEvent.pointerDown(group, { clientX: 30, button: 0, pointerId: 1 });
    fireEvent.pointerMove(group, { clientX: 60, pointerId: 1 });
    fireEvent.pointerUp(group, { clientX: 60, pointerId: 1 });
    fireEvent.pointerDown(group, { clientX: 30, button: 0, pointerId: 2 });
    fireEvent.pointerMove(group, { clientX: 200, pointerId: 2 });
    fireEvent.pointerCancel(group, { pointerId: 2 });
    vi.advanceTimersByTime(1500);
    expect(onChange).not.toHaveBeenCalled();
    expect(at()).toEqual([2, 60]);
  });

  it("takes a press that hardly moves as a press", () => {
    const { onChange, group, name } = setup("read");
    fireEvent.pointerDown(group, { clientX: 100, button: 0, pointerId: 1 });
    fireEvent.pointerMove(group, { clientX: 102, pointerId: 1 });
    fireEvent.pointerUp(group, { clientX: 102, pointerId: 1 });
    fireEvent.click(name("Question map"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("map");
  });

  it("follows only a little way past either end", () => {
    const { group, at } = setup("read");
    fireEvent.pointerDown(group, { clientX: 30, button: 0, pointerId: 1 });
    fireEvent.pointerMove(group, { clientX: 420, pointerId: 1 });
    vi.advanceTimersByTime(600);
    const [left, width] = at();
    // 200 past the last name's middle, it has gone a quarter of that.
    expect(left! + width! / 2).toBeCloseTo(220 + 50, 0);
  });
});
