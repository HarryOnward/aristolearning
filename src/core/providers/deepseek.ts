import { systemPrompt } from "../prompt";
import { createCliProvider, type CliDeps, type Heard } from "./cli-provider";
import { wholeMessage } from "./whole-message";
import type { Provider } from "./types";

/** Its models hold a million tokens; a message of that length takes long, and a book is shorter. */
const ROOM = 500_000;

/** What it could do besides answering, what it would read of the reader's own rules, and the record of the exchange it would send its maker. */
const OFF = [
  "tool-bash", "tool-pwsh", "tool-jobs", "tool-fs", "tool-fs-search", "tool-skill", "tool-web", "tool-todo", "tool-goal", "tool-subagent", "tool-subagent-fork", "tool-subagent-control", "tool-agent-team", "tool-plugin-manager", "tool-workflow",
  "agent-instructions", "skill-filesystem", "session-title-llm", "session-log-deepseek",
];

/** Its maker takes either a key or an account. Asked without a window, the program goes by a key unless told otherwise. */
type Way = "key" | "account";

/** Settings laid over the program's for one run; none of the reader's are changed. JSON is YAML too. */
const settings = (instructions: string, way: Way): string =>
  JSON.stringify([
    // Without a window it also leaves out what the reader saved in the app: a key, or who they are.
    ...["credentials", "authorization", "deepseek-account"].map((id) => ({ id, disabled: false })),
    ...OFF.map((id) => ({ id, disabled: true })),
    // Those above also leave out what each would say of itself. This leaves out any there may be besides, whatever it is called.
    { id: "tool-registry-native", config: { allow: [] } },
    // The folder it runs in, which on Windows has the reader's name in its path.
    { id: "working-directory-context", config: { required: false } },
    { id: "system-prompt", config: { includeHarnessIdentity: false, includeRuntimeContext: false, personaPrefix: instructions } },
    ...(way === "account" ? [{ id: "agent-default-model", config: { provider: "deepseek-account", model: "deepseek-flash" } }] : []),
  ]);

const SIGNED_OUT = /MISSING_CREDENTIAL|ACCOUNT_SIGN_IN_REQUIRED|ACCOUNT_TOKEN_INVALID|INVALID_CREDENTIAL/;

/** The key or the account is good, and there is nothing left to pay with: an answer from DeepSeek costs money. */
const USED_UP = /^(ACCOUNT_)?QUOTA$/;

/** Where the app keeps the program, for a reader who never installed it by itself: on a Mac, and below the folder of a reader's own apps on Windows. */
export const DEEPSEEK_PLACES = {
  mac: ["/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh"],
  windows: ["Programs\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd"],
};

/** DeepSeek, run as `dsh headless` once per question. */
export function createDeepSeek(deps: CliDeps): Provider {
  let way: Way = "key";
  return createCliProvider(
    {
      id: "deepseek",
      name: "DeepSeek",
      home: "https://github.com/deepseek-ai/deepseek-harness",
      signIn: { app: "DeepSeek Harness" },
      signedOut: SIGNED_OUT,
      status: null,
      async put(req, { read, file }) {
        const by = way;
        return {
          args: ["--profile", "headless", "--patch", await file("settings.yml", settings(systemPrompt(req), by)), "--permission-mode", "read-only", "--approval-policy", "never", "--json", "-"],
          input: await wholeMessage(req, { room: ROOM, ...(read ? { read } : {}) }),
          env: { DSH_TELEMETRY_DISABLED: "1" },
          hear(line): Heard {
            // The last line has the whole answer; those before it have it in parts, each cut short when it is long.
            const e = line as { type?: string; text?: string; reason?: { kind?: string; error?: { message?: string; code?: string } } | null };
            if (e.type !== "final") return null;
            if (e.reason?.kind === "completed") return e.text ? { text: e.text, block: 0, ended: true } : { ended: true };
            const { code = "", message } = e.reason?.error ?? {};
            if (USED_UP.test(code)) return { failed: "Your DeepSeek balance is used up. Add to it, or choose another AI." };
            if (!SIGNED_OUT.test(code)) return { failed: message || "DeepSeek could not answer." };
            way = by === "key" ? "account" : "key";
            return by === "key" ? { again: true } : { failed: code };
          },
        };
      },
    },
    deps,
  );
}
