import { BrowserWindow, session, type Session, type WebContents } from "electron";
import { patience } from "./patience";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { throwAway } from "../core/files";
import type { Cleaned } from "../shared/cleaned";
import { extensionOf, kindOf, kindOfType, type FileKind } from "../core/convert/open-file";
import type { FindPicture, Press, Visited } from "../core/convert/press";

/** How long a site is given to answer, a page to load, and what it loads afterwards to settle, in milliseconds. */
const ANSWER = 30_000;
const LOAD = 25_000;
const SETTLE = 5_000;
const PICTURE = 15_000;
const PRINT = 180_000;
const FILL = 20_000;
const MOST_FILE = 300_000_000;
const MOST_PICTURE = 25_000_000;

/** The world the extraction runs in: beside the page's own, sharing its DOM and nothing else. */
const WORLD = 1000;

const strangers = new WeakSet<WebContents>();
/** Whether a window is one of those below, which show what is not the app's own, out of sight. */
export const isStranger = (contents: WebContents): boolean => strangers.has(contents);

/** A session that keeps nothing on disk, grants nothing, downloads nothing and loads only what `may` allows. */
function closedSession(name: string, may: (url: string) => boolean): Session {
  const s = session.fromPartition(name);
  s.setPermissionRequestHandler((_contents, _permission, allow) => allow(false));
  s.setPermissionCheckHandler(() => false);
  s.on("will-download", (event) => event.preventDefault());
  s.webRequest.onBeforeRequest((details, go) => go({ cancel: !may(details.url) }));
  return s;
}

const within = <T>(ms: number, work: Promise<T>, late: () => Error): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_resolve, reject) => (timer = setTimeout(() => reject(late()), ms)))]).finally(() => clearTimeout(timer));
};

/** Reads a whole answer, or null when it is longer than it may be. */
async function bytesOf(answer: Response, most: number, heard = () => {}): Promise<Uint8Array | null> {
  if (Number(answer.headers.get("content-length")) > most) return null;
  const pieces: Uint8Array[] = [];
  let length = 0;
  for await (const piece of answer.body as unknown as AsyncIterable<Uint8Array>) {
    heard();
    if ((length += piece.length) > most) return null;
    pieces.push(piece);
  }
  return new Uint8Array(Buffer.concat(pieces));
}

/** What went wrong on the way to a site, in words. */
function trouble(host: string, e: unknown): Error {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  const why = /NAME_NOT_RESOLVED/.test(text) ? `There is no site called ${host}.` : /INTERNET_DISCONNECTED/.test(text) ? "This computer is not connected to the internet." : /Timeout|TIMED_OUT/i.test(text) ? `${host} did not answer in time.` : /CERT_/.test(text) ? `${host} could not be trusted: its certificate is not valid.` : `${host} could not be reached.`;
  return new Error(why, { cause: e });
}

/** What kind of file an answer is, from what the site says, the file's name, and how it starts. */
function fileIn(answer: Response, url: string): { name: string; type: FileKind | null; said: string } {
  const said = answer.headers.get("content-type") ?? "";
  const named = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(answer.headers.get("content-disposition") ?? "")?.[1];
  let name = basename(new URL(url).pathname);
  try {
    name = decodeURIComponent(named ?? name);
  } catch {
    // It is kept as it is written.
  }
  name = basename(name.replace(/\\/g, "/")) || new URL(url).hostname;
  const told = kindOfType(said);
  // Plain text is also what a site says of a file it does not know, such as Markdown.
  return { name, type: told && told !== "text" ? told : (kindOf(name) ?? told), said: said.split(";")[0]!.trim() };
}

/**
 * Sets texts in pages with hidden browser windows: one kind goes to web pages, one cleans HTML, one prints.
 * None of them is ever shown, can reach the app or the library, or leaves anything behind.
 */
export function createPress(): Press {
  const web = () => closedSession("visit", (url) => /^(https?|wss?|data|blob|about):/i.test(url));
  /** For what is already here: nothing is loaded but the one document being printed. */
  const printing = new Set<string>();
  const inside = () => closedSession("inside", (url) => url.startsWith("data:") || url.startsWith("about:") || printing.has(url));

  let code: Promise<string> | null = null;
  /** Calls one of the functions of src/extract in a window. */
  async function extract<T>(contents: WebContents, call: string): Promise<T> {
    code ??= readFile(join(import.meta.dirname, "../preload/extract.cjs"), "utf8");
    return contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `(() => { const module = { exports: {} }; const exports = module.exports;\n${await code}\n; return module.exports.${call}; })()` }]) as Promise<T>;
  }

  async function inWindow<T>(s: Session, work: (contents: WebContents) => Promise<T>): Promise<T> {
    const win = new BrowserWindow({ show: false, width: 1280, height: 1600, webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, disableDialogs: true, backgroundThrottling: false, spellcheck: false } });
    const contents = win.webContents;
    strangers.add(contents);
    contents.setAudioMuted(true);
    // A page may ask whether to leave it. Nobody is there to say.
    contents.on("will-prevent-unload", (event) => event.preventDefault());
    const gone = new Promise<never>((_resolve, reject) => {
      const stopped = () => reject(new Error("The page stopped working while it was being read."));
      contents.once("render-process-gone", stopped);
      contents.once("destroyed", stopped); // a page can close its own window
    });
    gone.catch(() => {});
    try {
      return await Promise.race([work(contents), gone]);
    } finally {
      if (!win.isDestroyed()) win.destroy();
    }
  }

  /** Waits until the page has loaded and the length of its text has stopped changing. */
  async function settled(contents: WebContents): Promise<void> {
    const end = Date.now() + SETTLE;
    let last = -1;
    while (Date.now() < end) {
      const measure = contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: 'document.readyState === "loading" ? -1 : (document.body?.innerText.length ?? 0)' }]);
      // A page whose scripts never let go gives no answer.
      const length = await within(SETTLE, measure, () => new Error("No answer")).then(Number, () => -1);
      if (length > 0 && length === last) return;
      last = length;
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  async function open(s: Session, url: string, host: string): Promise<Visited> {
    return inWindow(s, async (contents) => {
      let status = 0;
      contents.on("did-navigate", (_event, _url, code) => (status = code));
      // A page that sends the visitor on to another counts as a load that was broken off; the other is then waited for.
      const loaded = contents.loadURL(url).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "ERR_ABORTED") throw trouble(host, e);
      });
      // A page that never finishes loading has often shown all its text long before.
      await Promise.race([loaded, new Promise((r) => setTimeout(r, LOAD))]);
      await settled(contents);
      if (status >= 400) throw new Error(status === 404 || status === 410 ? `There is no page at that address (${host} answered ${status}).` : status === 401 || status === 403 ? `${host} does not let the app open that page (it answered ${status}).` : `${host} could not show that page (it answered ${status}).`);
      const article = await within(LOAD, extract<Cleaned>(contents, "take()"), () => new Error(`The page at ${host} could not be read.`));
      const from = contents.getURL();
      const picture: FindPicture = async (src) => {
        if (!/^https?:\/\//i.test(src)) return null;
        const answer = await s.fetch(src, { signal: AbortSignal.timeout(PICTURE), referrer: from });
        const type = answer.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
        if (!answer.ok || !/^image\//i.test(type)) return null;
        const bytes = await bytesOf(answer, MOST_PICTURE);
        return bytes && { type, bytes };
      };
      return { kind: "page", url: from, article, picture };
    });
  }

  return {
    async visit(url) {
      const s = web();
      const host = new URL(url).hostname;
      const waiting = patience(ANSWER);
      let answer: Response;
      try {
        answer = await s.fetch(url, { signal: waiting.signal });
      } catch (e) {
        waiting.over();
        throw trouble(host, e);
      }
      waiting.heard();
      const { name, type, said } = fileIn(answer, answer.url || url);
      // A site may turn away a bare request and still show the page to a browser.
      if (!answer.ok || type === "html") {
        waiting.over();
        await answer.body?.cancel().catch(() => {});
        return open(s, url, host);
      }
      if (!type) {
        waiting.over();
        await answer.body?.cancel().catch(() => {});
        throw new Error(`That link leads to a file of a kind that cannot be read here${said ? ` (${said})` : ""}.`);
      }
      // A large file may take as long as it needs, while it keeps coming.
      const bytes = await bytesOf(answer, MOST_FILE, waiting.heard)
        .catch((e: unknown) => {
          throw trouble(host, e);
        })
        .finally(waiting.over);
      if (!bytes) throw new Error("The file that link leads to is too large.");
      return { kind: "file", url, name: kindOf(name) === type ? name : `${name}.${extensionOf(type)}`, type, bytes };
    },

    async clean(htmls, article) {
      return inWindow(inside(), async (contents) => {
        await contents.loadURL("about:blank");
        const out: Cleaned[] = [];
        for (const html of htmls) out.push(await within(LOAD * 2, extract<Cleaned>(contents, `clean(${JSON.stringify(html)}, ${article})`), () => new Error("The document could not be read: it is too long or too tangled.")));
        return out;
      });
    },

    async print(html) {
      const dir = await mkdtemp(join(tmpdir(), "reading-app-"));
      const file = join(dir, "page.html");
      const url = pathToFileURL(file).href;
      try {
        await writeFile(file, html, "utf8");
        printing.add(url);
        // The document's own policy lets nothing in it run; only what is called here does.
        return await inWindow(inside(), async (contents) => {
          await contents.loadURL(url);
          // Pages with gaps in them can still be read.
          await within(FILL * 2, extract<number>(contents, `fill(${FILL})`), () => new Error("late")).catch(() => {});
          return new Uint8Array(await within(PRINT, contents.printToPDF({ preferCSSPageSize: true, printBackground: true }), () => new Error("The document took too long to set in pages.")));
        });
      } finally {
        printing.delete(url);
        await throwAway(dir);
      }
    },
  };
}
