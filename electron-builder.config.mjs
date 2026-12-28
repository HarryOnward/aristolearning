import { listPackage } from "@electron/asar";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { MODELS_DIR, MODEL_FILES } from "./scripts/models.mjs";
import { RUNTIME, RUNTIME_DIR } from "./scripts/windows-runtime.mjs";

/**
 * How the app is packed for a reader to download.
 *
 * `appId` is how a Mac and Windows know that a new version is the same app: it must never change once a version is out.
 * So with `publish`: every version that is out looks for the next one there.
 *
 * With an Apple certificate (CSC_LINK and CSC_KEY_PASSWORD, or CSC_NAME), the Mac app is signed for good; with APPLE_API_KEY,
 * APPLE_API_KEY_ID and APPLE_API_ISSUER as well, Apple also checks it. Without, it is signed only for itself, which is
 * enough to try it: a Mac warns of it when downloaded, and will not let it put a new version in its own place.
 */
// GitHub hands over a secret that is not there as an empty text, and electron-builder takes that for the path of a certificate.
for (const name of ["CSC_LINK", "CSC_KEY_PASSWORD", "CSC_NAME"]) if (!process.env[name]) delete process.env[name];
const signed = Boolean(process.env.CSC_LINK || process.env.CSC_NAME);
// Apple's tool wants the key in a file; where it is handed over as text, it is put in one for as long as the packing takes.
if (signed && process.env.APPLE_API_KEY_TEXT && !process.env.APPLE_API_KEY) {
  process.env.APPLE_API_KEY = join(mkdtempSync(join(tmpdir(), "apple-")), "key.p8");
  writeFileSync(process.env.APPLE_API_KEY, process.env.APPLE_API_KEY_TEXT, { mode: 0o600 });
}
const checked = signed && Boolean(process.env.APPLE_API_KEY);

/** Packed as the next version of an app that is out, which has the speech model already (see scripts/pack.mjs). */
const update = Boolean(process.env.PACK_UPDATE);

/** What speech recognition runs on, for each system. */
const SPEECH = "node_modules/onnxruntime-node/bin/napi-v6";

/**
 * The pictures of the paintings the app comes with: a small one and a large one of each painting in the list, and
 * nothing else (see scripts/paintings.mjs). A new version brings them too, since the versions that are out have none.
 */
const PAINTINGS_DIR = "paintings";
const PAINTING_FILES = JSON.parse(readFileSync("src/shared/paintings.json", "utf8")).flatMap(({ key }) => [`small/${key}.jpg`, `large/${key}.webp`]);
/** The files under a folder, each as it is called from there, with its size. */
const filesIn = (dir) => new Map(existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).map((f) => [relative(dir, f).replaceAll("\\", "/"), statSync(f).size]) : []);

/** All that may be in the app. Anything else is a file of ours, or of whoever packs it, that a reader should not be sent. */
const MAY_HOLD = new Set(["out", "node_modules", "package.json", "LICENSE"]);
function checkContents({ appOutDir, packager, electronPlatformName }) {
  const resources = electronPlatformName === "darwin" ? join(appOutDir, `${packager.appInfo.productFilename}.app`, "Contents", "Resources") : join(appOutDir, "resources");
  const strange = [...new Set(listPackage(join(resources, "app.asar"), {}).map((f) => f.split(/[\\/]/)[1]))].filter((f) => !MAY_HOLD.has(f));
  if (strange.length) throw new Error(`The app would carry what it should not: ${strange.join(", ")}`);
  const without = electronPlatformName === "win32" ? RUNTIME.filter((f) => !existsSync(join(resources, "app.asar.unpacked", SPEECH, "win32/x64", f))) : [];
  if (without.length) throw new Error(`Speech recognition would not start on a new Windows without ${without.join(", ")}: see scripts/windows-runtime.mjs.`);
  const there = filesIn(join(resources, "models"));
  const due = update ? new Map() : MODEL_FILES;
  const wrong = [...new Set([...there.keys(), ...due.keys()])].filter((f) => there.get(f) !== due.get(f));
  if (wrong.length) throw new Error(`These model files are missing, damaged or not to be packed: ${wrong.join(", ")}`);
  const [packed, made] = [filesIn(join(resources, "paintings")), filesIn(PAINTINGS_DIR)];
  const amiss = [...new Set([...packed.keys(), ...PAINTING_FILES])].filter((f) => !PAINTING_FILES.includes(f) || !packed.get(f) || packed.get(f) !== made.get(f));
  if (amiss.length) throw new Error(`These pictures of the paintings are missing, damaged or not to be packed: ${amiss.join(", ")}`);
  const native = readdirSync(join(resources, "app.asar.unpacked", SPEECH));
  if (native.join() !== electronPlatformName) throw new Error(`Speech recognition is packed for ${native.join(", ") || "no system"}, not for ${electronPlatformName}.`);
}

/**
 * What goes into the app. The speech library brings what it runs on for every system; each app gets its own.
 * The whole list is given for each system: a list there with nothing but exclusions would take in this whole folder.
 */
const files = (system, arch) => [
  "out/**",
  "package.json",
  "LICENSE",
  // Only used to fetch, at install time, what the package has already.
  "!node_modules/{adm-zip,global-agent,roarr,serialize-error,matcher,semver-compare,detect-node,boolean,es6-error,type-fest,json-stringify-safe,sprintf-js,globalthis,define-properties}/**",
  "!node_modules/onnxruntime-node/{script,lib}/**",
  "!**/*.{map,d.ts,md}",
  `!${SPEECH}/!(${system})/**`,
  `!${SPEECH}/${system}/!(${arch})/**`,
];

export default {
  appId: "app.aristolearning",
  productName: "Aristolearning",
  copyright: "Copyright © 2026 The Aristolearning authors",
  directories: { output: "dist", buildResources: "build" },
  extraResources: [
    { from: "THIRD-PARTY-LICENCES.txt", to: "THIRD-PARTY-LICENCES.txt" },
    { from: PAINTINGS_DIR, to: "paintings", filter: PAINTING_FILES },
    ...(update ? [] : [{ from: MODELS_DIR, to: "models", filter: [...MODEL_FILES.keys()] }]),
  ],
  asarUnpack: ["node_modules/onnxruntime-node/bin/**"],
  npmRebuild: false,
  afterPack: checkContents,
  publish: { provider: "github", owner: "HarryOnward", repo: "aristolearning" },
  mac: {
    category: "public.app-category.education",
    icon: "build/icon.icns",
    // Speech recognition has nothing to run on in a Mac with an Intel chip, so there is no app for one yet.
    target: [{ target: update ? "zip" : "dmg", arch: "arm64" }],
    files: files("darwin", "arm64"),
    artifactName: "Aristolearning-mac-${arch}.${ext}",
    // They are not programs. The app's own signature covers them.
    signIgnore: ["/Contents/Resources/models/", "/Contents/Resources/paintings/"],
    identity: signed ? undefined : "-",
    hardenedRuntime: signed,
    notarize: checked,
    entitlements: "build/entitlements.mac.plist",
    entitlementsInherit: "build/entitlements.mac.plist",
    extendInfo: { NSMicrophoneUsageDescription: "What you say is turned into text on this computer." },
  },
  win: {
    icon: "build/icon.ico",
    target: [{ target: "nsis", arch: "x64" }],
    files: files("win32", "x64"),
    // Beside what needs it: Electron does not let Windows look for it beside the app itself.
    extraResources: [{ from: RUNTIME_DIR, to: `app.asar.unpacked/${SPEECH}/win32/x64`, filter: RUNTIME }],
    artifactName: `Aristolearning-windows-\${arch}${update ? "-update" : ""}.\${ext}`,
  },
  dmg: { writeUpdateInfo: false },
  // The reader is asked where the app is to go, and nothing else: it is installed for whoever is signed in, which needs no
  // administrator, and in a folder that is the app's alone. A new version goes where the app already is, and asks nothing.
  // The page that asks is shown by build/where.nsh, so the packer's own (allowToChangeInstallationDirectory) stays off.
  nsis: { oneClick: false, perMachine: false, deleteAppDataOnUninstall: false, include: update ? "build/where.nsh" : "build/installer.nsh", ...(update ? {} : { differentialPackage: false }) },
};
