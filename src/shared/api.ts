import type { Language } from "./i18n";
import type { Section } from "./sections";
import type { ReadingSummary } from "./readings";
import type { Translated, TranslatedPage, Translating, TranslationProgress } from "./translation";
import type { AddOutcome, AskInput, AskUpdate, CollectionSummary, CollectionView, DocRecord, DocSummary, Explained, ExportAs, ExportWhat, Finding, MapUpdate, Mine, Move, Note, NoteChange, NoteInput, OwnPicture, PaintingCard, PointId, Question, Remark, SearchHit, Standing, Stated, TopicsView, WrapUp, WrapUpSoFar } from "./types";

/** An AI the app can put questions to. */
export interface ProviderInfo {
  id: string;
  name: string;
  /** The one that answers. None is until the reader has chosen, unless there is only one. */
  chosen: boolean;
  /** The model the reader chose for it, by the AI's own name for it; null for whichever the AI answers with by itself. */
  model: string | null;
}

/** The models of one AI the reader may choose between. */
export interface Models {
  /** What answers while none is chosen, when that is known. */
  usual: string | null;
  /** Empty when the AI's program does not say what it has: then there is nothing to choose. */
  list: { id: string; name: string }[];
}

/** Whether an AI can be used on this computer, and if not, what the reader can do: get it, or sign in, in their browser alone or first in a window that opens, or with a command, or in an app of the AI's own. */
/** A site of a maker who has several that know nothing of each other's accounts, and what to type to sign in there. */
export interface Site {
  name: string;
  command: string;
}

export type Readiness = { state: "ready"; /** Where an account may be: whoever is signed in may be so at the wrong one. */ sites?: Site[] } | { state: "missing"; home: string; /** The program that is needed, where the AI has a desktop app that does not bring it. */ program?: string; /** Set when it is there, but too old to be asked. */ old?: true; /** What would be fetched, and from where, for one the app can have installed. */ install?: { program: string; from: string; megabytes: number } } | { state: "signed-out"; command: string; how: "browser" | "window"; sites?: Site[]; /** What its maker asks for besides an account, in words for the reader. */ needs?: string } | { state: "signed-out"; how: "app"; app: string };

/** A version newer than the one that runs: it waits for a restart, or, where it could not be put in place, has to be downloaded. */
export interface Update {
  version: string;
  how: "restart" | "download";
}

/** What the reader is reading: a document, or a collection of them. */
export interface Read {
  id: string;
  collection?: boolean;
  /** What the reader has before them as they speak, if it is known: the passage asked about, what was asked and what was answered. Its words are the likeliest to be said. */
  said?: string;
}

export interface SpeechStatus {
  /** Whether voice input can be used now. When false, the model below has to be downloaded first. */
  ready: boolean;
  /** Whether recognition keeps up with someone speaking, so that their words can be shown as they say them. */
  keepsUp: boolean;
  model: { name: string; bytes: number; source: string };
}

export interface SpeechProgress {
  received: number;
  total: number;
}

/** What the interface can ask of the app. The preload script exposes it as `window.app`. */
export interface AppApi {
  /** The menu asks for the list of keys. */
  keys: { onShow(cb: () => void): () => void };
  /** Shows everything in the window at this size, 1 being as usual. */
  whole: { scale(size: number): void };
  /** The language of the interface. The page shows all of it anew when another is chosen. */
  language: {
    /** The one it is in, and whether the reader chose it: until then it is the system's. */
    get(): Promise<{ now: Language; chosen: boolean }>;
    choose(to: Language): Promise<void>;
  };
  library: {
    /** The library folder, or null when none has been chosen. */
    root(): Promise<string | null>;
    /** The folder the app offers to make for the library, in the reader's own documents. */
    usual(): Promise<string>;
    /** Lets the reader choose the library folder, or, with `usual`, makes and takes the one the app offers. Null when they cancel. */
    choose(usual?: true): Promise<string | null>;
    list(): Promise<DocSummary[]>;
    /** Lets the reader pick a file and adds it. Null when they cancel. */
    add(): Promise<DocSummary | null>;
    /** Goes to a web address and adds the article, or the file, that is there. */
    addLink(address: string): Promise<DocSummary>;
    /** Keeps a painting to read about: the article about it when there is one, otherwise a sheet of what its museum says. */
    addPainting(painting: PaintingCard): Promise<DocSummary>;
    /** Adds the files the reader dropped on the window. */
    addDropped(files: File[]): Promise<AddOutcome>;
    /** The documents in which every word of `query` is found, in the title or in the text. */
    search(query: string): Promise<SearchHit[]>;
  };
  /** What the library's documents are about. The AI sorts them, once the reader has allowed it; the reader changes what they like, and that stays. */
  /** The library's folders, which are still called topics here and on the disk. */
  topics: {
    get(): Promise<TopicsView>;
    /** Whether the AI may sort: it is sent the title and the first words of each document. */
    allow(on: boolean): Promise<TopicsView>;
    /** Has the AI sort what is in no folder yet, a hundred documents at most; `left` says how many are still to go. With `again`, also what it left out before. */
    sort(again?: boolean): Promise<TopicsView>;
    /** Has the AI split a folder that it made into narrower ones. Rejects when it finds no good way to. */
    split(id: string): Promise<TopicsView>;
    /** Makes a folder of the reader's own, with nothing in it. Rejects when a folder in sight has that name. */
    create(name: string): Promise<TopicsView>;
    rename(id: string, name: string): Promise<TopicsView>;
    /** Puts all of a folder's documents in another. */
    merge(id: string, into: string): Promise<TopicsView>;
    /** Puts documents in a folder there is, in one of a name (made when there is none, and then the reader's own), or with null in none. */
    move(docIds: string[], to: { id: string } | { name: string } | null): Promise<TopicsView>;
    /** Removes a folder; its documents stay in the library, in no folder. */
    remove(id: string): Promise<TopicsView>;
    /** Gives a folder's books a colour (see covers.ts), or each one of its own. */
    setCover(id: string, cover: number): Promise<TopicsView>;
  };
  doc: {
    record(id: string): Promise<DocRecord>;
    bytes(id: string): Promise<Uint8Array>;
    /** Gives a document a new name, and returns the name as kept. */
    rename(id: string, title: string): Promise<string>;
    /** Gives a document's book a colour (see covers.ts); null leaves it to the app again. */
    setCover(id: string, cover: number | null): Promise<void>;
    /** Keeps a highlight or a remark of the reader's own, and returns it as kept. */
    addNote(id: string, note: NoteInput): Promise<Note>;
    /** Changes the reader's words on a note, its colour, or both, and returns the note as kept. */
    editNote(id: string, noteId: number, change: NoteChange): Promise<Note>;
    /** Has the AI set out what the reader wrote in a note, their words kept beside it. Gives the note as kept, or null when it is left as it was. */
    setOutNote(id: string, noteId: number, providerId: string): Promise<Note | null>;
    /**
     * Has the AI write up what the document's answered questions come to, and gives the text as kept; null while none is
     * answered, and when it was called off. It goes on when the document is left, and one that is on its way is waited
     * for, not asked for again. When it fails, the text there was stays.
     */
    wrapUp(id: string, providerId: string): Promise<WrapUp | null>;
    /**
     * The finished paragraphs of the text that is being written now, none when it has only begun: whoever opens the
     * document again waits for the whole of it with `wrapUp`. Null when none is being written.
     */
    wrappingUp(id: string): Promise<Stated[][] | null>;
    /** Calls off the text that is being written: nothing of it is kept, and the one there was stays. */
    stopWrapUp(id: string): Promise<void>;
    /** Calls `cb` with what there is of a text that is being written, whenever a paragraph of it is finished. Returns a function that stops listening. */
    onWrappingUp(cb: (far: WrapUpSoFar) => void): () => void;
    removeNote(id: string, noteId: number): Promise<void>;
    /** Puts back a note removed since the app was started, and returns it as kept: its number may be another. */
    restoreNote(id: string, noteId: number): Promise<Note>;
    /** Moves a document, with its questions and notes, to the system's Trash. A collection it is in keeps its place there, as missing. */
    remove(id: string): Promise<void>;
    /** The pages there is a picture of, for an AI to look at. */
    looks(id: string): Promise<number[]>;
    /** Keeps a picture of a page, a JPEG. */
    keepLook(id: string, page: number, picture: Uint8Array): Promise<void>;
    /** Keeps the reader's own wording of a question or of its answer in short, or a note on it; with an empty text, takes that away. */
    reword(id: string, point: PointId, change: Mine): Promise<void>;
    /** Puts the document's notebook on the clipboard, as Markdown, under its sections where they are known. */
    copyNotebook(id: string, sections?: readonly Section[]): Promise<void>;
    /** Saves what the reader made of a document as a file of its own, where they say. Gives the file's name, or null when they cancel. */
    export(id: string, what: ExportWhat, as: ExportAs, sections?: readonly Section[]): Promise<string | null>;
  };
  /** Collections: documents of the library that are asked about together. A collection names its documents; it holds no copy of them. */
  collection: {
    list(): Promise<CollectionSummary[]>;
    /** Makes a collection of at least two documents. With an empty `title` it is named after the first of them. */
    create(title: string, docIds: string[]): Promise<CollectionSummary>;
    /** A collection, with each of its documents as it is now. */
    get(id: string): Promise<CollectionView>;
    /** Gives a collection a new name, and returns the name as kept. */
    rename(id: string, title: string): Promise<string>;
    addDocs(id: string, docIds: string[]): Promise<CollectionView>;
    /** Takes the document numbered `n` out of a collection. The document itself is untouched. */
    removeDoc(id: string, n: number): Promise<CollectionView>;
    /** Saves the questions asked of a collection as a file of its own, as a document's export does. */
    export(id: string, what: ExportWhat, as: ExportAs): Promise<string | null>;
    /** Moves a collection, with its questions, to the system's Trash. Its documents are untouched. */
    remove(id: string): Promise<void>;
  };
  ask: {
    /** The reader has begun to write a question about a document (or, with `collection`, a collection): the AI is got ready for it. */
    prepare(docId: string, providerId: string, collection?: boolean): Promise<void>;
    start(input: AskInput): Promise<{ n: number }>;
    /** Stops the answer arriving for a document, or, with `collection`, for a collection. */
    stop(docId: string, collection?: boolean): Promise<void>;
    /** Takes question `n` away, with its follow-ups and answers, stopping its answer if that is still arriving. Returns the questions left. */
    remove(docId: string, n: number, collection?: boolean): Promise<Question[]>;
    /** Puts back a question removed since the app was started, and returns the questions as kept: its number may be another. */
    restore(docId: string, n: number, collection?: boolean): Promise<Question[]>;
    /** The number of the question being answered right now for a document (or, with `collection`, a collection), or null. */
    running(docId: string, collection?: boolean): Promise<number | null>;
    /**
     * Questions the reader could start on, suggested by the AI from the document: made the first time, kept
     * with the document, and given back as kept after that. Nothing is asked; the reader chooses.
     * With `collection`, `docId` names a collection, and the questions take its documents together.
     */
    suggest(docId: string, providerId: string, collection?: boolean): Promise<string[]>;
    /** Calls `cb` with the suggested questions there are so far, while they are being made. Returns a function that stops listening. */
    onSuggesting(cb: (made: { docId: string; collection: boolean; questions: string[] }) => void): () => void;
    /** Calls `cb` for every piece of every answer. Returns a function that stops listening. */
    onUpdate(cb: (u: AskUpdate) => void): () => void;
  };
  /** The pages of a document in the reader's language, made by the AI that answers their questions, a page at a time, and kept. */
  translate: {
    /** The language translations are made into: the interface's, until the reader chooses another. */
    language(): Promise<Language>;
    choose(to: Language): Promise<void>;
    /** The pages of a document kept in a language, by their numbers. */
    kept(docId: string, language: Language): Promise<Record<number, TranslatedPage>>;
    /**
     * The reader has come to a page: it is translated, unless it is kept, and from then on so are the pages after it, a few
     * at a time, before the reader comes to them: in the document they came to last, and in no other. `again`: though it is
     * kept; what is kept of it stays until the new page is whole. Nothing is stopped because the reader has gone elsewhere:
     * what was begun is finished and kept.
     */
    page(docId: string, page: number, language: Language, how?: { again?: boolean }): Promise<Translated>;
    /** Stops the pages of a document that are being translated, as for another language; none of them is kept. Each rejects with "Stopped.". */
    stop(docId: string): Promise<void>;
    /** Calls `cb` with the blocks of a page there are so far, while it is being translated. Returns a function that stops listening. */
    onTranslating(cb: (made: Translating) => void): () => void;
    /** Calls `cb` with how far a document is, whenever a page of it is begun or ends: also the pages nobody is at. Returns a function that stops listening. */
    onProgress(cb: (far: TranslationProgress) => void): () => void;
  };
  /** The reader explains a document in their own words, a question about its core at a time. */
  explain: {
    /** Keeps what the reader said, and gives the question with all that was said about it. After a check it begins a new go. */
    tell(docId: string, question: string, text: string): Promise<Explained>;
    /** What a listener who has not read the document asks now; null when it has nothing to ask, or was hushed. What it asks is kept. */
    listen(docId: string, question: string, providerId: string): Promise<string | null>;
    /** The reader goes on: what the listener was thinking over is dropped. */
    hush(docId: string): Promise<void>;
    /** Compares the last go with the document, and gives what came of it. One that is being compared already is waited for, and not compared twice. */
    check(docId: string, question: string, providerId: string): Promise<Finding[]>;
    /** The questions of a document that are being compared now: a check goes on when the document is left, and is waited for again when it is opened. */
    checking(docId: string): Promise<string[]>;
  };
  /** The map of a document's questions, or, with `collection`, a collection's: how deep each goes, and which answer it is about. */
  map: {
    /** Has the AI place the questions named, or, with null, all that have no place. How it goes is told to `onUpdate`. */
    place(docId: string, ids: PointId[] | null, providerId: string, collection?: boolean): Promise<void>;
    /** Puts a question where the reader says it belongs. The AI never changes that. */
    move(docId: string, id: PointId, move: Move, collection?: boolean): Promise<Standing>;
    /** Keeps what the reader said of an answer in their own words; with none, takes that away. */
    say(docId: string, id: PointId, text: string, collection?: boolean): Promise<void>;
    /** Has the AI hold what the reader said against the answer, and keeps what came of it; null when the words were changed meanwhile. */
    compare(docId: string, id: PointId, providerId: string, collection?: boolean): Promise<Remark | null>;
    /** Whether each question is placed once it is answered; with `on`, sets it. */
    auto(on?: boolean): Promise<boolean>;
    onUpdate(cb: (u: MapUpdate) => void): () => void;
  };
  providers: {
    list(): Promise<ProviderInfo[]>;
    check(id: string): Promise<Readiness>;
    models(id: string): Promise<Models>;
    /** Makes it the one that answers, from now on, with that model; null is its own choice, and without one its model stays as it was. */
    choose(id: string, model?: string | null): Promise<void>;
    /** Has the AI's own program sign the reader in. Resolves when that has ended, with how it then stands, and rejects with why it did not work. */
    signIn(id: string, site?: string): Promise<Readiness>;
    /** Has its program installed, in a window of the system's. Resolves once it is there, with how it then stands. */
    install(id: string): Promise<Readiness>;
    /** Ends the waiting for either. */
    stopSignIn(id: string): Promise<void>;
  };
  /** Voice input. Recognition runs on this computer; the model comes with the app. Where it is missing it is fetched once, when the reader asks for it. */
  speech: {
    status(): Promise<SpeechStatus>;
    /** Downloads the speech model. Resolves when it is ready to use. */
    download(): Promise<void>;
    /** Calls `cb` as the download advances. Returns a function that stops listening. */
    onProgress(cb: (p: SpeechProgress) => void): () => void;
    /** Asks the system to let the app use the microphone. False when the reader, or the system, says no. */
    allowMicrophone(): Promise<boolean>;
    /**
     * Turns a recording (one channel, 16 kHz) into text. `about` is what is being read: its names and terms are then recognised far better.
     * With `sofar` the recording is still being made: the text is what can be made out so far, "" when that is nothing yet, and gives way to a recording a reader waits for.
     */
    transcribe(samples: Float32Array, about?: Read, sofar?: boolean): Promise<string>;
  };
  /** The reader's own pictures, which take their turn with the paintings on the library's ground. */
  pictures: {
    list(): Promise<OwnPicture[]>;
    /** The picture itself, as a data address. */
    get(id: string): Promise<string>;
    /** Keeps a picture, given as a JPEG's data address, under the name of its file. */
    add(file: string, picture: string): Promise<OwnPicture>;
    /** A phone's picture (HEIC), which the page cannot open, as a JPEG's data address. */
    convert(file: File): Promise<string>;
    /** Moves the app's copy to the system's Trash. The reader's own file is not touched. */
    remove(id: string): Promise<void>;
  };
  /** The pictures of the paintings the app comes with, each as a data address. */
  paintings: {
    /** The small one, a JPEG: for the ground's squares and for the gallery. */
    small(key: string): Promise<string>;
    /** The large one, a WebP: for the painting brought up, or opened in the gallery. */
    large(key: string): Promise<string>;
  };
  updates: {
    /** The newer version there is, or null. */
    state(): Promise<Update | null>;
    /** Restarts into it, or opens the page it can be downloaded from. */
    get(): Promise<void>;
    onChange(cb: (u: Update) => void): () => void;
  };
  reading: {
    /** Tells that these pages of a document have been before the reader long enough to count as read. */
    read(id: string, pages: readonly number[]): Promise<void>;
    /** What has been read so far, day by day. */
    summary(): Promise<ReadingSummary>;
    /** Saves a picture of it, a PNG, where the reader says. Resolves to the file's name, or to null when they said nowhere. */
    savePicture(png: Uint8Array): Promise<string | null>;
  };
  outside: {
    /** Opens a painting's page at the museum it is in, in the reader's own browser. Rejects any other address. */
    open(address: string): Promise<void>;
    /** Opens an address that a page of a document links to, in the reader's own browser. Rejects one that the page does not link to. */
    follow(id: string, page: number, address: string): Promise<void>;
    /** Puts text on the system's clipboard. */
    copy(text: string): Promise<void>;
    /** Shows the file that was exported last where it lies, in the system's own window of files. */
    showSaved(): Promise<void>;
  };
}

/** How a call travels between the two processes: errors are carried as text so their message arrives intact. */
export type Reply<T> = { ok: true; value: T } | { ok: false; error: string };

export const CHANNELS = [
  "language:get",
  "language:choose",
  "library:root",
  "library:usual",
  "library:choose",
  "library:list",
  "library:add",
  "library:addLink",
  "library:addPainting",
  "library:addDropped",
  "library:search",
  "topics:get",
  "topics:allow",
  "topics:sort",
  "topics:split",
  "topics:create",
  "topics:rename",
  "topics:merge",
  "topics:move",
  "topics:remove",
  "topics:setCover",
  "doc:record",
  "doc:bytes",
  "doc:rename",
  "doc:setCover",
  "doc:addNote",
  "doc:editNote",
  "doc:remove",
  "doc:removeNote",
  "doc:restoreNote",
  "doc:setOutNote",
  "doc:wrapUp",
  "doc:wrappingUp",
  "doc:stopWrapUp",
  "doc:looks",
  "doc:keepLook",
  "doc:reword",
  "doc:copyNotebook",
  "doc:export",
  "collection:list",
  "collection:create",
  "collection:get",
  "collection:rename",
  "collection:addDocs",
  "collection:removeDoc",
  "collection:remove",
  "collection:export",
  "ask:prepare",
  "ask:start",
  "ask:stop",
  "ask:remove",
  "ask:restore",
  "ask:running",
  "ask:suggest",
  "translate:language",
  "translate:choose",
  "translate:kept",
  "translate:page",
  "translate:stop",
  "explain:tell",
  "explain:listen",
  "explain:hush",
  "explain:check",
  "explain:checking",
  "map:place",
  "map:move",
  "map:say",
  "map:compare",
  "map:auto",
  "providers:list",
  "providers:check",
  "providers:models",
  "providers:choose",
  "providers:signIn",
  "providers:install",
  "providers:stopSignIn",
  "speech:status",
  "speech:download",
  "speech:allowMicrophone",
  "speech:transcribe",
  "pictures:list",
  "pictures:get",
  "pictures:add",
  "pictures:convert",
  "pictures:remove",
  "paintings:small",
  "paintings:large",
  "updates:state",
  "updates:get",
  "reading:read",
  "reading:summary",
  "reading:savePicture",
  "outside:open",
  "outside:follow",
  "outside:copy",
  "outside:showSaved",
] as const;
export type Channel = (typeof CHANNELS)[number];
export const ASK_UPDATE = "ask:update";
export const SUGGESTING = "ask:suggesting";
export const TRANSLATING = "translate:translating";
export const TRANSLATION_PROGRESS = "translate:progress";
export const WRAPPING_UP = "doc:wrapping";
/** Sent when the menu asks for the list of keys. */
export const SHOW_KEYS = "keys:show";
export const MAP_UPDATE = "map:update";
export const UPDATE = "updates:change";
export const SPEECH_PROGRESS = "speech:progress";
