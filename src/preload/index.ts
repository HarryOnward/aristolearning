import { contextBridge, ipcRenderer, webFrame, webUtils } from "electron";
import { ASK_UPDATE, MAP_UPDATE, SHOW_KEYS, SUGGESTING, SPEECH_PROGRESS, UPDATE, type AppApi, type Channel, type Reply, type SpeechProgress, type Update } from "../shared/api";
import { TRANSLATING, TRANSLATION_PROGRESS, WRAPPING_UP } from "../shared/api";
import type { Translating, TranslationProgress } from "../shared/translation";
import type { AskUpdate, MapUpdate, WrapUpSoFar } from "../shared/types";

async function call<T>(channel: Channel, ...args: unknown[]): Promise<T> {
  const reply = (await ipcRenderer.invoke(channel, ...args)) as Reply<T>;
  if (!reply.ok) throw new Error(reply.error);
  return reply.value;
}

const api: AppApi = {
  keys: {
    onShow: (cb) => {
      const listener = () => cb();
      ipcRenderer.on(SHOW_KEYS, listener);
      return () => void ipcRenderer.removeListener(SHOW_KEYS, listener);
    },
  },
  whole: { scale: (size) => webFrame.setZoomFactor(size) },
  language: { get: () => call("language:get"), choose: (to) => call("language:choose", to) },
  library: {
    root: () => call("library:root"),
    usual: () => call("library:usual"),
    choose: (usual) => call("library:choose", usual),
    list: () => call("library:list"),
    add: () => call("library:add"),
    addLink: (address) => call("library:addLink", address),
    addPainting: (painting) => call("library:addPainting", painting),
    search: (query) => call("library:search", query),
    // Where a dropped file is on disk can only be asked here; the page itself is never told.
    addDropped: (files) => call("library:addDropped", files.map((f) => webUtils.getPathForFile(f))),
  },
  topics: {
    get: () => call("topics:get"),
    allow: (on) => call("topics:allow", on),
    sort: (again) => call("topics:sort", again),
    split: (id) => call("topics:split", id),
    create: (name) => call("topics:create", name),
    rename: (id, name) => call("topics:rename", id, name),
    merge: (id, into) => call("topics:merge", id, into),
    move: (docIds, to) => call("topics:move", docIds, to),
    remove: (id) => call("topics:remove", id),
    setCover: (id, cover) => call("topics:setCover", id, cover),
  },
  doc: {
    record: (id) => call("doc:record", id),
    bytes: (id) => call("doc:bytes", id),
    rename: (id, title) => call("doc:rename", id, title),
    setCover: (id, cover) => call("doc:setCover", id, cover),
    addNote: (id, note) => call("doc:addNote", id, note),
    editNote: (id, noteId, change) => call("doc:editNote", id, noteId, change),
    removeNote: (id, noteId) => call("doc:removeNote", id, noteId),
    restoreNote: (id, noteId) => call("doc:restoreNote", id, noteId),
    setOutNote: (id, noteId, providerId) => call("doc:setOutNote", id, noteId, providerId),
    wrapUp: (id, providerId) => call("doc:wrapUp", id, providerId),
    wrappingUp: (id) => call("doc:wrappingUp", id),
    stopWrapUp: (id) => call("doc:stopWrapUp", id),
    onWrappingUp: (cb) => {
      const listener = (_event: unknown, far: WrapUpSoFar) => cb(far);
      ipcRenderer.on(WRAPPING_UP, listener);
      return () => void ipcRenderer.removeListener(WRAPPING_UP, listener);
    },
    remove: (id) => call("doc:remove", id),
    looks: (id) => call("doc:looks", id),
    keepLook: (id, page, picture) => call("doc:keepLook", id, page, picture),
    reword: (id, point, change) => call("doc:reword", id, point, change),
    copyNotebook: (id, sections) => call("doc:copyNotebook", id, sections),
    export: (id, what, as, sections) => call("doc:export", id, what, as, sections),
  },
  collection: {
    list: () => call("collection:list"),
    create: (title, docIds) => call("collection:create", title, docIds),
    get: (id) => call("collection:get", id),
    rename: (id, title) => call("collection:rename", id, title),
    addDocs: (id, docIds) => call("collection:addDocs", id, docIds),
    removeDoc: (id, n) => call("collection:removeDoc", id, n),
    remove: (id) => call("collection:remove", id),
    export: (id, what, as) => call("collection:export", id, what, as),
  },
  ask: {
    prepare: (docId, providerId, collection) => call("ask:prepare", docId, providerId, collection === true),
    start: (input) => call("ask:start", input),
    stop: (docId, collection) => call("ask:stop", docId, collection === true),
    remove: (docId, n, collection) => call("ask:remove", docId, n, collection === true),
    restore: (docId, n, collection) => call("ask:restore", docId, n, collection === true),
    running: (docId, collection) => call("ask:running", docId, collection === true),
    suggest: (docId, providerId, collection) => call("ask:suggest", docId, providerId, collection === true),
    onSuggesting: (cb) => {
      const listener = (_event: unknown, made: Parameters<typeof cb>[0]) => cb(made);
      ipcRenderer.on(SUGGESTING, listener);
      return () => void ipcRenderer.removeListener(SUGGESTING, listener);
    },
    onUpdate: (cb) => {
      const listener = (_event: unknown, update: AskUpdate) => cb(update);
      ipcRenderer.on(ASK_UPDATE, listener);
      return () => void ipcRenderer.removeListener(ASK_UPDATE, listener);
    },
  },
  translate: {
    language: () => call("translate:language"),
    choose: (to) => call("translate:choose", to),
    kept: (docId, language) => call("translate:kept", docId, language),
    page: (docId, page, language, how) => call("translate:page", docId, page, language, how),
    stop: (docId) => call("translate:stop", docId),
    onTranslating: (cb) => {
      const listener = (_event: unknown, made: Translating) => cb(made);
      ipcRenderer.on(TRANSLATING, listener);
      return () => void ipcRenderer.removeListener(TRANSLATING, listener);
    },
    onProgress: (cb) => {
      const listener = (_event: unknown, far: TranslationProgress) => cb(far);
      ipcRenderer.on(TRANSLATION_PROGRESS, listener);
      return () => void ipcRenderer.removeListener(TRANSLATION_PROGRESS, listener);
    },
  },
  explain: {
    tell: (docId, question, text) => call("explain:tell", docId, question, text),
    listen: (docId, question, providerId) => call("explain:listen", docId, question, providerId),
    hush: (docId) => call("explain:hush", docId),
    check: (docId, question, providerId) => call("explain:check", docId, question, providerId),
    checking: (docId) => call("explain:checking", docId),
  },
  map: {
    place: (docId, ids, providerId, collection) => call("map:place", docId, ids, providerId, collection === true),
    move: (docId, id, move, collection) => call("map:move", docId, id, move, collection === true),
    say: (docId, id, text, collection) => call("map:say", docId, id, text, collection === true),
    compare: (docId, id, providerId, collection) => call("map:compare", docId, id, providerId, collection === true),
    auto: (on) => call("map:auto", on),
    onUpdate: (cb) => {
      const listener = (_event: unknown, update: MapUpdate) => cb(update);
      ipcRenderer.on(MAP_UPDATE, listener);
      return () => void ipcRenderer.removeListener(MAP_UPDATE, listener);
    },
  },
  providers: {
    list: () => call("providers:list"),
    check: (id) => call("providers:check", id),
    models: (id) => call("providers:models", id),
    choose: (id, model) => call("providers:choose", id, model),
    signIn: (id, site) => call("providers:signIn", id, site),
    install: (id) => call("providers:install", id),
    stopSignIn: (id) => call("providers:stopSignIn", id),
  },
  speech: {
    status: () => call("speech:status"),
    download: () => call("speech:download"),
    onProgress: (cb) => {
      const listener = (_event: unknown, progress: SpeechProgress) => cb(progress);
      ipcRenderer.on(SPEECH_PROGRESS, listener);
      return () => void ipcRenderer.removeListener(SPEECH_PROGRESS, listener);
    },
    allowMicrophone: () => call("speech:allowMicrophone"),
    transcribe: (samples, about, sofar) => call("speech:transcribe", samples, about, sofar),
  },
  pictures: {
    list: () => call("pictures:list"),
    get: (id) => call("pictures:get", id),
    add: (file, picture) => call("pictures:add", file, picture),
    convert: (file) => call("pictures:convert", webUtils.getPathForFile(file)),
    remove: (id) => call("pictures:remove", id),
  },
  paintings: {
    small: (key) => call("paintings:small", key),
    large: (key) => call("paintings:large", key),
  },
  updates: {
    state: () => call("updates:state"),
    get: () => call("updates:get"),
    onChange: (cb) => {
      const listener = (_e: unknown, u: Update) => cb(u);
      ipcRenderer.on(UPDATE, listener);
      return () => void ipcRenderer.removeListener(UPDATE, listener);
    },
  },
  reading: {
    read: (id, pages) => call("reading:read", id, pages),
    summary: () => call("reading:summary"),
    savePicture: (png) => call("reading:savePicture", png),
  },
  outside: {
    open: (address) => call("outside:open", address),
    follow: (id, page, address) => call("outside:follow", id, page, address),
    copy: (text) => call("outside:copy", text),
    showSaved: () => call("outside:showSaved"),
  },
};

contextBridge.exposeInMainWorld("app", api);
