import { vi } from "vitest";
import type { AppApi } from "../../../src/shared/api";
import type { SpeechProgress } from "../../../src/shared/api";
import type { Translating, TranslationProgress } from "../../../src/shared/translation";
import type { AskUpdate, MapUpdate, WrapUpSoFar } from "../../../src/shared/types";

/** A stand-in for `window.app`. Every method is a spy; `push` plays an answer update to the interface, and `pushTranslating` the blocks there are of a page being translated, `pushProgress` how far a document's translating is, `pushWrapUp` the paragraphs there are of a text that is being written. */
export function stubApp() {
  const listeners = new Set<(u: AskUpdate) => void>();
  const maps = new Set<(u: MapUpdate) => void>();
  const downloads = new Set<(p: SpeechProgress) => void>();
  const translating = new Set<(made: Translating) => void>();
  const progress = new Set<(far: TranslationProgress) => void>();
  const wrapping = new Set<(far: WrapUpSoFar) => void>();
  const app = {
    keys: { onShow: vi.fn<AppApi["keys"]["onShow"]>(() => () => {}) },
    whole: { scale: vi.fn() },
    language: { get: vi.fn<AppApi["language"]["get"]>(async () => ({ now: "en", chosen: true })), choose: vi.fn<AppApi["language"]["choose"]>(async () => {}) },
    library: {
      root: vi.fn<AppApi["library"]["root"]>(async () => "/lib"),
      choose: vi.fn<AppApi["library"]["choose"]>(async () => "/lib"),
      usual: vi.fn<AppApi["library"]["usual"]>(async () => "/Users/ada/Documents/Aristolearning"),
      list: vi.fn<AppApi["library"]["list"]>(async () => []),
      add: vi.fn<AppApi["library"]["add"]>(async () => null),
      addPainting: vi.fn<AppApi["library"]["addPainting"]>(async (p) => ({ id: "painting", title: p.title, added: "2026-12-19T10:00:00.000Z", questions: 0, pages: 1, url: p.read ?? p.page })),
      addLink: vi.fn<AppApi["library"]["addLink"]>(async (url) => ({ id: "link", title: "A page", added: "2026-12-19T10:00:00.000Z", questions: 0, pages: 3, url })),
      addDropped: vi.fn<AppApi["library"]["addDropped"]>(async () => ({ added: [], problems: [] })),
      search: vi.fn<AppApi["library"]["search"]>(async () => []),
    },
    topics: {
      get: vi.fn<AppApi["topics"]["get"]>(async () => ({ on: null, topics: [], left: 0 })),
      allow: vi.fn<AppApi["topics"]["allow"]>(async (on) => ({ on, topics: [], left: 0 })),
      sort: vi.fn<AppApi["topics"]["sort"]>(async () => ({ on: true, topics: [], left: 0 })),
      split: vi.fn<AppApi["topics"]["split"]>(async () => ({ on: true, topics: [], left: 0 })),
      create: vi.fn<AppApi["topics"]["create"]>(async () => ({ on: true, topics: [], left: 0 })),
      rename: vi.fn<AppApi["topics"]["rename"]>(async () => ({ on: true, topics: [], left: 0 })),
      merge: vi.fn<AppApi["topics"]["merge"]>(async () => ({ on: true, topics: [], left: 0 })),
      setCover: vi.fn<AppApi["topics"]["setCover"]>(async () => ({ on: true, topics: [], left: 0 })),
      move: vi.fn<AppApi["topics"]["move"]>(async () => ({ on: true, topics: [], left: 0 })),
      remove: vi.fn<AppApi["topics"]["remove"]>(async () => ({ on: true, topics: [], left: 0 })),
    },
    doc: {
      record: vi.fn<AppApi["doc"]["record"]>(),
      bytes: vi.fn<AppApi["doc"]["bytes"]>(async () => new Uint8Array()),
      rename: vi.fn<AppApi["doc"]["rename"]>(async (_id, title) => title),
      setCover: vi.fn<AppApi["doc"]["setCover"]>(async () => {}),
      addNote: vi.fn<AppApi["doc"]["addNote"]>(async (_id, note) => ({ id: 1, ...note, made: "2026-12-18T10:00:00.000Z" })),
      editNote: vi.fn<AppApi["doc"]["editNote"]>(async (_id, noteId, change) => ({ id: noteId, anchor: null, boxes: [], text: change.text ?? "", made: "2026-12-18T10:00:00.000Z" })),
      remove: vi.fn<AppApi["doc"]["remove"]>(async () => {}),
      looks: vi.fn<AppApi["doc"]["looks"]>(async () => []),
      keepLook: vi.fn<AppApi["doc"]["keepLook"]>(async () => {}),
      reword: vi.fn<AppApi["doc"]["reword"]>(async () => {}),
      copyNotebook: vi.fn<AppApi["doc"]["copyNotebook"]>(async () => {}),
      export: vi.fn<AppApi["doc"]["export"]>(async () => "Doc, notes.pdf"),
      removeNote: vi.fn<AppApi["doc"]["removeNote"]>(async () => {}),
      restoreNote: vi.fn<AppApi["doc"]["restoreNote"]>(),
      setOutNote: vi.fn<AppApi["doc"]["setOutNote"]>(async () => null),
      wrapUp: vi.fn<AppApi["doc"]["wrapUp"]>(async () => null),
      wrappingUp: vi.fn<AppApi["doc"]["wrappingUp"]>(async () => null),
      stopWrapUp: vi.fn<AppApi["doc"]["stopWrapUp"]>(async () => {}),
      onWrappingUp: vi.fn<AppApi["doc"]["onWrappingUp"]>((cb) => {
        wrapping.add(cb);
        return () => void wrapping.delete(cb);
      }),
    },
    collection: {
      list: vi.fn<AppApi["collection"]["list"]>(async () => []),
      create: vi.fn<AppApi["collection"]["create"]>(async (title, docIds) => ({ id: "c1", title: title || "A collection", added: "2026-12-19T10:00:00.000Z", docs: docIds.length, books: docIds, questions: 0 })),
      get: vi.fn<AppApi["collection"]["get"]>(),
      rename: vi.fn<AppApi["collection"]["rename"]>(async (_id, title) => title),
      addDocs: vi.fn<AppApi["collection"]["addDocs"]>(),
      removeDoc: vi.fn<AppApi["collection"]["removeDoc"]>(),
      remove: vi.fn<AppApi["collection"]["remove"]>(async () => {}),
      export: vi.fn<AppApi["collection"]["export"]>(async () => null),
    },
    ask: {
      prepare: vi.fn<AppApi["ask"]["prepare"]>(async () => {}),
      start: vi.fn<AppApi["ask"]["start"]>(async () => ({ n: 1 })),
      stop: vi.fn<AppApi["ask"]["stop"]>(async () => {}),
      remove: vi.fn<AppApi["ask"]["remove"]>(async () => []),
      restore: vi.fn<AppApi["ask"]["restore"]>(async () => []),
      running: vi.fn<AppApi["ask"]["running"]>(async () => null),
      suggest: vi.fn<AppApi["ask"]["suggest"]>(async () => ["What is this document about?", "What is its main claim?"]),
      onSuggesting: vi.fn<AppApi["ask"]["onSuggesting"]>(() => () => {}),
      onUpdate: vi.fn<AppApi["ask"]["onUpdate"]>((cb) => {
        listeners.add(cb);
        return () => void listeners.delete(cb);
      }),
    },
    translate: {
      language: vi.fn<AppApi["translate"]["language"]>(async () => "en"),
      choose: vi.fn<AppApi["translate"]["choose"]>(async () => {}),
      kept: vi.fn<AppApi["translate"]["kept"]>(async () => ({})),
      page: vi.fn<AppApi["translate"]["page"]>(async () => ({ state: "none" })),
      stop: vi.fn<AppApi["translate"]["stop"]>(async () => {}),
      onProgress: vi.fn<AppApi["translate"]["onProgress"]>((cb) => {
        progress.add(cb);
        return () => void progress.delete(cb);
      }),
      onTranslating: vi.fn<AppApi["translate"]["onTranslating"]>((cb) => {
        translating.add(cb);
        return () => void translating.delete(cb);
      }),
    },
    explain: {
      tell: vi.fn<AppApi["explain"]["tell"]>(async (_id, question, text) => ({ question, goes: [{ begun: "2026-12-20T10:00:00.000Z", said: [{ by: "reader", text }] }] })),
      listen: vi.fn<AppApi["explain"]["listen"]>(async () => null),
      hush: vi.fn<AppApi["explain"]["hush"]>(async () => {}),
      check: vi.fn<AppApi["explain"]["check"]>(async () => [{ is: "clear", title: "The whole of it" }]),
      checking: vi.fn<AppApi["explain"]["checking"]>(async () => []),
    },
    map: {
      place: vi.fn<AppApi["map"]["place"]>(async () => {}),
      move: vi.fn<AppApi["map"]["move"]>(async (_id, _point, move) => ({ ...move, by: "reader" as const })),
      say: vi.fn<AppApi["map"]["say"]>(async () => {}),
      compare: vi.fn<AppApi["map"]["compare"]>(async () => ({ is: "fits" })),
      auto: vi.fn<AppApi["map"]["auto"]>(async (on) => on ?? true),
      onUpdate: vi.fn<AppApi["map"]["onUpdate"]>((cb) => {
        maps.add(cb);
        return () => void maps.delete(cb);
      }),
    },
    providers: {
      list: vi.fn<AppApi["providers"]["list"]>(async () => [{ id: "fake", name: "Fake", chosen: true, model: null }]),
      check: vi.fn<AppApi["providers"]["check"]>(async () => ({ state: "ready" })),
      models: vi.fn<AppApi["providers"]["models"]>(async () => ({ usual: null, list: [] })),
      choose: vi.fn<AppApi["providers"]["choose"]>(async () => {}),
      signIn: vi.fn<AppApi["providers"]["signIn"]>(async () => ({ state: "ready" })),
      install: vi.fn<AppApi["providers"]["install"]>(async () => ({ state: "ready" })),
      stopSignIn: vi.fn<AppApi["providers"]["stopSignIn"]>(async () => {}),
    },
    pictures: {
      list: vi.fn<AppApi["pictures"]["list"]>(async () => []),
      get: vi.fn<AppApi["pictures"]["get"]>(async (id) => `data:image/jpeg;base64,${id}`),
      add: vi.fn<AppApi["pictures"]["add"]>(async (name) => ({ id: `id of ${name}`, name: name.replace(/\.\w+$/, "") })),
      convert: vi.fn<AppApi["pictures"]["convert"]>(async () => "data:image/jpeg;base64,converted"),
      remove: vi.fn<AppApi["pictures"]["remove"]>(async () => {}),
    },
    paintings: {
      small: vi.fn<AppApi["paintings"]["small"]>(async (key) => `data:image/jpeg;base64,${key}`),
      large: vi.fn<AppApi["paintings"]["large"]>(async (key) => `data:image/webp;base64,${key}`),
    },
    updates: {
      state: vi.fn<AppApi["updates"]["state"]>(async () => null),
      get: vi.fn<AppApi["updates"]["get"]>(async () => {}),
      onChange: vi.fn<AppApi["updates"]["onChange"]>(() => () => {}),
    },
    reading: {
      read: vi.fn<AppApi["reading"]["read"]>(async () => {}),
      summary: vi.fn<AppApi["reading"]["summary"]>(async () => ({ today: "2026-12-24", days: [], words: 0, chars: 0, documents: 0, questions: 0 })),
      savePicture: vi.fn<AppApi["reading"]["savePicture"]>(async () => "Aristolearning, 2026-12-24.png"),
    },
    outside: {
      open: vi.fn<AppApi["outside"]["open"]>(async () => {}),
      follow: vi.fn<AppApi["outside"]["follow"]>(async () => {}),
      copy: vi.fn<AppApi["outside"]["copy"]>(async () => {}),
      showSaved: vi.fn<AppApi["outside"]["showSaved"]>(async () => {}),
    },
    speech: {
      status: vi.fn<AppApi["speech"]["status"]>(async () => ({ ready: true, keepsUp: true, model: { name: "Whisper large-v3-turbo", bytes: 1_087_527_940, source: "huggingface.co" } })),
      download: vi.fn<AppApi["speech"]["download"]>(async () => {}),
      onProgress: vi.fn<AppApi["speech"]["onProgress"]>((cb) => {
        downloads.add(cb);
        return () => void downloads.delete(cb);
      }),
      allowMicrophone: vi.fn<AppApi["speech"]["allowMicrophone"]>(async () => true),
      transcribe: vi.fn<AppApi["speech"]["transcribe"]>(async () => "What does this mean?"),
    },
  } satisfies AppApi;
  window.app = app;
  return { app, push: (u: AskUpdate) => listeners.forEach((l) => l(u)), listeners, pushMap: (u: MapUpdate) => maps.forEach((l) => l(u)), pushDownload: (p: SpeechProgress) => downloads.forEach((l) => l(p)), pushTranslating: (made: Translating) => translating.forEach((l) => l(made)), pushProgress: (far: TranslationProgress) => progress.forEach((l) => l(far)), pushWrapUp: (far: WrapUpSoFar) => wrapping.forEach((l) => l(far)) };
}
