import { afterEach, describe, expect, it, vi } from "vitest";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { putInPlace, readWhole, throwAway, whileHeld, writeWhole } from "../../src/core/files";

const refused = (code: string) => Object.assign(new Error(`${code}: operation not permitted`), { code });
let dir: string | null = null;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = null;
});

describe("a file another program holds for a moment", () => {
  it("is read, and written, once it is let go", async () => {
    dir = await mkdtemp(join(tmpdir(), "files-"));
    const file = join(dir, "a.json");
    await writeWhole(file, "one");
    await chmod(file, 0o000);
    const letGo = new Promise((done) => setTimeout(done, 60)).then(() => chmod(file, 0o644));
    expect(await readWhole(file)).toBe("one");
    await letGo; // Windows reads the file at once: without this, it would be let go when it is no longer there.
    const work = vi.fn(async () => "done").mockRejectedValueOnce(refused("EBUSY"));
    expect(await whileHeld(work, async () => {})).toBe("done");
    const missing = vi.fn(async () => Promise.reject(refused("ENOENT")));
    await expect(whileHeld(missing, async () => {})).rejects.toThrow("ENOENT");
    expect(missing).toHaveBeenCalledOnce();
  });

  it("is replaced as a whole, with nothing left beside it", async () => {
    dir = await mkdtemp(join(tmpdir(), "files-"));
    await writeWhole(join(dir, "a.json"), "one");
    await writeWhole(join(dir, "a.json"), "two");
    expect(await readFile(join(dir, "a.json"), "utf8")).toBe("two");
    expect(await readdir(dir)).toEqual(["a.json"]);
  });
});

describe("putting a finished file in its place", () => {
  it("replaces what was there", async () => {
    dir = await mkdtemp(join(tmpdir(), "files-"));
    await writeFile(join(dir, "a"), "old");
    await writeFile(join(dir, "a.tmp"), "new");
    await putInPlace(join(dir, "a.tmp"), join(dir, "a"));
    expect(await readFile(join(dir, "a"), "utf8")).toBe("new");
  });

  it("tries again while another program, such as one that keeps folders in step, has the file open", async () => {
    const move = vi.fn(async () => {}).mockRejectedValueOnce(refused("EPERM")).mockRejectedValueOnce(refused("EBUSY")).mockRejectedValueOnce(refused("EACCES"));
    await putInPlace("a.tmp", "a", { move, pause: async () => {} });
    expect(move).toHaveBeenCalledTimes(4);
  });

  it("gives up in the end, and at once on anything else", async () => {
    const never = vi.fn(async () => Promise.reject(refused("EPERM")));
    await expect(putInPlace("a.tmp", "a", { move: never, pause: async () => {} })).rejects.toThrow("EPERM");
    expect(never.mock.calls.length).toBeGreaterThan(5);
    const full = vi.fn(async () => Promise.reject(refused("ENOSPC")));
    await expect(putInPlace("a.tmp", "a", { move: full, pause: async () => {} })).rejects.toThrow("ENOSPC");
    expect(full).toHaveBeenCalledOnce();
  });
});

describe("throwing away a folder that was only needed for a while", () => {
  it("never turns work that is done into a failure", async () => {
    await expect(throwAway(join(tmpdir(), "not-there-at-all"))).resolves.toBeUndefined();
  });
});
