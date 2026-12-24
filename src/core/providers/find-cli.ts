import { readFile, readdir, stat } from "node:fs/promises";
import { join, win32 } from "node:path";

/** Runs a command and resolves with what it printed, or rejects when it fails. */
export type RunCommand = (cmd: string, args: string[]) => Promise<string>;

/** What there is to look in and with. */
interface Look {
  program?: string;
  /** Where else it may be, for one that comes inside another app. */
  places?: string[];
  /** Whether a wrapper will do for the program on Windows, for one that is nothing but a script or lies inside an app (see wrapper.ts). */
  wrapped?: boolean;
  env?: NodeJS.ProcessEnv;
  exists?: (file: string) => Promise<boolean>;
  read?: (file: string) => Promise<string>;
  /** Every file in a folder and in the folders in it. */
  list?: (dir: string) => Promise<string[]>;
}

/**
 * Where a program is (`claude`, unless another is named), or null. An app started from the Finder does not inherit the terminal's
 * path, so the reader's own login shell is asked. Start-up files may print before the answer, so only a
 * line that is an absolute path counts.
 *
 * What is found is started once, to see that it does: a command may be left behind by an app that has moved.
 */
export async function findCli(run: RunCommand, platform: NodeJS.Platform, shell: string | undefined, { program = "claude", places = [], wrapped = false, env = process.env, exists = isFile, read = (file) => readFile(file, "utf8"), list = filesIn }: Look = {}): Promise<string | null> {
  const found = platform === "win32" ? await onWindows(program, { wrapped, env, exists, read, list }) : await byShell(run, shell, program);
  for (const at of [...found, ...places]) if (await run(at, ["--version"]).then(() => true, () => false)) return at;
  return null;
}

async function byShell(run: RunCommand, shell: string | undefined, program: string): Promise<string[]> {
  const out = await run(shell || "/bin/sh", ["-ilc", `command -v ${program}`]).catch(() => "");
  return out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("/")).slice(0, 1);
}

/**
 * On Windows an app has the reader's path, and looks along it itself: what `where` prints is in the system's own alphabet,
 * in which a name in another cannot be read. Only an .exe can be started without a shell, and a shell must not be given a
 * reader's words. When npm installed the program, what is on the path is a wrapper: the wrapper names the program, or a
 * script beside which the program lies. The .exe it names may also be Node, which is not the program.
 */
async function onWindows(program: string, { wrapped, env, exists, read, list }: Required<Omit<Look, "program" | "places">>): Promise<string[]> {
  const path = Object.entries(env).find(([name]) => name.toLowerCase() === "path")?.[1] ?? "";
  // Those after the path are where the programs' own installers and npm put them, for when that has not come onto it.
  const home = env["USERPROFILE"];
  const dirs = [...path.split(";").map((d) => d.trim().replace(/^"|"$/g, "")), ...(home ? [win32.join(home, ".local", "bin"), win32.join(home, `.${program}`, "bin"), win32.join(home, `.${program}-code`, "bin")] : []), env["APPDATA"] && win32.join(env["APPDATA"], "npm")];
  const out: string[] = [];
  for (const dir of new Set(dirs.filter((d): d is string => Boolean(d) && win32.isAbsolute(d!)))) {
    const exe = win32.join(dir, `${program}.exe`);
    if (await exists(exe)) out.push(exe);
    const cmd = win32.join(dir, `${program}.cmd`);
    const wrapper = await read(cmd).catch(() => "");
    if (wrapper && wrapped) out.push(cmd);
    const named = [...wrapper.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:exe|[cm]?js))"/gi)].map((m) => m[1]!).filter((f) => !/(^|\\)node\.exe$/i.test(f));
    for (const file of named) {
      if (/\.exe$/i.test(file)) out.push(win32.join(dir, file));
      else {
        // The package, or all those of its maker: the program for one kind of computer is in a package of its own.
        const home = /^(.*?node_modules\\[^\\]+)/i.exec(file)?.[1];
        if (home) out.push(...(await list(win32.join(dir, home)).catch(() => [])).filter((f) => win32.basename(f).toLowerCase() === `${program}.exe`));
      }
    }
  }
  return out;
}

const isFile = (file: string): Promise<boolean> => stat(file).then((s) => s.isFile(), () => false);
const filesIn = async (dir: string): Promise<string[]> => (await readdir(dir, { recursive: true })).map((f) => join(dir, f));
