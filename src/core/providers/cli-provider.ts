import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { throwAway } from "../files";
import { LineBuffer } from "./claude-stream";
import type { ChildLike, SpawnFn } from "./claude-process";
import type { Models } from "../../shared/api";
import { signInByWindow, signInWith } from "./sign-in";
import type { AskRequest, Provider } from "./types";

/** Runs a program, with something on its standard input if need be, and tells what it printed, on either output, and whether it ended well. Never rejects. */
export type Tell = (cmd: string, args: string[], input?: string) => Promise<{ ok: boolean; out: string }>;

export interface CliDeps {
  spawn: SpawnFn;
  tell: Tell;
  /** Where the program is, or null. */
  find: () => Promise<string | null>;
  /** A folder with nothing in it, to run in: some programs read whatever rules they find in the folder they are started in. */
  emptyDir: () => Promise<string>;
  /** Reads a document's text. */
  read?: (file: string) => Promise<string>;
  /** Opens a window of the system's in which a program runs. `name` is the AI's. */
  openWindow?: (program: string, args: string[], name: string) => Promise<void>;
}

/** What one line of a program's output means to the app. */
export type Heard = { text: string; /** Which block of text it belongs to; a blank line goes between two. */ block: string | number | symbol; /** Set when it is the last there is. */ ended?: true } | { ended: true } | { failed: string } | /** It could not be asked this way: `put` knows another. */ { again: true } | null;

/** How a request is put to a program. */
export interface Put {
  args: string[];
  input: string;
  env?: Record<string, string>;
  /** Where what a line means depends on those before it, or on how it was asked. */
  hear?: (line: unknown) => Heard;
}

/** What there is to say about one AI that is reached through a program on the reader's computer. A new one needs only this. */
export interface CliAi {
  id: string;
  name: string;
  /** The page that says how to get it. */
  home: string;
  /** What its program is called, for an AI with a desktop app that does not bring the program: a reader may well have that already. */
  program?: string;
  /** What the program must name when asked for help, where one that is older would take it for something else and go on as if all were well. */
  mustKnow?: RegExp;
  /** What to type in a terminal to sign in, and what its program is given to do so from here: `window` for one that asks something first, and needs one to ask in. Or the app in which it is done, where the program cannot do it. */
  signIn: { command: (cliPath: string) => string; args: string[]; window?: true; /** The maker's sites, where there are several that know nothing of each other's accounts, and what sends the program to each. The first is the usual one. */ sites?: Record<string, string[]> } | { app: string };
  /** What its maker asks for besides an account, said before the reader signs in. */
  needs?: string;
  /** What the program says to one who is signed in but may not ask, and what the reader is told instead. */
  refused?: { by: RegExp; say: string };
  /** Whether what the program printed means that nobody is signed in. */
  signedOut: RegExp;
  /** Asks the program whether somebody is; what it prints is held against `signedOut`. Null for one that cannot say: it is known only once it has turned a question away. */
  status: string[] | null;
  /** What makes the program name its models, and how to read them in what it prints, for one that does. */
  models?: { ask: string[]; read: (printed: string) => Models };
  /** How to put a request to it. `model` is the one chosen, or null. `file` writes what the program will only take from a file, and tells where; it is gone once the answer is there. */
  put: (req: AskRequest, at: { cliPath: string; model: string | null; read?: ((file: string) => Promise<string>) | undefined; tell: Tell; file: (name: string, text: string) => Promise<string> }) => Promise<Put>;
  /** What a line of its output means, unless `put` says so with the request. */
  hear?: (line: unknown) => Heard;
}

const STDERR_TAIL = 500;

export const NO_MODELS: Models = { usual: null, list: [] };

/** An AI reached by running a program once for each question: the question on its standard input, on its output a line of JSON for each thing that happens. */
export function createCliProvider(ai: CliAi, deps: CliDeps): Provider {
  let found: string | null = null;
  let model: string | null = null;
  const cli = async () => (found ??= await deps.find().catch(() => null));
  const missing = `${ai.name} was not found on this computer. ${ai.home} says how to install it.`;
  const signedOut = `${ai.name} is not signed in.`;
  const outdated = `The program for ${ai.name} on this computer is too old. Install the newest one.`;
  const sites = (path: string) => {
    const { signIn } = ai;
    return "sites" in signIn && signIn.sites ? { sites: Object.entries(signIn.sites).map(([name, more]) => ({ name, command: [signIn.command(path), ...more].join(" ") })) } : {};
  };
  /** Whether the program is one that can be asked. Once it is, that holds. */
  let knows = !ai.mustKnow;
  const old = async (path: string) => {
    if (knows) return false;
    const { ok, out } = await deps.tell(path, ["--help"]);
    knows = ok && ai.mustKnow!.test(out);
    return ok && !knows;
  };
  /** Whether it has turned a question away because nobody is signed in. */
  let turnedAway = false;
  const nobody = async (path: string) => {
    if (ai.status) return ai.signedOut.test((await deps.tell(path, ai.status)).out);
    const was = turnedAway;
    turnedAway = false; // the reader may have signed in since: the next question tells
    return was;
  };

  return {
    id: ai.id,
    name: ai.name,
    images: false,
    home: ai.home,
    available: async () => ((await cli()) ? { ok: true } : { ok: false, reason: missing }),
    async check() {
      const path = await cli();
      if (!path) return { state: "missing", home: ai.home, ...(ai.program ? { program: ai.program } : {}) };
      if (await old(path)) return { state: "missing", home: ai.home, ...(ai.program ? { program: ai.program } : {}), old: true };
      const at = sites(path);
      if (!(await nobody(path))) return { state: "ready", ...at };
      const { signIn } = ai;
      return "app" in signIn ? { state: "signed-out", how: "app", app: signIn.app } : { state: "signed-out", command: at.sites?.[0]?.command ?? signIn.command(path), ...at, how: signIn.window ? "window" : "browser", ...(ai.needs ? { needs: ai.needs } : {}) };
    },
    signIn(site) {
      const program = async () => {
        const path = await cli();
        if (!path) throw new Error(missing);
        return path;
      };
      const { signIn } = ai;
      if ("app" in signIn) return { done: Promise.reject(new Error(signedOut)), stop: () => {} };
      const more = signIn.sites && (site === undefined ? Object.values(signIn.sites)[0] : signIn.sites[site]);
      if (signIn.sites && !more) return { done: Promise.reject(new Error(`${ai.name} has no site called ${site}.`)), stop: () => {} };
      const args = [...signIn.args, ...(more ?? [])];
      if (!signIn.window) return signInWith(ai.name, async () => deps.spawn(await program(), args, { cwd: await deps.emptyDir(), env: {} }));
      return signInByWindow(ai.name, async () => {
        if (!deps.openWindow) throw new Error("No window could be opened for it.");
        await deps.openWindow(await program(), args, ai.name);
      }, async () => !(await nobody(await program())));
    },
    async models() {
      const path = await cli();
      if (!path || !ai.models) return NO_MODELS;
      const { ok, out } = await deps.tell(path, ai.models.ask);
      try {
        return ok ? ai.models.read(out) : NO_MODELS;
      } catch {
        return NO_MODELS;
      }
    },
    use: (chosen) => void (model = chosen),
    ask(req, onEvent) {
      let stopped = false;
      let child: ChildLike | null = null;
      let folder: Promise<string> | null = null;
      const file = async (name: string, text: string) => {
        const at = join(await (folder ??= mkdtemp(join(tmpdir(), "aristolearning-"))), name);
        await writeFile(at, text, { mode: 0o600 });
        return at;
      };
      /** Asks once. Undefined means that it is to be asked again, another way. */
      const run = async (): Promise<string | null | undefined> => {
        const path = await cli();
        if (!path) return missing;
        if (await old(path)) return outdated;
        const { args, input, env = {}, hear: meaning = ai.hear } = await ai.put(req, { cliPath: path, model, tell: deps.tell, file, ...(deps.read ? { read: deps.read } : {}) });
        const cwd = await deps.emptyDir();
        if (stopped) return null;
        return new Promise<string | null | undefined>((resolve) => {
          let block: string | number | symbol | null = null;
          let ended = false;
          let again = false;
          let failed: string | null = null;
          let stderr = "";
          const lines = new LineBuffer();
          const letters = new StringDecoder("utf8"); // a character may arrive in two pieces
          const show = (text: string, of: string | number | symbol) => {
            if (!text || stopped) return;
            onEvent({ type: "text", delta: block !== null && block !== of ? `\n\n${text}` : text });
            block = of;
          };
          const hear = (line: string) => {
            let said: unknown;
            try {
              said = JSON.parse(line);
            } catch {
              return; // not everything these programs print is meant for this
            }
            const heard = said && typeof said === "object" ? meaning!(said) : null;
            if (!heard || stopped) return;
            if ("ended" in heard) ended = true;
            if ("text" in heard) show(heard.text, heard.block);
            else if ("failed" in heard) failed = heard.failed;
            else if ("again" in heard) again = true;
          };
          child = deps.spawn(path, args, { cwd, env });
          child.stdin?.on("error", () => {});
          child.stdout?.on("data", (c) => {
            const text = typeof c === "string" ? c : letters.write(c);
            lines.push(text).forEach(hear);
          });
          child.stderr?.on("data", (c) => (stderr = (stderr + c.toString()).slice(-STDERR_TAIL)));
          child.on("error", (e) => resolve(`${ai.name} could not be started: ${e.message}`));
          child.on("close", () => {
            lines.flush().forEach(hear);
            if (again && block === null) return resolve(undefined);
            const why = failed ?? (ended ? null : stderr.trim());
            if (why !== null && ai.refused?.by.test(why)) resolve(ai.refused.say);
            else if (why !== null && ai.signedOut.test(why)) {
              turnedAway = true;
              resolve(signedOut);
            }
            else if (failed !== null) resolve(failed);
            else if (!ended) resolve(`${ai.name} stopped without finishing. ${why}`.trim());
            else resolve(block === null ? `${ai.name} finished without an answer. Ask again.` : null);
          });
          child.stdin?.end(input);
        });
      };
      const done = run()
        .then(async (first) => (first === undefined ? ((await run()) ?? null) : first))
        .catch((e: unknown) => (ai.signedOut.test(String(e)) ? signedOut : e instanceof Error ? e.message : String(e)))
        .then(async (problem) => {
          if (folder) await folder.then(throwAway).catch(() => {});
          if (!stopped) onEvent(problem === null ? { type: "done" } : { type: "failed", message: problem });
        });
      return {
        stop: () => {
          stopped = true;
          child?.kill("SIGTERM");
        },
        done,
      };
    },
  };
}

/** What needs nothing but its own words, and is wanted soon. */
export const isSmall = (req: AskRequest): boolean => Boolean(req.placing || req.listening || req.comparing || req.sorting || req.tidying);
