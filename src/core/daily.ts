import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { paintingOf, spare, type DailyPainting } from "../shared/daily";
import { day } from "../shared/day";

export type FetchPicture = (url: string, signal: AbortSignal) => Promise<{ ok: boolean; status: number; body: AsyncIterable<Uint8Array> | null }>;

/** The largest of them is 16 MB as its museum has it. */
const MOST = 40_000_000;
/** How long one may take to come, in milliseconds. */
const PATIENCE = 180_000;

const isJpeg = (bytes: unknown): bytes is Uint8Array => bytes instanceof Uint8Array && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/**
 * The year's paintings that are on this computer. One is brought from its museum as it is there; the page, which is
 * kept apart from the computer, opens it, cuts it and makes it smaller, and gives it back to be kept.
 */
export class Daily {
  constructor(
    private readonly dir: string,
    private readonly fetchPicture: FetchPicture,
    private readonly patience = PATIENCE,
  ) {}

  /** The paintings that are there, by their keys. */
  async kept(): Promise<string[]> {
    const files = await readdir(this.dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return []; // None has come yet.
      throw e;
    });
    return files.filter((f) => /^(met|cma)-[\w.]+\.jpg$/.test(f)).map((f) => f.slice(0, -4));
  }

  async get(key: unknown): Promise<string> {
    return `data:image/jpeg;base64,${(await readFile(this.file(known(key)))).toString("base64")}`;
  }

  /** The picture as its museum has it. Only the addresses in the app's own list are ever asked. */
  async bring(key: unknown): Promise<Uint8Array> {
    const { large } = known(key);
    const signal = AbortSignal.timeout(this.patience);
    const response = await this.fetchPicture(large, signal);
    if (!response.ok || !response.body) throw new Error(`The museum did not give the picture (it answered ${response.status}).`);
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body) {
      signal.throwIfAborted();
      if ((size += part.length) > MOST) throw new Error("The picture is too large.");
      parts.push(part);
    }
    const whole = new Uint8Array(Buffer.concat(parts));
    if (!isJpeg(whole)) throw new Error("What the museum gave is not a picture.");
    return whole;
  }

  /** Keeps a painting, cut and made smaller, and gives up those there is no more room for. */
  async keep(key: unknown, picture: unknown, now: Date): Promise<void> {
    const painting = known(key);
    if (!isJpeg(picture)) throw new Error("That is not a picture.");
    await mkdir(this.dir, { recursive: true });
    // Under its own name only when it is whole, so that one the app was closed on is not taken for a painting.
    const coming = `${this.file(painting)}.part`;
    await writeFile(coming, picture);
    await rename(coming, this.file(painting));
    for (const old of spare(await this.kept(), day(now.getTime()))) await rm(join(this.dir, `${old}.jpg`), { force: true });
  }

  private file = ({ key }: DailyPainting) => join(this.dir, `${key}.jpg`);
}

function known(key: unknown): DailyPainting {
  const painting = paintingOf(key);
  if (!painting) throw new Error("There is no such painting.");
  return painting;
}
