import { win32 } from "node:path";

/** A program as it can be started: which file, with what before and after, and what it is to find in its environment. */
export interface Startable {
  cmd: string;
  args: string[];
  env: Record<string, string>;
}

/**
 * On Windows some programs are found as a wrapper, a .cmd that names what to start: those that are nothing but a script, and
 * those that lie inside an app. Only a shell can start a .cmd, and a shell must not be given a reader's words; stopped, it would
 * also leave behind what it had started. So what the wrapper names is started in its place. Throws for one that cannot be read.
 */
export function unwrap(cmd: string, args: string[], { read, exists }: { read: (file: string) => string | null; exists: (file: string) => boolean }): Startable {
  if (!/\.cmd$/i.test(cmd)) return { cmd, args, env: {} };
  const text = read(cmd) ?? "";
  const dir = win32.dirname(cmd);
  const beside = win32.join(dir, "node.exe");
  // What is started stands before %*, all the words it was given, and after the last & of its line.
  const started = /^(.*?)\s*%\*\s*$/m.exec(text)?.[1]?.split("&").at(-1) ?? "";
  const words = (started.match(/"[^"]*"|\S+/g) ?? []).map((w) => w.replace(/^"|"$/g, "")).map((w) => {
    const named = w.replace(/%_prog%/gi, exists(beside) ? beside : "node").replace(/%~dp0|%dp0%\\?/gi, `${dir}\\`);
    return win32.isAbsolute(named) ? win32.normalize(named) : named;
  });
  const [first, ...before] = words;
  if (!first || words.some((w) => w.includes("%")) || !/(^node|\.exe)$/i.test(first)) throw new Error(`What ${cmd} starts could not be made out.`);
  // Names in capitals are for the program; those it needs for itself are written small.
  const env = Object.fromEntries([...text.matchAll(/^\s*set "([A-Z][A-Z0-9_]*)=([^"%]*)"/gim)].filter((m) => /^[A-Z]/.test(m[1]!)).map((m) => [m[1]!, m[2]!]));
  return { cmd: first, args: [...before, ...args], env };
}

/**
 * What a program is to find in its environment. One made with Node goes by a list of its own of whom to trust, and so reaches
 * nobody where a university or a firm looks into what goes over its network. Told so, it goes by the system's, as browsers do.
 */
export const trusting = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ NODE_USE_SYSTEM_CA: "1", ...env });
