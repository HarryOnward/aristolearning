import type { Looks } from "../looks";
import type { SigningIn } from "./sign-in";
import type { Models, Readiness } from "../../shared/api";
import type { Anchor, AskEvent, Drawn, PointId, Said, Standing } from "../../shared/types";

/** One document of a collection, as a provider is told of it. */
export interface AskSource {
  /** The document's number in the collection: answers point at it by this. */
  n: number;
  title: string;
  pages: number;
  /** The document's extracted text, marked page by page like `textFile`; null when the PDF has no text. */
  textFile: string | null;
  /** The document's folder, which the agent may read. */
  dir: string;
}

/** The questions a reader has asked of a document, for saying where some of them stand on the map (see shared/map.ts). */
export interface PlacingRequest {
  title: string;
  /** The titles of the documents, when the questions were put to a collection of them. */
  documents?: string[];
  /** In the order they were asked. */
  questions: {
    id: PointId;
    question: string;
    answer: string;
    /** The question before it in the same exchange. */
    follows?: PointId;
    /** The question whose answer the reader asked it about. */
    about?: PointId;
    /** Where it stands already. */
    stands?: Standing;
  }[];
  /** The ones to place. */
  wanted: PointId[];
}

/** The questions a reader has asked of a document and the answers they were given, for writing up as one text what they come to (see shared/wrap-up.ts). */
export interface WrappingRequest {
  title: string;
  /** Those that were answered, in the order they were asked, each by the number the reader knows it by. */
  questions: {
    num: number;
    /** As it was asked: the reader's own wording of it for the map or the notebook is theirs alone. */
    question: string;
    answer: string;
    /** The question whose answer it was asked about. */
    under?: number;
    /** The earlier question whose answer this one's puts right. */
    corrects?: number;
  }[];
}

/** Documents of the library, to be sorted into topics. */
export interface SortingRequest {
  /** How many documents the library holds. */
  total: number;
  /** The topics there are, each with some of the titles in it. */
  topics: { id: string; name: string; count: number; some: string[] }[];
  documents: { n: number; title: string; /** Its first words; empty when it has no text. */ opening: string }[];
  /** Set when the documents are all those of one topic, by this name, which the reader wants split; `topics` are then the others. */
  splitting?: string;
}

/** An answer, and what the reader made of it. */
export interface ComparingRequest {
  /** The question whose answer this one was asked about, when it was asked about one. */
  about?: string;
  question: string;
  answer: string;
  /** What the answer rests on, when that is known. */
  rests: string[];
  /** What was asked and answered since about the same: it may have put the answer right. */
  since?: { question: string; answer: string }[];
  said: string;
}

/** One page of a document, to be translated (see shared/translation.ts for the form of the answer). */
export interface TranslatingRequest {
  title: string;
  page: number;
  text: string;
  /** The end of the page before and the beginning of the page after, at most 600 characters each: a sentence may run over. */
  before: string;
  after: string;
}

/** Everything a provider is given for one question. Each request stands alone: no session is carried between them. */
export interface AskRequest {
  /** The document's folder. The agent runs here and may read files in it. */
  cwd: string;
  /** The document's extracted text, one `=== Page N ===` marker per page; null when the PDF has no text. */
  textFile: string | null;
  anchor: Anchor | null;
  /** The text of the anchor's page, so the usual question needs no file read. */
  pageText: string | null;
  /** Pictures of its pages, for a provider that can look at them. */
  looks?: Looks | undefined;
  /** The earlier turns of the question this one follows up on, and of a long document what each answer had before it. */
  thread: { question: string; answer: string; drawn?: Drawn }[];
  /** The question in `thread` whose answer this one is about, when that is not the last: a reader may go back to an earlier one. */
  about?: string;
  question: string;
  /** True when what is wanted is not an answer but questions to start on: `question` is then empty. */
  starters?: boolean;
  /** What the reader has asked of it before, if anything: the starters are then written in the reader's language. */
  asked?: string[];
  /** With `starters`: the language to write them in, by its English name, where what they asked before does not tell it. */
  language?: string;
  /**
   * Set when what is wanted is not an answer but where questions stand on the map, as JSON. It is a small request that
   * needs no document and no tools, made after every answer: an adapter should use a quick and cheap model for it.
   */
  placing?: PlacingRequest;
  /**
   * Set when the reader is explaining the document and what is wanted is what a listener who has not read it would ask now,
   * as JSON. A small request, like `placing`, and the reader is waiting: it must not be given the document.
   */
  listening?: { title: string; question: string; said: Said[] };
  /** Set when what is wanted is how what the reader said compares with the document, as JSON. */
  checking?: { question: string; said: Said[] };
  /**
   * Set when what is wanted is how the reader's own words for an answer compare with it, as JSON. A small request, like
   * `placing`, that needs no document; the reader is waiting.
   */
  comparing?: ComparingRequest;
  /** Set when what is wanted is a note of the reader's set out, as plain text, with nothing in it changed. A small request: all it needs is here. */
  tidying?: { note: string };
  /** Set when what is wanted is which topics some of the library's documents belong under, as JSON. A small request, like `placing`: all it needs is here. */
  sorting?: SortingRequest;
  /**
   * Set when what is wanted is the reader's questions written up as one text, as plain text. All it needs is here: it is
   * given no document, so that the text says nothing the answers did not.
   */
  wrapping?: WrappingRequest;
  /** Set when what is wanted is a page in another language, `language`. It needs no document and no tools, and is answered by the model that answers questions. */
  translating?: TranslatingRequest;
  /**
   * Set when the question is put to a collection: its documents. `cwd` is then the collection's folder,
   * and `textFile`, `anchor` and `pageText` are null.
   */
  sources?: AskSource[];
}

export interface Availability {
  ok: boolean;
  /** When not ok: what is wrong and what the reader can do about it. */
  reason?: string;
}

/**
 * One way of reaching an AI. `ask` never throws and `done` never rejects. A run ends with exactly one
 * `done` or `failed` event, unless `stop()` was called, after which nothing more is emitted.
 */
export interface Provider {
  id: string;
  name: string;
  images: boolean;
  /** The page that says how to get it. */
  home: string;
  /** Whether it can be asked at all. Quick, as it goes before every question. */
  available(): Promise<Availability>;
  /** The same, and whether somebody is signed in, which takes the program a moment to say. */
  check(): Promise<Readiness>;
  /** Has its program sign the reader in, at the site named, for a maker with several. */
  signIn(site?: string): SigningIn;
  /** Has its program installed, for one that can be from here (see install.ts). */
  install?(): SigningIn;
  /** The models a reader may choose between, as the program itself names them for whoever is signed in. Never rejects. */
  models(): Promise<Models>;
  /** Has it answer with that one of its models from now on, or with null whichever it takes by itself. */
  use(model: string | null): void;
  /** A question is being written that will be put as `req` is, whatever it turns out to ask: what takes time can be begun. */
  prepare?(req: AskRequest): void;
  /** Gives up what was begun for a question that was not put. */
  unprepare?(): void;
  ask(req: AskRequest, onEvent: (e: AskEvent) => void): { stop(): void; done: Promise<void> };
}
