import { systemPrompt } from "../prompt";
import type { Models } from "../../shared/api";
import { createCliProvider, isSmall, type CliDeps, type Heard } from "./cli-provider";
import { wholeMessage } from "./whole-message";
import type { Provider } from "./types";

/** Where the ChatGPT app keeps Codex, for a reader who has the app and never installed the program itself. */
export const CHATGPT_PLACES = ["/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex"];

/** Its models hold 272,000 tokens or more (`codex debug models`, 0.178.0); the rest is left for its own instructions and the answer. */
const ROOM = 200_000;

/** What it could do besides answering. Each is turned off: what it needs is in the message. */
const OFF = ["shell_tool", "unified_exec", "code_mode_host", "apps", "plugins", "hooks", "memories", "goals", "view_image", "image_generation", "multi_agent", "browser_use", "computer_use", "in_app_browser"];

/**
 * Checked with codex 0.178.0-alpha.5 on 2026-12-22 against a stand-in for the service, as nobody was signed in: the message
 * and the instructions arrive, a command it is told to run is refused, and none of the reader's skills are listed. The
 * reader's own ~/.codex/AGENTS.md is still sent along: there is no option against it. Should a tool be left on by a later
 * version, the profile lets it read the system's own files and nothing of the reader's, and write nowhere.
 */
const args = (instructions: string, effort: "low" | "medium", model: string | null) => [
  "exec", "--json", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
  ...[
    ...OFF.map((f) => `features.${f}=false`),
    'default_permissions="reader"',
    'permissions={reader={filesystem={":minimal"="read"}}}',
    'approval_policy="never"',
    'web_search="disabled"',
    "project_doc_max_bytes=0",
    "skills.bundled.enabled=false",
    "skills.include_instructions=false",
    `model_reasoning_effort="${effort}"`,
    // A JSON string is a TOML string too.
    `developer_instructions=${JSON.stringify(instructions)}`,
  ].flatMap((setting) => ["-c", setting]),
  ...(model ? ["--model", model] : []),
  "-",
];

/** The program prints its list as one line of JSON, the best first by `priority`; those it hides are not for choosing. It does not say which it takes by itself. */
function readModels(printed: string): Models {
  const all = printed.split("\n").flatMap((line): { slug: string; display_name?: string; visibility?: string; priority?: number }[] => {
    try {
      return (JSON.parse(line) as { models?: [] }).models ?? [];
    } catch {
      return [];
    }
  });
  const shown = all.filter((m) => m.visibility === "list").sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  return { usual: null, list: shown.map((m) => ({ id: m.slug, name: m.display_name || m.slug })) };
}

function hear(line: unknown): Heard {
  const e = line as { type?: string; item?: { id?: string; type?: string; text?: string }; error?: { message?: string } };
  // It reports each message whole, not piece by piece.
  if (e.type === "item.completed" && e.item?.type === "agent_message" && e.item.text) return { text: e.item.text, block: e.item.id ?? e.item.text };
  if (e.type === "turn.completed") return { ended: true };
  if (e.type === "turn.failed") return { failed: e.error?.message ?? "ChatGPT could not answer." };
  return null;
}

/** ChatGPT, run as `codex exec` once per question. */
export const createChatGpt = (deps: CliDeps): Provider =>
  createCliProvider(
    {
      id: "chatgpt",
      name: "ChatGPT",
      home: "https://developers.openai.com/codex/cli",
      signIn: { command: (path) => `${CHATGPT_PLACES.includes(path) ? path : "codex"} login`, args: ["login"] },
      signedOut: /not logged in|401 Unauthorized/i,
      status: ["login", "status"],
      models: { ask: ["debug", "models"], read: readModels },
      put: async (req, { model, read }) => ({ args: args(systemPrompt(req), isSmall(req) || req.translating ? "low" : "medium", model), input: await wholeMessage(req, { room: ROOM, ...(read ? { read } : {}) }) }),
      hear,
    },
    deps,
  );
