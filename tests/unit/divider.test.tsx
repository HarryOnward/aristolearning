// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Divider, Edge } from "../../src/renderer/src/Divider";

afterEach(cleanup);

function show() {
  const onWidth = vi.fn();
  render(<Divider at={800} height={600} width={440} onWidth={onWidth} />);
  const line = screen.getByRole("separator");
  line.setPointerCapture = vi.fn();
  return { onWidth, line };
}

describe("the line between the pages and what is open beside them", () => {
  it("gives what is beside them the width it is dragged to, from where it was taken hold of", () => {
    const { onWidth, line } = show();
    fireEvent.pointerMove(line, { clientX: 700 });
    expect(onWidth).not.toHaveBeenCalled();
    fireEvent.pointerDown(line, { button: 0, clientX: 800 });
    expect(document.body.className).toContain("resizing");
    fireEvent.pointerMove(line, { clientX: 740 });
    expect(onWidth).toHaveBeenLastCalledWith(500);
    fireEvent.pointerMove(line, { clientX: 850 });
    expect(onWidth).toHaveBeenLastCalledWith(390);
    fireEvent.pointerUp(line);
    expect(document.body.className).not.toContain("resizing");
    fireEvent.pointerMove(line, { clientX: 600 });
    expect(onWidth).toHaveBeenCalledTimes(2);
  });
  it("is named for what it divides, which is what is beside the page unless it is told otherwise", () => {
    render(<Divider at={800} height={600} width={440} onWidth={() => {}} />);
    expect(screen.getByRole("separator", { name: "Width of what is beside the page" })).toBeTruthy();
    cleanup();
    render(<Divider label="Width of the translation" at={0} height={600} width={557} onWidth={() => {}} />);
    expect(screen.getByRole("separator", { name: "Width of the translation" })).toBeTruthy();
  });
  it("is moved with the arrow keys too, and a double click gives back the usual width", async () => {
    const { onWidth, line } = show();
    line.focus();
    await userEvent.keyboard("{ArrowLeft}{ArrowRight}");
    expect(onWidth.mock.calls).toEqual([[464], [416]]);
    await userEvent.dblClick(line);
    expect(onWidth).toHaveBeenLastCalledWith(null);
  });
});

describe("the edge of what is open beside the pages", () => {
  it("is dragged as the line is, and is no second line for whoever uses the keyboard or has the screen read out", async () => {
    const onWidth = vi.fn();
    const { container } = render(<Edge width={440} onWidth={onWidth} />);
    const edge = container.querySelector<HTMLElement>(".edge")!;
    edge.setPointerCapture = vi.fn();
    expect(screen.queryByRole("separator")).toBeNull();
    expect(edge.getAttribute("aria-hidden")).toBe("true");
    expect(edge.tabIndex).toBe(-1);
    fireEvent.pointerDown(edge, { button: 0, clientX: 800 });
    expect(document.body.className).toContain("resizing");
    fireEvent.pointerMove(edge, { clientX: 700 });
    expect(onWidth).toHaveBeenLastCalledWith(540);
    fireEvent.pointerUp(edge);
    expect(document.body.className).not.toContain("resizing");
    await userEvent.dblClick(edge);
    expect(onWidth).toHaveBeenLastCalledWith(null);
  });
});
