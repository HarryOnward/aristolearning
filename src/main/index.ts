import electronUpdater from "electron-updater";
import { homedir } from "node:os";
import { app, autoUpdater as systemUpdater, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, screen, session, shell, systemPreferences } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { windowScript } from "../core/providers/sign-in";
import { execFile, spawn } from "node:child_process";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { CLAUDE_PLACES, createClaudeCode } from "../core/providers/claude-code";
import { CHATGPT_PLACES, createChatGpt } from "../core/providers/chatgpt";
import { throwAway } from "../core/files";
import type { SpawnFn } from "../core/providers/claude-process";
import type { CliDeps, Tell } from "../core/providers/cli-provider";
import { createDeepSeek, DEEPSEEK_PLACES } from "../core/providers/deepseek";
import { createGemini } from "../core/providers/gemini";
import { INSTALLED, installable } from "../core/providers/install";
import { createGrok } from "../core/providers/grok";
import { createKimi } from "../core/providers/kimi";
import { trusting, unwrap } from "../core/providers/wrapper";
import { createFake } from "../core/providers/fake";
import { findCli } from "../core/providers/find-cli";
import type { Provider } from "../core/providers/types";
import { WHISPER_TURBO, type FetchFile } from "../core/speech/model";
import { createFakeTranscriber } from "../core/speech/transcriber";
import { scriptPrompts } from "../core/speech/whisper";
import { READABLE } from "../core/convert/open-file";
import { SHOW_KEYS } from "../shared/api";
import { languageFor, t } from "../shared/i18n";
import { menuOf } from "./menu";
import { createPress, isStranger } from "./press";
import { startServices, type Services, type SpeechSetup } from "./ipc";
import { createWhisperEngine } from "./speech-engine";
import { createUpdates, type Updates, type UpdaterLike } from "./updates";
import { asLeft, keepPlace, placeIn, placeOf } from "./window-place";
import { UPDATE, type Readiness, type Update } from "../shared/api";
import iconIco from "../../build/icon.ico?asset";
import iconPng from "../../build/icon.png?asset";

// The name a reader sees. The folder the app keeps its settings and models in was named before it, and stays where it is.
const kept = app.getPath("userData");
app.setName("Aristolearning");
app.setPath("userData", kept);

// Two copies at once would each write the library without regard to the other. On Windows and Linux a second start would make one; it brings the first to the front.
if (!app.requestSingleInstanceLock()) app.exit();
app.on("second-instance", () => {
  if (!win || hook("READING_APP_BACKGROUND") === "1") return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

let win: BrowserWindow | null = null;
let services: Services | null = null;

function createWindow(): void {
  // Tests run the app out of sight, so that it neither covers the screen nor takes the keyboard from whoever is at it.
  const unseen = hook("READING_APP_BACKGROUND") === "1";
  const placeFile = join(app.getPath("userData"), "window.json");
  const left = placeOf(placeFile);
  const least = { width: 720, height: 600 };
  const main = screen.getPrimaryDisplay();
  const screens = [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)].map((d) => d.workArea);
  const opened = left ? placeIn(left, screens, least) : { width: 1280, height: 860 };
  win = new BrowserWindow({
    show: !unseen,
    ...opened,
    minWidth: least.width,
    minHeight: least.height,
    backgroundColor: "#f1f2f4",
    // On a Mac the app's own bar is the window's title bar. Elsewhere the system's is kept, with the window's buttons in it, and its menu is out of sight until Alt is pressed.
    ...(process.platform === "darwin" ? { titleBarStyle: "hidden" as const, trafficLightPosition: { x: 18, y: 18 } } : { autoHideMenuBar: true, icon: process.platform === "win32" ? iconIco : iconPng }),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // A window that is never shown would otherwise be slowed down as a background page.
      ...(unseen ? { backgroundThrottling: false } : {}),
    },
  });
  // To fill the screen, a window is shown.
  if (left?.maximized && !unseen) win.maximize();
  win.on("close", () => win && keepPlace(placeFile, { ...asLeft(opened, win.getNormalBounds()), ...(win.isMaximized() ? { maximized: true } : {}) }));
  win.on("closed", () => (win = null));
  const devUrl = process.env["ELECTRON_RENDERER_URL"];
  if (!app.isPackaged && devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
}

/** How a program is started: itself, or what the wrapper it was found as names. */
function starting(program: string, words: string[], more: Record<string, string> = {}): { cmd: string; args: string[]; env: NodeJS.ProcessEnv } {
  const { cmd, args, env } = unwrap(program, words, { exists: existsSync, read: (file) => (existsSync(file) ? readFileSync(file, "utf8") : null) });
  // What stands beside it comes first on its path, as a program npm installed is started by the `node` that is there.
  const path = [isAbsolute(cmd) ? dirname(cmd) : "", process.env["PATH"]].filter(Boolean).join(delimiter);
  return { cmd, args, env: { ...trusting(process.env), PATH: path, ...env, ...more } };
}

/** Runs a command and resolves with what it printed. */
const run = (program: string, words: string[]) =>
  new Promise<string>((resolve, reject) => {
    const { cmd, args, env } = starting(program, words);
    execFile(cmd, args, { timeout: 15_000, env, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

/** Runs a command and tells what it printed on either output, however it ended. */
const tell: Tell = (program, words, input) =>
  new Promise((resolve) => {
    const { cmd, args, env } = starting(program, words);
    const child = execFile(cmd, args, { timeout: 15_000, maxBuffer: 16 * 1024 * 1024, env, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}\n${stderr}` }));
    child.stdin?.on("error", () => {}); // it may end without reading what it is given
    child.stdin?.end(input);
  });

/** Test hooks, never honoured in a packaged app. */
const hook = (name: string) => (app.isPackaged ? undefined : process.env[name]) || null;

// Out of sight also means out of the Dock, where a starting app would otherwise come to the front.
if (hook("READING_APP_BACKGROUND") === "1") app.dock?.hide();
// Run from its source, the app is inside Electron's own, whose icon it would otherwise have. Made into an app, it has the one in build/icon.icns.
if (!app.isPackaged) app.dock?.setIcon(iconPng);

/** The AIs a reader may choose between, in the order they are offered. */
function providers(): Record<string, Provider> {
  const asked = hook("READING_APP_PROVIDER");
  // Lets the interface be driven without an AI: with one, or with several to choose between, in each of the states one can be in.
  if (asked === "fake") return { fake: createFake() };
  if (asked === "fakes") {
    const [claude, chatgpt, gemini] = [createFake(), createFake(), createFake()];
    const other = (id: string, name: string, is: Readiness): Provider => ({ ...createFake(), id, name, check: async () => is });
    let signedIn = false;
    let installed = false;
    return {
      claude: { ...claude, id: "claude", name: "Claude" },
      chatgpt: {
        ...chatgpt,
        id: "chatgpt",
        name: "ChatGPT",
        check: async () => (signedIn ? { state: "ready" } : { state: "signed-out", command: "codex login", how: "browser" }),
        signIn: () => ({ done: new Promise<void>((done) => setTimeout(() => ((signedIn = true), done()), 1500)), stop: () => {} }),
      },
      gemini: { ...gemini, id: "gemini", name: "Gemini", check: async () => ({ state: "missing", home: "https://example.org/" }) },
      grok: {
        ...other("grok", "Grok", { state: "ready" }),
        check: async () => (installed ? { state: "signed-out", command: "grok login", how: "browser" } : { state: "missing", home: "https://example.org/", program: "grok", install: { program: "grok", from: "x.ai", megabytes: 180 } }),
        install: () => ({ done: new Promise<void>((done) => setTimeout(() => ((installed = true), done()), 1500)), stop: () => {} }),
      },
      deepseek: other("deepseek", "DeepSeek", { state: "signed-out", how: "app", app: "DeepSeek Harness" }),
      kimi: other("kimi", "Kimi", { state: "signed-out", command: "kimi login --region mainland-cn", how: "browser", needs: "Kimi answers here only on a plan that includes Kimi Code. The cheapest may not: kimi.com/code says which do.", sites: [{ name: "kimi.com", command: "kimi login --region mainland-cn" }, { name: "kimi.ai", command: "kimi login --region global" }] }),
    };
  }
  const start: SpawnFn = (program, words, opts) => {
    const { cmd, args, env } = starting(program, words, opts.env);
    return spawn(cmd, args, { cwd: opts.cwd, stdio: ["pipe", "pipe", "pipe"], env, windowsHide: true });
  };
  const emptyDir = async () => {
    const dir = join(app.getPath("temp"), "aristo-learning-empty");
    await mkdir(dir, { recursive: true });
    return dir;
  };
  // A program to run in place of `claude`, so a test can hold an answer open.
  const standIn = hook("READING_APP_CLAUDE");
  if (standIn) {
    const claude = createClaudeCode({ spawn: start, findCli: async () => standIn, emptyDir });
    return { [claude.id]: claude };
  }
  const own = process.env["LOCALAPPDATA"];
  // An app is not told of what comes onto the path after it was started.
  const installed = (program: string) => (process.platform === "win32" ? (own ? INSTALLED.windows.map((p) => join(own, p, `${program}.exe`)) : []) : INSTALLED.mac.map((p) => join(homedir(), p, program)));
  const find = (program: string, places: string[] = [], wrapped = false) => () => findCli(run, process.platform, process.env["SHELL"], { program, places: [...installed(program), ...places], wrapped });
  const deepseek = process.platform === "win32" ? (own ? DEEPSEEK_PLACES.windows.map((p) => join(own, p)) : []) : DEEPSEEK_PLACES.mac;
  const reach = (looking: CliDeps["find"]): CliDeps => ({ spawn: start, tell, emptyDir, find: looking, openWindow });
  const all = [
    createClaudeCode({ spawn: start, findCli: find("claude", CLAUDE_PLACES.map((p) => join(app.getPath("home"), p))), tell, emptyDir }),
    createChatGpt(reach(find("codex", CHATGPT_PLACES))),
    createGemini(reach(find("agy"))),
    createGrok(reach(find("grok"))),
    createDeepSeek(reach(find("dsh", deepseek, true))),
    createKimi(reach(find("kimi", [], true))),
  ];
  return Object.fromEntries(all.map((p) => [p.id, installable(p, { platform: process.platform, openWindow })]));
}

/** Opens a window of the system's terminal in which a program runs: one that signs in only there, or that installs another. */
async function openWindow(program: string, args: string[], name: string, doing = "Sign in to"): Promise<void> {
  if (process.platform === "win32") {
    // `start` takes the first thing in quotation marks for the window's title.
    spawn("cmd.exe", ["/d", "/c", `start "${name}" "${program}" ${args.join(" ")}`], { windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: "ignore", env: trusting(process.env) }).unref();
    return;
  }
  const dir = await mkdtemp(join(app.getPath("temp"), "aristolearning-"));
  const file = join(dir, `${doing} ${name}.command`);
  await writeFile(file, windowScript(program, args), { mode: 0o755 });
  // A test names a file to be told in what would be opened, so that no window comes up before whoever is at the computer.
  const told = hook("READING_APP_WINDOW");
  if (told) return writeFile(told, file);
  const why = await shell.openPath(file);
  if (why) throw new Error(why);
}

/** Electron's own fetch: it uses the system's proxy and certificate settings, which Node's does not. */
const fetchFile: FetchFile = async (url) => {
  const response = await net.fetch(url);
  return { ok: response.ok, status: response.status, body: response.body as AsyncIterable<Uint8Array> | null };
};

let recogniser: ReturnType<typeof createWhisperEngine> | null = null;

// READING_APP_MODELS: a folder of models to use in place of the app's own, so a test need not download one.
const modelsRoot = () => hook("READING_APP_MODELS") ?? join(app.getPath("userData"), "models");

/** The models the app came with. One fetched as an update comes without them: the version before has put them in the folder above. */
const cameWith = (): string | null => (app.getAppPath().endsWith(".asar") && !hook("READING_APP_MODELS") ? join(app.getAppPath(), "..", "models") : null);

function speech(): SpeechSetup {
  const base = { root: modelsRoot(), came: cameWith(), model: WHISPER_TURBO, fetchFile };
  // Lets voice input be driven in tests without a model.
  if (hook("READING_APP_SPEECH")?.startsWith("fake")) return { ...base, needsModel: false, engine: createFakeTranscriber(hook("READING_APP_SPEECH") === "fake-words") };
  // The language is heard from each recording; the system's languages only decide which Chinese script is written.
  recogniser = createWhisperEngine({ worker: join(import.meta.dirname, "speech-worker.js"), root: base.root, model: WHISPER_TURBO.id, prompts: scriptPrompts(app.getPreferredSystemLanguages()) });
  return { ...base, needsModel: true, engine: recogniser };
}

let updates: Pick<Updates, "state" | "restart"> | null = null;

/** Newer versions, for the app as it is downloaded; one run from its source is changed by hand. */
function newVersions(): typeof updates {
  // READING_APP_UPDATE: a version to say there is, as {"version":"0.2.0","how":"restart"}. Restarting then does nothing.
  const pretended = hook("READING_APP_UPDATE");
  if (pretended) return { state: () => JSON.parse(pretended) as Update, restart: () => {} };
  if (!app.isPackaged) return null;
  const placed = process.platform === "darwin" ? { placed: (then: () => void) => void systemUpdater.on("update-downloaded", then) } : {};
  return createUpdates(electronUpdater.autoUpdater as unknown as UpdaterLike, (u) => win?.webContents.send(UPDATE, u), placed);
}

/** The system's own permission for the microphone; on macOS the first call shows the system's prompt. */
async function allowMicrophone(): Promise<boolean> {
  if (hook("READING_APP_SPEECH")?.startsWith("fake")) return true; // tests record from Chromium's stand-in device
  if (process.platform === "darwin") return systemPreferences.askForMediaAccess("microphone");
  return true;
}

async function pick(properties: Electron.OpenDialogOptions["properties"], filters?: Electron.FileFilter[]): Promise<string | null> {
  const options: Electron.OpenDialogOptions = { properties, ...(filters ? { filters } : {}) };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return result.canceled ? null : (result.filePaths[0] ?? null);
}

/** macOS opens a phone's pictures with a program of its own; Windows has nothing that is always there. */
async function toJpeg(path: string): Promise<Uint8Array> {
  if (process.platform !== "darwin") throw new Error("This computer cannot open HEIC pictures for the app. Save it as a JPEG first.");
  const dir = await mkdtemp(join(app.getPath("temp"), "picture-"));
  try {
    const out = join(dir, "picture.jpg");
    await promisify(execFile)("/usr/bin/sips", ["-s", "format", "jpeg", "-Z", "1280", path, "--out", out]);
    return await readFile(out);
  } finally {
    await throwAway(dir);
  }
}

void app.whenReady().then(async () => {
  // READING_APP_LIBRARY and READING_APP_PICK: a library folder and a file chosen without a dialog. READING_APP_DOCUMENTS: where the app offers to make one.
  services = await startServices(
    {
      handle: (channel, fn) => ipcMain.handle(channel, (_event, ...args: unknown[]) => fn(...args)),
      send: (channel: string, payload: unknown) => win?.webContents.send(channel, payload),
      speaks: () => Menu.setApplicationMenu(Menu.buildFromTemplate(menuOf({ mac: process.platform === "darwin", developing: !app.isPackaged, onKeys: () => win?.webContents.send(SHOW_KEYS) }))),
      allowMicrophone,
      pickFolder: () => pick(["openDirectory", "createDirectory"]),
      pickFile: async () => hook("READING_APP_PICK") ?? (await pick(["openFile"], [{ name: t("Documents"), extensions: READABLE }])),
      press: createPress(),
      // A test names a file to copy into, so that it never replaces what whoever is at the computer has copied.
      copy: (text) => {
        const file = hook("READING_APP_CLIPBOARD");
        if (file) writeFileSync(file, text, "utf8");
        else clipboard.writeText(text);
      },
      // A folder to save into, so that a test shows no dialog.
      save: async (name, as) => {
        const folder = hook("READING_APP_SAVE");
        if (folder) return join(folder, name);
        const options: Electron.SaveDialogOptions = { defaultPath: name, filters: [as === "pdf" ? { name: "PDF", extensions: ["pdf"] } : as === "png" ? { name: "PNG", extensions: ["png"] } : { name: "Markdown", extensions: ["md"] }] };
        const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
        return result.canceled ? null : result.filePath;
      },
      // Likewise a folder to move into, so that a test leaves nothing in the Trash.
      trash: (path) => {
        const bin = hook("READING_APP_TRASH");
        return bin ? rename(path, join(bin, basename(path))) : shell.trashItem(path);
      },
      toJpeg,
      // READING_APP_MUSEUM: a picture to be given for every painting, so that no test asks a museum for anything.
      fetchPicture: async (url, signal) => {
        const stand = hook("READING_APP_MUSEUM");
        if (stand) return { ok: true, status: 200, body: Readable.from([await readFile(stand)]) };
        const response = await net.fetch(url, { signal, credentials: "omit" });
        return { ok: response.ok, status: response.status, body: response.body as AsyncIterable<Uint8Array> | null };
      },
      // And a file to write the address into, so that a test opens nothing in anyone's browser.
      openOutside: async (url) => {
        const file = hook("READING_APP_OUTSIDE");
        if (file) writeFileSync(file, url, "utf8");
        else await shell.openExternal(url);
      },
      comeBack: () => {
        if (hook("READING_APP_BACKGROUND") === "1") return;
        win?.show();
        app.focus({ steal: true });
      },
      show: (path) => {
        const file = hook("READING_APP_OUTSIDE");
        if (file) writeFileSync(file, path, "utf8");
        else shell.showItemInFolder(path);
      },
      updates: {
        state: () => updates?.state() ?? null,
        // What is being answered is saved first, as when the app is quit.
        restart: async () => {
          await letGo();
          updates?.restart();
        },
      },
    },
    { looksRoot: join(app.getPath("userData"), "pages"), settingsFile: join(app.getPath("userData"), "settings.json"), libraryRoot: hook("READING_APP_LIBRARY"), system: languageFor(hook("READING_APP_LANGUAGE") ?? app.getPreferredSystemLanguages()[0]), usualRoot: join(hook("READING_APP_DOCUMENTS") ?? app.getPath("documents"), "Aristolearning"), ownFolder: dirname(app.getPath("exe")), providers: providers(), speech: speech() },
  );
  // The page may record sound, for voice input, and is refused everything else a page can ask for.
  const soundOnly = (permission: string, details: { mediaTypes?: readonly string[]; mediaType?: string }) =>
    permission === "media" && (details.mediaTypes ? details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === "audio") : details.mediaType === "audio");
  session.defaultSession.setPermissionRequestHandler((_contents, permission, allow, details) => allow(soundOnly(permission, details as { mediaTypes?: string[] })));
  session.defaultSession.setPermissionCheckHandler((_contents, permission, _origin, details) => soundOnly(permission, details as { mediaType?: string }));
  createWindow();
  updates = newVersions();
  app.on("activate", () => {
    if (!win) createWindow();
  });
});

// The window shows the app's own page and nothing else. Without this, dropping a file on the window, or any link,
// replaces the interface with that file, with no way back, and gives that file the app's access to the library.
app.on("web-contents-created", (_event, contents) => {
  contents.on("will-navigate", (event, url) => {
    // A web page being read may send the visitor on to another. Its window has nothing of the app's in it.
    if (isStranger(contents) && /^https?:/i.test(url)) return;
    const same = (u: string) => u.split("#")[0];
    if (same(url) !== same(contents.getURL())) event.preventDefault(); // reloading the page itself is allowed
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// No agent process may outlive the app: stop every answer in flight, let the records be saved, then quit.
let stopped = false;
async function letGo(): Promise<void> {
  recogniser?.close();
  await services?.stopAll().catch(() => {});
  stopped = true;
}
app.on("before-quit", (event) => {
  if (stopped || !services) return;
  event.preventDefault();
  void letGo().finally(() => {
    // In a task of its own. With nothing to stop, this callback runs while Electron is still inside the quit
    // that was just prevented; quitting again from there closes the window but leaves the app running.
    setImmediate(() => app.quit());
  });
});
