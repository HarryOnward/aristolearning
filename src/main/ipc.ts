import { mkdir, mkdtemp, readFile, rmdir, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { AskService } from "../core/ask";
import { Collections } from "../core/collections";
import { ExplainService } from "../core/explain";
import { exportHtml, exportMarkdown, exportName, type Exported } from "../core/export";
import { PlaceService } from "../core/place";
import { Readings } from "../core/reading-log";
import { SuggestService, type Suggesting } from "../core/suggest";
import { TranslateService } from "../core/translate";
import { TRANSLATING, TRANSLATION_PROGRESS, WRAPPING_UP } from "../shared/api";
import type { Translating, TranslationProgress } from "../shared/translation";
import { isLanguage, language, speak, type Language } from "../shared/i18n";
import { lettersOf, readerAsksIn } from "../shared/language";
import { isCover } from "../shared/covers";
import { TopicService } from "../core/topics";
import { TidyService } from "../core/tidy";
import { WrapUpService } from "../core/wrap-up";
import { Importer } from "../core/convert/importer";
import type { Press } from "../core/convert/press";
import { Library } from "../core/library";
import { linksOn } from "../core/pdf-text";
import type { SigningIn } from "../core/providers/sign-in";
import type { Provider } from "../core/providers/types";
import { loadRecord, locked } from "../core/record";
import { isModel, loadSettings, saveSettings } from "../core/settings";
import { bringModel, downloadModel, modelBytes, modelDir, modelReady, type FetchFile, type SpeechModel } from "../core/speech/model";
import { remembered, strangeness, told, wordsIn, type Strange } from "../core/speech/terms";
import { SAMPLE_RATE, SILENCE, loudest, type Transcriber } from "../core/speech/transcriber";
import { ASK_UPDATE, MAP_UPDATE, SUGGESTING, SPEECH_PROGRESS, type AppApi, type Channel, type ProviderInfo, type Readiness, type Reply, type SpeechProgress, type SpeechStatus, type Update } from "../shared/api";
import { asPainting, museumPage } from "../core/convert/painting";
import { PageLooks } from "../core/looks";
import { Paintings, forgetFetched } from "../core/paintings";
import { Pictures } from "../core/pictures";
import { binName } from "../shared/bin";
import { isHighlightColor } from "../shared/notes";
import { GROUND } from "../shared/map";
import { dayOf } from "../shared/readings";
import type { AddOutcome, AskInput, AskUpdate, Box, ExportAs, Level, MapUpdate, Mine, Move, NoteChange, NoteInput, Place, PointId, TopicsView, WrapUpSoFar } from "../shared/types";
import type { Section } from "../shared/sections";

/** The parts of Electron the app's services need, so this file stays free of Electron itself. */
export interface Host {
  handle(channel: Channel, fn: (...args: unknown[]) => Promise<Reply<unknown>>): void;
  send(channel: typeof TRANSLATING, made: Translating): void;
  send(channel: typeof TRANSLATION_PROGRESS, far: TranslationProgress): void;
  send(channel: typeof ASK_UPDATE, update: AskUpdate): void;
  send(channel: typeof MAP_UPDATE, update: MapUpdate): void;
  send(channel: typeof SUGGESTING, made: Suggesting): void;
  send(channel: typeof WRAPPING_UP, far: WrapUpSoFar): void;
  send(channel: typeof SPEECH_PROGRESS, progress: SpeechProgress): void;
  /** Asks the system for the microphone, showing its own prompt the first time. */
  allowMicrophone(): Promise<boolean>;
  pickFolder(): Promise<string | null>;
  pickFile(): Promise<string | null>;
  /** Sets what has no pages of its own in pages. */
  press: Press;
  /** Puts text on the system's clipboard. */
  copy(text: string): void;
  /** Asks the reader where to save a file, offering a name for it. Null when they cancel. */
  save(name: string, as: ExportAs | "png"): Promise<string | null>;
  /** Shows a file where it lies, in the system's own window of files. */
  show(path: string): void;
  /** Moves a file or folder to the system's Trash, from where it can be put back. */
  trash(path: string): Promise<void>;
  /** Has the system open a picture the page cannot, and gives it as a JPEG. Rejects where the system cannot either. */
  toJpeg(path: string): Promise<Uint8Array>;
  /** Opens a web address in the reader's own browser. */
  openOutside(url: string): Promise<void>;
  /** Brings the app back in front of the browser the reader was sent to. */
  comeBack?(): void;
  /** What the app shows outside its page, such as its menu, is put in that language. */
  speaks?(to: Language): void;
  /** The newer version there is, and how to restart into it. */
  updates: { state(): Update | null; restart(): Promise<void> };
}

/** Where the app is downloaded from. */
export const DOWNLOADS = "https://aristolearning.app/#get";

/** What voice input runs on. */
export interface SpeechSetup {
  /** The folder models are kept in. */
  root: string;
  /** The folder of the model the app came with, where it came with it. */
  came?: string | null;
  model: SpeechModel;
  /** False for an engine that needs no downloaded model. */
  needsModel: boolean;
  fetchFile: FetchFile;
  engine: Transcriber;
}

export interface Services {
  stopAll(): Promise<void>;
}

const NO_LIBRARY = "Choose a library folder first.";
/** How every PNG file begins. */
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];


const MIN_SPEECH = 0.3 * SAMPLE_RATE;
const MAX_SPEECH = 300 * SAMPLE_RATE;

function asSound(v: unknown): Float32Array {
  if (!(v instanceof Float32Array)) throw new Error("That recording could not be understood by the app.");
  if (v.length > MAX_SPEECH) throw new Error("That recording is too long. Keep it under five minutes.");
  return v;
}

function asSpeech(v: unknown): Float32Array {
  const sound = asSound(v);
  if (sound.length < MIN_SPEECH) throw new Error("That was too short to hear. Speak a little longer and try again.");
  return sound;
}

const unit = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 1;
const pageNumber = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1;
const isPlace = (v: unknown): v is Place => pageNumber((v as Partial<Place> | null)?.page) && unit((v as Place).y);
const areBoxes = (v: unknown): v is Box[] => Array.isArray(v) && v.length <= 2000 && v.every((b: Partial<Box> | null) => b && pageNumber(b.page) && unit(b.x) && unit(b.y) && unit(b.w) && unit(b.h) && b.x + b.w <= 1.001 && b.y + b.h <= 1.001);
/** The boxes with nothing else that may have come along with them. */
const bare = (boxes: Box[]): Box[] => boxes.map((b) => ({ page: b.page, x: b.x, y: b.y, w: b.w, h: b.h }));

const isPointId = (v: unknown): v is PointId => typeof v === "string" && /^[1-9]\d{0,5}(\.[1-9]\d{0,5})?$/.test(v);

function asMove(v: unknown): Move {
  const m = v as { same?: unknown; level?: unknown; under?: unknown } | null;
  if (m?.same === true) return { same: true };
  if (!m || !Number.isInteger(m.level) || (m.level as number) < 0 || (m.level as number) > GROUND || !(m.under === null || isPointId(m.under))) throw new Error("That place could not be understood by the app.");
  return { level: m.level as Level, under: m.under };
}

function asInput(v: unknown): AskInput {
  const i = v as Partial<AskInput> | null;
  const anchor = i?.anchor ?? null;
  const anchorOk = anchor === null || (Number.isInteger(anchor.page) && anchor.page >= 1 && typeof anchor.quote === "string");
  const placeOk = (i?.boxes === undefined || areBoxes(i.boxes)) && (i?.at === undefined || isPlace(i.at));
  const nOk = i?.n === null || (Number.isInteger(i?.n) && (i?.n as number) >= 1);
  if (!i || typeof i.docId !== "string" || typeof i.question !== "string" || typeof i.providerId !== "string" || !anchorOk || !placeOk || !nOk || (i.about !== undefined && !isPointId(i.about))) {
    throw new Error("That question could not be understood by the app.");
  }
  return { docId: i.docId, n: i.n as number | null, anchor, ...(i.boxes ? { boxes: bare(i.boxes) } : {}), ...(i.at ? { at: { page: i.at.page, y: i.at.y } } : {}), question: i.question, providerId: i.providerId, ...(i.collection === true ? { collection: true } : {}), ...(i.suggested === true ? { suggested: true } : {}), ...(i.about && i.n !== null ? { about: i.about } : {}) };
}

const NOTE_UNCLEAR = "That note could not be understood by the app.";
const MAX_NOTE = 20_000;

function asNote(v: unknown): NoteInput {
  const i = v as Partial<NoteInput> | null;
  const anchor = i?.anchor ?? null;
  const anchorOk = anchor === null || (pageNumber(anchor.page) && typeof anchor.quote === "string" && anchor.quote.length <= 20_000);
  const boxes = i?.boxes;
  const colorOk = i?.color === undefined || isHighlightColor(i.color);
  if (!i || typeof i.text !== "string" || i.text.length > MAX_NOTE || !anchorOk || !areBoxes(boxes) || !colorOk || !(i.nth === undefined || (Number.isInteger(i.nth) && i.nth >= 0)) || !(i.at === undefined || isPlace(i.at))) throw new Error(NOTE_UNCLEAR);
  return { anchor: anchor && { page: anchor.page, quote: anchor.quote }, boxes: bare(boxes), text: i.text, ...(i.color ? { color: i.color } : {}), ...(i.nth ? { nth: i.nth } : {}), ...(i.at ? { at: { page: i.at.page, y: i.at.y } } : {}) };
}

function asMine(v: unknown): Mine {
  const m = v as Partial<Mine> | null;
  const kept = (["question", "gist", "note"] as const).filter((k) => m?.[k] !== undefined);
  if (!m || typeof m !== "object" || !kept.every((k) => typeof m[k] === "string" && m[k].length <= MAX_NOTE)) throw new Error(NOTE_UNCLEAR);
  return Object.fromEntries(kept.map((k) => [k, m[k]]));
}

/** The document's sections, as the page has found them; none when it says nothing of them. */
function asSections(v: unknown): Section[] {
  if (v === undefined) return [];
  const ok = Array.isArray(v) && v.length <= 2000 && v.every((s: Partial<Section> | null) => s && typeof s.title === "string" && s.title.length <= 1000 && (s.x === undefined || unit(s.x)) && isPlace(s));
  if (!ok) throw new Error(NOTE_UNCLEAR);
  return (v as Section[]).map(({ title, page, y, x }) => ({ title, page, y, ...(x === undefined ? {} : { x }) }));
}

function asChange(v: unknown): NoteChange {
  const c = v as Partial<NoteChange> | null;
  const textOk = c?.text === undefined || (typeof c.text === "string" && c.text.length <= MAX_NOTE);
  const colorOk = c?.color === undefined || isHighlightColor(c.color);
  if (!c || typeof c !== "object" || !textOk || !colorOk) throw new Error(NOTE_UNCLEAR);
  return { ...(c.text !== undefined ? { text: c.text } : {}), ...(c.color ? { color: c.color } : {}) };
}

/** A document, the question the reader is explaining, and a text. */
function asWords(...v: unknown[]): [string, string, string] {
  const [docId, question, text] = v;
  if (typeof docId !== "string" || typeof question !== "string" || !question.trim() || question.length > 1000 || typeof text !== "string" || text.length > MAX_NOTE) throw new Error("That could not be understood by the app.");
  return [docId, question, text];
}

const NO_COLOUR = "The app does not have that colour.";
const TOPIC_UNCLEAR = "That folder could not be understood by the app.";
const COLLECTION_UNCLEAR = "That collection could not be understood by the app.";

/** How many documents go into a collection at one request. A whole folder can be ticked at one press, so a reader can meet this. */
const MOST_COLLECTED = 200;
/** How many documents are moved at one request: more than a library is likely to hold. */
const MOST_MOVED = 5000;

function asDocIds(v: unknown): string[] {
  if (!Array.isArray(v) || !v.every((id) => typeof id === "string")) throw new Error(COLLECTION_UNCLEAR);
  if (v.length > MOST_COLLECTED) throw new Error(`No more than ${MOST_COLLECTED} documents go into a collection at once.`);
  return v as string[];
}

/** Whether a folder is another one or lies in it, as the system this runs on takes folders' names: on Windows, capitals and small letters are one. */
export function liesIn(folder: string, other: string, path: Pick<typeof import("node:path"), "relative" | "isAbsolute" | "sep"> = { relative, isAbsolute, sep }): boolean {
  const from = path.relative(other, folder);
  return from === "" || (from !== ".." && !from.startsWith(`..${path.sep}`) && !path.isAbsolute(from));
}

/** Connects the interface's calls to the library, the records and the ask service. */
export async function startServices(host: Host, opts: { settingsFile: string; /** The folder of the paintings' pictures the app comes with. */ paintings: string; /** Where pictures of documents' pages are kept. */ looksRoot: string; libraryRoot: string | null; usualRoot: string; /** The folder the app itself is in. A new version, and taking the app away, empty all of it. */ ownFolder?: string; /** The language the system is in: the interface's, until the reader chooses. */ system?: Language; providers: Record<string, Provider>; speech: SpeechSetup; /** What time it is: the system's, unless a test says. */ now?: () => Date }): Promise<Services> {
  const { speech } = opts;
  // Where this fails, on a full disk say, the reader is offered the download, which says what is wrong.
  const brought = speech.came ? bringModel(speech.came, speech.root, speech.model).catch((e) => console.error("The speech model could not be put in place:", e)) : Promise.resolve();
  const speechReady = async () => !speech.needsModel || (await brought.then(() => modelReady(speech.root, speech.model)));
  let downloading: Promise<void> | null = null;

  const looks = new PageLooks(opts.looksRoot);
  let lib: Library | null = null;
  let importer: Importer | null = null;
  let cols: Collections | null = null;
  let ask: AskService | null = null;
  let suggest: SuggestService | null = null;
  let translate: TranslateService | null = null;
  let map: PlaceService | null = null;
  let explain: ExplainService | null = null;
  let tidy: TidyService | null = null;
  let wrapUps: WrapUpService | null = null;
  let topics: TopicService | null = null;
  let readings: Readings | null = null;
  const now = opts.now ?? (() => new Date());
  const open = (root: string) => {
    lib = new Library(root);
    importer = new Importer(lib, host.press);
    cols = new Collections(lib);
    ask = new AskService(lib, opts.providers, () => new Date(), (id) => looks.of(id));
    suggest = new SuggestService(lib, opts.providers, () => new Date(), (made) => host.send(SUGGESTING, made), () => readerAsksIn(asks, undefined, language()));
    translate = new TranslateService(lib, opts.providers, () => new Date(), (made) => host.send(TRANSLATING, made), (far) => host.send(TRANSLATION_PROGRESS, far));
    map = new PlaceService(lib, opts.providers);
    explain = new ExplainService(lib, opts.providers, () => new Date());
    tidy = new TidyService(lib, opts.providers);
    wrapUps = new WrapUpService(lib, opts.providers, () => new Date(), (far) => host.send(WRAPPING_UP, far));
    topics = new TopicService(lib, opts.providers);
    readings = new Readings(lib, cols);
  };
  /** The file saved last. The page never says a path: it can only ask for this one to be shown. */
  let savedLast: string | null = null;
  /** Saves what the reader made of a document or a collection where they say. */
  const exported = async (read: () => Promise<Exported>, what: unknown, as: unknown, sections: Section[] = []): Promise<string | null> => {
    if ((what !== "notes" && what !== "highlights" && what !== "summary") || (as !== "pdf" && as !== "markdown")) throw new Error("That is not something that can be exported.");
    const file = await host.save(exportName((await read()).title, what, as), as);
    if (!file) return null;
    const rec = await read(); // as it is now: the reader may have taken a while to choose
    await writeFile(file, as === "pdf" ? await host.press.print(exportHtml(rec, what, sections)) : exportMarkdown(rec, what, sections));
    savedLast = file;
    return basename(file);
  };
  /** The sign-ins that are going on, by the AI. */
  const signing = new Map<string, SigningIn>();
  /** Waits for what the reader does outside the app, one thing at a time for each AI, and tells how the AI then stands. */
  const outside = async (ai: Provider, begin: () => SigningIn): Promise<Readiness> => {
    signing.get(ai.id)?.stop();
    const run = begin();
    signing.set(ai.id, run);
    try {
      await run.done;
    } finally {
      if (signing.get(ai.id) === run) signing.delete(ai.id);
    }
    return ai.check();
  };
  const stopAll = async () => {
    signing.forEach((s) => s.stop());
    tidy?.stopAll();
    wrapUps?.stopAll();
    await Promise.all([ask?.stopAll(), suggest?.stopAll(), translate?.stopAll(), map?.stopAll(), explain?.stopAll(), topics?.stopAll()]);
  };
  const settings = await loadSettings(opts.settingsFile);
  let placing = settings.placeQuestions;
  let answering = settings.provider;
  let models = settings.models;
  for (const p of Object.values(opts.providers)) p.use(models[p.id] ?? null);
  let sorting = settings.sortTopics;
  let chosen = settings.language;
  let translateTo = settings.translateTo;
  speak(chosen ?? opts.system ?? "en");
  host.speaks?.(language());
  let asks = settings.asks;
  /** So much of what was asked and answered is looked at for its words: the latest of it. */
  const SAID = 20_000;
  /** How well the speech model knows a word, read once from the vocabulary that comes with it. Without one, as before a model is there, every plain word may be one to tell. */
  let known: Strange | undefined;
  const strange = async (): Promise<Strange | undefined> =>
    (known ??= await readFile(join(modelDir(speech.root, speech.model), "tokenizer.json"), "utf8").then(
      (json) => strangeness((JSON.parse(json) as { model: { vocab: Record<string, number> } }).model.vocab),
      () => undefined,
    ));
  /**
   * The names and terms of what is being read, after those of what the reader has asked and been answered about it: first what
   * is before them now, then the rest, the latest first. They only help recognition, so it goes on without them when they cannot be had.
   */
  const termsOf = remembered();
  const wordsOf = async (about: unknown): Promise<string[]> => {
    const { id, collection, said } = Object(about) as { id?: unknown; collection?: unknown; said?: unknown };
    if (!lib || !cols || typeof id !== "string") return [];
    try {
      const how = await strange();
      const view = collection === true ? await cols.view(id) : null;
      const ids = view ? view.sources.filter((s) => !s.removed && !s.missing).map((s) => s.id) : [id];
      const docs = await Promise.all(ids.map((d) => library().text(d)));
      const asked = (view ?? (await loadRecord(library().dir(id)))).questions.flatMap((q) => [q.anchor?.quote ?? "", ...q.turns.flatMap((turn) => [turn.question, turn.answer])]);
      return told(wordsIn([...asked, typeof said === "string" ? said : ""].join("\n").slice(-SAID), how), termsOf(docs.map((d) => d.title), docs.flatMap((d) => d.pages), how));
    } catch {
      return [];
    }
  };
  const theProvider = (id: unknown): Provider => {
    if (typeof id !== "string" || !Object.hasOwn(opts.providers, id)) throw new Error("The app does not know that AI.");
    return opts.providers[id]!;
  };
  const root = opts.libraryRoot ?? settings.libraryRoot;
  if (root) open(root);

  // The app's own and not the library's: they are there before a library is chosen, and whichever is.
  const pictures = new Pictures(join(dirname(opts.settingsFile), "pictures"));
  const paintings = new Paintings(opts.paintings);
  // Nothing waits on this and nothing is lost where it fails: the next start tries again.
  await forgetFetched(join(dirname(opts.settingsFile), "paintings")).catch(() => undefined);
  const toldOfMap = (u: MapUpdate) => host.send(MAP_UPDATE, u);
  const library = (): Library => {
    if (!lib) throw new Error(NO_LIBRARY);
    return lib;
  };
  const adding = (): Importer => {
    if (!importer) throw new Error(NO_LIBRARY);
    return importer;
  };
  const explaining = (): ExplainService => {
    if (!explain) throw new Error(NO_LIBRARY);
    return explain;
  };
  const theTopics = (): TopicService => {
    if (!topics) throw new Error(NO_LIBRARY);
    return topics;
  };
  const topicsNow = async (): Promise<TopicsView> => ({ on: sorting, ...(topics ? await topics.view() : { topics: [], left: 0 }) });
  /** Who sorts: the AI that answers. Nothing is sent to it before the reader has allowed that. */
  const sorter = (): string => {
    if (sorting !== true) throw new Error("AI sorting is switched off.");
    const ids = Object.keys(opts.providers);
    return answering ?? (ids.length === 1 ? ids[0]! : "");
  };
  /** Who translates: the AI that answers the reader's questions. */
  const translator = (): string => {
    const ids = Object.keys(opts.providers);
    const id = answering ?? (ids.length === 1 ? ids[0]! : null);
    if (!id) throw new Error("No AI has been chosen yet.");
    return id;
  };
  const collections = (): Collections => {
    if (!cols) throw new Error(NO_LIBRARY);
    return cols;
  };
  const theReadings = (): Readings => {
    if (!readings) throw new Error(NO_LIBRARY);
    return readings;
  };

  /** Moves a folder to the Trash, once nothing is being written in it. */
  const toTrash = (what: string, dir: string) =>
    locked(dir, () => host.trash(dir)).catch((e: unknown) => {
      throw new Error(`The ${what} could not be moved to the ${binName(process.platform === "win32")}: ${e instanceof Error ? e.message : String(e)}`);
    });

  const api: { [C in Channel]: (...args: unknown[]) => Promise<unknown> } = {
    "language:get": async () => ({ now: language(), chosen: chosen !== null }),
    "language:choose": async (to) => {
      if (!isLanguage(to)) throw new Error("The app does not know that language.");
      // What they last asked in says nothing any more of the language things are to be written for them in.
      await saveSettings(opts.settingsFile, { language: to, asks: null });
      [chosen, asks] = [to, null];
      speak(to);
      host.speaks?.(to);
    },
    "library:root": async () => lib?.root ?? null,
    "library:usual": async () => opts.usualRoot,
    "library:choose": async (usual) => {
      const chosen = usual === true ? opts.usualRoot : await host.pickFolder();
      if (!chosen) return null;
      // Said now, not when a new version has taken the reader's documents away with the app it replaces.
      if (opts.ownFolder && liesIn(chosen, opts.ownFolder)) throw new Error(`${chosen} is in the folder of the app itself, which is emptied with every new version. Choose another folder.`);
      if (usual === true) await mkdir(chosen, { recursive: true });
      // Said now, not when the first document cannot be added.
      const trial = await mkdtemp(join(chosen, ".trial-")).catch(() => null);
      if (!trial) throw new Error(`Nothing can be saved in ${chosen}. Choose another folder.`);
      await rmdir(trial);
      await stopAll();
      await saveSettings(opts.settingsFile, { libraryRoot: chosen });
      open(chosen);
      return chosen;
    },
    "library:list": async () => (lib ? lib.list() : []),
    "library:add": async () => {
      const a = adding();
      const picked = await host.pickFile();
      return picked ? a.file(picked, new Date()) : null;
    },
    "library:addLink": async (address) => adding().link(typeof address === "string" ? address : "", new Date()),
    "library:addPainting": async (given) => {
      const painting = asPainting(given);
      if (!painting) throw new Error("That is not a painting the app can keep.");
      return adding().painting(painting, new Date());
    },
    "library:addDropped": async (paths) => {
      const a = adding();
      if (!Array.isArray(paths) || paths.length > 200 || !paths.every((p) => typeof p === "string")) throw new Error("Those files could not be understood by the app.");
      const out: AddOutcome = { added: [], problems: [] };
      let lost = 0;
      for (const path of paths as string[]) {
        // A dropped item with no place on disk (something dragged out of a web page, say) has an empty path.
        if (!path) lost++;
        else await a.file(path, new Date()).then((doc) => out.added.push(doc), (e: unknown) => out.problems.push(e instanceof Error ? e.message : String(e)));
      }
      if (lost > 0) out.problems.push(lost === 1 ? "One of the files could not be found where it was dropped from." : `${lost} of the files could not be found where they were dropped from.`);
      return out;
    },
    "library:search": async (query) => {
      const wanted = typeof query === "string" ? query.slice(0, 200) : "";
      return (await Promise.all([library().search(wanted), collections().search(wanted)])).flat();
    },
    "topics:get": topicsNow,
    "topics:allow": async (on) => {
      if (typeof on !== "boolean") throw new Error(TOPIC_UNCLEAR);
      await saveSettings(opts.settingsFile, { sortTopics: on });
      sorting = on;
      return topicsNow();
    },
    "topics:sort": async (again) => {
      await theTopics().sort(sorter(), again === true);
      return topicsNow();
    },
    "topics:split": async (id) => {
      await theTopics().split(String(id), sorter());
      return topicsNow();
    },
    "topics:create": async (name) => {
      if (typeof name !== "string") throw new Error(TOPIC_UNCLEAR);
      await theTopics().create(name, sorting === true);
      return topicsNow();
    },
    "topics:rename": async (id, name) => {
      if (typeof id !== "string" || typeof name !== "string") throw new Error(TOPIC_UNCLEAR);
      await theTopics().rename(id, name, sorting === true);
      return topicsNow();
    },
    "topics:merge": async (id, into) => {
      if (typeof id !== "string" || typeof into !== "string") throw new Error(TOPIC_UNCLEAR);
      await theTopics().merge(id, into, sorting === true);
      return topicsNow();
    },
    "topics:move": async (docIds, to) => {
      if (!Array.isArray(docIds) || docIds.length === 0 || docIds.length > MOST_MOVED || !docIds.every((id) => typeof id === "string")) throw new Error(TOPIC_UNCLEAR);
      // Into a folder there is, into one of a name, or (null) into none.
      const under = (to !== null && typeof to === "object" ? to : {}) as { id?: unknown; name?: unknown };
      const place = typeof under.id === "string" ? { id: under.id } : typeof under.name === "string" ? { name: under.name } : null;
      if (!place && to !== null) throw new Error(TOPIC_UNCLEAR);
      await theTopics().move(docIds as string[], place, sorting === true);
      return topicsNow();
    },
    "topics:remove": async (id) => {
      if (typeof id !== "string") throw new Error(TOPIC_UNCLEAR);
      await theTopics().remove(id);
      return topicsNow();
    },
    "topics:setCover": async (id, cover) => {
      if (typeof id !== "string") throw new Error(TOPIC_UNCLEAR);
      if (!isCover(cover)) throw new Error(NO_COLOUR);
      await theTopics().setCover(id, cover);
      return topicsNow();
    },
    "doc:setCover": async (id, cover) => {
      if (cover !== null && !isCover(cover)) throw new Error(NO_COLOUR);
      await library().setCover(String(id), cover);
    },
    "doc:rename": async (id, title) => library().rename(String(id), typeof title === "string" ? title : ""),
    "doc:addNote": async (id, note) => library().addNote(String(id), asNote(note), new Date()),
    "doc:editNote": async (id, noteId, change) => {
      if (!Number.isInteger(noteId)) throw new Error(NOTE_UNCLEAR);
      return library().editNote(String(id), noteId as number, asChange(change));
    },
    "doc:remove": async (id) => {
      const lib = library();
      if (typeof id !== "string") throw new Error("That document could not be understood by the app.");
      const dir = await lib.existing(id);
      await Promise.all([ask?.stop(id), suggest?.stop(id), translate?.stop(id), wrapUps?.stop(id), explaining().hush(id)]);
      await toTrash("document", dir);
      await looks.forget(id).catch(() => {});
    },
    "doc:looks": async (id) => (await looks.of(String(id))).pages,
    "doc:keepLook": async (id, page, picture) => {
      if (!(picture instanceof Uint8Array)) throw new Error("That is not a picture of a page.");
      await library().existing(String(id));
      await looks.keep(String(id), Number(page), picture);
    },
    "doc:reword": async (id, point, change) => {
      if (!isPointId(point)) throw new Error(NOTE_UNCLEAR);
      return library().reword(String(id), point, asMine(change));
    },
    "doc:copyNotebook": async (id, sections) => host.copy(await library().notebook(String(id), asSections(sections))),
    "doc:export": async (id, what, as, sections) => exported(() => loadRecord(library().dir(String(id))), what, as, asSections(sections)),
    "collection:export": async (id, what, as) => exported(() => collections().view(String(id)), what, as),
    "doc:setOutNote": async (id, noteId, providerId) => {
      if (!Number.isInteger(noteId) || typeof providerId !== "string") throw new Error(NOTE_UNCLEAR);
      library();
      return tidy!.setOut(String(id), noteId as number, providerId);
    },
    "doc:wrapUp": async (id, providerId) => {
      if (typeof id !== "string" || typeof providerId !== "string") throw new Error("That request could not be understood by the app.");
      library();
      return wrapUps!.write(id, providerId);
    },
    "doc:wrappingUp": async (id) => (library(), wrapUps!.writing(String(id))),
    "doc:stopWrapUp": async (id) => (library(), wrapUps!.stop(String(id))),
    "doc:removeNote": async (id, noteId) => library().removeNote(String(id), Number(noteId)),
    "doc:restoreNote": async (id, noteId) => library().restoreNote(String(id), Number(noteId)),
    "doc:record": async (id) => loadRecord(library().dir(String(id))),
    "doc:bytes": async (id) => new Uint8Array(await readFile(join(library().dir(String(id)), "source.pdf"))),
    "collection:list": async () => (cols ? cols.list() : []),
    "collection:create": async (title, docIds) => {
      const c = collections();
      if (typeof title !== "string") throw new Error(COLLECTION_UNCLEAR);
      return c.create(title, asDocIds(docIds), new Date());
    },
    "collection:get": async (id) => collections().view(String(id)),
    "collection:rename": async (id, title) => collections().rename(String(id), typeof title === "string" ? title : ""),
    "collection:addDocs": async (id, docIds) => {
      const c = collections();
      return c.addDocs(String(id), asDocIds(docIds));
    },
    "collection:removeDoc": async (id, n) => {
      const c = collections();
      if (!Number.isInteger(n)) throw new Error(COLLECTION_UNCLEAR);
      return c.removeSource(String(id), n as number);
    },
    "collection:remove": async (id) => {
      const c = collections();
      if (typeof id !== "string") throw new Error(COLLECTION_UNCLEAR);
      const dir = await c.existing(id);
      // Nothing may still be writing in the folder when it goes.
      await Promise.all([ask?.stop(id, true), suggest?.stop(id, true)]);
      await toTrash("collection", dir);
    },
    "ask:prepare": async (docId, providerId, collection) => ask?.prepare(String(docId), String(providerId), collection === true),
    "ask:start": async (input) => {
      if (!ask) throw new Error(NO_LIBRARY);
      const asked = asInput(input);
      // Suggestions are in the language they already have: what the reader writes is what tells theirs.
      if (!asked.suggested && asks !== lettersOf(asked.question)) {
        asks = lettersOf(asked.question);
        void saveSettings(opts.settingsFile, { asks }).catch(() => {});
      }
      return ask.start(asked, (u) => {
        host.send(ASK_UPDATE, u);
        // Any question left without a place is placed along with this one.
        if (u.type === "done" && placing) void map?.place(u.docId, null, asked.providerId, toldOfMap, u.collection === true);
      });
    },
    "ask:stop": async (docId, collection) => ask?.stop(String(docId), collection === true),
    "ask:remove": async (docId, n, collection) => {
      if (!ask) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || !Number.isInteger(n)) throw new Error("That question could not be understood by the app.");
      return ask.remove(docId, n as number, collection === true);
    },
    "ask:restore": async (docId, n, collection) => {
      if (!ask) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || !Number.isInteger(n)) throw new Error("That question could not be understood by the app.");
      return ask.restore(docId, n as number, collection === true);
    },
    "ask:running": async (docId, collection) => ask?.running(String(docId), collection === true) ?? null,
    "ask:suggest": async (docId, providerId, collection) => {
      if (!suggest) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || typeof providerId !== "string") throw new Error("That request could not be understood by the app.");
      return suggest.suggest(docId, providerId, collection === true);
    },
    "translate:language": async () => translateTo ?? language(),
    "translate:choose": async (to) => {
      if (!isLanguage(to)) throw new Error("The app does not know that language.");
      await saveSettings(opts.settingsFile, { translateTo: to });
      translateTo = to;
    },
    "translate:kept": async (docId, to) => {
      if (!translate) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || !isLanguage(to)) throw new Error("That request could not be understood by the app.");
      return translate.kept(docId, to);
    },
    "translate:page": async (docId, page, to, how) => {
      if (!translate) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || !Number.isInteger(page) || !isLanguage(to)) throw new Error("That request could not be understood by the app.");
      const { again } = Object(how) as { again?: unknown };
      return translate.page(docId, page as number, to, translator(), { again: again === true });
    },
    "translate:stop": async (docId) => translate?.stop(String(docId)),
    "explain:tell": async (docId, question, text) => explaining().tell(...asWords(docId, question, text)),
    "explain:listen": async (docId, question, providerId) => explaining().listen(...asWords(docId, question, providerId)),
    "explain:hush": async (docId) => explaining().hush(String(docId)),
    "explain:check": async (docId, question, providerId) => explaining().check(...asWords(docId, question, providerId)),
    "explain:checking": async (docId) => explaining().checking(String(docId)),
    "map:place": async (docId, ids, providerId, collection) => {
      if (!map) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || typeof providerId !== "string" || !(ids === null || (Array.isArray(ids) && ids.every(isPointId)))) throw new Error("That request could not be understood by the app.");
      return map.place(docId, ids as PointId[] | null, providerId, toldOfMap, collection === true);
    },
    "map:move": async (docId, id, move, collection) => {
      if (!map) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || !isPointId(id)) throw new Error("That place could not be understood by the app.");
      return map.move(docId, id, asMove(move), collection === true);
    },
    "map:say": async (docId, id, text, collection) => {
      if (!map) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || !isPointId(id) || typeof text !== "string" || text.length > MAX_NOTE) throw new Error("That could not be understood by the app.");
      return map.say(docId, id, text, collection === true);
    },
    "map:compare": async (docId, id, providerId, collection) => {
      if (!map) throw new Error(NO_LIBRARY);
      if (typeof docId !== "string" || !isPointId(id) || typeof providerId !== "string") throw new Error("That could not be understood by the app.");
      return map.compare(docId, id, providerId, collection === true);
    },
    "map:auto": async (on) => {
      if (typeof on === "boolean") {
        await saveSettings(opts.settingsFile, { placeQuestions: on });
        placing = on;
      }
      return placing;
    },
    "providers:list": async (): Promise<ProviderInfo[]> => {
      const all = Object.values(opts.providers);
      return all.map((p) => ({ id: p.id, name: p.name, chosen: all.length === 1 || p.id === answering, model: models[p.id] ?? null }));
    },
    "providers:check": async (id) => theProvider(id).check(),
    "providers:models": async (id) => theProvider(id).models(),
    "providers:choose": async (id, model) => {
      const ai = theProvider(id);
      if (model !== undefined && model !== null && !isModel(model)) throw new Error("The app does not know that model.");
      const { [ai.id]: before, ...others } = models;
      const its = model === undefined ? before : model;
      const next = its ? { ...others, [ai.id]: its } : others;
      await saveSettings(opts.settingsFile, { provider: ai.id, models: next });
      [answering, models] = [ai.id, next];
      ai.use(its ?? null);
    },
    "providers:signIn": async (id, site) => {
      const ai = theProvider(id);
      const is = await outside(ai, () => ai.signIn(typeof site === "string" ? site : undefined));
      if (is.state === "ready") host.comeBack?.();
      return is;
    },
    "providers:install": async (id) => {
      const ai = theProvider(id);
      const { install } = ai;
      if (!install) throw new Error(`${ai.name} cannot be installed from here.`);
      const is = await outside(ai, install);
      if (is.state !== "missing") host.comeBack?.();
      return is;
    },
    "providers:stopSignIn": async (id) => signing.get(theProvider(id).id)?.stop(),
    "speech:status": async (): Promise<SpeechStatus> => ({ ready: await speechReady(), keepsUp: speech.engine.keepsUp === true, model: { name: speech.model.name, bytes: modelBytes(speech.model), source: speech.model.source } }),
    "speech:download": async () => {
      // One download at a time; a second request waits for the first.
      downloading ??= (async () => {
        let told = -1;
        try {
          await brought;
          await downloadModel(speech.root, speech.model, speech.fetchFile, (received, total) => {
            const percent = Math.floor((received / total) * 100);
            if (percent === told) return; // a hundred messages at most, however small the pieces
            told = percent;
            host.send(SPEECH_PROGRESS, { received, total });
          });
        } finally {
          downloading = null;
        }
      })();
      return downloading;
    },
    "speech:allowMicrophone": async () => host.allowMicrophone(),
    "pictures:list": () => pictures.list(),
    "pictures:get": (id) => pictures.get(id),
    "pictures:add": (file, picture) => pictures.add(file, picture, new Date()),
    "pictures:convert": async (path) => {
      if (typeof path !== "string" || !/\.hei[cf]$/i.test(path)) throw new Error("That is not a picture the app can open.");
      return `data:image/jpeg;base64,${Buffer.from(await host.toJpeg(path)).toString("base64")}`;
    },
    "pictures:remove": async (id) => {
      await toTrash("picture", await pictures.existing(id));
    },
    "paintings:small": (key) => paintings.small(key),
    "paintings:large": (key) => paintings.large(key),
    "updates:state": async () => host.updates.state(),
    "updates:get": async () => (host.updates.state()?.how === "restart" ? host.updates.restart() : host.openOutside(DOWNLOADS)),
    // The page asks for an address to be opened outside, and what a page asks for is not to be trusted: only a
    // museum's own pages are opened, whatever is asked.
    "outside:open": async (address) => {
      const page = museumPage(address) ?? Object.values(opts.providers).find((p) => p.home === address)?.home;
      if (!page) throw new Error("The app does not open that address.");
      await host.openOutside(page);
    },
    // Nor is the page taken at its word that a document links to an address: the document is read here, and only
    // what that page of it does link to, out on the web, is opened.
    "outside:follow": async (id, page, address) => {
      const links = typeof page === "number" && typeof address === "string" ? await linksOn(join(library().dir(String(id)), "source.pdf"), page) : [];
      if (!links.some((l) => l.url === address)) throw new Error("The app does not open that address.");
      await host.openOutside(address as string);
    },
    "outside:copy": async (text) => {
      if (typeof text !== "string") throw new Error("That is not something that can be copied.");
      host.copy(text);
    },
    // Which pages a document has is known where they are kept: whatever is no page of it is refused there.
    "reading:read": async (id, pages) => theReadings().read(String(id), (Array.isArray(pages) ? pages : [pages]) as number[], now()),
    "reading:summary": async () => theReadings().summary(now()),
    "reading:savePicture": async (png) => {
      // Before the reader is asked where to: a PNG, by how it begins, and no larger than a picture of a card can be.
      if (!(png instanceof Uint8Array) || png.length > 32 * 1024 * 1024 || !PNG.every((byte, n) => png[n] === byte)) throw new Error("That is not something that can be exported.");
      const file = await host.save(`Aristolearning, ${dayOf(now())}.png`, "png");
      if (!file) return null;
      await writeFile(file, png);
      savedLast = file;
      return basename(file);
    },
    "outside:showSaved": async () => {
      if (!savedLast) throw new Error("Nothing has been saved yet.");
      host.show(savedLast);
    },
    "speech:transcribe": async (samples, about, sofar) => {
      // Of a recording that is still being made, what there is so far: that it is nothing yet is no fault.
      if (sofar === true) {
        const sound = asSound(samples);
        if (sound.length < MIN_SPEECH || !(await speechReady()) || loudest(sound) < SILENCE) return "";
        return (await speech.engine.transcribe(sound, await wordsOf(about), true)).trim();
      }
      const speechSamples = asSpeech(samples);
      if (!(await speechReady())) throw new Error("Download the speech model first.");
      if (loudest(speechSamples) < SILENCE) throw new Error("No speech was heard.");
      const text = (await speech.engine.transcribe(speechSamples, await wordsOf(about), false)).trim();
      if (!text) throw new Error("No speech was heard.");
      return text;
    },
  };

  for (const channel of Object.keys(api) as Channel[]) {
    host.handle(channel, async (...args) => {
      try {
        return { ok: true, value: await api[channel](...args) };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    });
  }
  return { stopAll };
}

// Keeps the channel table and the interface's API in step: a method added to one and not the other fails to compile.
type Flat = { [G in keyof AppApi]: { [M in keyof AppApi[G]] : `${G & string}:${M & string}` }[keyof AppApi[G]] }[keyof AppApi];
type _Check = Exclude<Flat, Channel | "ask:onUpdate" | "ask:onSuggesting" | "doc:onWrappingUp" | "translate:onTranslating" | "translate:onProgress" | "map:onUpdate" | "speech:onProgress" | "keys:onShow" | "updates:onChange" | "whole:scale"> extends never ? (Exclude<Channel, Flat> extends never ? true : never) : never;
export const _channelsMatchApi: _Check = true;
