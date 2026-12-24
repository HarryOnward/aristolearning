import type { Readiness } from "../../shared/api";
import { waitForWindow } from "./sign-in";
import type { Provider } from "./types";

/** How one AI's program is brought to the computer, as its maker says to. */
interface Installer {
  program: string;
  /** Whose computer it is brought from, and about how much that is, in megabytes: measured on 24 December 2026, the larger of the two systems where they are close. */
  from: string;
  megabytes: number | { mac: number; windows: number };
  /** The maker's own line for a Mac, in bash, and for Windows, in PowerShell. */
  mac: string;
  windows: string;
}

/** Scripts at two addresses, the first piped into a shell. */
const scripts = (from: string, path: string, shell = "bash", before = "") => ({
  from,
  mac: `curl -fsSL https://${from}/${path}.sh | ${shell}`,
  windows: `${before}irm https://${from}/${path}.ps1 | iex`,
});

/** By the AI's id. Read on each maker's page on 24 December 2026. DeepSeek is not here: its program comes in an app, which its page has. */
const INSTALLERS: Record<string, () => Installer> = {
  "claude-code": () => ({ program: "claude", megabytes: 340, ...scripts("claude.ai", "install") }),
  // Left to itself, it asks at the end whether to start, and stays in the window.
  chatgpt: () => ({ program: "codex", megabytes: 210, ...scripts("chatgpt.com", "codex/install", "CODEX_NON_INTERACTIVE=1 sh", "$env:CODEX_NON_INTERACTIVE='1'; ") }),
  gemini: () => ({ program: "agy", megabytes: 115, ...scripts("antigravity.google", "cli/install") }),
  grok: () => ({ program: "grok", megabytes: { mac: 180, windows: 300 }, ...scripts("x.ai", "cli/unified/install") }),
  // Its other site, kimi.ai, has the same program. Which of them somebody signs in to is asked then.
  kimi: () => ({ program: "kimi", megabytes: 60, ...scripts("code.kimi.com", "kimi-code/install") }),
};

/** Where those installers put the programs, below the reader's own folder, and on Windows also below the one for their apps: not on the path of an app that was started before. */
export const INSTALLED = { mac: [".local/bin", ".grok/bin", ".kimi-code/bin"], windows: ["agy\\bin", "Programs\\OpenAI\\Codex\\bin"] };

/** How long a reader's line may take over some hundred megabytes. */
const PATIENCE = 60 * 60_000;

export interface InstallDeps {
  platform: NodeJS.Platform;
  /** Opens a window of the system's in which a program runs; `doing` and the AI's name are its title. */
  openWindow: (program: string, args: string[], name: string, doing: string) => Promise<void>;
}

/**
 * The same AI, whose program the reader can have installed from the app where it is missing. Its maker's own line is run in a window,
 * so that the reader sees what is done, and nothing is fetched before they have asked for it.
 */
export function installable(ai: Provider, { platform, openWindow }: InstallDeps): Provider {
  const of = INSTALLERS[ai.id]?.();
  if (!of || (platform !== "darwin" && platform !== "win32")) return ai;
  const [program, args] =
    platform === "win32"
      ? // The outer one stays when a maker's script ends the inner one, with what it said last.
        (["cmd.exe", ["/d", "/k", "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `"${of.windows}"`]] as const)
      : (["/bin/bash", ["-c", `set -o pipefail; ${of.mac}`]] as const);
  const megabytes = typeof of.megabytes === "number" ? of.megabytes : of.megabytes[platform === "win32" ? "windows" : "mac"];
  return {
    ...ai,
    async check(): Promise<Readiness> {
      const is = await ai.check();
      if (is.state !== "missing") return is;
      return { ...is, install: { program: of.program, from: of.from, megabytes } };
    },
    install: () =>
      waitForWindow(
        () => openWindow(program, [...args], ai.name, "Install"),
        async () => (await ai.check()).state !== "missing",
        PATIENCE,
        `Installing ${ai.name} took too long. Try again.`,
      ),
  };
}
