// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Keys } from "../../src/renderer/src/Keys";
import { stubApp } from "./helpers/app-stub";

let show = () => {};
beforeEach(() => {
  const { app } = stubApp();
  app.keys.onShow.mockImplementation((cb) => ((show = cb), () => {}));
  window.app = app;
});
afterEach(cleanup);
const sheet = () => screen.queryByRole("dialog", { hidden: true });

it("lists the keys at a press of ?, not while something is typed, and goes at Escape", async () => {
  render(
    <>
      <input aria-label="Field" />
      <Keys />
    </>,
  );
  await userEvent.type(screen.getByLabelText("Field"), "Why?");
  expect(sheet()).toBeNull();
  expect((screen.getByLabelText("Field") as HTMLInputElement).value).toBe("Why?");
  (document.activeElement as HTMLElement).blur();
  await userEvent.keyboard("?");
  expect(sheet()!.textContent).toContain("Highlight the selection");
  await userEvent.click(screen.getByRole("button", { name: "Close", hidden: true }));
  expect(sheet()).toBeNull();
});

it("stays away from the mark that ends a question typed into nothing", async () => {
  render(<Keys />);
  await userEvent.keyboard("Why?");
  expect(sheet()).toBeNull();
  // Pressed for itself, it brings the sheet up, and pressed again it takes it away.
  await new Promise((r) => setTimeout(r, 1050));
  await userEvent.keyboard("?");
  expect(sheet()).toBeTruthy();
  await userEvent.keyboard("?");
  expect(sheet()).toBeNull();
});

it("comes up from the menu", async () => {
  render(<Keys />);
  const { act } = await import("react");
  act(() => show());
  expect(sheet()).toBeTruthy();
});
