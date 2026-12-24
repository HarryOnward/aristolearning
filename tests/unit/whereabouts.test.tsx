// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { Whereabouts } from "../../src/renderer/src/Whereabouts";

afterEach(cleanup);
const SECTIONS = [{ title: "Methods", page: 3, y: 0.2 }, { title: "Results", page: 7, y: 0 }];

it("gives the sections, marks the one being read, and goes to one or to a page by its number", async () => {
  const [onGo, onWanted] = [vi.fn(), vi.fn()];
  const props = { page: 5, at: () => ({ page: 5, y: 0.3 }), pages: 12, onGo, onWanted };
  const { rerender } = render(<Whereabouts {...props} sections={null} />);
  const button = screen.getByRole("button", { name: "Page 5 of 12: contents" });
  expect(onWanted).not.toHaveBeenCalled();
  await userEvent.click(button);
  expect(onWanted).toHaveBeenCalledOnce();
  expect(screen.getByText("Finding the sections…")).toBeTruthy();
  rerender(<Whereabouts {...props} sections={SECTIONS} />);
  expect(screen.getByRole("button", { name: /Methods/ }).getAttribute("aria-current")).toBe("true");
  await userEvent.click(screen.getByRole("button", { name: /Results/ }));
  expect(onGo).toHaveBeenLastCalledWith({ page: 7, y: 0 });

  await userEvent.click(button);
  await userEvent.keyboard("40{Enter}");
  expect(screen.getByText("Pages 1 to 12")).toBeTruthy();
  expect(onGo).toHaveBeenCalledOnce();
  await userEvent.keyboard("{Backspace}{Enter}");
  expect(onGo).toHaveBeenLastCalledWith({ page: 4, y: 0 });
});
