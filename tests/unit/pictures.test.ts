import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pictures } from "../../src/core/pictures";

const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64")}`;
const NOW = new Date(2026, 11, 22, 15, 46, 49, 12);
let dir: string;
let kept: Pictures;
beforeEach(async () => {
  dir = join(await mkdtemp(join(tmpdir(), "pictures-")), "pictures");
  kept = new Pictures(dir);
});
afterEach(async () => rm(join(dir, ".."), { recursive: true, force: true }));

describe("the reader's own pictures", () => {
  it("has none to begin with", async () => {
    expect(await kept.list()).toEqual([]);
  });

  it("keeps each under its own name, in the order they were added, and gives it back whole", async () => {
    const a = await kept.add("Lake, morning.HEIC", JPEG, NOW);
    const b = await kept.add("Lake, morning.HEIC", JPEG, NOW);
    expect(a.name).toBe("Lake, morning");
    expect(b.id).not.toBe(a.id);
    expect(await kept.list()).toEqual([a, b]);
    expect(await kept.get(a.id)).toBe(JPEG);
    expect(await readdir(dir)).toHaveLength(2);
  });

  it("takes any name a file can have", async () => {
    for (const name of ["../../up.png", "a/b\\c:d.jpg", ".jpg", "", "湖.webp", "no ending"]) await kept.add(name, JPEG, NOW);
    expect(await readdir(dir)).toHaveLength(6);
    expect((await kept.list()).map((p) => p.name)).toContain("湖");
    expect((await kept.list()).every((p) => p.name.length > 0)).toBe(true);
  });

  it("keeps nothing that is not a picture", async () => {
    for (const not of ["", "hello", "data:text/html;base64,PGI+", "data:image/jpeg;base64,PGI+", 7, null]) await expect(kept.add("x.jpg", not, NOW)).rejects.toThrow("could not be opened as a picture");
    expect(await kept.list()).toEqual([]);
  });

  it("lists nothing it did not put there, and leads to nothing else", async () => {
    const a = await kept.add("a.jpg", JPEG, NOW);
    await writeFile(join(dir, ".DS_Store"), "x");
    await writeFile(join(dir, "someone's.jpg"), "x");
    expect(await kept.list()).toEqual([a]);
    for (const id of ["", "..", "../settings", "someone's", `x/../${a.id}`, 7]) await expect(kept.existing(id)).rejects.toThrow("There is no such picture.");
    expect(await readFile(await kept.existing(a.id))).toHaveLength(7);
  });
});
