import type { ChildLike } from "./claude-process";

/** A sign-in that is going on. `done` resolves when it has ended, well or because it was stopped, and rejects with why it did not work. */
export interface SigningIn {
  done: Promise<void>;
  stop(): void;
}

/** How long a reader may take over it in their browser. */
const PATIENCE = 15 * 60_000;
/** How often to see whether somebody has signed in, where the program does not say. */
const LOOK = 2500;
const TAIL = 2000;

const tooLong = (name: string) => `Signing in to ${name} took too long. Try again.`;
/** What a program said last, when it is short and no address: that is what went wrong. */
const lastOf = (out: string): string => {
  const last = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1)?.replace(/^error:\s*/i, "") ?? "";
  return last.length <= 200 && !/https?:|>\s*$/.test(last) ? last : "";
};

/**
 * Has an AI's own program sign the reader in. It opens the browser itself and waits there for whoever signed in to be
 * sent back; the app sees neither a password nor a key. Checked without anyone signing in, 2026-12-23: `claude auth login`
 * (2.1.282) and `codex login` both do so with no terminal, as long as their input stays open.
 */
export function signInWith(name: string, start: () => Promise<ChildLike>): SigningIn {
  let child: ChildLike | null = null;
  let over = false;
  let end!: (why?: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    end = (why) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (why) reject(why);
      else resolve();
    };
  });
  const quit = (why?: Error) => {
    if (over) return;
    child?.kill();
    end(why);
  };
  const timer = setTimeout(() => quit(new Error(tooLong(name))), PATIENCE);
  const failed = (why: string) => new Error(why ? `Signing in to ${name} did not work: ${why}` : `Signing in to ${name} did not work. Try again.`);
  start().then(
    (started) => {
      child = started;
      let out = "";
      const hear = (chunk: Buffer | string) => void (out = (out + String(chunk)).slice(-TAIL));
      started.stdout?.on("data", hear);
      started.stderr?.on("data", hear);
      started.stdin?.on("error", () => {});
      started.on("error", (e) => end(failed(e.message)));
      started.on("close", (code) => end(code === 0 ? undefined : failed(lastOf(out))));
      if (over) started.kill(); // stopped while it was being started
    },
    (e: unknown) => end(failed(e instanceof Error ? e.message : String(e))),
  );
  return { done, stop: () => quit() };
}

/** The same where the program can only do it in a window of its own. */
export const signInByWindow = (name: string, open: () => Promise<void>, ready: () => Promise<boolean>): SigningIn => waitForWindow(open, ready, PATIENCE, tooLong(name));

/** Opens a window, and asks `ready` until what is done there is done. Stopping ends the waiting: the window is the reader's. */
export function waitForWindow(open: () => Promise<void>, ready: () => Promise<boolean>, patience: number, late: string): SigningIn {
  let over = false;
  const begun = Date.now();
  const done = (async () => {
    await open();
    while (!over && !(await ready())) {
      if (Date.now() - begun > patience) throw new Error(late);
      await new Promise((r) => setTimeout(r, LOOK));
    }
  })();
  return { done, stop: () => void (over = true) };
}

/** What macOS's terminal runs when it opens such a file: the program, from wherever it is, with what `trusting` says. */
export const windowScript = (program: string, args: string[] = []): string => `#!/bin/sh\nexport NODE_USE_SYSTEM_CA="\${NODE_USE_SYSTEM_CA-1}"\nclear\nexec ${[program, ...args].map((w) => `'${w.replaceAll("'", "'\\''")}'`).join(" ")}\n`;
