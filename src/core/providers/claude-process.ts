// Ported from the PDF Highlights plugin (src/claude/runner.ts); only the two messages a reader can see were reworded.
import { StringDecoder } from "node:string_decoder";
import { LineBuffer, parseStreamLine, type StreamEvent } from "./claude-stream";

interface Readable {
  on(ev: "data", cb: (chunk: Buffer | string) => void): unknown;
}

export interface ChildLike {
  stdin: { on(ev: "error", cb: (e: Error) => void): unknown; end(text: string): unknown } | null;
  stdout: Readable | null;
  stderr: Readable | null;
  on(ev: "close", cb: (code: number | null) => void): unknown;
  on(ev: "error", cb: (e: Error & { code?: string }) => void): unknown;
  kill(sig?: NodeJS.Signals | number): unknown;
  pid?: number;
}

/**
 * Set for every run. Without it a run started inside the home folder is given the user's own
 * `~/.claude/CLAUDE.md` (found as an ancestor folder's `.claude/CLAUDE.md`) even though user
 * settings are excluded; verified with real runs, CLI 2.1.282, 2026-12-06.
 */
export const CLI_ENV: Record<string, string> = { CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1" };

export type SpawnFn = (cmd: string, args: string[], opts: { cwd: string; env: Record<string, string> }) => ChildLike;

export interface RunOptions {
  cliPath: string;
  cwd: string;
  args: string[];
  /** Sent on its standard input: a command line has a longest length, on Windows 32,767 characters. Null when it is not known yet: the program starts, and waits for `send`. */
  input: string | null;
  /** Pictures that go with it, as JPEGs. */
  pictures?: readonly Uint8Array[];
  /** Environment variables for this run, on top of `CLI_ENV`. */
  env?: Record<string, string>;
}

export type RunOutcome =
  | { ok: true; text: string; cost: number | null; sessionId: string | null }
  | { ok: false; error: string; stopped: boolean; sessionId: string | null };

const STDERR_TAIL = 500;

export function runClaude(
  o: RunOptions,
  spawn: SpawnFn,
  onEvent: (e: StreamEvent) => void,
): { done: Promise<RunOutcome>; stop(): void; /** Stops it too, but is done with it at once: it takes the program 0.9 s to end (CLI 2.1.282, 2026-12-28). Nothing it still says is passed on. */ leave(): void; /** Gives a program that waits what it was started for. */ send(input: string, pictures?: readonly Uint8Array[]): void; pid?: number } {
  let settle!: (r: RunOutcome) => void;
  let settled = false;
  const done = new Promise<RunOutcome>((resolve) => {
    settle = (r) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };
  });

  let sessionId: string | null = null;
  let result: Extract<StreamEvent, { type: "result" }> | null = null;
  let stderr = "";
  let stopped = false;
  const buf = new LineBuffer();
  const letters = new StringDecoder("utf8"); // a character may arrive in two pieces

  const handle = (line: string) => {
    if (settled) return;
    for (const e of parseStreamLine(line)) {
      if (e.type === "init") sessionId = e.sessionId;
      if (e.type === "result") {
        result = e;
        if (e.sessionId) sessionId = e.sessionId;
      }
      onEvent(e);
    }
  };

  let child: ChildLike;
  try {
    child = spawn(o.cliPath, o.input === null || o.pictures?.length ? [...o.args, "--input-format", "stream-json"] : o.args, { cwd: o.cwd, env: { ...CLI_ENV, ...o.env } });
  } catch (err) {
    settle({ ok: false, stopped: false, sessionId, error: `Could not start Claude Code: ${(err as Error).message}` });
    return { done, stop: () => {}, leave: () => {}, send: () => {} };
  }

  // A program that ends without reading it all is told of by its exit.
  child.stdin?.on("error", () => {});
  const send = (input: string, pictures: readonly Uint8Array[] = []) => {
    const content = [...pictures.map((p) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(p).toString("base64") } })), { type: "text", text: input }];
    child.stdin?.end(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`);
  };
  if (o.input !== null) o.pictures?.length ? send(o.input, o.pictures) : child.stdin?.end(o.input);
  child.stdout?.on("data", (c) => buf.push(typeof c === "string" ? c : letters.write(c)).forEach(handle));
  child.stderr?.on("data", (c) => {
    stderr = (stderr + c.toString()).slice(-STDERR_TAIL);
  });
  child.on("error", (e) => {
    const msg = e.code === "ENOENT" ? `Claude Code was not found at ${o.cliPath}.` : `Could not start Claude Code: ${e.message}`;
    settle({ ok: false, stopped: false, sessionId, error: msg });
  });
  child.on("close", () => {
    buf.flush().forEach(handle);
    if (stopped) return settle({ ok: false, stopped: true, sessionId, error: "(stopped)" });
    const r = result as Extract<StreamEvent, { type: "result" }> | null;
    if (r && !r.isError) return settle({ ok: true, text: r.text, cost: r.cost, sessionId });
    if (r) return settle({ ok: false, stopped: false, sessionId, error: r.text });
    settle({ ok: false, stopped: false, sessionId, error: ["Claude Code stopped without finishing.", stderr.trim()].filter(Boolean).join(" ") });
  });

  return {
    done,
    pid: child.pid,
    send,
    stop: () => {
      if (settled) return;
      stopped = true;
      child.kill("SIGTERM");
    },
    leave: () => {
      if (settled) return;
      child.kill("SIGTERM");
      settle({ ok: false, stopped: true, sessionId, error: "(stopped)" });
    },
  };
}
