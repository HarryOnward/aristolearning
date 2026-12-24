import type { Update } from "../shared/api";

/** As much of electron-updater as is used here. */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: "update-available" | "update-downloaded", cb: (info: { version: string }) => void): unknown;
  on(event: "error", cb: (e: Error) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(silent?: boolean, startAfter?: boolean): void;
}

export interface Updates {
  /** The newer version there is, and how the reader comes by it; null while there is none. */
  state(): Update | null;
  /** Leaves, puts the new version in place and starts it. Only for one that waits for a restart. */
  restart(): void;
  stop(): void;
}

const SIX_HOURS = 6 * 60 * 60 * 1000;

/**
 * Looks for a newer version as the app starts and every few hours, and fetches it in the background. It is put in place
 * when the app is next quit; the reader is told, and may restart at once, but is never made to.
 *
 * `placed` tells when the system itself has taken the new version, where the updater's own word comes before that: on a Mac the
 * system still has to accept its signature. If anything goes wrong once a newer one is known, the reader is led to where it can be downloaded.
 * That nothing could be found out, with no network say, is not worth a word.
 */
export function createUpdates(updater: UpdaterLike, tell: (u: Update) => void, { placed, every = SIX_HOURS }: { placed?: (then: () => void) => void; every?: number } = {}): Updates {
  let known: string | null = null;
  let now: Update | null = null;
  const become = (u: Update) => {
    now = u;
    tell(u);
  };
  const ready = () => known !== null && become({ version: known, how: "restart" });
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on("update-available", ({ version }) => void (known = version));
  if (placed) placed(ready);
  else updater.on("update-downloaded", ready);
  updater.on("error", () => {
    if (known !== null && now?.how !== "restart") become({ version: known, how: "download" });
  });
  const look = () => {
    // One that waits already is enough; the next is found by the version it becomes.
    if (now?.how !== "restart") updater.checkForUpdates().catch(() => {});
  };
  look();
  const timer = setInterval(look, every);
  return {
    state: () => now,
    // Without the installer's own window, and with the app started again after it.
    restart: () => updater.quitAndInstall(true, true),
    stop: () => clearInterval(timer),
  };
}
