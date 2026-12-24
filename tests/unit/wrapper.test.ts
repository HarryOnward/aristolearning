import { describe, expect, it } from "vitest";
import { unwrap } from "../../src/core/providers/wrapper";
import { trusting } from "../../src/core/providers/wrapper";
import { windowScript } from "../../src/core/providers/sign-in";

// As written by npm's own cmd-shim for a command that is a script.
const npm = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\kimi-code\\dist\\kimi.mjs" %*\r\n';
// As it comes with DeepSeek Harness 0.3.0 for Windows.
const dsh = '@echo off\r\nsetlocal\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"%~dp0..\\..\\..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\..\\..\\app.asar\\dsh\\lib\\cli.js" %*\r\n';
const having = (files: Record<string, string>) => ({ read: (f: string) => files[f] ?? null, exists: (f: string) => f in files });

describe("a wrapper on Windows, which cannot be started without a shell", () => {
  it("is started as what it names: a script of npm's, by the Node beside it or else the one on the path", () => {
    const at = "C:\\Users\\张三\\npm\\kimi.cmd";
    const script = "C:\\Users\\张三\\npm\\node_modules\\kimi-code\\dist\\kimi.mjs";
    expect(unwrap(at, ["text", "a & b"], having({ [at]: npm }))).toEqual({ cmd: "node", args: [script, "text", "a & b"], env: {} });
    const node = "C:\\Users\\张三\\npm\\node.exe";
    expect(unwrap(at, [], having({ [at]: npm, [node]: "" }))).toEqual({ cmd: node, args: [script], env: {} });
  });

  it("is started as what it names: an app that is to run a script, with what it is told in the environment", () => {
    const root = "C:\\Apps\\DeepSeek Harness";
    const at = `${root}\\resources\\runtime\\cli\\bin\\dsh.cmd`;
    expect(unwrap(at, ["--version"], having({ [at]: dsh }))).toEqual({ cmd: `${root}\\DeepSeek Harness.exe`, args: ["--expose-internals", `${root}\\resources\\app.asar\\dsh\\lib\\cli.js`, "--version"], env: { ELECTRON_RUN_AS_NODE: "1" } });
  });

  it("leaves any other program as it is, and will not guess at a wrapper it cannot read", () => {
    expect(unwrap("/usr/local/bin/kimi", ["a"], having({}))).toEqual({ cmd: "/usr/local/bin/kimi", args: ["a"], env: {} });
    for (const other of ["@echo off\r\ncall something.bat %*\r\n", '"%UNKNOWN%\\x.exe" %*\r\n', ""]) expect(() => unwrap("C:\\x.cmd", [], having({ "C:\\x.cmd": other }))).toThrow("C:\\x.cmd");
  });
});

// Where a university or a firm looks into what goes over its network, a program made with Node reaches nobody otherwise (seen with Kimi).
it("has the programs trust whom the system trusts, unless the reader has settled that", () => {
  expect(trusting({ PATH: "/bin" })).toEqual({ NODE_USE_SYSTEM_CA: "1", PATH: "/bin" });
  expect(trusting({ NODE_USE_SYSTEM_CA: "0" })).toEqual({ NODE_USE_SYSTEM_CA: "0" });
});

it("gives the program in a window what it is to be started with", () => {
  expect(windowScript("/a b/it's", ["auth", "login"])).toBe("#!/bin/sh\nexport NODE_USE_SYSTEM_CA=\"${NODE_USE_SYSTEM_CA-1}\"\nclear\nexec '/a b/it'\\''s' 'auth' 'login'\n");
});
