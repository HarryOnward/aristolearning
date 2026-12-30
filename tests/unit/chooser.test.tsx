// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../../src/renderer/src/App";
import { Conversation, TurnView } from "../../src/renderer/src/Conversation";
import type { Readiness } from "../../src/shared/api";
import { stubApp } from "./helpers/app-stub";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const AIS = [["claude-code", "Claude"], ["chatgpt", "ChatGPT"], ["gemini", "Gemini"]] as const;
function open(chosen: string | null, states: Record<string, Readiness> = {}, root: string | null = "/lib", models: Record<string, string> = {}) {
  const { app } = stubApp();
  app.library.root.mockResolvedValue(root);
  let now = chosen;
  app.providers.list.mockImplementation(async () => AIS.map(([id, name]) => ({ id, name, chosen: id === now, model: models[id] ?? null })));
  app.providers.choose.mockImplementation(async (id) => void (now = id));
  app.providers.check.mockImplementation(async (id) => states[id] ?? { state: "ready" });
  render(<App />);
  return app;
}
const card = () => screen.queryByRole("dialog");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("choosing which AI answers", () => {
  it("is asked as the app opens, and once chosen the card is gone and the choice kept", async () => {
    const app = open(null);
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    await screen.findByText("Ready on this computer.");
    press("Start reading");
    await waitFor(() => expect(card()).toBeNull());
    expect(app.providers.choose).toHaveBeenCalledWith("gemini", null);
    // Only its name, to be pressed for another.
    expect((await screen.findByRole("button", { name: "Answers by Gemini, change" })).textContent).toBe("Gemini");
  });

  it("is not asked again, but can be changed from the library", async () => {
    open("claude-code");
    fireEvent.click(await screen.findByRole("button", { name: "Answers by Claude, change" }));
    expect(card()).toBeTruthy();
    // Whoever has been here knows what it is for.
    expect(card()!.textContent).not.toContain("Ask about what you read.");
    expect(screen.getByRole("button", { name: "Claude" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(card()!, { key: "Escape" });
    await waitFor(() => expect(card()).toBeNull());
  });

  const OUT = { state: "signed-out", command: "codex login", how: "browser" } as const;
  /** A sign-in that goes on until the test ends it. */
  const signIn = (app: ReturnType<typeof open>) => {
    let end!: { well: (r: Readiness) => void; ill: (e: Error) => void };
    app.providers.signIn.mockImplementation(() => new Promise((well, ill) => (end = { well, ill })));
    return { well: () => end.well({ state: "ready" }), stopped: () => end.well(OUT), ill: (why: string) => end.ill(new Error(why)) };
  };

  it("signs in at one press, with nothing to type, and goes on by itself", async () => {
    const app = open(null, { chatgpt: OUT });
    const going = signIn(app);
    await waitFor(() => expect(card()).toBeTruthy());
    press("ChatGPT");
    await screen.findByText("Not signed in yet. Your browser will open, and you sign in there.");
    expect(card()!.textContent).not.toMatch(/terminal|codex login/i);
    press("Sign in");
    expect(app.providers.signIn).toHaveBeenCalledExactlyOnceWith("chatgpt");
    await screen.findByText("Continue in your browser. This card moves on once you are signed in.");
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
    going.well();
    await screen.findByRole("button", { name: "Start reading" });
  });

  it("can stop signing in, and says why it did not work", async () => {
    const app = open(null, { chatgpt: OUT });
    const going = signIn(app);
    await waitFor(() => expect(card()).toBeTruthy());
    press("ChatGPT");
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    press("Stop");
    expect(app.providers.stopSignIn).toHaveBeenCalledExactlyOnceWith("chatgpt");
    going.stopped();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    going.ill("Signing in to ChatGPT did not work: Port 1455 is already in use");
    await screen.findByText("Signing in to ChatGPT did not work: Port 1455 is already in use");
    // Another one is looked at in between: that is no reason to forget it. Trying again is.
    press("Claude");
    expect(card()!.textContent).not.toContain("did not work");
    press("ChatGPT");
    expect(card()!.textContent).toContain("Port 1455 is already in use");
    press("Sign in");
    expect(card()!.textContent).not.toContain("did not work");
    expect(app.providers.signIn).toHaveBeenCalledTimes(3);
    // Closed meanwhile, nothing goes on unseen.
    fireEvent.keyDown(card()!, { key: "Escape" });
    await waitFor(() => expect(app.providers.stopSignIn).toHaveBeenCalledTimes(2));
  });

  it("lets the reader say with which site their account is, and use another one once they are signed in", async () => {
    const sites = [{ name: "kimi.com", command: "kimi login --region mainland-cn" }, { name: "kimi.ai", command: "kimi login --region global" }];
    const app = open(null, { chatgpt: { ...OUT, sites } as Readiness });
    const going = signIn(app);
    await waitFor(() => expect(card()).toBeTruthy());
    press("ChatGPT");
    const account = (await screen.findByRole("combobox", { name: "Account" })) as HTMLSelectElement;
    expect([account.value, ...[...account.options].map((o) => o.text)]).toEqual(["kimi.com", "kimi.com", "kimi.ai"]);
    fireEvent.change(account, { target: { value: "kimi.ai" } });
    press("Sign in");
    expect(app.providers.signIn).toHaveBeenLastCalledWith("chatgpt", "kimi.ai");
    press("Nothing opened?");
    expect(card()!.textContent).toContain("kimi login --region global");
    press("Stop");
    going.stopped();
    // Signed in, but perhaps with the wrong one.
    app.providers.check.mockImplementation(async () => ({ state: "ready", sites }));
    press("Claude");
    cleanup();
    open(null, { chatgpt: { state: "ready", sites } });
    await waitFor(() => expect(card()).toBeTruthy());
    press("ChatGPT");
    await screen.findByText("Ready on this computer.");
    expect(screen.queryByRole("combobox", { name: "Account" })).toBeNull();
    press("Use another account");
    expect(card()!.textContent).toContain("Your browser will open, and you sign in there with the other account.");
    expect(screen.getByRole("combobox", { name: "Account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    press("Cancel");
    expect(screen.getByRole("button", { name: "Start reading" })).toBeTruthy();
  });

  it("says before anybody signs in what the maker asks for", async () => {
    open(null, { chatgpt: { ...OUT, needs: "Kimi answers here only on a plan that includes Kimi Code. The cheapest may not: kimi.com/code says which do." } as Readiness });
    await waitFor(() => expect(card()).toBeTruthy());
    press("ChatGPT");
    await screen.findByText("Kimi answers here only on a plan that includes Kimi Code. The cheapest may not: kimi.com/code says which do.");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("says what to press where a window opens for it", async () => {
    signIn(open(null, { gemini: { state: "signed-out", command: "agy", how: "window" } }));
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    await screen.findByText("Press Return in the window that has opened, then continue in your browser. This card moves on once you are signed in.");
  });

  it("lets a model be chosen among those the AI names, its own choice being the first", async () => {
    const app = open("claude-code");
    app.providers.models.mockImplementation(async (id) => (id === "claude-code" ? { usual: "Opus 9", list: [{ id: "opus", name: "Opus 9" }, { id: "haiku", name: "Haiku 9" }] } : { usual: null, list: [] }));
    fireEvent.click(await screen.findByRole("button", { name: "Answers by Claude, change" }));
    await screen.findByRole("option", { name: "Haiku 9" });
    const box = screen.getByRole("combobox", { name: "Model" }) as HTMLSelectElement;
    expect([...box.options].map((o) => o.textContent)).toEqual(["Default (Opus 9)", "Opus 9", "Haiku 9"]);
    expect(box.value).toBe("");
    fireEvent.change(box, { target: { value: "haiku" } });
    // One that names none has nothing to choose from.
    press("ChatGPT");
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    press("Claude");
    expect((screen.getByRole("combobox", { name: "Model" }) as HTMLSelectElement).value).toBe("haiku");
    press("Use Claude");
    await waitFor(() => expect(app.providers.choose).toHaveBeenCalledWith("claude-code", "haiku"));
  });

  it("says so when the model chosen before is no longer offered, and goes back to the AI's own choice", async () => {
    const app = open("claude-code", {}, "/lib", { "claude-code": "gone" });
    app.providers.models.mockResolvedValue({ usual: null, list: [{ id: "opus", name: "Opus 9" }] });
    fireEvent.click(await screen.findByRole("button", { name: "Answers by Claude, change" }));
    await screen.findByText("The model you chose is no longer offered.");
    press("Use Claude");
    await waitFor(() => expect(app.providers.choose).toHaveBeenCalledWith("claude-code", null));
  });

  it("gives the command to whoever's browser does not open", async () => {
    const app = open(null, { chatgpt: OUT });
    signIn(app);
    await waitFor(() => expect(card()).toBeTruthy());
    press("ChatGPT");
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    press("Nothing opened?");
    await screen.findByText("codex login");
    expect(card()!.textContent).toContain("Open Terminal");
    press("Copy the command");
    expect(app.outside.copy).toHaveBeenCalledExactlyOnceWith("codex login");
    await screen.findByRole("button", { name: "Copied" });
  });

  it("is there where an answer failed because nobody is signed in", async () => {
    const { app } = stubApp();
    app.providers.list.mockImplementation(async () => AIS.map(([id, name]) => ({ id, name, chosen: id === "chatgpt", model: null })));
    app.providers.check.mockImplementation(async (id) => (id === "chatgpt" ? OUT : { state: "ready" }));
    render(<TurnView turn={{ question: "Why?", answer: "", status: "failed", error: "ChatGPT is not signed in.", provider: "chatgpt", asked: "2026-12-18T09:31:00.000Z" }} arriving={false} collection={undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(card()).toBeTruthy());
    expect(screen.getByRole("button", { name: "ChatGPT" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("leads to where one that is not here can be had", async () => {
    const app = open(null, { gemini: { state: "missing", home: "https://example.org/get" } });
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    fireEvent.click(await screen.findByRole("link", { name: "How to install it" }));
    expect(app.outside.open).toHaveBeenCalledWith("https://example.org/get");
  });

  it("says which program is needed where the AI's desktop app, which a reader may have, does not bring it", async () => {
    open(null, { gemini: { state: "missing", home: "https://example.org/get", program: "gem" } });
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    await waitFor(() => expect(card()!.textContent).toContain("Not on this computer yet. It needs the program gem, which its desktop app does not bring. How to install it"));
  });

  it("sends the reader to the AI's own app where only that can sign in, and offers to look again", async () => {
    const app = open(null, { gemini: { state: "signed-out", how: "app", app: "Gem Desk" } });
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    await screen.findByText("Not signed in yet. Open Gem Desk, sign in there, then check again.");
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
    app.providers.check.mockResolvedValue({ state: "ready" });
    press("Check again");
    await screen.findByText("Ready on this computer.");
  });

  it("asks its question first, with nothing about the app before it", async () => {
    open(null);
    await waitFor(() => expect(card()).toBeTruthy());
    expect(card()!.textContent!.startsWith("Who answers your questions?")).toBe(true);
  });

  it("marks those that are not on this computer among the names", async () => {
    open(null, { gemini: { state: "missing", home: "https://example.org/get" } });
    await waitFor(() => expect(card()).toBeTruthy());
    await waitFor(() => expect(screen.getByRole("button", { name: "Gemini" }).hasAttribute("data-absent")).toBe(true));
    expect(screen.getByRole("button", { name: "ChatGPT" }).hasAttribute("data-absent")).toBe(false);
  });

  const TO_GET = { state: "missing", home: "https://example.org/get", program: "gem", install: { program: "gem", from: "gem.example", megabytes: 60 } } as const;

  it("installs what is missing when told to, having said what comes from where, and goes on to signing in", async () => {
    const app = open(null, { gemini: TO_GET });
    let end!: (r: Readiness) => void;
    app.providers.install.mockImplementation(() => new Promise((r) => (end = r)));
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    await waitFor(() => expect(card()!.textContent).toContain("It needs the program gem, which its desktop app does not bring. It can be installed from gem.example, about 60 MB."));
    expect(app.providers.install).not.toHaveBeenCalled();
    press("Install");
    expect(app.providers.install).toHaveBeenCalledExactlyOnceWith("gemini");
    expect(card()!.textContent).toContain("It is being installed in the window that has opened. This card moves on once it is done.");
    // The window goes on by itself: only the waiting is ended from here.
    expect(screen.getByRole("button", { name: "Stop waiting" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    end({ state: "signed-out", command: "gem", how: "window" });
    await screen.findByRole("button", { name: "Sign in" });
  });

  it("offers to install an AI without a desktop app, stops waiting, and says what went wrong", async () => {
    const { program: _none, ...plain } = TO_GET;
    const app = open(null, { gemini: plain });
    let fail!: (e: Error) => void;
    app.providers.install.mockImplementation(() => new Promise((_r, no) => (fail = no)));
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    await waitFor(() => expect(card()!.textContent).toContain("Gemini answers here through the program gem, which was not found on this computer. It can be installed from gem.example, about 60 MB. Then sign in with the account you use for Gemini."));
    press("Install");
    press("Stop waiting");
    expect(app.providers.stopSignIn).toHaveBeenCalledWith("gemini");
    press("Install");
    fail(new Error("Installing Gemini took too long. Try again."));
    await screen.findByText("Installing Gemini took too long. Try again.");
    press("Check again");
    await screen.findByRole("button", { name: "Install" });
  });

  it("offers the newest where the program that is there is too old, or says how to get it", async () => {
    open(null, { gemini: { ...TO_GET, old: true }, chatgpt: { state: "missing", home: "https://example.org/get", program: "gpt", old: true } });
    await waitFor(() => expect(card()).toBeTruthy());
    press("Gemini");
    await waitFor(() => expect(card()!.textContent).toContain("The program gem on this computer is too old. The newest can be installed from gem.example, about 60 MB."));
    expect(screen.getByRole("button", { name: "Install" })).toBeTruthy();
    press("ChatGPT");
    expect(card()!.textContent).toContain("The program gpt on this computer is too old. How to install it");
  });

  it("can be left for later", async () => {
    const app = open(null);
    await waitFor(() => expect(card()).toBeTruthy());
    press("Not now");
    await waitFor(() => expect(card()).toBeNull());
    expect(app.providers.choose).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Choose an AI" })).toBeTruthy();
  });

  it("left for later, is not asked again as the app opens, or as its language changes, and is still to be had in the corner", async () => {
    open(null);
    await waitFor(() => expect(card()).toBeTruthy());
    press("Not now");
    await waitFor(() => expect(card()).toBeNull());
    cleanup();
    open(null);
    fireEvent.click(await screen.findByRole("button", { name: "Choose an AI" }));
    expect(screen.getByRole("dialog", { name: "Who answers your questions?" })).toBeTruthy();
  });

  it("put off, is not brought up while the reader only reads", async () => {
    const { app } = stubApp();
    app.providers.list.mockImplementation(async () => AIS.map(([id, name]) => ({ id, name, chosen: false, model: null })));
    app.doc.record.mockResolvedValue({ version: 1, id: "d", title: "Doc", added: "2026-12-18T09:30:00.000Z", pages: 2, hasText: true, questions: [{ n: 1, anchor: null, turns: [{ question: "Why?", answer: "So.", status: "done", provider: "gemini", asked: "2026-12-18T09:31:00.000Z" }] }] });
    render(<Conversation docId="d" selection={null} attention={0} />);
    await screen.findByText("Why?");
    await waitFor(() => expect(app.providers.list).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText(/No AI has been chosen/)).toBeNull();
  });

  it("is not asked when there is only one", async () => {
    const { app } = stubApp();
    render(<App />);
    await waitFor(() => expect(app.providers.list).toHaveBeenCalled());
    await screen.findByRole("heading", { name: "Library" });
    expect(card()).toBeNull();
    expect(screen.queryByRole("button", { name: /Answers by/ })).toBeNull();
  });

  it("put off, is offered again where a question is asked, and choosing there leaves the reader where they are", async () => {
    const { app } = stubApp();
    let now: string | null = null;
    app.providers.list.mockImplementation(async () => AIS.map(([id, name]) => ({ id, name, chosen: id === now, model: null })));
    app.providers.choose.mockImplementation(async (id) => void (now = id));
    app.doc.record.mockResolvedValue({ version: 1, id: "d", title: "Doc", added: "2026-12-18T09:30:00.000Z", pages: 2, hasText: true, questions: [] });
    const view = render(<Conversation docId="d" selection={null} attention={0} />);
    await waitFor(() => expect(app.providers.list).toHaveBeenCalled());
    view.rerender(<Conversation docId="d" selection={null} attention={1} />);
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    await waitFor(() => expect(box.disabled).toBe(false));
    fireEvent.change(box, { target: { value: "Why is it so?" } });
    const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send().disabled).toBe(true);

    fireEvent.click(await screen.findByRole("button", { name: "Choose an AI" }));
    await waitFor(() => expect(card()).toBeTruthy());
    // Escape closes the card, and nothing under it hears of it.
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    fireEvent.keyDown(card()!, { key: "Escape" });
    document.removeEventListener("keydown", heard);
    await waitFor(() => expect(card()).toBeNull());
    expect(heard).not.toHaveBeenCalled();

    press("Choose an AI");
    await waitFor(() => expect(card()).toBeTruthy());
    await screen.findByText("Ready on this computer.");
    press("Start reading");
    await waitFor(() => expect(card()).toBeNull());
    expect(app.providers.choose).toHaveBeenCalledWith("claude-code", null);
    await waitFor(() => expect(send().disabled).toBe(false));
    expect(box.value).toBe("Why is it so?");
    expect(screen.queryByText(/No AI has been chosen/)).toBeNull();
  });
});

describe("where the reading is kept", () => {
  it("is shown so that a long folder is broken only between its parts", async () => {
    const { app } = stubApp();
    app.library.root.mockResolvedValue(null);
    app.library.usual.mockResolvedValue("C:\\Users\\ada\\Documents\\Aristolearning");
    render(<App />);
    const path = await screen.findByText("C:\\Users\\ada\\Documents\\Aristolearning");
    expect(path.innerHTML).toBe("C:\\<wbr>Users\\<wbr>ada\\<wbr>Documents\\<wbr>Aristolearning");
  });

  const nothingYet = () => {
    const app = open(null, {}, null);
    app.library.choose.mockImplementation(async (usual) => (usual ? "/Users/ada/Documents/Aristolearning" : "/Users/ada/Papers"));
    return app;
  };

  it("is asked first, on the same card, and then who answers", async () => {
    const app = nothingYet();
    await screen.findByRole("dialog", { name: "Where should your reading be kept?" });
    await screen.findByText("~/Documents/Aristolearning");
    press("Keep it here");
    await screen.findByRole("dialog", { name: "Who answers your questions?" });
    expect(app.library.choose).toHaveBeenCalledExactlyOnceWith(true);
    await screen.findByText("Ready on this computer.");
    press("Start reading");
    await waitFor(() => expect(card()).toBeNull());
    await screen.findByText("Add a file or a web page to start reading.");
  });

  it("can be another folder; when none was chosen after all, the card stays", async () => {
    const app = nothingYet();
    await screen.findByText("~/Documents/Aristolearning");
    app.library.choose.mockResolvedValueOnce(null);
    press("Another folder…");
    await waitFor(() => expect((screen.getByRole("button", { name: "Another folder…" }) as HTMLButtonElement).disabled).toBe(false));
    expect(card()).toBeTruthy();
    app.library.choose.mockRejectedValueOnce(new Error("That folder cannot be written in."));
    press("Another folder…");
    await screen.findByText("That folder cannot be written in.");
    press("Another folder…");
    await screen.findByRole("dialog", { name: "Who answers your questions?" });
    expect(app.library.choose).toHaveBeenLastCalledWith();
  });

  it("is asked too when there is only one AI, and then nothing more is", async () => {
    const { app } = stubApp();
    app.library.root.mockResolvedValue(null);
    render(<App />);
    await screen.findByText("~/Documents/Aristolearning");
    app.library.root.mockResolvedValue("/lib");
    press("Keep it here");
    await waitFor(() => expect(card()).toBeNull());
  });

  it("is not on the library itself, but on the card where the AI is changed, and can be changed there", async () => {
    const app = open("claude-code", {}, "/Users/ada/Papers");
    fireEvent.click(await screen.findByRole("button", { name: "Answers by Claude, change" }));
    await screen.findByRole("button", { name: "Kept in ~/Papers, use another folder" });
    app.library.choose.mockResolvedValue("/Volumes/Disk/Reading");
    app.library.list.mockClear();
    press("Kept in ~/Papers, use another folder");
    await screen.findByRole("button", { name: "Kept in /Volumes/Disk/Reading, use another folder" });
    await waitFor(() => expect(app.library.list).toHaveBeenCalled());
    fireEvent.keyDown(card()!, { key: "Escape" });
    await waitFor(() => expect(card()).toBeNull());
    expect(screen.queryByText(/Kept in/)).toBeNull();
  });
});

describe("choosing the language of the interface", () => {
  it("comes before anything else is asked, and then goes on", async () => {
    const { app } = stubApp();
    app.language.get.mockResolvedValue({ now: "en", chosen: false });
    app.library.root.mockResolvedValue(null);
    render(<App />);
    const asked = await screen.findByRole("dialog", { name: "Language" });
    expect(within(asked).getAllByRole("button").map((b) => b.textContent)).toEqual(["English", "中文", "Español", "Français", "Deutsch", "Português", "日本語", "한국어"]);
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    await screen.findByRole("dialog", { name: "Where should your reading be kept?" });
    expect(app.language.choose).toHaveBeenCalledWith("en");
  });

  it("is there in the corner afterwards, whether or not there is a choice of AI, and is left as it was by Escape", async () => {
    const { app } = stubApp();
    app.providers.list.mockResolvedValue([{ id: "fake", name: "Fake", chosen: true, model: null }]);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Language: English, change" }));
    const dialog = await screen.findByRole("dialog", { name: "Language" });
    expect(screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(app.language.choose).not.toHaveBeenCalled();
  });
});
