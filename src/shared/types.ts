import type { HighlightColor } from "./notes";
/** A place in the document the reader pointed at. `page` counts from 1. */
export interface Anchor {
  page: number;
  quote: string;
}

/** How far down a question goes: what the text says, how that works, why it must be so, and basic facts. */
export type Level = 0 | 1 | 2 | 3;

/** A question on the map, by its number ("3"), or, for a follow-up that has a place of its own, its number and its turn ("3.1"). */
export type PointId = string;

/**
 * Where a question stands on the map. A follow-up that only asks for the same answer again, in other words, has no
 * place of its own: it is the `same` question. `by` says who decided; what the reader decided is never overwritten.
 */
export type Standing = { same: true; by: "ai" | "reader" } | { level: Level; under: PointId | null; by: "ai" | "reader"; next?: string };

/** What an answer comes down to, for going over it again. The AI writes it when it places the question. */
export interface Core {
  /** Its main statement, in a sentence; empty when there was none to be had. */
  gist: string;
  /** The few statements it rests on: what a reader's own words are held against. */
  rests: string[];
  /** The questions whose answers turn on the same idea, at work in something else. */
  alike?: PointId[];
  /** The earlier question whose answer this one takes back or puts right. */
  corrects?: PointId;
  /** The reader objects to what the text or an answer says, or puts forward a view of their own. */
  stance?: "objects" | "holds";
  /** What they object or hold, in a sentence. */
  view?: string;
  /** The question itself in a few words, for the map: only of one too long to stand there. */
  short?: string;
  /** What it is about in two to four words, for the overview. */
  name?: string;
}

/**
 * How what the reader said of an answer compares with it: something is the wrong way round, something it cannot do
 * without is left out, or neither. A sentence on what that is; never a mark.
 */
export type Remark = ({ is: "differs" | "missing" | "objects"; text: string } | { is: "fits"; /** What is to be said of a step they added themself. */ yours?: string }) & { /** Which of the statements the answer rests on their words give, where that was looked at. */ given?: string[]; /** What else of the answer or the document they gave rightly, that is not among those statements. */ also?: string[] };

export interface Turn {
  /** Why nothing comes for now, while it is being answered. Only ever on the screen, never saved. */
  waiting?: string;
  question: string;
  answer: string;
  /** A turn is written as "stopped" before its answer starts, so a crash mid-answer leaves a true record. */
  status: "done" | "failed" | "stopped";
  error?: string;
  /** Absent when the AI had the whole document, and where that is not known. */
  drawn?: Drawn;
  provider: string;
  /** ISO 8601 time the turn was asked. */
  asked: string;
  /** Where it stands on the map of questions. Absent until it has been placed. */
  stands?: Standing;
  /** The question whose answer it was asked about, when the reader asked it from there. */
  about?: PointId;
  /** Absent until it has been placed, and on one placed before this was kept. */
  core?: Core;
  /** What the reader said of the answer in their own words. */
  said?: string;
  /** How `said`, as it is now, compares with the answer. Absent until the AI has said. */
  remark?: Remark;
  /** What the reader wrote of it in the notebook. */
  mine?: Mine;
}

/** The reader's own wording of a question, and of its answer in short, which stand for those there were; and a note on it. None of it is sent to an AI. */
export interface Mine {
  question?: string;
  gist?: string;
  note?: string;
}

/**
 * Of a document too long to be sent whole: the pages the AI had before it when it answered, as they are said ("1 to 24 and 145"), how many
 * they are, and how many there are. It is kept for the AI, which is told of it when a later question follows on the answer. The reader is
 * not shown it: an answer that speaks of more than it read says so itself.
 */
export interface Drawn {
  pages: string;
  count: number;
  of: number;
}

/** One question the reader asked. `turns[0]` is the question itself; later turns are follow-ups on it. */
export interface Question {
  n: number;
  anchor: Anchor | null;
  turns: Turn[];
  /** Where the passage lies on its pages, for marking it. Absent with no passage, and in a record written before this was kept. */
  boxes?: Box[];
  /** With no passage: the place that was being read when it was asked. Absent in a collection, and in an earlier record. */
  at?: Place;
  /** Set when the question is one the app suggested and the reader sent as it was. Absent on a question of the reader's own. */
  suggested?: true;
}

/** The few questions whose answers carry the core of a document, chosen by the app: made once, when asked for, and kept. */
export interface Starters {
  questions: string[];
  provider: string;
  /** ISO 8601 time they were made. */
  made: string;
  /** Set when they were chosen for the core of it, the most important first. Others were made by an earlier version, and are made anew when asked for. */
  core?: true;
}

/** One thing said while a reader explained a document: their own words, or what the listener asked them. */
export interface Said {
  by: "reader" | "listener";
  text: string;
}

/**
 * What came of comparing the reader's words with the document: something they explained, something they said that
 * the document says otherwise, or something missing. `said` is quoted from their words and `text` from the page.
 */
export type Finding =
  | { is: "clear"; title: string }
  | { is: "differs"; title: string; said: string; /** What holds instead, and why, in a sentence. */ why?: string; text: string; page: number }
  | { is: "gap"; title: string; said?: string; missing: string; ask?: string; text?: string; page?: number }
  /** They judge otherwise than the author, which is no mistake. `open` is what their own reasoning still owes. */
  | { is: "parts"; title: string; said?: string; open?: string };

/** One go at explaining something, from the reader's first words to the check of them. */
export interface Go {
  /** ISO 8601 time of the first words. */
  begun: string;
  said: Said[];
  /** Absent until the words have been compared with the document, by `provider`. */
  findings?: Finding[];
  provider?: string;
}

/** A question about the core of a document, and the reader's goes at explaining it, the last one last. */
export interface Explained {
  question: string;
  goes: Go[];
}

/** One statement of a wrap-up, a sentence or several in a row, and the questions whose answers it rests on. */
export interface Stated {
  says: string;
  on: PointId[];
}

/**
 * What the reader's questions come to, as one text. An AI writes it from the questions and their answers alone, when
 * the reader asks for it, and it stays as it is until they ask again.
 */
export interface WrapUp {
  /** Its paragraphs, each a run of statements. */
  text: Stated[][];
  /** The questions it was written from. */
  from: PointId[];
  provider: string;
  /** ISO 8601 time it was written. */
  made: string;
}

/** What there is of a wrap-up that is still being written: its finished paragraphs. */
export interface WrapUpSoFar {
  docId: string;
  text: Stated[][];
}

/** A box on a page, as fractions of the page's width and height measured from its top left corner. `page` counts from 1. */
export interface Box {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A height on a page: `page` counts from 1, `y` is a fraction of the page's height. */
export interface Place {
  page: number;
  y: number;
}

/** What the reader gives to make a note: a passage they marked, words of their own, or both. */
export interface NoteInput {
  anchor: Anchor | null;
  /** Where the passage is on its pages, for drawing the highlight. Empty when there is no passage. */
  boxes: Box[];
  /** The reader's own words, as plain text; empty for a bare highlight. */
  text: string;
  /** The colour the highlight is drawn in. Absent on a note with no passage, and on a highlight made before there were colours. */
  color?: HighlightColor;
  /** Which of the places on its page where these words stand it is, from 0; what the sentence is found by. */
  nth?: number;
  /** With no passage: where the reader was in the document when they wrote it. Absent on a note on the whole document. */
  at?: Place;
}

/** What can be changed about a note once it is made: the reader's words on it, its colour, or both. */
export interface NoteChange {
  text?: string;
  color?: HighlightColor;
}

/** A highlight, a remark, or a highlight with a remark: the reader's own. An AI sees its words only when the reader has them set out. */
export interface Note extends Omit<NoteInput, "nth"> {
  id: number;
  /** The reader's words as they wrote or said them, where `text` is what an AI set out of them. Absent on every other note. */
  wrote?: string;
  /** The sentence that a marked word or expression stands in. Absent for a longer passage. */
  sentence?: string;
  /** ISO 8601 time the note was made. */
  made: string;
}

export interface DocRecord {
  version: 1;
  id: string;
  title: string;
  /**
   * Where the title came from: the file's name, the document itself ("pdf", whatever kind it was), or the reader. Absent in a record written
   * before the app named documents; such a document is named from its PDF the next time the library is listed.
   */
  titleSource?: "file" | "pdf" | "reader";
  /** The name of the file the document was made from, as it was when added. Absent when that is not known, and for a web page. */
  file?: string;
  /** The web address the document was added from. */
  url?: string;
  /** The colour the reader chose for its book (see covers.ts). Absent while that is left to the app. */
  cover?: number;
  added: string;
  pages: number;
  hasText: boolean;
  questions: Question[];
  /** Absent in a record written before the app kept notes. */
  notes?: Note[];
  /** Absent until the reader asks for suggested questions. */
  starters?: Starters;
  /** What the reader has explained in their own words. Absent until they begin. */
  explained?: Explained[];
  /** Absent until the reader has their questions written up. */
  wrapUp?: WrapUp;
}

/** What is exported of a document: all the reader made of it, what they marked and wrote themselves, or only what it came to. */
export type ExportWhat = "notes" | "highlights" | "summary";
export type ExportAs = "pdf" | "markdown";

/** A folder of the library: documents that belong together. A document is in one folder, or in none. (In the code and on the disk a folder is still called a topic.) */
export interface Topic {
  id: string;
  name: string;
  /** Its documents, newest first. */
  docs: string[];
  /** The colour of its books (see covers.ts). */
  cover: number;
  /** Set on a folder the reader made by hand: the AI adds nothing to it and does not split it. Without it, the AI made it. */
  hand?: true;
}

export interface TopicsView {
  /** Whether the reader has let the AI sort the library; null until they have said. */
  on: boolean | null;
  /** In the order of their names. */
  topics: Topic[];
  /** How many documents are still to be sorted. One the AI has left out is not counted. */
  left: number;
}

/** One of the reader's own pictures for the library's ground. */
export interface OwnPicture {
  id: string;
  /** The name of the file it was made from, without its ending. */
  name: string;
}

/** A painting to keep in the library to read about. */
export interface PaintingCard {
  title: string;
  artist: string;
  date: string;
  medium: string;
  dimensions: string;
  /** How its museum came to have it. */
  credit: string;
  /** Its page at its museum. */
  page: string;
  /** An article about it, when there is one. */
  read: string | null;
  /** The painting itself, as a picture's data address. */
  picture: string;
}

export interface DocSummary {
  id: string;
  title: string;
  added: string;
  questions: number;
  /** How many pages it has; 0 when that is not known. */
  pages: number;
  /** The name of the file it was made from, when known. */
  file?: string;
  /** The web address it was added from. */
  url?: string;
  /** The colour the reader chose for its book (see covers.ts). */
  cover?: number;
  /** Set when the document's record could not be loaded; the text says why. */
  broken?: string;
}

/**
 * One of a collection's documents. `n` is its number in the collection for good: answers point at a document
 * by it, so a number is never given to another document, and a document taken out keeps its entry, marked removed.
 */
export interface Source {
  n: number;
  /** The document's id in the library. */
  id: string;
  /** The document's name when the collection last looked; shown when the document itself can no longer be found. */
  title: string;
  removed?: true;
}

/** Several documents of the library that are asked about together, and the questions asked of them. */
export interface CollectionRecord {
  version: 1;
  id: string;
  title: string;
  added: string;
  sources: Source[];
  questions: Question[];
  /** Absent until the reader asks for suggested questions, and again once the documents change. */
  starters?: Starters;
}

/** A collection's document as it is now. */
export interface SourceView extends Source {
  pages: number;
  hasText: boolean;
  /** The colour the reader chose for its book. */
  cover?: number;
  /** Set when the document is no longer in the library. */
  missing?: true;
}

/** A collection as the interface shows it. */
export interface CollectionView {
  id: string;
  title: string;
  added: string;
  sources: SourceView[];
  questions: Question[];
  starters?: Starters;
}

export interface CollectionSummary {
  id: string;
  title: string;
  added: string;
  /** How many documents are in it now. */
  docs: number;
  /** Their ids, in the order of their numbers. */
  books: string[];
  questions: number;
  /** Set when the collection's record could not be loaded; the text says why. */
  broken?: string;
}

/** A document found by keyword. With `inTitle` false, `page` (from 1) and `snippet` say where in its text. */
export interface SearchHit {
  id: string;
  inTitle: boolean;
  page?: number;
  snippet?: string;
  /** The words that stand there, to be marked on the page. */
  words?: string;
  /** Not in the document but in what the reader asked, was answered or noted; and which question that is. */
  in?: "question" | "answer" | "note";
  /** Which note that is. */
  note?: number;
  /** `id` is a collection's, not a document's. */
  collection?: true;
  asked?: { n: number; i: number };
}

/** What came of adding several files at once: the documents added, and a sentence for each file that was not. */
export interface AddOutcome {
  added: DocSummary[];
  problems: string[];
}

/** `waiting`: nothing comes for now, and why; it is not over. `done` has the answer as it is kept, where that is not what came piece by piece. */
export type AskEvent = { type: "text"; delta: string } | { type: "waiting"; why: string } | { type: "done"; answer?: string; drawn?: Drawn } | { type: "failed"; message: string };

/** A request to ask. `n: null` starts a new question; a number adds a follow-up to that question. */
export interface AskInput {
  /** The document asked about, or, with `collection`, the collection. */
  docId: string;
  /** True when `docId` names a collection: the question is put to all its documents. */
  collection?: boolean;
  n: number | null;
  anchor: Anchor | null;
  /** Where a new question stands beside the pages (see Question). The AI is not told. */
  boxes?: Box[];
  at?: Place;
  question: string;
  providerId: string;
  /** True when a new question is one the app suggested, sent as it was. */
  suggested?: boolean;
  /** With `n`: the question whose answer it is asked about, when the reader asks it from there. */
  about?: PointId;
}

/** What the reader decides about a question's place: one of its own, or none. */
export type Move = { same: true } | { level: Level; under: PointId | null };

/** Progress of the answer to question `n` of document `docId`, or, with `collection`, of the collection `docId`. */
export type AskUpdate = AskEvent & { docId: string; n: number; collection?: true };

/** News of the map of the questions of document `docId`, or, with `collection`, of the collection `docId`: that some are being placed, where they were put, or why they were not. */
export type MapUpdate = { docId: string; collection?: true } & ({ type: "placing" } | { type: "placed"; stands: Record<PointId, Standing>; cores?: Record<PointId, Core> } | { type: "failed"; message: string });
