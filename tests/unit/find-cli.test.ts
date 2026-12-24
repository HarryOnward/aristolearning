import { describe, expect, it, vi } from "vitest";
import { findCli } from "../../src/core/providers/find-cli";

describe("findCli", () => {
  it("asks the reader's login shell, which knows the terminal's path", async () => {
    const run = vi.fn(async () => "/usr/local/bin/claude\n");
    expect(await findCli(run, "darwin", "/bin/zsh")).toBe("/usr/local/bin/claude");
    expect(run).toHaveBeenCalledWith("/bin/zsh", ["-ilc", "command -v claude"]);
  });

  it("falls back to /bin/sh when no shell is set", async () => {
    const run = vi.fn(async () => "/opt/bin/claude\n");
    await findCli(run, "linux", undefined);
    expect(run).toHaveBeenCalledWith("/bin/sh", ["-ilc", "command -v claude"]);
  });

  it("skips anything a shell start-up file printed before the path", async () => {
    const run = async () => "Welcome back!\n\nalias claude=/nope\n/Users/me/.local/bin/claude\n";
    expect(await findCli(run, "darwin", "/bin/zsh")).toBe("/Users/me/.local/bin/claude");
  });

  describe("on Windows", () => {
    const starts = vi.fn<(cmd: string, args: string[]) => Promise<string>>(async () => "1.0");
    /** A computer with these files on it, some with something in them. */
    const having = (files: Record<string, string>, env: Record<string, string> = { PATH: "C:\\other;C:\\npm" }) => ({
      env,
      exists: async (file: string) => file in files,
      read: async (file: string) => (file in files ? files[file]! : Promise.reject(new Error("ENOENT"))),
      list: async (dir: string) => Object.keys(files).filter((f) => f.startsWith(`${dir}\\`)),
    });
    const claude = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n';
    // As written by npm's own cmd-shim for @openai/codex, whose command is a script.
    const codex = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n';

    it("looks along the path itself, so that a name in any script is read rightly", async () => {
      const at = "C:\\Users\\张三\\bin\\claude.exe";
      expect(await findCli(starts, "win32", undefined, having({ "C:\\other\\claude": "", [at]: "" }, { Path: '"C:\\other";C:\\Users\\张三\\bin' }))).toBe(at);
      expect(starts).toHaveBeenCalledExactlyOnceWith(at, ["--version"]);
    });

    it("looks where the installer puts it, when that has not come onto the path", async () => {
      const at = "C:\\Users\\me\\.local\\bin\\claude.exe";
      expect(await findCli(starts, "win32", undefined, having({ [at]: "" }, { PATH: "C:\\other", USERPROFILE: "C:\\Users\\me" }))).toBe(at);
    });

    it("reads which program npm's wrapper starts, as Windows will not start a wrapper without a shell", async () => {
      const at = "C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe";
      expect(await findCli(starts, "win32", undefined, having({ "C:\\npm\\claude.cmd": claude, [at]: "" }))).toBe(at);
    });

    it("finds the program that came with a script, and never takes Node for it", async () => {
      const at = "C:\\npm\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\codex\\codex.exe";
      const files = { "C:\\npm\\codex.cmd": codex, "C:\\npm\\node.exe": "", "C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js": "" };
      expect(await findCli(starts, "win32", undefined, { ...having({ ...files, [at]: "" }), program: "codex" })).toBe(at);
      expect(await findCli(starts, "win32", undefined, { ...having(files), program: "codex" })).toBeNull();
    });

    it("takes the wrapper itself for a program that is nothing but a script, or lies inside an app", async () => {
      const wrapper = codex.replaceAll("codex", "kimi");
      expect(await findCli(starts, "win32", undefined, { ...having({ "C:\\npm\\kimi.cmd": wrapper }), program: "kimi", wrapped: true })).toBe("C:\\npm\\kimi.cmd");
      expect(await findCli(starts, "win32", undefined, { ...having({}), program: "kimi", wrapped: true })).toBeNull();
    });

    it("looks where a program's own installer puts it", async () => {
      const at = "C:\\Users\\me\\.grok\\bin\\grok.exe";
      expect(await findCli(starts, "win32", undefined, { ...having({ [at]: "" }, { USERPROFILE: "C:\\Users\\me" }), program: "grok" })).toBe(at);
    });
  });

  it("returns null when the lookup fails or finds nothing", async () => {
    expect(await findCli(async () => Promise.reject(new Error("exit 1")), "darwin", "/bin/zsh")).toBeNull();
    expect(await findCli(async () => "\n", "darwin", "/bin/zsh")).toBeNull();
    expect(await findCli(async () => "claude: aliased to something\n", "darwin", "/bin/zsh")).toBeNull();
  });

  it("looks for the program it is asked for, and passes over one that does not start", async () => {
    const run = vi.fn(async (cmd: string) => {
      if (cmd === "/bin/zsh") return "/Users/me/.local/bin/codex\n";
      if (cmd === "/Users/me/.local/bin/codex") throw new Error("No such file or directory");
      return "codex 1.0";
    });
    expect(await findCli(run, "darwin", "/bin/zsh", { program: "codex", places: ["/Applications/A.app/codex"] })).toBe("/Applications/A.app/codex");
    expect(run).toHaveBeenCalledWith("/bin/zsh", ["-ilc", "command -v codex"]);
    expect(run).toHaveBeenCalledWith("/Applications/A.app/codex", ["--version"]);
    expect(await findCli(async () => Promise.reject(new Error("no")), "darwin", "/bin/zsh", { program: "codex", places: ["/nowhere"] })).toBeNull();
  });
});
