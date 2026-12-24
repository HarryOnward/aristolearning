// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../src/renderer/src/App";
import type { DocSummary } from "../../src/shared/types";
import { stubApp } from "./helpers/app-stub";

vi.mock("../../src/renderer/src/Reader", () => ({
  Reader: () => {
    throw new Error("turns is undefined");
  },
}));
afterEach(cleanup);

it("a screen that cannot be drawn leaves a way back to the library, not an empty window", async () => {
  const { app } = stubApp();
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  app.library.root.mockResolvedValue("/lib");
  app.library.list.mockResolvedValue([{ id: "d", title: "Odd one", added: "2026-12-20T09:00:00.000Z", pages: 1, questions: 1 } as DocSummary]);
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: /^Odd one/ }));
  expect(screen.getByRole("alert").textContent).toContain("turns is undefined");
  await userEvent.click(screen.getByRole("button", { name: "Back to the library" }));
  expect(await screen.findByRole("button", { name: /^Odd one/ })).toBeTruthy();
  quiet.mockRestore();
});
