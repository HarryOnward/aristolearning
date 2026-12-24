import { systemPrompt } from "../prompt";
import { createCliProvider, type CliDeps, type Heard } from "./cli-provider";
import { wholeMessage } from "./whole-message";
import type { Models } from "../../shared/api";
import type { Provider } from "./types";

/** Its models hold a million tokens; a message of that length takes long and costs the reader's allowance, and a book is shorter. */
const ROOM = 500_000;

/**
 * It has no switch for its tools, but it obeys rules against them, and those given here hold for this run alone. Checked
 * with real runs, agy 1.5.27, 2026-12-22: reading, writing, commands, workflows and the reader's own servers were refused, to its
 * helpers too. Its web search obeys no rule; it takes what is searched for to Google, where the question has gone already.
 */
const RULES = JSON.stringify({ permissions: { deny: ["read_file(*)", "write_file(*)", "command(*)", "unsandboxed(*)", "mcp(*)", "read_url(*)", "execute_url(*)"] } });

/**
 * The first Gemini in the program's own list, which has the newest first, thinking little. The program offers other makers'
 * models too, and the reader may have one of those set. Asked the same question about a short text on 2026-12-22, it began to
 * answer after 11 to 14 s this way, much as Claude does, and after 22 to 31 s thinking more, for a longer answer to the same effect.
 */
export function pickModel(list: string): string | null {
  const first = /^(gemini-\S+)-(?:low|medium|high|xhigh)\b/m.exec(list)?.[1];
  return first ? `${first}-low` : null;
}

/** Each Gemini once: the program lists it again for every measure of thinking, and only the least of them is used here. */
export function readModels(printed: string): Models {
  const list = [...printed.matchAll(/^(gemini-\S+)-low\s+(.+?)(?:\s+\(Low\))?\s*$/gim)].map((m) => ({ id: m[1]!, name: m[2]! }));
  const usual = pickModel(printed)?.replace(/-low$/, "");
  return { usual: list.find((m) => m.id === usual)?.name ?? null, list };
}

function hear(line: unknown): Heard {
  const e = line as { event?: string; step_update?: { step_index?: number; step_type?: string; text_delta?: string }; result?: { status?: string; error?: string } };
  if (e.event === "step_update" && e.step_update?.step_type === "agent_response" && e.step_update.text_delta) return { text: e.step_update.text_delta, block: e.step_update.step_index ?? 0 };
  if (e.event === "result") return e.result?.status === "SUCCESS" ? { ended: true } : { failed: e.result?.error || "Gemini could not answer." };
  return null;
}

/** Gemini, run as `agy -p` once per question. Google's older Gemini CLI turns personal accounts away. */
export function createGemini(deps: CliDeps): Provider {
  let first: string | null = null;
  return createCliProvider(
    {
      id: "gemini",
      name: "Gemini",
      home: "https://antigravity.google/docs/cli",
      // It asks which way to sign in, and takes the answer only from a terminal (seen without signing in, 2026-12-23).
      signIn: { command: () => "agy", args: [], window: true },
      signedOut: /please sign in/i,
      status: ["models"],
      models: { ask: ["models"], read: readModels },
      async put(req, { cliPath, model: chosen, read, tell }) {
        if (!chosen && !first) {
          const { out } = await tell(cliPath, ["models"]);
          first = pickModel(out);
          if (!first) throw new Error(/please sign in/i.test(out) ? out : "Antigravity did not say which Gemini models it has. Ask again.");
        }
        const model = chosen ? `${chosen}-low` : first!;
        const content = `${systemPrompt(req)}\n\n${await wholeMessage(req, { room: ROOM, ...(read ? { read } : {}) })}`;
        return {
          args: ["--input-format", "stream-json", "--output-format", "stream-json", "--settings", RULES, "--model", model, "--disable-slash-commands", "-p="],
          input: `${JSON.stringify({ event: "user", message: { role: "user", content } })}\n`,
        };
      },
      hear,
    },
    deps,
  );
}
