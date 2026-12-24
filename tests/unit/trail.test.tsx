// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTrail } from "../../src/renderer/src/trail";

const left = (page: number) => ({ page, y: 0, said: page });

describe("the way back", () => {
  it("remembers each place the reader was taken from, and leads back over them one by one", () => {
    const { result, rerender } = renderHook(({ here }) => useTrail(here), { initialProps: { here: 147 } });
    expect(result.current.back).toBeNull();
    act(() => result.current.leave(left(147)));
    rerender({ here: 81 });
    expect(result.current.back?.said).toBe(147);
    // Taken on from there: the page shown is still that one when it is noted.
    act(() => result.current.leave(left(81)));
    rerender({ here: 150 });
    expect(result.current.back?.said).toBe(81);
    act(() => result.current.returned());
    rerender({ here: 81 });
    expect(result.current.back?.said).toBe(147);
    act(() => result.current.returned());
    rerender({ here: 147 });
    expect(result.current.back).toBeNull();
  });

  it("forgets a place when the reader has gone back there by themself, and offers none they are at", () => {
    const { result, rerender } = renderHook(({ here }) => useTrail(here), { initialProps: { here: 1 } });
    act(() => result.current.leave(left(1)));
    expect(result.current.back).toBeNull(); // not gone yet
    rerender({ here: 3 });
    expect(result.current.back?.said).toBe(1);
    rerender({ here: 1 });
    expect(result.current.back).toBeNull();
    rerender({ here: 2 });
    expect(result.current.back).toBeNull();
  });
});
