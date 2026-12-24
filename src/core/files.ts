import { open, readFile, rename, rm } from "node:fs/promises";

/** What Windows answers while another program has a file open: one that looks for viruses, or keeps the folder in step with a cloud. */
const HELD = new Set(["EPERM", "EACCES", "EBUSY"]);
/** In milliseconds, between one try and the next: a second and a half in all. */
const PAUSES = [10, 20, 40, 80, 150, 250, 400, 600];

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Does `work` on a file, again and again for a moment when another program has it open. */
export async function whileHeld<T>(work: () => Promise<T>, pause: (ms: number) => Promise<void> = wait): Promise<T> {
  for (const ms of PAUSES) {
    try {
      return await work();
    } catch (e) {
      if (!HELD.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await pause(ms);
    }
  }
  return work();
}

/** Moves a finished file to where it belongs, in the place of the one that is there. */
export const putInPlace = (from: string, to: string, { move = rename, pause = wait }: { move?: (from: string, to: string) => Promise<void>; pause?: (ms: number) => Promise<void> } = {}): Promise<void> => whileHeld(() => move(from, to), pause);

export const readWhole = (file: string): Promise<string> => whileHeld(() => readFile(file, "utf8"));

/**
 * Writes a file through another beside it, so that neither a crash nor a power cut can leave half of one: what is
 * written is on the disk before it takes the old one's place. Two at once for one file must be kept apart by the caller.
 */
export async function writeWhole(file: string, text: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`; // its own, should the app be running twice
  await whileHeld(async () => {
    const to = await open(tmp, "w");
    try {
      await to.writeFile(text, "utf8");
      await to.sync();
    } finally {
      await to.close();
    }
  });
  await putInPlace(tmp, file);
}

/** Removes a folder in the system's place for passing things. What was wanted of it is done by then, so nothing is made of a failure. */
export const throwAway = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
