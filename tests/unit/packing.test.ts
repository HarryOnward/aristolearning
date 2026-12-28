import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

type Packing = { publish: unknown; nsis: { oneClick?: boolean; perMachine?: boolean; allowToChangeInstallationDirectory?: boolean; include?: string } };

/**
 * What the packer is given, loaded as the packer loads it: in a process of its own, from the project's folder, with nothing in
 * the environment that would sign. `update` is the small package that an app which is out fetches as its next version.
 */
function packing(update = false): Packing {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CSC_|APPLE_|PACK_)/.test(name)));
  const said = execFileSync(process.execPath, ["-e", 'import("./electron-builder.config.mjs").then((m) => console.log(JSON.stringify({ publish: m.default.publish, nsis: m.default.nsis })))'], { cwd: root, env: update ? { ...env, PACK_UPDATE: "1" } : env, encoding: "utf8" });
  return JSON.parse(said.trim().split("\n").at(-1)!) as Packing;
}

/**
 * What the Windows installer is told beside the packer's own script: the file the packing names, with what that file brings in
 * from its folder. Its lines are read as lines however they end: on a Windows computer git ends them its own way.
 */
function told(file: string | undefined): string {
  if (!file) return "";
  return readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n").replace(/^!include "([^"]+)"$/gm, (_, other: string) => told(join("build", other)));
}

/** What the script adds where the packer's script shows its pages, after the one that asks whom the app is for. */
function folderPage(script: string): string {
  const [, page] = /^!macro customPageAfterChangeDir\n([\s\S]*?)^!macroend$/m.exec(script) ?? [];
  expect(page, "what is shown before the files are put down").toBeDefined();
  return page!;
}

/** The function a page is given for one of its moments: the first so named in the script, or the last, which is the page's on which the files are put down. */
function named(page: string, moment: "PRE" | "SHOW" | "LEAVE", which: "first" | "last" = "first"): string {
  const all = [...page.matchAll(new RegExp(`^\\s*!define MUI_PAGE_CUSTOMFUNCTION_${moment} (\\w+)$`, "gm"))].map((m) => m[1]!);
  expect(all.length, `a function for ${moment}`).toBeGreaterThan(0);
  return which === "first" ? all[0]! : all.at(-1)!;
}

/** What a function of the script does. */
function does(page: string, name: string): string {
  const [, body] = new RegExp(`^\\s*Function ${name}\\n([\\s\\S]*?)^\\s*FunctionEnd$`, "m").exec(page) ?? [];
  expect(body, `the function ${name}`).toBeDefined();
  return body!;
}

const BOTH = [["the whole installer", false], ["the small package a new version comes as", true]] as const;

describe("how the app is packed", () => {
  it("has every version look for the next one where the app is published, and names no other account", () => {
    expect(packing().publish).toEqual({ provider: "github", owner: "HarryOnward", repo: "aristolearning" });
  }, 30_000);

  // The folder page is the script's own: to the packer's (allowToChangeInstallationDirectory) nothing can be added, and with both
  // the reader would be asked twice. Whether the installer then does as it is told here is seen on a Windows computer only;
  // these hold that it is told at all.
  it.each(BOTH)("lets the reader choose where on a Windows computer the app is put, on one page, which a new version passes over: %s", (_, update) => {
    const { nsis } = packing(update);
    expect(nsis.oneClick).toBe(false);
    expect(nsis.allowToChangeInstallationDirectory ?? false).toBe(false);
    const page = folderPage(told(nsis.include));
    expect(page).toMatch(/^\s*!ifdef allowToChangeInstallationDirectory\n\s*!error /m);
    expect(page).toMatch(/^\s*!insertmacro skipPageIfUpdated\n(\s*!define MUI_PAGE_CUSTOMFUNCTION_(SHOW|LEAVE) \w+\n)+\s*!insertmacro MUI_PAGE_DIRECTORY$/m);
    expect(page.match(/!insertmacro MUI_PAGE_DIRECTORY/g)).toHaveLength(1);
    // What the packer's script does only where the folder can be chosen, it still does: an install by hand makes the shortcuts anew.
    expect(page).toMatch(/!insertmacro MUI_PAGE_DIRECTORY[\s\S]*^\s*!define allowToChangeInstallationDirectory$/m);
  }, 30_000);

  // The installer adds the last part of the folder it is given as the usual one. That folder is one that cannot be, so that
  // nothing is made of it, and the program that only writes the uninstaller is not given it at all.
  it.each(BOTH)("adds the app's name to a folder the reader picks with Browse, so that the page shows where the app will go: %s", (_, update) => {
    expect(told(packing(update).nsis.include)).toMatch(/^!ifndef BUILD_UNINSTALLER\n\s*InstallDir "\?:\\\$\{APP_FILENAME\}"\n!endif$/m);
  }, 30_000);

  // Left as the installer has it, a drive by itself greys the button and says nothing.
  it.each(BOTH)("takes a whole drive as well, where the app gets a folder of its own as anywhere: %s", (_, update) => {
    expect(told(packing(update).nsis.include)).toMatch(/^AllowRootDirInstall true$/m);
  }, 30_000);

  // The page before it is passed over, and going back to it would end the installer.
  it.each(BOTH)("offers nothing to go back to on the folder page, which is the first the reader sees: %s", (_, update) => {
    const page = folderPage(told(packing(update).nsis.include));
    const shown = does(page, named(page, "SHOW"));
    expect(shown).toMatch(/GetDlgItem \$0 \$HWNDPARENT 3\n\s*EnableWindow \$0 0\n\s*ShowWindow \$0 \$\{SW_HIDE\}/);
  }, 30_000);

  // Left to the packer's script, the version that is installed would be taken away first, and only then would the new one fail.
  it.each(BOTH)("says that a folder cannot be written to when Install is pressed, and stays on the page: %s", (_, update) => {
    const page = folderPage(told(packing(update).nsis.include));
    const chosen = does(page, named(page, "LEAVE"));
    expect(chosen).toMatch(/Call ownFolder\n\s*Call whereTried\n\s*\$\{If\} \$0 != ""\n\s*MessageBox MB_OK\|MB_ICONEXCLAMATION "\$\(\^CantWrite\)\$INSTDIR[^\n]*\n\s*Pop \$INSTDIR\n\s*Abort\n/);
    // The trial is the thing itself: the folder is made and a file put in it.
    expect(does(page, "whereTried")).toMatch(/CreateDirectory "\$INSTDIR"[\s\S]*GetTempFileName \$0 "\$INSTDIR"[\s\S]*RMDir "\$2"/);
    // And the folder that was tried is the one the files go to.
    expect(chosen).toMatch(/StrCpy \$whereTo \$INSTDIR\n\s*Pop \$INSTDIR\n$/);
    expect(does(page, named(page, "PRE", "last"))).toMatch(/\$\{If\} \$whereTo != ""\n\s*StrCpy \$INSTDIR \$whereTo\n\s*\$\{Else\}\n\s*Call ownFolder\n/);
  }, 30_000);

  it.each(BOTH)("installs for whoever is signed in, which needs no administrator, and does not ask whom the app is for: %s", (_, update) => {
    const { nsis } = packing(update);
    expect(nsis.perMachine).toBe(false);
    expect(told(nsis.include)).toMatch(/^!macro customInstallMode\n\s*StrCpy \$isForceCurrentInstall "1"\n!macroend$/m);
  }, 30_000);

  // Taking the app away empties the folder it is in, and so does every new version before it puts its own files there.
  it.each(BOTH)("never puts the app in a folder that holds other things, a reader's documents say, but in one of its own inside: %s", (_, update) => {
    const rule = does(folderPage(told(packing(update).nsis.include)), "ownFolder");
    expect(rule).toMatch(/\$\{StrContains\} \$0 "\$\{APP_FILENAME\}" \$INSTDIR[\s\S]*\$\{DirState\} "\$INSTDIR" \$0[\s\S]*StrCpy \$INSTDIR "\$INSTDIR\\\$\{APP_FILENAME\}"/);
  }, 30_000);

  it("clears away the copy the whole installer keeps of itself, and leaves the small package's, from which the next one is pieced together", () => {
    const cleared = 'Delete "$LOCALAPPDATA\\${APP_INSTALLER_STORE_FILE}"';
    expect(told(packing().nsis.include)).toContain(cleared);
    expect(told(packing(true).nsis.include)).not.toContain(cleared);
  }, 30_000);
});
