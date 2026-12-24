import { systemPrompt } from "../prompt";
import { createCliProvider, type CliDeps, type Heard } from "./cli-provider";
import { wholeMessage } from "./whole-message";
import type { Models } from "../../shared/api";
import type { Provider } from "./types";

const ROOM = 200_000;

/** Every kind of thing it could do besides answering. A rule against one wins over any for it in the reader's own settings. */
const NEVER = ["Bash", "Read", "Edit", "Write", "Grep", "WebFetch", "MCPTool"];

/** `grok models` marks the one it takes by itself. */
function readModels(printed: string): Models {
  const list = [...printed.matchAll(/^\s+[*-]\s+(\S+)/gm)].map((m) => ({ id: m[1]!, name: m[1]! }));
  return { usual: /^Default model: (\S+)/m.exec(printed)?.[1] ?? null, list };
}

/** Its text comes in pieces, and a line on what was used after each message. */
function listener(): (line: unknown) => Heard {
  let message = 0;
  return (line) => {
    const e = line as { type?: string; data?: string; message?: string };
    if (e.type === "text" && e.data) return { text: e.data, block: message };
    if (e.type === "usage") message++;
    if (e.type === "end") return { ended: true };
    if (e.type === "error") return { failed: e.message || "Grok could not answer." };
    return null;
  };
}

/**
 * Grok, run as `grok` once per question. Written from its published source and guide (github.com/xai-org/grok-build, 2026-12-24)
 * and tried with 2.0.25 on a Mac the same day: it answers, and answers further. It takes no message on its input, and a command line is too short for a document, so it is given a file.
 */
export const createGrok = (deps: CliDeps): Provider =>
  createCliProvider(
    {
      id: "grok",
      name: "Grok",
      home: "https://docs.x.ai/build/overview",
      program: "grok",
      // Left to itself it may show a code to type in, and nobody would see it: the app runs it without a window.
      signIn: { command: () => "grok login", args: ["login", "--oauth"] },
      signedOut: /not authenticated|not signed in/i,
      status: ["models"],
      models: { ask: ["models"], read: readModels },
      async put(req, { model, read, file }) {
        const message = await file("message.txt", await wholeMessage(req, { room: ROOM, ...(read ? { read } : {}) }));
        return {
          args: [
            "--prompt-file", message, "--verbatim", "--output-format", "streaming-json", "--system-prompt-override", systemPrompt(req),
            "--no-auto-update", "--no-plan", "--no-subagents", "--no-memory", "--disable-web-search", "--permission-mode", "dontAsk",
            ...NEVER.flatMap((kind) => ["--deny", kind]),
            ...(model ? ["--model", model] : []),
          ],
          input: "",
          hear: listener(),
        };
      },
    },
    deps,
  );
