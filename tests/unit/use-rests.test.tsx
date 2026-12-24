// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { Question } from "../../src/shared/types";

const boxes = new Map<number, { page: number; y: number }[]>();
vi.mock("../../src/renderer/src/PdfView", () => ({ findFor: async (_doc: unknown, p: { page: number }) => boxes.get(p.page) ?? [] }));
const { useRests } = await import("../../src/renderer/src/useRests");

afterEach(() => (cleanup(), boxes.clear()));

const ask = (answer: string, at?: { page: number; y: number }): Question => ({ n: 1, anchor: null, ...(at ? { at } : {}), turns: [{ question: "Q?", answer, status: "done", provider: "p", asked: "1" }] });
const doc = { numPages: 99 } as never;

it("looks through the pages for what an answer says that names none", async () => {
  boxes.set(3, [{ page: 3, y: 0.7 }]);
  const { result } = renderHook(() => useRests(doc, [ask("They changed one term at a time.", { page: 1, y: 0.03 })], null, true));
  await waitFor(() => expect(result.current[1]).toEqual({ page: 3, y: 0.7 }));
});

it("places a question by the page its answer names first, where on it being known or not", async () => {
  boxes.set(51, [{ page: 51, y: 0.4 }]);
  const answer = "Chapter 12 says this [p. 56]. Chapter 11 says that [p. 51].";
  // It was asked on that page: that is as near as can be told.
  const { result } = renderHook(() => useRests(doc, [ask(answer, { page: 56, y: 0.14 })], null, true));
  await waitFor(() => expect(result.current[1]).toEqual({ page: 56, y: 0.14 }));
  cleanup();
  const other = renderHook(() => useRests(doc, [ask(answer)], null, true));
  await waitFor(() => expect(other.result.current[1]).toEqual({ page: 56, y: 0.5 }));
  cleanup();
  const found = renderHook(() => useRests(doc, [ask("That [p. 51].")], null, true));
  await waitFor(() => expect(found.result.current[1]).toEqual({ page: 51, y: 0.4 }));
});
