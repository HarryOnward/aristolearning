import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Paintings, forgetFetched } from "../../src/core/paintings";
import { PAINTINGS } from "../../src/shared/paintings";

let tmp: string;
beforeEach(async () => void (tmp = await mkdtemp(join(tmpdir(), "paintings-"))));
afterEach(() => rm(tmp, { recursive: true, force: true }));

describe("the pictures of the paintings the app comes with", () => {
  const { key } = PAINTINGS[0]!;
  const put = async () => {
    await mkdir(join(tmp, "small"));
    await mkdir(join(tmp, "large"));
    await writeFile(join(tmp, "small", `${key}.jpg`), new Uint8Array([0xff, 0xd8, 0xff, 1]));
    await writeFile(join(tmp, "large", `${key}.webp`), new Uint8Array([0x52, 0x49, 0x46, 0x46]));
  };

  it("are handed over as data addresses, the small one a JPEG and the large one a WebP", async () => {
    await put();
    const paintings = new Paintings(tmp);
    expect(await paintings.small(key)).toBe("data:image/jpeg;base64,/9j/AQ==");
    expect(await paintings.large(key)).toBe("data:image/webp;base64,UklGRg==");
  });

  it("are those of the app's own list, and no other file is ever read", async () => {
    await put();
    await writeFile(join(tmp, "small", "secret.jpg"), "x");
    await writeFile(join(tmp, "secret.jpg"), "x");
    const paintings = new Paintings(tmp);
    for (const other of ["secret", "../secret", `../small/${key}`, `${key}.jpg`, "", 7, null, undefined, [key]]) {
      await expect(paintings.small(other)).rejects.toThrow("There is no such painting.");
      await expect(paintings.large(other)).rejects.toThrow("There is no such painting.");
    }
  });

  it("say which painting it is when its picture did not come with the app", async () => {
    const paintings = new Paintings(tmp);
    await expect(paintings.small(key)).rejects.toThrow(`The picture of “${PAINTINGS[0]!.title}” is missing from the app.`);
    await expect(paintings.large(key)).rejects.toThrow(`The picture of “${PAINTINGS[0]!.title}” is missing from the app.`);
  });
});

describe("what earlier versions fetched from the museums day by day", () => {
  it("is taken away, and its folder with it", async () => {
    const dir = join(tmp, "paintings");
    await mkdir(dir);
    for (const file of ["met-11325.jpg", "cma-1947.196.jpg", "met-436597.jpg.part"]) await writeFile(join(dir, file), "x");
    await forgetFetched(dir);
    expect(await readdir(tmp)).toEqual([]);
  });

  it("leaves what is not of that kind, and the folder with it", async () => {
    const dir = join(tmp, "paintings");
    await mkdir(join(dir, "met-1.jpg"), { recursive: true });
    for (const file of ["met-11325.jpg", "notes.txt", "holiday.jpg", "met-2.png"]) await writeFile(join(dir, file), "x");
    await forgetFetched(dir);
    expect((await readdir(dir)).sort()).toEqual(["holiday.jpg", "met-1.jpg", "met-2.png", "notes.txt"]);
  });

  it("is nothing where there never was any", async () => {
    await forgetFetched(join(tmp, "paintings"));
    expect(await readdir(tmp)).toEqual([]);
  });
});
