import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Daily, type FetchPicture } from "../../src/core/daily";
import { museumPage } from "../../src/core/convert/painting";
import { DAILY, FIRST_DAY, KEPT, due, onDay, spare, wanted } from "../../src/shared/daily";
import { day } from "../../src/shared/day";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const keyOn = (d: number) => onDay(d).key;

describe("the paintings of the year", () => {
  it("are enough for a year, each once, each with all that is needed to fetch it, cut it and say what it is", () => {
    expect(DAILY).toHaveLength(365);
    expect(new Set(DAILY.map((p) => p.key)).size).toBe(365);
    for (const p of DAILY) {
      expect(p.key).toMatch(/^(met|cma)-[\w.]+$/);
      expect(p.title, p.key).toBeTruthy();
      expect(p.medium, p.key).toBeTruthy();
      expect(p.credit, p.key).toBeTruthy();
      expect(new URL(p.large).origin, p.key).toMatch(/^https:\/\/(images\.metmuseum\.org|openaccess-cdn\.clevelandart\.org)$/);
      expect(museumPage(p.page), p.key).toBe(p.page);
      if (p.read !== null) expect(new URL(p.read).origin, p.key).toBe("https://en.wikipedia.org");
      expect(p.cut, p.key).toHaveLength(4);
      for (const side of p.cut) expect(side >= 0 && side < 0.2, p.key).toBe(true);
    }
  });

  it("come one a day, in their order, and round again after the last", () => {
    expect(onDay(FIRST_DAY)).toBe(DAILY[0]);
    expect(onDay(FIRST_DAY + 364)).toBe(DAILY[364]);
    expect(onDay(FIRST_DAY + 365)).toBe(DAILY[0]);
    expect(onDay(FIRST_DAY - 1)).toBe(DAILY[364]);
  });

  it("are wanted for the day and the day after, unless they are there", () => {
    const d = FIRST_DAY + 40;
    expect(wanted([], d)).toEqual([keyOn(d), keyOn(d + 1)]);
    expect(wanted([keyOn(d)], d)).toEqual([keyOn(d + 1)]);
    expect(wanted([keyOn(d), keyOn(d + 1)], d)).toEqual([]);
  });

  it("are shown once they have had their day, the latest first, and not the day before it", () => {
    const d = FIRST_DAY + 2;
    expect(due([keyOn(d + 1), keyOn(d - 5), keyOn(d), keyOn(d - 1), "something else"], d)).toEqual([keyOn(d), keyOn(d - 1), keyOn(d - 5)]);
  });

  it("are given up when there are too many, the oldest first, and tomorrow's never", () => {
    const d = FIRST_DAY + 100;
    const kept = Array.from({ length: KEPT + 3 }, (_, k) => keyOn(d + 1 - k));
    expect(spare(kept, d)).toEqual([keyOn(d - KEPT), keyOn(d - KEPT - 1)]);
    expect(spare([keyOn(d), "of an older list"], d)).toEqual(["of an older list"]);
  });
});

describe("a day", () => {
  it("begins at midnight where the reader is", () => {
    const [late, early] = [new Date(2026, 11, 24, 23, 59), new Date(2026, 11, 25, 0, 1)];
    expect(day(early.getTime())).toBe(day(late.getTime()) + 1);
    expect(day(new Date(2026, 11, 24, 0, 1).getTime())).toBe(day(late.getTime()));
    expect(day(late.getTime())).toBe(FIRST_DAY);
  });
});

describe("the paintings kept on this computer", () => {
  let dir: string;
  let fetchPicture: ReturnType<typeof vi.fn<FetchPicture>>;
  let daily: Daily;
  const NOW = new Date(2026, 11, 24, 12);
  const body = async function* (...parts: Uint8Array[]) {
    yield* parts;
  };
  const first = DAILY[0]!;
  beforeEach(async () => {
    dir = join(await mkdtemp(join(tmpdir(), "daily-")), "paintings");
    fetchPicture = vi.fn<FetchPicture>(async () => ({ ok: true, status: 200, body: body(JPEG.slice(0, 2), JPEG.slice(2)) }));
    daily = new Daily(dir, fetchPicture);
  });
  afterEach(async () => rm(join(dir, ".."), { recursive: true, force: true }));

  it("are none to begin with", async () => {
    expect(await daily.kept()).toEqual([]);
  });

  it("come whole from the museum's own address, and from no other", async () => {
    expect(await daily.bring(first.key)).toEqual(JPEG);
    expect(fetchPicture.mock.calls[0]![0]).toBe(first.large);
    for (const not of ["met-0", "../settings", "", 7, null, "https://example.com/a.jpg"]) await expect(daily.bring(not)).rejects.toThrow("There is no such painting.");
    expect(fetchPicture).toHaveBeenCalledOnce();
  });

  it("do not come when the museum has no picture, sends something else, or sends far too much", async () => {
    fetchPicture.mockResolvedValueOnce({ ok: false, status: 503, body: null });
    await expect(daily.bring(first.key)).rejects.toThrow("503");
    fetchPicture.mockResolvedValueOnce({ ok: true, status: 200, body: body(Buffer.from("<!doctype html>")) });
    await expect(daily.bring(first.key)).rejects.toThrow("not a picture");
    const much = new Uint8Array(10_000_000).fill(0xff);
    fetchPicture.mockResolvedValueOnce({ ok: true, status: 200, body: body(JPEG, much, much, much, much, much) });
    await expect(daily.bring(first.key)).rejects.toThrow("too large");
  });

  it("are not waited for without end", async () => {
    daily = new Daily(dir, (_url, signal) => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason))), 30);
    await expect(daily.bring(first.key)).rejects.toThrow();
  });

  it("are kept, listed and given back whole", async () => {
    await daily.keep(first.key, JPEG, NOW);
    expect(await daily.kept()).toEqual([first.key]);
    expect(await daily.get(first.key)).toBe(`data:image/jpeg;base64,${Buffer.from(JPEG).toString("base64")}`);
    expect(await readdir(dir)).toEqual([`${first.key}.jpg`]);
    await expect(daily.get("../../settings")).rejects.toThrow("There is no such painting.");
    await expect(daily.keep("../../settings", JPEG, NOW)).rejects.toThrow("There is no such painting.");
    await expect(daily.keep(first.key, new Uint8Array([1, 2, 3]), NOW)).rejects.toThrow("not a picture");
    await expect(daily.keep(first.key, "text", NOW)).rejects.toThrow("not a picture");
  });

  it("make room for the new one, and leave alone what the app did not put there", async () => {
    await daily.keep(first.key, JPEG, NOW);
    await writeFile(join(dir, "notes.txt"), "mine");
    for (let n = 1; n <= KEPT + 1; n++) await daily.keep(DAILY[n]!.key, JPEG, new Date(2026, 11, 24 + n, 12));
    const kept = await daily.kept();
    expect(kept).toHaveLength(KEPT);
    expect(kept).not.toContain(first.key);
    expect(await readFile(join(dir, "notes.txt"), "utf8")).toBe("mine");
  });
});
