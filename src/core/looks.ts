import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Pictures of a document's pages, for an AI that can look at them. */
export interface Looks {
  dir: string;
  /** The pages there is a picture of, in order. */
  pages: number[];
  /** Of these, the ones whose picture goes with the question, in the order it is sent. */
  given?: number[];
}

/** The most one picture may take. */
const LARGEST = 4_000_000;
const NAME = /^page-(\d{1,5})\.jpg$/;
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * The text of a document says nothing of its figures, so pictures of the pages that have some are kept, made as the pages
 * are drawn. They can be made again, so they are kept with the app, and not in the reader's library.
 */
export class PageLooks {
  constructor(private readonly root: string) {}

  private dir(docId: string): string {
    if (!docId || docId === "." || docId === ".." || /[\\/\0]/.test(docId)) throw new Error("That is not a document.");
    return join(this.root, docId);
  }

  async of(docId: string): Promise<Looks> {
    const dir = this.dir(docId);
    const names = await readdir(dir).catch(() => [] as string[]);
    return { dir, pages: names.flatMap((n) => (NAME.test(n) ? [Number(NAME.exec(n)![1])] : [])).sort((a, b) => a - b) };
  }

  async keep(docId: string, page: number, picture: Uint8Array): Promise<void> {
    if (!Number.isInteger(page) || page < 1 || page > 99_999 || !isJpeg(picture) || picture.length > LARGEST) throw new Error("That is not a picture of a page.");
    const dir = this.dir(docId);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `page-${page}.jpg`), picture);
  }

  async forget(docId: string): Promise<void> {
    await rm(this.dir(docId), { recursive: true, force: true });
  }
}
