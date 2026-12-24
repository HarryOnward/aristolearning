# Developing Aristolearning

## Run and test

Node 22.13 or newer.

```sh
npm install
npm run dev
npm test           # unit tests (Vitest)
npm run e2e        # builds the app and drives it (Playwright); uses a stand-in AI
npm run typecheck
node scripts/make-icons.mjs   # makes the icon files again after build/icon.svg or build/icon-small.svg has changed (on a Mac)
```

Another AI that has a program for the command line is one more description like `src/core/providers/gemini.ts` (how to put a question, how to read its output, how one signs in) and a line in `providers()` in `src/main/index.ts`; one in `src/core/providers/install.ts` says how its program is installed.

The core (`src/core`) has no Electron imports and holds the library, the record, PDF text extraction, the conversion of other formats (`src/core/convert`), the AI providers and the ask service. `src/main` connects it to the window and to the hidden windows that read web pages and print (`press.ts`, which runs `src/extract` in them), `src/preload` exposes one typed API (`src/shared/api.ts`), and `src/renderer` is the React interface.

These environment variables exist for tests and are ignored in a packaged app: `READING_APP_LIBRARY` (library folder), `READING_APP_DOCUMENTS` (the folder in which the app offers to make one), `READING_APP_PICK` (the file that "Add file" picks), `READING_APP_PROVIDER=fake` (answer without an AI; `fakes` offers all seven to choose between, each in one of the states an AI can be in), `READING_APP_CLAUDE` (a program to run in place of `claude`), `READING_APP_SPEECH=fake` (voice input without a speech model), `READING_APP_MODELS` (a folder that already holds the speech model), `READING_APP_CLIPBOARD` (a file that "Copy as Markdown" writes to in place of the clipboard), `READING_APP_TRASH` (a folder that a deleted document or collection goes to in place of the Trash), `READING_APP_SAVE` (a folder that "Export" saves to without asking), `READING_APP_OUTSIDE` (a file that addresses to be opened in the browser are written to), `READING_APP_LANGUAGE` (the system's language), `READING_APP_WINDOW` (a file told what would be run in a window of the system's, in place of opening one), `READING_APP_UPDATE` (a newer version to say there is, as `{"version":"0.2.0","how":"restart"}`) and `READING_APP_BACKGROUND=1` (run out of sight; the tests set it, so a test run takes neither the screen nor the keyboard).

`tests/e2e/voice-real.spec.ts` checks real recognition and is skipped unless the model is on disk: run it with `READING_APP_MODELS=<folder> npx playwright test tests/e2e/voice-real.spec.ts` (macOS only; it makes its test speech with `say`; with `READING_E2E_APP`, see below, the folder may be `app`: the model that came with the app).

`READING_E2E_APP=<…>/Resources/app.asar npm run e2e` drives the app as it was packed, in place of the one just built.

## New versions

```sh
npm version minor     # or patch: sets the number, commits it and tags it
git push --follow-tags
```

GitHub then tests and packs both apps (`.github/workflows/release.yml`) and puts them in a draft release. Read it, try the apps, and publish it: only then do readers get it. To try the packing without a release, run the workflow by hand from the Actions page.

The app looks for a newer version as it opens and every six hours, fetches it in the background and says so in the library's corner. It is put in place at "Restart", or when the app is next quit. Where the system will not let it be put in place, the corner leads to the download page.

`npm run pack:mac` and `npm run pack:win` pack the apps here, into `dist/`; what goes in is in `electron-builder.config.mjs`, and packing stops if anything else would. Each makes two packages. The whole one (about 330 MB) is for whoever installs the app: the speech model is in it, so nothing more has to be fetched. The small one (`.zip` for a Mac, `-update.exe` for Windows; about 165 MB) is without the model, and is what `latest*.yml` leads the apps that are out to: they keep the model they came with. The model is fetched once into `build/models` and checked (`scripts/models.mjs`). The Windows app can be packed on a Mac once Microsoft's C++ runtime is in `build/windows-runtime` (`scripts/windows-runtime.mjs` says where it comes from).

Signing:

- **Mac.** Without a certificate from Apple, a Mac refuses to open the app when it has been downloaded, until its owner allows it in System Settings, and does not let it replace itself with a new version. With one, put these in the repository's secrets, and the workflow signs the app and has Apple check it: `MAC_CERTIFICATE` (the "Developer ID Application" certificate as a .p12 file, in base64), `MAC_CERTIFICATE_PASSWORD`, `APPLE_API_KEY` (the text of the .p8 file), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`.
- **Windows.** The app is not signed. Windows says that it does not know it before it is installed; "More info", then "Run anyway" goes on. New versions are put in place all the same.

`appId` and the address under `publish` must not change once a version is out: the versions that are out find the next one by them.
