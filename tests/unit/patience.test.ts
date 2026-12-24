import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { patience } from "../../src/main/patience";

describe("waiting for a site", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("gives up when nothing comes for that long, not when much takes long to come", () => {
    const p = patience(30_000);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(20_000);
      p.heard();
    }
    expect(p.signal.aborted).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(p.signal.aborted).toBe(true);
    expect(p.signal.reason).toMatchObject({ name: "TimeoutError" });
  });

  it("is over when all has come", () => {
    const p = patience(30_000);
    p.over();
    vi.advanceTimersByTime(60_000);
    expect(p.signal.aborted).toBe(false);
  });
});
