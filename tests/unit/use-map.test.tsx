// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { Desk } from "../../src/renderer/src/Conversation";
import { useMap } from "../../src/renderer/src/useMap";
import { stubApp } from "./helpers/app-stub";

afterEach(cleanup);

function setup() {
  window.app = stubApp().app;
  /** The comparisons asked for, each to be ended by the test. */
  const asked: { id: string; done: () => void; fail: (why: string) => void }[] = [];
  const hook = renderHook(({ id }) => useMap(id), { initialProps: { id: "a" } });
  const compare = vi.fn((id: string) => new Promise<void>((done, fail) => void asked.push({ id, done, fail: (why) => fail(new Error(why)) })));
  hook.result.current.conversation.desk.current = { compare } as unknown as Desk;
  return { asked, ...hook, map: () => hook.result.current.map };
}

it("knows which words are being compared, and why some could not be, until they are again", async () => {
  const { asked, map } = setup();
  act(() => (map().onCompare("1"), map().onCompare("2")));
  expect(map().comparing).toEqual({ "1": { failed: null }, "2": { failed: null } });
  await act(async () => asked[0]!.done());
  await act(async () => asked[1]!.fail("No credit."));
  expect(map().comparing).toEqual({ "2": { failed: "No credit." } });
  act(() => map().onCompare("2"));
  expect(map().comparing).toEqual({ "2": { failed: null } });
});

it("does not let an earlier comparison, or one in another document, end a later one", async () => {
  const { asked, map, rerender } = setup();
  act(() => map().onCompare("1"));
  act(() => map().onCompare("1"));
  await act(async () => asked[0]!.fail("Too late."));
  expect(map().comparing).toEqual({ "1": { failed: null } });
  rerender({ id: "b" });
  expect(map().comparing).toEqual({});
  await act(async () => asked[1]!.fail("Too late."));
  expect(map().comparing).toEqual({});
});
