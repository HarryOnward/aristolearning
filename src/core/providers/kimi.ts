import { systemPrompt } from "../prompt";
import { createCliProvider, type CliDeps, type Heard } from "./cli-provider";
import { wholeMessage } from "./whole-message";
import type { Provider } from "./types";

const ROOM = 200_000;

/** An agent of the program's with our instructions in place of its own, and no tool. */
const agent = (instructions: string) => `---\nname: aristolearning\ndescription: Answers a reader's questions about a text.\ntools: []\nsubagents: []\n---\n${instructions}\n`;

function hear(line: unknown): Heard {
  const e = line as { role?: string; type?: string; content?: string; message?: string };
  // It reports each message whole, not piece by piece.
  if (e.role === "assistant" && typeof e.content === "string" && e.content) return { text: e.content, block: Symbol() };
  // The last line, and only when all went well.
  if (e.type === "session.resume_hint") return { ended: true };
  if (e.type === "error") return { failed: e.message || "Kimi could not answer." };
  return null;
}

/** Kimi, run as `kimi` once per question. Written from its published source and guide (github.com/MoonshotAI/kimi-code, 2026-12-24). Tried with 2.11.0 the same day: Kimi itself turned the question away for want of a plan, and against a stand-in for its server the program's answers were read rightly. */
export const createKimi = (deps: CliDeps): Provider =>
  createCliProvider(
    {
      id: "kimi",
      name: "Kimi",
      home: "https://moonshotai.github.io/kimi-code/en/guides/getting-started",
      program: "kimi",
      // Before 2.11.0 it would take the word itself for the question.
      mustKnow: /--stdin\b/,
      // Left to itself it goes by where its installer came from, which says nothing of where the reader's account is.
      signIn: { command: () => "kimi login", args: ["login"], sites: { "kimi.com": ["--region", "mainland-cn"], "kimi.ai": ["--region", "global"] } },
      needs: "Kimi answers here only on a plan that includes Kimi Code. The cheapest may not: kimi.com/code says which do.",
      refused: { by: /does not have access to Kimi Code/i, say: "Your Kimi plan does not include Kimi Code, which answers here. The cheapest may not: kimi.com/code says which do. If your plan is with the other site, kimi.com or kimi.ai, sign in there. Or choose another AI." },
      signedOut: /no providers configured|no model configured|\/login\b/i,
      status: ["provider", "list"],
      // Only its full list, as JSON, names them all, and that may hold the reader's keys.
      models: { ask: ["provider", "list"], read: (printed) => ({ usual: /^Default model: (.+)$/m.exec(printed)?.[1]?.trim() ?? null, list: [] }) },
      put: async (req, { model, read, file }) => ({
        args: ["--prompt", "--stdin", "--output-format", "stream-json", "--agent-file", await file("agent.md", agent(systemPrompt(req))), ...(model ? ["--model", model] : [])],
        input: await wholeMessage(req, { room: ROOM, ...(read ? { read } : {}) }),
      }),
      hear,
    },
    deps,
  );
