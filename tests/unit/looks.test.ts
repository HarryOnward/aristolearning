import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { PageLooks } from "../../src/core/looks";

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
let root: string;
beforeEach(async () => void (root = await mkdtemp(join(tmpdir(), "looks-"))));

describe("the pictures of a document's pages", () => {
  it("are kept by page and found again in order", async () => {
    const looks = new PageLooks(root);
    expect((await looks.of("a")).pages).toEqual([]);
    for (const p of [10, 2]) await looks.keep("a", p, jpeg);
    expect(await looks.of("a")).toEqual({ dir: join(root, "a"), pages: [2, 10] });
    await looks.forget("a");
    expect((await looks.of("a")).pages).toEqual([]);
  });
  it("are nothing else, and nowhere else", async () => {
    const looks = new PageLooks(root);
    await expect(looks.keep("a", 1, new TextEncoder().encode("<html>"))).rejects.toThrow("not a picture");
    await expect(looks.keep("a", 0, jpeg)).rejects.toThrow("not a picture");
    for (const id of ["..", "../b", "a/b", ""]) await expect(looks.keep(id, 1, jpeg)).rejects.toThrow("not a document");
    expect(await readdir(root)).toEqual([]);
  });
});
