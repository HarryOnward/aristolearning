import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { OwnPicture } from "../shared/types";
import { folderName, stamp } from "./library";

const AS_JPEG = "data:image/jpeg;base64,";
/** When it was added, how many were added in that same moment before it, and its name. */
const KEPT = /^\d{8}-\d{6}-\d{3}-\d{3} ([^/\\]+)$/;

/** The reader's own pictures for the library's ground: small copies, in a folder of the app's own. The files they were made from are not touched. */
export class Pictures {
  constructor(private readonly dir: string) {}

  /** In the order they were added. */
  async list(): Promise<OwnPicture[]> {
    const files = await readdir(this.dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return []; // None was ever added.
      throw e;
    });
    return files
      .filter((f) => f.endsWith(".jpg"))
      .map((f) => f.slice(0, -4))
      .sort()
      .flatMap((id) => {
        const name = KEPT.exec(id)?.[1];
        return name ? [{ id, name }] : [];
      });
  }

  /** Keeps a picture, given as a JPEG's data address, under the name of the file it was made from. */
  async add(file: unknown, picture: unknown, now: Date): Promise<OwnPicture> {
    const bytes = typeof picture === "string" && picture.startsWith(AS_JPEG) ? Buffer.from(picture.slice(AS_JPEG.length), "base64") : null;
    if (typeof file !== "string" || !bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error(`“${String(file)}” could not be opened as a picture.`);
    await mkdir(this.dir, { recursive: true });
    const name = folderName(file.slice(0, file.length - extname(file).length)).replace(/^document$/, "Picture");
    const at = `${stamp(now)}-${String(now.getMilliseconds()).padStart(3, "0")}`;
    for (let n = 0; ; n++) {
      const id = `${at}-${String(n).padStart(3, "0")} ${name}`;
      try {
        await writeFile(join(this.dir, `${id}.jpg`), bytes, { flag: "wx" });
        return { id, name };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
    }
  }

  async get(id: unknown): Promise<string> {
    return AS_JPEG + (await readFile(await this.existing(id))).toString("base64");
  }

  /** The file of a picture that is there. No other file is ever given. */
  async existing(id: unknown): Promise<string> {
    const none = new Error("There is no such picture.");
    if (typeof id !== "string" || !KEPT.test(id)) throw none;
    const path = join(this.dir, `${id}.jpg`);
    await access(path).catch(() => {
      throw none;
    });
    return path;
  }
}
