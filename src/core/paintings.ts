import { readFile, readdir, rm, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { paintingOf } from "../shared/paintings";

/**
 * The pictures of the paintings the app comes with: files in a folder beside the app's code, a small one and a
 * large one of each. Only the names of the app's own list are ever read, whatever the page asks for.
 */
export class Paintings {
  constructor(private readonly dir: string) {}

  /** The small picture, a JPEG: what the ground's squares are taken from, and what the gallery shows. */
  small(key: unknown): Promise<string> {
    return this.read(key, "small", "jpg", "image/jpeg");
  }

  /** The large picture, a WebP: what is seen when the painting is brought up, or opened in the gallery. */
  large(key: unknown): Promise<string> {
    return this.read(key, "large", "webp", "image/webp");
  }

  private async read(key: unknown, size: "small" | "large", kind: string, type: string): Promise<string> {
    const painting = paintingOf(key);
    if (!painting) throw new Error("There is no such painting.");
    const bytes = await readFile(join(this.dir, size, `${painting.key}.${kind}`)).catch((e: NodeJS.ErrnoException) => {
      // A package made without its pictures: said by name, so that it is found at once.
      if (e.code === "ENOENT") throw new Error(`The picture of “${painting.title}” is missing from the app.`);
      throw e;
    });
    return `data:${type};base64,${bytes.toString("base64")}`;
  }
}

/** A painting an earlier version fetched from its museum, or one it was still fetching. */
const FETCHED = /^(met|cma)-[\w.]+\.jpg(\.part)?$/;

/**
 * Versions up to 0.1.3 fetched a painting a day from the museums and kept up to thirty in a folder of the app's
 * own. The paintings now come with the app, so those files are taken away, and the folder with them where nothing
 * else is in it. Anything in it that is not such a file is left where it is.
 */
export async function forgetFetched(dir: string): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null; // No earlier version ever fetched one.
    throw e;
  });
  if (!entries) return;
  for (const entry of entries) if (entry.isFile() && FETCHED.test(entry.name)) await rm(join(dir, entry.name));
  await rmdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOTEMPTY" && e.code !== "EEXIST") throw e;
  });
}
