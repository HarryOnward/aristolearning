import { said, t } from "../../shared/i18n";
import { drawnFrom } from "../../shared/drawn";
import { createPortal } from "react-dom";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { closed, curly, headed, lines, paragraphs, pieces, soFar, type Line } from "../../shared/answer";
import { lettersOf } from "../../shared/language";
import { askings, briefly, correctedBy, idOf, nexts, numbersOf, ownAnswer, pointsOf, widthOf, withCores, withStandings } from "../../shared/map";
import type { Anchor, AskUpdate, Box, Move, Place, PointId, Question, SourceView, Turn } from "../../shared/types";
import { EDGE, REACH, clear, settle, under } from "./beside";
import { Edge } from "./Divider";
import { Bin, Check, Chevron, Close, Copy, Plus, Send } from "./icons";
import type { Asked, Margin } from "./PdfView";
import type { Selected } from "./selection";
import { VoiceInput } from "./VoiceInput";
import { ChooseHere, NO_AI, Problem, signedOut, whenChosen } from "./ChooseHere";
import { regain } from "./focus";
import { leaveTyped, typedLeft, type Typed } from "./left";
import { roomIn } from "./glide";
import "./conversation.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** An open question is put where at least this much of it can be seen, or this share of the pane when that is more. In pixels. */
const ROOM = 420;
const SHARE = 0.84;
/** About as much room as the question that leads deeper takes, in pixels. */
const OFFER = 110;
/** How long what appears by itself has to have been there before a press on it is meant, in milliseconds. */
const SURE = 600;
/** So far, in pixels, an answer has gone by before its question's heading gives way to it. */
const PASSED = 80;
/** A line of the heading: what is read moves by one when the heading takes one more or less, and must not change back for it. */
const LINE = 24;
/** It is never made lower than this, wherever on the page it is opened. */
const LEAST_OPEN = 260;
/** The least height an answer that lies over the page is read in: some ten lines with its question and its field. */
const ANSWERED = 360;

/** How long putting a removed question back is offered, as for a note. */
const UNDO_SHOWN = 10_000;

function applyUpdate(questions: Question[], u: AskUpdate): Question[] {
  return questions.map((q) => {
    if (q.n !== u.n) return q;
    const last = q.turns.length - 1;
    return {
      ...q,
      turns: q.turns.map((turn, i): Turn => {
        if (i !== last) return turn;
        if (u.type === "waiting") return { ...turn, waiting: u.why };
        const { waiting: _over, ...t } = turn;
        if (u.type === "text") return { ...t, answer: t.answer + u.delta };
        return u.type === "done" ? { ...t, answer: u.answer ?? t.answer, status: "done", ...(u.drawn ? { drawn: u.drawn } : {}) } : { ...t, status: "failed", error: u.message };
      }),
    };
  });
}

/** What makes the panel a collection's: its documents, and what following a source marker to one of them does. */
export interface InCollection {
  /** Every document the collection has had, the removed ones too: an earlier answer may point at one. */
  sources: SourceView[];
  /** `from` is what the mark stands with: the question, and the words it follows. */
  onCite: (source: SourceView, page: number, from: From) => void;
}

/** The document has one page alone, so that naming the page says nothing. */
export const OnePage = createContext(false);

/** Goes to a page, and to the words an answer quoted from it, or to the sentence there that it seems to have been taken from. */
export type ToPage = (page: number, quote?: string, claim?: string) => void;

/** What a way to a page stands with: the number of its question, where that is known, and the words before it. */
export interface From {
  n?: number;
  quote?: string;
  claim?: string;
}

/** A mark that ends a sentence stays with the way to a page it follows. */
const CLOSING = /^[.,;:!?)\]”’。，、；：！？）】」』]+/u;

/** A paragraph of an answer, each place it names in the text being a way there. */
function Set({ text, collection, onPage }: { text: string; collection: InCollection | undefined; onPage: ToPage | undefined }) {
  const alone = useContext(OnePage);
  const all = pieces(text, collection !== undefined);
  // The space before a page that is not named goes with it.
  const set = !alone ? all : all.flatMap((p, i): typeof all => ("page" in p ? [] : !("source" in p) && all[i + 1] && "page" in all[i + 1]! ? [{ ...p, text: p.text.trimEnd() }] : [p]));
  const words = (i: number) => {
    const p = set[i];
    return p && !("source" in p) && !("page" in p) ? p.text : null;
  };
  /** The marks at the beginning of piece `i` that stay with the way to a page before it. */
  const closing = (i: number) => (i > 0 && words(i - 1) === null ? (CLOSING.exec(words(i) ?? "")?.[0] ?? "") : "");
  /** Its last words, where they stay with the way to a page after them: a line of Chinese may end between any two characters. */
  const last = (i: number) => (words(i) !== null && set[i + 1] && words(i + 1) === null && !("strong" in set[i]!) && !("stress" in set[i]!) ? (/\p{Script=Han}{1,2}\s*$/u.exec(words(i)!.slice(closing(i).length))?.[0] ?? "") : "");
  return (
    <>
      {set.map((piece, i) => {
        if ("source" in piece || "page" in piece) {
          const source = "source" in piece ? collection!.sources.find((s) => s.n === piece.source) : null;
          const label = "source" in piece ? `${piece.source}${t(", p. {0}", piece.page)}` : /^p\. ?\d+$/.test(piece.text) ? t("p. {0}", piece.page) : piece.text;
          // A marker that leads nowhere is still shown: it is part of what the answer said.
          const leads = "source" in piece ? source && !source.missing : onPage;
          return (
            <span className="cited" key={i}>
              {i > 0 && last(i - 1)}
              {!leads ? (
                <span className="cite" title={!("source" in piece) ? undefined : source ? t("{0} is no longer in the library.", source.title) : t("This collection has no document with this number.")}>
                  {label}
                </span>
              ) : source ? (
                <button className="cite" title={source.title} aria-label={t("{0}, page {1}", source.title, piece.page)} onClick={() => collection!.onCite(source, piece.page, { ...("quote" in piece && piece.quote ? { quote: piece.quote } : {}), ...("claim" in piece && piece.claim ? { claim: piece.claim } : {}) })}>
                  {label}
                </button>
              ) : (
                <button className="cite" title={t("Go to page {0}", piece.page)} aria-label={t("Go to page {0}", piece.page)} onClick={() => onPage!(piece.page, "quote" in piece ? piece.quote : undefined, "claim" in piece ? piece.claim : undefined)}>
                  {label}
                </button>
              )}
              {closing(i + 1)}
            </span>
          );
        }
        const rest = piece.text.slice(closing(i).length, piece.text.length - last(i).length);
        return piece.strong ? <strong key={i}>{rest}</strong> : piece.stress ? <em key={i}>{rest}</em> : rest;
      })}
    </>
  );
}

/** What an answer begins with stands out when it is short enough to be the answer itself: one sentence, or two. */
const LEAD = 260;

/** The first of several things alike: one with its name set off, an item of a list, or a step. */
const ONE_OF = /^(\*\*|– |\d+[.)] )/;

/** What a paragraph of an answer is set as: its plain lines as they are, and each run of items or of steps as a list. */
interface Block {
  list?: "items" | "steps";
  lines: Line[];
}
function blocks(paragraph: string): Block[] {
  const out: Block[] = [];
  for (const line of lines(paragraph)) {
    const list = line.mark === undefined ? undefined : line.mark === "–" ? "items" : "steps";
    const last = out.at(-1);
    if (last && last.list === list) last.lines.push(line);
    else out.push({ lines: [line], ...(list ? { list } : {}) });
  }
  return out;
}

export function TurnView({ turn, arriving, corrected, collection, onPage }: { turn: Turn; arriving: boolean; /** The number of the question whose answer put this one right. */ corrected?: number | undefined; collection: InCollection | undefined; onPage?: ToPage | undefined }) {
  // One that was stopped, or failed, is as half done as one that is arriving, and stays as it looked then.
  const all = headed(paragraphs(arriving || turn.status !== "done" ? soFar(turn.answer) : turn.answer));
  return (
    <div className="answer">
      {all.flatMap((p, i) =>
        blocks(p).map((b, j, its) => {
          // What comes under a line of the same paragraph stands close to it: the line leads to it.
          const under = j > 0 || undefined;
          if (!b.list)
            return (
              <p key={`${i}.${j}`} data-under={under} data-lead={(i === 0 && its.length === 1 && all.length > 1 && p.length <= LEAD && !ONE_OF.test(p)) || undefined}>
                <Set text={b.lines.map((l) => l.text).join("\n")} collection={collection} onPage={onPage} />
              </p>
            );
          const List = b.list === "steps" ? "ol" : "ul";
          return (
            // The marks are the answer's own, so a step keeps its number wherever the list begins; all of a list's words begin on one line down the page.
            <List key={`${i}.${j}`} role="list" data-under={under} style={{ "--mark": Math.max(...b.lines.map((l) => l.mark!.length)) } as CSSProperties}>
              {b.lines.map((l, k) => (
                <li key={k}>
                  <span className="mark">{l.mark}</span>
                  <span>
                    <Set text={l.text} collection={collection} onPage={onPage} />
                  </span>
                </li>
              ))}
            </List>
          );
        }),
      )}
      {arriving && (turn.waiting || all.length === 0) && <div className="turn-note thinking">{turn.waiting ? said(turn.waiting) : t("Thinking…")}</div>}
      {!arriving && turn.status === "failed" && <div className="turn-note failed">{t("Failed: {0}", said(turn.error ?? "unknown error"))}</div>}
      {!arriving && turn.status === "failed" && signedOut(turn.error ?? "") && <ChooseHere />}
      {!arriving && turn.status === "stopped" && <div className="turn-note">{t("Stopped.")}</div>}
      {!arriving && turn.drawn && <div className="turn-note">{drawnFrom(turn.drawn)}</div>}
      {corrected !== undefined && <div className="turn-note corrected">{t("Corrected in the answer to {0}.", corrected)}</div>}
    </div>
  );
}

/** The first page that the answer to a question names. */
const foundOn = (q: Question): number | undefined => pieces(q.turns[0]?.answer ?? "").flatMap((p) => ("page" in p ? [p.page] : []))[0];

/** How long a question takes to open, and on what curve: a soft landing, as of something with weight. */
const UNFOLD = { duration: 420, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
/** Folding is quicker: the reader has finished with it. */
const FOLD = { duration: 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };

/** What stands beneath a question that opens or folds moves in step with it: conversation.css takes its time and curve from here. */
function pace(root: HTMLElement, { duration, easing }: typeof UNFOLD): void {
  root.style.setProperty("--travel", `${duration}ms`);
  root.style.setProperty("--travel-ease", easing);
}

/** A question that opens grows out of the flag it was folded as, from that size to all of it. Nothing on it is blurred or faded: it is only uncovered. */
function unfold(root: HTMLElement, item: HTMLElement | null, folded: { w: number; h: number } | undefined): void {
  if (!item?.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  pace(root, UNFOLD);
  const { w, h } = folded ?? { w: Math.min(item.offsetWidth, 200), h: 34 };
  // Its lower edge goes down exactly as what stands beneath it does. Its shadow falls there once it has arrived.
  const grown = item.animate([{ clipPath: `inset(-8px calc(100% - ${w}px) calc(100% - ${h}px) -40px round 0 6px 6px 0)` }, { clipPath: "inset(-8px -40px 0px -40px round 0 0 0 0)" }], UNFOLD);
  grown.onfinish = () => item.animate([{ clipPath: "inset(-8px -40px 0px -40px)" }, { clipPath: "inset(-8px -40px -60px -40px)" }], { duration: 160, easing: "ease-out" });
}

/** An open question that is folded rolls up under its flag: a likeness of its slip does, as the slip itself is gone at once. */
function rollUp(root: HTMLElement | null): void {
  const slip = root?.querySelector<HTMLElement>("[data-open] > .slip");
  if (!root || !slip?.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const [at, from] = [slip.getBoundingClientRect(), root.getBoundingClientRect()];
  const ghost = slip.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, { position: "absolute", margin: "0", pointerEvents: "none", left: `${at.left - from.left + root.scrollLeft}px`, top: `${at.top - from.top + root.scrollTop}px`, width: `${at.width}px`, height: `${at.height}px` });
  root.append(ghost);
  pace(root, FOLD);
  const [read, shown] = [slip.querySelector(".thread"), ghost.querySelector(".thread")];
  if (read && shown) shown.scrollTop = read.scrollTop;
  const over = ghost.animate([{ clipPath: "inset(0 -40px -60px -40px)", opacity: 1 }, { clipPath: "inset(0 -40px 100% -40px)", opacity: 0.6 }], FOLD);
  over.onfinish = over.oncancel = () => ghost.remove();
}

/** The question being written: what it is about, and where it stands. */
interface Draft {
  about: Selected | null;
  at: Place | null;
}

/** What the map of questions has done here, where the questions are. */
export interface Desk {
  /** A question is being written: the AI is got ready for it. */
  prepare: () => void;
  /** Asks something about the answer to a question. */
  ask: (question: string, about: PointId) => Promise<void>;
  /** Asks a question, about a passage or, with none, about the whole: one the app offered, unless `suggested` is false. */
  begin: (question: string, about: Selected | null, suggested?: boolean) => Promise<void>;
  /** Has the AI choose the questions to start on. */
  suggest: () => Promise<void>;
  /** Where a passage lies on its page, found by its words; empty when it cannot be found. */
  find: (passage: Anchor) => Promise<Box[]>;
  place: (ids: PointId[] | null) => Promise<void>;
  move: (id: PointId, move: Move) => Promise<void>;
  /** Puts away what is open. */
  fold: () => void;
  /** What is open now, for `aside` to be told of once a press elsewhere has come to something: a new question, the number of one that was asked, or null. */
  seen: () => Seen;
  /** The reader pressed somewhere else while `of` was open: it is put away, unless words are written in it that were not sent. What was begun or opened since the press is not what they pressed away from, and stays. */
  aside: (of: Seen) => void;
  /** Keeps what the reader said of an answer in their own words. */
  say: (id: PointId, text: string) => Promise<void>;
  /** Has the AI hold those words against the answer. */
  compare: (id: PointId) => Promise<void>;
  /** Shows a question as it has been changed elsewhere, and kept. */
  show: (id: PointId, change: (turn: Turn) => Turn) => void;
}

/** The questions chosen to start on that have not been asked, and whether they can be, or are being, chosen. */
export interface Suggested {
  /** Whether the questions there are have been read. */
  ready: boolean;
  starters: string[];
  canSuggest: boolean;
  suggesting: boolean;
}

/** What is open beside the pages at one moment: a new question as it was begun, the number of one that was asked, or nothing. */
export type Seen = object | number | null;

/** A question as it is listed elsewhere: its number, its words, and where it stands; no page when it is about none. */
export interface Listed {
  n: number;
  /** What it is numbered, on its flag and wherever it is named. */
  num: number;
  text: string;
  /** What was asked about its answer. */
  further: { num: number | null; text: string; gist: string | null; own?: string; fixed?: number }[];
  /** What its answer comes to, and that in the reader's own words when they have said it. */
  gist: string | null;
  own?: string;
  /** The number of the question whose answer put its answer right. */
  fixed?: number;
  page: number | null;
  place: Place;
}

/**
 * The questions asked about one document, each a flag: its number and its words, with the answers and a field for
 * following up unfolded beneath it when it is open. One is open at a time, and they are folded until then.
 *
 * With `margin`, the flags stand at the edge of the pages, level with the passages they are about, and scroll
 * with them (null: the pages are not laid out yet). Without it they are a list. With `collection`, `docId`
 * names a collection instead: its questions are put to all its documents, and they are a list.
 */
/** A question longer than this does not fit at the head of its answer: its beginning stands there, and the whole of it above the answer. */
const lengthy = (question: string): boolean => widthOf(question) > 240;

/** What a folded question has room for beside the page, in two lines. */
const FOLDS = 44;

export function Conversation({
  docId,
  selection = null,
  onClearSelection,
  attention = 0,
  opening = null,
  unseen = false,
  margin,
  show,
  onAsked,
  onQuestions,
  onAll,
  desk,
  onBeside,
  folded = false,
  onUnfold,
  onPage,
  collection,
}: {
  docId: string;
  /** What the reader has selected on the pages. A question begun while it is set is about that. */
  selection?: Selected | null;
  onClearSelection?: () => void;
  /** Raised each time the reader chooses to ask: a new question is then begun. */
  attention?: number;
  /** Words the question begun next starts with, for the reader to go on from: read when `attention` is raised. */
  opening?: string | null;
  /** The reader last chose to ask from where what is beside the pages could not be seen, in another view or under what lay over it: a question is begun then, and none put away. */
  unseen?: boolean;
  margin?: Margin | null | undefined;
  /** A question to open; a new object each time. */
  show?: { n: number; /** Which of its follow-ups. */ i?: number } | null;
  /** Told which passages are asked about, for marking them on the pages. */
  onAsked?: (asked: Asked[]) => void;
  /** Told every question there is, for listing them. */
  onQuestions?: (questions: Listed[]) => void;
  /** Told the questions whole, which is being answered, and what could be started on, for drawing the map of them. */
  onAll?: (questions: Question[], running: number | null, suggested: Suggested) => void;
  desk?: RefObject<Desk | null>;
  /** Told whether there is anything open here, that the pages must make room for. */
  onBeside?: (beside: boolean) => void;
  /** Something else lies over the margin: the flags are cut down to their numbers, and what is open waits until it is gone. */
  folded?: boolean;
  /** The reader pressed a flag while `folded`. */
  onUnfold?: () => void;
  /** Goes to a page an answer names. */
  onPage?: ToPage;
  collection?: InCollection;
}) {
  const inCollection = collection !== undefined;
  const inMargin = margin !== undefined;
  const runningNow = () => (inCollection ? window.app.ask.running(docId, true) : window.app.ask.running(docId));
  const stopAnswer = () => (inCollection ? window.app.ask.stop(docId, true) : window.app.ask.stop(docId));
  const [questions, setQuestions] = useState<Question[]>([]);
  const [ready, setReady] = useState(false);
  const [providerId, setProviderId] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [running, setRunning] = useState<number | null>(null);
  /** What has been typed and not sent: 0 for a new question, and under its number for a follow-up to one. Kept while it is out of sight. */
  const [typed, setTyped] = useState<Typed>({});
  /** What it is kept under, so that it is there when the reader comes back to this document. */
  const own = inCollection ? `collection/${docId}` : docId;
  const write = (change: (t: Typed) => Typed) =>
    setTyped((t) => {
      const next = change(t);
      leaveTyped(own, next);
      return next;
    });
  const [error, setError] = useState<string | null>(null);
  /** The questions the app suggested for this document; null until the reader asks for them. */
  const [starters, setStarters] = useState<string[] | null>(null);
  /** Whether there is text to suggest questions from. */
  const [hasText, setHasText] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  /** Whether the reader has opened the suggestions left over, once they have questions of their own. */
  const [moreOpen, setMoreOpen] = useState(false);
  /** Where the passages of earlier questions, kept without their places, were found again. */
  const [found, setFound] = useState<Record<number, Box[]>>({});
  const root = useRef<HTMLElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  /** The turn the reader asked last ("question.turn"), until they open or close a question themselves. */
  const asked = useRef<{ turn: string; placed: boolean; top: boolean } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  /** Where the open flag stands beside the pages, and how tall it may be. Set anew for each one opened, and once more when one opened out of sight is come to. */
  const pin = useRef<{ key: number | null; margin: Margin; settled: boolean; above: boolean; /** Above its passage, it stands on it: its foot is held where its room ends, and it is as tall as what is in it. */ foot?: boolean; top: number; room: number; from: number; /** Lying over the page, it has been seen whole. */ whole?: boolean } | null>(null);
  /** The field the reader is to be typing in as soon as it is there: 0 for the new question, true for whichever is open. */
  const typeNext = useRef<number | boolean>(false);
  /** True when this panel opened while an answer was already arriving, so it may have missed pieces of it. */
  const joined = useRef(false);
  /** The document shown now: what a suggestion asked for an earlier document must not be shown under. */
  const shown = useRef(docId);
  shown.current = docId;

  /** Which field is open for typing: 0 for the new question, a number for a follow-up, null for none. */
  const field = draft ? 0 : open;
  /** The same, as far as it can be seen. */
  const seen = folded ? null : field;
  /** The flag the reader is pointing at: its passage is shown to them. */
  const [pointed, setPointed] = useState<number | null>(null);
  /** The question removed last, for as long as putting it back is offered. */
  const [gone, setGone] = useState<number | null>(null);
  const type = (text: string) => field !== null && write((t) => ({ ...t, [field]: text }));
  /** What has been made out of what the reader is saying into the field, while they say it: "" until there is something, null when they are not speaking. */
  const [hearing, setHearing] = useState<string | null>(null);
  /** What was said goes after what is already typed. */
  const after = (typed: string, said: string) => (typed.trim() && said ? `${typed.trimEnd()} ${said}` : said || typed);
  /** The reader reads over what they said and sends it themselves. */
  const heard = (text: string) => {
    if (field === null) return;
    write((t) => ({ ...t, [field]: after(t[field] ?? "", text) }));
    box.current?.focus({ preventScroll: true });
  };
  // Where the field is as tall as it gets, the latest of what is being said is what is seen of it.
  useEffect(() => {
    if (hearing && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [hearing]);

  /** What the reader has before them where they write: the passage, and what was asked and answered about it. */
  const atHand = (): string => {
    const q = questions.find((x) => x.n === field);
    return [field === 0 ? draft?.about?.anchor.quote : q?.anchor?.quote, ...(q?.turns.flatMap((turn) => [turn.question, turn.answer]) ?? [])].filter(Boolean).join("\n");
  };

  /** Begins a question, about what is selected if something is, and puts the reader in it. */
  const begin = (about: Selected | null) => {
    asked.current = null;
    typeNext.current = 0;
    pin.current = null;
    setOpen(null);
    setDraft({ about, at: about ? null : (margin?.here() ?? null) });
  };
  /** The question that was just copied, for as long as that is said. */
  const [copied, setCopied] = useState<number | null>(null);
  const copy = async (q: Question) => {
    try {
      await window.app.outside.copy(q.turns.map((t) => `${curly(t.question.trim())}\n\n${curly(t.answer.trim())}`).join("\n\n"));
      setCopied(q.n);
      setTimeout(() => setCopied((c) => (c === q.n ? null : c)), 1600);
    } catch (e) {
      setError(message(e));
    }
  };
  const toggle = (n: number | null) => {
    const was = seen;
    if (was !== null) regain(() => root.current?.querySelector<HTMLElement>(`[data-flag="${was}"] > .flag`));
    if (field !== null && !folded) rollUp(root.current);
    asked.current = null;
    setDraft(null);
    setOpen((now) => (now === n && !folded ? null : n));
    if (folded) onUnfold?.();
  };
  /** The words a new question was begun with, and its field as that left it: while the field is still so, they are not the reader's own. */
  const opened = useRef<{ words: string; field: string } | null>(null);
  // Before the screen is drawn, so that what is typed the moment after choosing to ask is not lost.
  useLayoutEffect(() => {
    if (attention === 0) return;
    // Lying over the page, a new question goes with the page, and may be pages away from where the reader is by now.
    const away = () => {
      const field = margin?.narrow ? root.current?.querySelector<HTMLElement>("[data-flag='0'] textarea")?.getBoundingClientRect() : undefined;
      if (!field || !margin) return false;
      const [middle, pane] = [(field.top + field.bottom) / 2, margin.pane.getBoundingClientRect()];
      return middle < pane.top || middle > pane.bottom;
    };
    // Pressed again with nothing written, what brought a question beside the pages puts it away: it would only begin the same one. Not one the reader could not see as they pressed: that press asks for a question, and one is begun where they are.
    if (inMargin && draft && !folded && !unseen && !away() && draft.about === selection && !(typed[0] ?? "").trim() && hearing === null) {
      toggle(null);
      return;
    }
    begin(selection);
    const was = typed[0] ?? "";
    // Words put there for a question the reader then did not write are not left for the next one.
    const own = opened.current?.field === was ? was.slice(opened.current.words.length) : was;
    opened.current = opening ? { words: opening, field: opening + own } : null;
    // Nor kept for another day: only what the reader went on to write is (see `type`).
    if ((opening ?? "") + own !== was) setTyped((all) => ({ ...all, 0: (opening ?? "") + own }));
  }, [attention]);
  // Before the screen is drawn, for where it is to stand is worked out then: with the question open already, nothing would be drawn again.
  useLayoutEffect(() => {
    // A follow-up is brought to the top as one that was just asked is.
    if (show) asked.current = show.i ? { turn: `${show.n}.${show.i}`, placed: false, top: false } : null;
  }, [show]);
  useEffect(() => {
    if (!show) return;
    setDraft(null);
    setOpen(show.n);
    // The pages may just have been brought to it, after it was stood where they were before.
    pin.current = null;
    stand.current();
  }, [show]);
  const first = useRef(show?.n ?? null);
  useLayoutEffect(() => {
    // Nothing beside the pages can be seen, or take the cursor, before the pages are there: it waits for them.
    if (typeNext.current === false || margin === null || !box.current || box.current.disabled) return;
    if (typeNext.current !== true && typeNext.current !== field) return;
    typeNext.current = false;
    box.current.focus({ preventScroll: true });
    // After what was already typed there, to go on from it.
    box.current.setSelectionRange(box.current.value.length, box.current.value.length);
  });

  useEffect(() => {
    let live = true;
    setReady(false);
    setQuestions([]);
    // One may have been asked for already: coming back from a page it led to, the reader finds it open.
    setOpen(first.current);
    first.current = null;
    setTyped(typedLeft(own));
    setFound({});
    setRunning(null);
    setError(null);
    setStarters(null);
    setHasText(false);
    setSuggesting(false);
    setMoreOpen(false);
    void (async () => {
      try {
        const [rec, providers, arriving] = await Promise.all([inCollection ? window.app.collection.get(docId) : window.app.doc.record(docId), window.app.providers.list(), runningNow()]);
        if (!live) return;
        setQuestions(rec.questions);
        setStarters(rec.starters?.core ? rec.starters.questions : null);
        setHasText("hasText" in rec && rec.hasText);
        // A list with nothing in it has nothing else to show; beside a page, the page is what there is to see.
        if (!inMargin && rec.questions.length === 0) setDraft({ about: null, at: null });
        // The record marks an unfinished turn "stopped"; only the app knows whether its answer is still arriving.
        joined.current = arriving !== null;
        if (arriving !== null) {
          setRunning(arriving);
          setOpen(arriving);
        }
        const answers = providers.find((p) => p.chosen);
        setProviderId(answers?.id ?? null);
        setReady(true);
      } catch (e) {
        if (live) setError(message(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [docId, inCollection]);

  /** The documents of a collection that are in it now. Questions suggested about others are no longer offered. */
  const members = collection?.sources.filter((s) => !s.removed).map((s) => s.n).join(",");
  const before = useRef({ docId, members });
  useEffect(() => {
    if (before.current.docId === docId && before.current.members !== members) {
      setStarters(null);
      setMoreOpen(false);
    }
    before.current = { docId, members };
  }, [docId, members]);

  useEffect(
    () =>
      window.app.ask.onUpdate((u) => {
        if (u.docId !== docId || (u.collection === true) !== inCollection) return;
        setQuestions((qs) => applyUpdate(qs, u));
        if (u.type === "waiting") return;
        setRunning(u.type === "text" ? u.n : null);
        if (u.type !== "text" && joined.current) {
          // The final update comes after the record is saved, so the record now has the whole answer.
          joined.current = false;
          void (inCollection ? window.app.collection.get(docId) : window.app.doc.record(docId)).then(
            (rec) => setQuestions(rec.questions),
            () => {},
          );
        }
      }),
    [docId, inCollection],
  );

  useEffect(() => window.app.map.onUpdate((u) => u.docId === docId && (u.collection === true) === inCollection && u.type === "placed" && setQuestions((qs) => withCores(withStandings(qs, u.stands), u.cores ?? {}))), [docId, inCollection]);
  const left = (starters ?? []).filter((s) => !questions.some((q) => q.turns[0]?.question === s));
  /** A document with no text cannot be read, and in a collection what can be read depends on its documents. */
  const readable = collection ? collection.sources.some((s) => !s.removed && s.hasText) : hasText;
  const canSuggest = ready && providerId !== null && readable && starters === null;
  useEffect(() => onAll?.(questions, running, { ready, starters: left, canSuggest, suggesting }), [questions, running, ready, starters, canSuggest, suggesting]);

  /** Where a question's passage lies, as kept with it or as found again; undefined while that is not known. */
  const boxesOf = (q: Question) => q.boxes ?? found[q.n];
  useEffect(() => {
    if (!margin) return;
    let live = true;
    for (const q of questions) {
      if (!q.anchor || boxesOf(q)) continue;
      margin.find(q.anchor).then(
        (boxes) => live && setFound((f) => ({ ...f, [q.n]: boxes })),
        () => live && setFound((f) => ({ ...f, [q.n]: [] })),
      );
    }
    return () => {
      live = false;
    };
    // The questions are looked through again only when there is another one, not as an answer arrives.
  }, [margin, questions.length]);

  useEffect(() => {
    onAsked?.([
      ...questions.filter((q) => q.anchor && boxesOf(q)?.length).map((q) => ({ n: q.n, boxes: boxesOf(q)!, open: q.n === pointed || (q.n === open && !folded) })),
      ...(draft?.about && !folded ? [{ n: 0, boxes: draft.about.boxes, open: true }] : []),
    ]);
  }, [questions.length, found, open, draft, pointed, folded]);

  const numbers = numbersOf(questions);
  /** Where a flag would like to stand: level with its passage; with none, where it was asked; failing both, at the top of its page. */
  const fixes = correctedBy(askings(questions));
  /** The number of the question whose answer put this one right, where there is one. */
  const fixedOf = (n: number, i: number): { fixed?: number } => {
    const num = numbers.get(fixes.get(idOf(n, i)) ?? "");
    return num === undefined ? {} : { fixed: num };
  };
  const gistOf = (t: Turn): { gist: string | null; own?: string } => {
    const own = ownAnswer(t);
    return { gist: curly(closed(t.core?.gist ?? "")) || null, ...(own ? { own } : {}) };
  };
  /** A folded question that would be cut off goes by its name. */
  const folding = (t: Turn): string => (t.core?.name && widthOf(briefly(t)) > FOLDS ? t.core.name : briefly(t));
  const placeOf = (q: Question): Place => {
    const first = boxesOf(q)?.[0];
    return first ? { page: first.page, y: first.y } : (q.at ?? { page: q.anchor?.page ?? 1, y: 0 });
  };
  const draftPlace = (d: Draft): Place => {
    const first = d.about?.boxes[0];
    return first ? { page: first.page, y: first.y } : (d.at ?? { page: d.about?.anchor.page ?? 1, y: 0 });
  };
  useEffect(() => {
    onQuestions?.(questions.map((q) => ({ n: q.n, text: curly(q.turns[0] ? briefly(q.turns[0]) : ""), num: numbers.get(idOf(q.n, 0))!, further: q.turns.slice(1).map((t, i) => ({ num: numbers.get(idOf(q.n, i + 1)) ?? null, text: curly(briefly(t)), ...gistOf(t), ...fixedOf(q.n, i + 1) })), ...(q.turns[0] ? gistOf(q.turns[0]) : { gist: null }), ...fixedOf(q.n, 0), page: q.anchor ? placeOf(q).page : q.at ? (foundOn(q) ?? q.at.page) : null, place: placeOf(q) })));
  }, [questions.reduce((n, q) => n + q.turns.length, 0), questions.length, found, JSON.stringify(questions.map((q) => q.turns.map((t) => [t.said, t.remark?.is, t.core?.gist, t.core?.short, t.mine?.question, t.core?.corrects, t.status]))), [...numbers].join()]);
  const flags = margin
    ? [...questions.map((q) => ({ key: q.n, down: margin.down(placeOf(q)) })), ...(draft && !folded ? [{ key: 0, down: margin.down(draftPlace(draft)) }] : [])].sort((a, b) => a.down - b.down || (a.key || Infinity) - (b.key || Infinity))
    : [];

  // The flags are stood beside the pages once their heights are known. The open one is where its passage is, or
  // higher when too little of it could be seen there, and stays put from then on: its answer grows downwards, as
  // far as the pane's end, and is read on from there by scrolling in it. The others make way for it.
  /** Where the open question's passage begins and ends, down the pane. */
  const passage = (top: number) => {
    const boxes = (draft ? draft.about?.boxes : boxesOf(questions.find((q) => q.n === open)!)) ?? [];
    const ends = boxes.filter((b) => b.page === boxes[0]!.page).map((b) => margin!.down({ page: b.page, y: b.y + b.h }));
    return { top, bottom: Math.max(top, ...ends) };
  };
  // The reader has made the page so large that what is open lies over it: it is put away, to its flag, and the page can be read.
  // Not where the pages were only given less room: that is told by the room in their pane, which may itself still reach as far as it did.
  const beside = useRef<{ narrow: boolean; width: number } | null>(null);
  useEffect(() => {
    const was = beside.current;
    const width = margin ? roomIn(margin.pane) : 0;
    beside.current = margin ? { narrow: margin.narrow, width } : null;
    if (margin?.narrow && was?.narrow === false && was.width === width && open !== null && running !== open && !folded) toggle(null);
  }, [margin]);
  /** A follow-up has just been sent. */
  const again = useRef(false);
  const stand = useRef(() => {});
  stand.current = () => {
    if (!margin || !root.current) return;
    const { pane } = margin;
    const items = flags.map((f) => root.current!.querySelector<HTMLElement>(`[data-flag="${f.key}"]`)!);
    const index = flags.findIndex((f) => f.key === seen);
    const [from, to] = [pane.scrollTop, pane.scrollTop + pane.clientHeight];
    // Beside the page an open question is held in sight while the pages scroll, so that what it says can be looked up in them.
    const held = !margin.narrow;
    /** Lying over the page where there is no room on either side of its passage: the passage is brought to the top, and it stands below that. Null when the pages end too soon, or the passage is long. */
    const bring = (wanted: number, need: number): { top: number; room: number } | null => {
      const its = passage(wanted);
      const to = Math.max(0, Math.min(its.top - EDGE, pane.scrollHeight - pane.clientHeight));
      const room = to + pane.clientHeight - EDGE - (its.bottom + EDGE / 2);
      if (its.bottom === its.top || room < need) return null;
      pane.scrollTo?.({ top: to, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return { top: its.bottom + EDGE / 2, room };
    };
    root.current.style.height = `${pane.querySelector<HTMLElement>(".pages")?.offsetHeight ?? 0}px`;
    // One that has its answer is given what that needs: it goes no further from its passage than it must.
    const slip = index >= 0 && field !== 0 && running !== field ? [...items[index]!.querySelectorAll(".slip > *")].reduce((sum, el) => sum + el.scrollHeight, 0) : 0;
    const all = slip && slip + items[index]!.querySelector<HTMLElement>(".flag")!.offsetHeight + 8;
    const least = Math.min(pane.clientHeight - 2 * EDGE, held || field !== 0 ? Math.min(Math.max(ROOM, pane.clientHeight * SHARE), all || Infinity) : ROOM);
    let moved: number | null = null;
    if (index < 0) pin.current = null;
    else {
      const wanted = flags[index]!.down;
      const now = pin.current;
      // A question just sent stands where it was written.
      const mine = now && now.settled && (now.key === field || (now.key === 0 && asked.current?.turn === `${field}.0`));
      const same = mine && now.margin === margin;
      // The pages have only changed their size: it stays as near its passage as it was.
      if (mine && !same && now.margin.narrow === margin.narrow && now.margin.pane === pane) pin.current = { ...now, key: field, margin, top: now.top + wanted - now.from, from: wanted };
      else if (!same) {
        const inView = wanted >= from - EDGE && wanted <= to;
        // One being written stays by its passage; what is answered is given room. Those before it are not covered while there is room for both.
        const before = items.slice(0, index).map((el) => el.offsetHeight);
        const top = inView ? Math.max(from + EDGE, Math.min(Math.max(wanted, under(before)), to - EDGE - (field === 0 ? ROOM : least))) : wanted;
        // Lying over the page, it must leave its own passage to be read. How tall it is, is known of one being written and of one that has its answer.
        const tall = field === 0 ? items[index]!.offsetHeight : all || undefined;
        const spot = margin.narrow && inView ? clear({ from, to }, passage(wanted), before, field === 0 ? undefined : Math.min(least, ANSWERED), tall) ?? (field === 0 ? null : bring(wanted, Math.min(least, ANSWERED))) : null;
        const above = spot !== null && spot.top < wanted;
        pin.current = { key: field, margin, settled: inView, above, foot: above && tall !== undefined, top, room: Math.min(least, to - EDGE - top), from: wanted, ...spot };
      } else {
        // Just sent: it goes up to where there is room for the answer, before any of that is there.
        if (held && now.key === 0 && field !== 0) {
          const seenAt = Math.max(from + EDGE, Math.min(now.top, to - EDGE - items[index]!.offsetHeight));
          now.top = Math.max(from + EDGE, Math.min(seenAt, to - EDGE - least));
          now.room = to - EDGE - now.top;
          moved = seenAt - now.top;
        } else if (!held && (now.key === 0 ? field !== 0 && (now.foot || now.room < Math.min(least, ANSWERED)) : now.foot && again.current)) {
          // Over the page too little of it would be read there, and one that stands on its passage would rise a line at a time as its answer came:
          // the passage goes up to make room, and is covered only where it cannot. Where the pages end too soon for that, what stood on its passage is read above it, from the top.
          const under = bring(wanted, Math.min(least, ANSWERED));
          if (under || !now.foot) {
            now.top = under?.top ?? Math.max(from + EDGE, Math.min(now.top, to - EDGE - least));
            now.above = false;
            now.room = under?.room ?? to - EDGE - now.top;
          }
          now.foot = false;
        }
        // Something more was asked in one that had gone out of sight with the page: its answer is wanted, and the page stays.
        if (!held && again.current && now.top < from + EDGE) {
          now.top = from + EDGE;
          now.above = false;
          now.room = Math.min(now.room, to - EDGE - now.top);
        }
        again.current = false;
        now.key = field;
      }
      const p = pin.current!;
      // Scrolled up, there is more of the pane for it: it may grow, but never shrinks under the reader's eyes.
      if (!p.above) p.room = Math.max(p.room, Math.min(to - EDGE - (held ? Math.max(from + EDGE, p.top) : p.top), pane.clientHeight - 2 * EDGE));
      // Over the page it goes where the page goes. It ends where the window does all the same: the field at its foot stays in sight.
      const left = held ? Infinity : to - EDGE - p.top;
      if (left >= p.room - 1) p.whole = true;
      const may = Math.max(p.whole ? Math.min(p.room, left) : p.room, Math.min(LEAST_OPEN, pane.clientHeight - 2 * EDGE));
      const { id: of, tall } = offered.current;
      items[index]!.style.maxHeight = `${tall !== null && Number(of.split(".")[0]) === field ? Math.min(tall, may) : may}px`;
    }
    /** Where the foot of one that stands on its passage is held. */
    const foot = index >= 0 && pin.current!.foot ? pin.current!.top + pin.current!.room : null;
    const tops = settle(flags.map((f) => f.down), items.map((el) => el.offsetHeight), index < 0 ? undefined : { index, top: foot === null ? pin.current!.top : foot - items[index]!.offsetHeight });
    items.forEach((el, i) => {
      if (held && i === index) {
        const was = Number(el.dataset["at"] ?? NaN);
        const top = Math.round(tops[i]!);
        el.dataset["held"] = "true";
        el.style.translate = "";
        root.current!.style.setProperty("--held", `${top}px`);
        // It goes from where it was folded, or written, to where it is read.
        const by = moved ?? (el.dataset["at"] !== undefined && was >= from && was <= to ? was - Math.max(top, from + EDGE) : 0);
        if (Math.abs(by) > 1 && el.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) el.animate([{ translate: `0 ${by}px` }, { translate: "0 0" }], { duration: 320, easing: UNFOLD.easing });
        delete el.dataset["at"];
        return;
      }
      delete el.dataset["held"];
      el.dataset["at"] = String(Math.round(tops[i]!));
      // By its own height, which the page then keeps to without being told: what is written in it makes it taller upwards.
      el.style.translate = foot !== null && i === index ? `0 calc(${Math.round(foot)}px - 100%)` : `0 ${Math.round(tops[i]!)}px`;
      // Only a flag that already stands somewhere is seen to move.
      if (!el.dataset["stood"]) requestAnimationFrame(() => (el.dataset["stood"] = "true"));
    });
    // What an open question lies over is not seen by halves. Held in sight, it may stand higher or lower than its place.
    const over = index < 0 ? 0 : items[index]!.offsetHeight;
    const lies = index < 0 ? Infinity : held ? Math.max(from + EDGE, Math.min(tops[index]!, to - EDGE - over)) : tops[index]!;
    items.forEach((el, i) => {
      if (i !== index && tops[i]! + el.offsetHeight > lies + 1 && tops[i]! < lies + over) el.dataset["under"] = "true";
      else delete el.dataset["under"];
    });
  };
  // A question that opens grows out of its flag. What was just sent is open already, and only changes its name.
  const foldedAt = useRef(new Map<string, { w: number; h: number }>());
  useLayoutEffect(() => {
    if (seen === null || !root.current || asked.current?.turn === `${seen}.0`) return;
    unfold(root.current, root.current.querySelector<HTMLElement>(`[data-flag="${seen}"]`), foldedAt.current.get(String(seen)));
  }, [seen]);
  // The size each flag is folded at, for the next time it opens.
  useLayoutEffect(() => {
    for (const flag of root.current?.querySelectorAll<HTMLElement>("[data-flag]:not([data-open]) > .flag") ?? []) foldedAt.current.set(flag.parentElement!.dataset["flag"]!, { w: flag.offsetWidth, h: flag.offsetHeight });
  });
  useLayoutEffect(() => {
    if (!margin || !root.current) return;
    stand.current();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => stand.current());
    for (const el of root.current.querySelectorAll("[data-flag]")) observer?.observe(el);
    return () => observer?.disconnect();
  }, [margin, seen, running, flags.map((f) => `${f.key}@${Math.round(f.down)}`).join()]);
  useEffect(() => {
    const pane = margin?.pane;
    const scrolled = () => stand.current();
    pane?.addEventListener("scroll", scrolled, { passive: true });
    return () => pane?.removeEventListener("scroll", scrolled);
  }, [margin]);

  // What was just asked is put at the top of what scrolls, once, and that then stays where it is: the answer
  // grows downwards from there, so it can be read from its first line while the rest arrives. The room below
  // is what lets a short answer sit at the top too; it gives way as the answer fills it. Beside a page there is
  // less to scroll, and a question already in the upper half is left where it is.
  useLayoutEffect(() => {
    const panel = margin ? thread.current : root.current;
    const spare = room.current;
    if (!panel || !spare) return;
    const mark = asked.current;
    const target = mark && panel.querySelector<HTMLElement>(`[data-turn="${mark.turn}"]`);
    const was = panel.scrollTop;
    spare.style.height = "0px";
    if (!mark || !target) return;
    if (mark.placed && !mark.top) return;
    // Measured from the elements themselves: a panel's scroll height is never less than its own height,
    // so it cannot say how much content there is when the content is short.
    const top = target.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop;
    const below = spare.getBoundingClientRect().top - target.getBoundingClientRect().top + parseFloat(getComputedStyle(panel).paddingBottom);
    // What scrolls beside a page is only as tall as its contents; this is as tall as it can be.
    spare.style.height = "4000px";
    const height = panel.clientHeight;
    if (!mark.placed) mark.top = !margin || top > height / 2;
    spare.style.height = mark.top ? `${Math.max(0, Math.ceil(height - below))}px` : "0px";
    panel.scrollTop = mark.placed || !mark.top ? was : top;
    mark.placed = true;
  });

  useEffect(
    () =>
      whenChosen((id) => {
        setProviderId(id);
        setError((e) => (e === NO_AI ? null : e));
      }),
    [],
  );

  /** Asks `question`: as a follow-up to question `to`, or, when that is null, as a question of its own. Rejects, having put everything back as it was, when the app refuses it. */
  const ask = async (question: string, to: number | null, { about = null, at = null, suggested = false, from }: Partial<Draft> & { suggested?: boolean; from?: PointId | undefined } = {}) => {
    if (running !== null) throw new Error(t("An answer is still arriving."));
    if (!ready || !providerId) throw new Error(NO_AI);
    const n = to ?? questions.reduce((max, q) => Math.max(max, q.n), 0) + 1;
    const turn: Turn = { question, answer: "", status: "stopped", provider: providerId, asked: new Date().toISOString(), ...(from ? { about: from } : {}) };
    const before = { questions, open, draft };
    const anchor = to === null ? (about?.anchor ?? null) : null;
    const place = to !== null ? {} : about?.boxes.length ? { boxes: about.boxes } : at ? { at } : {};
    // Only a question of its own can be a suggested one: a follow-up is the reader's.
    const mark = suggested && to === null ? { suggested: true as const } : {};

    // Shown at once; taken back if the app refuses the question.
    setError(null);
    setQuestions(to === null ? [...questions, { n, anchor, turns: [turn], ...place, ...mark }] : questions.map((q) => (q.n === n ? { ...q, turns: [...q.turns, turn] } : q)));
    setDraft(null);
    setOpen(n);
    again.current = to !== null;
    asked.current = { turn: `${n}.${to === null ? 0 : (questions.find((q) => q.n === n)?.turns.length ?? 0)}`, placed: false, top: false };
    setRunning(n);
    try {
      const started = await window.app.ask.start({ docId, ...(inCollection ? { collection: true } : {}), n: to, anchor, ...place, question, providerId, ...(from ? { about: from } : {}), ...mark });
      if (started.n !== n) {
        setQuestions((qs) => qs.map((q) => (q.n === n ? { ...q, n: started.n } : q)));
        setOpen(started.n);
        setRunning((r) => (r === n ? started.n : r));
      }
      if (!mark.suggested) localStorage.setItem("reading-app.asks", lettersOf(question));
      if (about) onClearSelection?.();
    } catch (e) {
      setQuestions(before.questions);
      setOpen(before.open);
      setDraft(before.draft);
      setRunning(null);
      throw e;
    }
  };
  if (desk)
    desk.current = {
      prepare: () => prepare(),
      ask: (question, about) => ask(question, Number(about.split(".")[0]), { from: about }),
      begin: (question, about, suggested = true) => ask(question, null, { about, suggested }),
      suggest: () => suggest(),
      fold: () => toggle(null),
      seen: () => (folded ? null : (draft ?? open)),
      aside: (of) => void (of !== null && seen !== null && (draft ?? open) === of && !writing && hearing === null && toggle(null)),
      find: async (passage) => (await margin?.find(passage).catch(() => [])) ?? [],
      place: async (ids) => {
        if (!providerId) throw new Error(NO_AI);
        await window.app.map.place(docId, ids, providerId, inCollection);
      },
      move: async (id, move) => {
        const stands = await window.app.map.move(docId, id, move, inCollection);
        setQuestions((qs) => withStandings(qs, { [id]: stands }));
      },
      say: async (id, text) => {
        await window.app.map.say(docId, id, text, inCollection);
        const said = text.trim();
        const saying = ({ said: _was, remark: _of, ...t }: Turn): Turn => ({ ...t, ...(said ? { said } : {}) });
        setQuestions((qs) => qs.map((q) => ({ ...q, turns: q.turns.map((t, i) => (idOf(q.n, i) === id ? saying(t) : t)) })));
      },
      show: (id, change) => setQuestions((qs) => qs.map((q) => ({ ...q, turns: q.turns.map((t, i) => (idOf(q.n, i) === id ? change(t) : t)) }))),
      compare: async (id) => {
        if (!providerId) throw new Error(NO_AI);
        const remark = await window.app.map.compare(docId, id, providerId, inCollection);
        if (remark && shown.current === docId) setQuestions((qs) => qs.map((q) => ({ ...q, turns: q.turns.map((t, i) => (idOf(q.n, i) === id && t.said ? { ...t, remark } : t)) })));
      },
    };
  const send = async () => {
    if (field === null) return;
    const question = (typed[field] ?? "").trim();
    // While the reader speaks, what is in the field is not yet what they said.
    if (!question || running !== null || !ready || !providerId || hearing !== null) return;
    typeNext.current = true;
    const sent = field;
    try {
      await ask(question, sent || null, sent ? {} : { ...draft });
      write((t) => ({ ...t, [sent]: "" }));
    } catch (e) {
      setError(message(e));
    }
  };

  /** Has the AI suggest questions to start on. Nothing is asked: they are listed for the reader to choose from. */
  const suggest = async () => {
    if (!providerId || suggesting) return;
    const forDoc = docId;
    setError(null);
    setSuggesting(true);
    const before = starters;
    // Each is there to be read, and chosen, as soon as it is written.
    const deaf = window.app.ask.onSuggesting((so) => so.docId === forDoc && so.collection === inCollection && shown.current === forDoc && setStarters(so.questions));
    try {
      const made = await (inCollection ? window.app.ask.suggest(docId, providerId, true) : window.app.ask.suggest(docId, providerId));
      if (shown.current === forDoc) setStarters(made);
    } catch (e) {
      if (shown.current === forDoc) (setStarters(before), setError(message(e)));
    } finally {
      deaf();
      if (shown.current === forDoc) setSuggesting(false);
    }
  };

  /** Asks a question the app offered, at the one press: about the passage in hand if there is one, else about the whole. What is being typed stays where it is. */
  const pick = async (question: string) => {
    setMoreOpen(false);
    try {
      await ask(question, null, { about: draft ? draft.about : selection, at: draft?.at ?? margin?.here() ?? null, suggested: true });
    } catch (e) {
      setError(message(e));
    }
  };

  /** Takes a question away, with its follow-ups and their answers. It can be put back for a while. */
  const remove = async (n: number) => {
    setError(null);
    try {
      // Its answer, if one is still arriving, is stopped with it.
      const left = await window.app.ask.remove(docId, n, inCollection);
      if (running === n) setRunning(null);
      setOpen((now) => (now === n ? null : now));
      setQuestions(left);
      setGone(n);
    } catch (e) {
      setError(message(e));
    }
  };
  const putBack = async () => {
    const n = gone;
    if (n === null) return;
    setGone(null);
    try {
      setQuestions(await window.app.ask.restore(docId, n, inCollection));
    } catch (e) {
      setError(message(e));
    }
  };
  useEffect(() => {
    if (gone === null) return;
    const timer = setTimeout(() => setGone(null), UNDO_SHOWN);
    return () => clearTimeout(timer);
  }, [gone]);
  useEffect(() => setGone(null), [docId, inCollection]);

  const stop = async () => {
    try {
      await stopAnswer();
    } catch (e) {
      setError(message(e));
    }
    setRunning(null);
  };

  /** The arrow keys go from an empty field through the questions suggested under it, and back. */
  const steer = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return;
    const stops = [box.current, ...(root.current?.querySelectorAll<HTMLElement>(".core .starters button:enabled") ?? [])];
    const from = stops.indexOf(e.target as HTMLElement);
    if (from < 0 || (from === 0 && box.current!.value)) return;
    const to = stops[from + (e.key === "ArrowDown" ? 1 : -1)];
    if (!to) return;
    e.preventDefault();
    to.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    steer(e);
    // Enter while an input method is composing confirms the composition; it is not "send".
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    void send();
  };

  // Lying over the page, what is open keeps the wheel to itself: the pages do not go from under it.
  useEffect(() => {
    const el = root.current;
    if (!margin?.narrow || !el) return;
    const turn = (e: WheelEvent) => {
      const slip = (e.target as Element).closest?.("[data-open], .draft");
      if (!slip || e.ctrlKey) return;
      const room = (e.target as Element).closest(".thread, textarea");
      if (room && room.scrollHeight > room.clientHeight + 1) return;
      e.preventDefault();
      slip.querySelector(".thread")?.scrollBy({ top: e.deltaY });
    };
    el.addEventListener("wheel", turn, { passive: false });
    return () => el.removeEventListener("wheel", turn);
  }, [margin?.narrow]);

  // Escape folds what is open, wherever the reader is, unless they are typing in something else or something lies over the pages.
  const fold = useRef(() => {});
  fold.current = () => toggle(null);
  useEffect(() => {
    if (seen === null) return;
    const press = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || document.querySelector(".page-tool")) return;
      if (e.target instanceof Element && e.target.closest("input, textarea") && !root.current?.contains(e.target)) return;
      fold.current();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, [seen]);

  /** For each question that stops short of basic facts, the one that would take it further down. */
  const all = askings(questions);
  const offers = nexts(pointsOf(all), all);
  const goDeeper = async (text: string, about: PointId) => {
    try {
      await ask(text, Number(about.split(".")[0]), { from: about });
    } catch (e) {
      setError(message(e));
    }
  };

  /** What leads deeper comes some seconds after the answer, when the reader may be about to press the field: it is put where that does not move, below it as long as there is room to grow. */
  const offered = useRef<{ id: string; below: boolean; since: number; /** Read inside the card, it does not make that taller: the field would be pushed along. */ tall: number | null }>({ id: "", below: true, since: 0, tall: null });
  // With the next answer it grows again.
  if (running !== null) offered.current.tall = null;
  const offerBelow = (id: PointId, n: number): boolean => {
    if (offered.current.id !== id) {
      const its = root.current?.querySelector<HTMLElement>(`[data-flag="${n}"][data-open]`);
      const most = parseFloat(its?.style.maxHeight ?? "");
      // It grows downwards only as far as the window goes: after that it would be pushed up, field and all.
      const low = its !== null && its !== undefined && its.getBoundingClientRect().bottom + OFFER > window.innerHeight;
      // There as the question is opened, it is read after the answer.
      const below = its !== null && its !== undefined && !(its.offsetHeight + OFFER > most || low);
      offered.current = { id, below, since: its ? performance.now() : 0, tall: its && !below ? its.offsetHeight : null };
    }
    return offered.current.below;
  };
  /** A press that was on its way to something else as the offer appeared is not taken for one on it. */
  const tooSoon = () => performance.now() - offered.current.since < SURE;

  /** Which of the open question's turns is being read, once its first lines have gone by: its heading then takes one line, and names that one. */
  const [past, setPast] = useState<number | null>(null);
  useEffect(() => setPast(null), [seen]);
  const passing = (thread: HTMLElement, q: Question) => {
    // It is made room for only where there is much to read, and grows again at the very top: else the two would take turns.
    if (thread.scrollTop <= 0) return setPast(null);
    // It stands in for a question whose own words have gone by: one that is still to be seen there is not said twice.
    const { top } = thread.getBoundingClientRect();
    const by = [...thread.querySelectorAll<HTMLElement>(".follow-up .asked")].filter((el) => el.getBoundingClientRect().bottom <= top + (past ? LINE : 0)).length;
    if (past === null && !(by > 0 && thread.scrollHeight - thread.clientHeight > 2 * LINE) && (thread.scrollTop < PASSED || thread.scrollHeight - thread.clientHeight < 3 * PASSED)) return;
    setPast(Math.min(by, q.turns.length - 1));
  };

  const prepare = () => {
    if (providerId && running === null) void window.app.ask.prepare(docId, providerId, inCollection).catch(() => {});
  };
  const writing = field !== null && Boolean((typed[field] ?? "").trim());
  useEffect(() => {
    if (writing) prepare();
  }, [writing, field, docId, providerId, running === null]);

  const alert = error && <Problem text={error} />;
  /** What stands over the field: what went wrong, or that there is nobody yet to answer what is typed there. Whoever is only reading is not told of that. */
  const over = alert || (ready && providerId === null && <Problem text={NO_AI} />);
  /** The words being typed, and what can be done with them. They are in two pieces: a new question is written on its flag. */
  const words = (placeholder: string): ReactNode => <textarea ref={box} rows={1} value={after(typed[field ?? 0] ?? "", hearing ?? "")} placeholder={placeholder} aria-label={placeholder} disabled={!ready} readOnly={hearing !== null} onChange={(e) => type(e.target.value)} onKeyDown={onKeyDown} />;
  const actions = (
    <div className="actions">
      <VoiceInput disabled={!ready} said={atHand} onHearing={setHearing} onText={heard} onError={setError} />
      {running !== null && running === open ? (
        <button className="btn" onClick={stop}>
          {t("Stop")}
        </button>
      ) : (
        <button className="btn icon primary" aria-label={t("Send")} title={running === null ? t("Send (Return)") : t("An answer is still arriving")} onClick={send} disabled={!ready || !providerId || running !== null || hearing !== null || !(typed[field ?? 0] ?? "").trim()}>
          <Send />
        </button>
      )}
    </div>
  );
  const suggestions = (folded: boolean) => (
    <>
      {canSuggest && (
        <button className="btn" disabled={suggesting} onClick={() => void suggest()}>
          {!suggesting ? t("Suggest questions") : inCollection ? t("Reading the documents…") : t("Reading the document…")}
        </button>
      )}
      {left.length > 0 && folded && (
        <button className="more" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}>
          <Chevron />
          {left.length === 1 ? t("1 suggested question") : t("{0} suggested questions", left.length)}
        </button>
      )}
      {left.length > 0 && (!folded || moreOpen) && (
        <div className="core">
          {left.length === starters?.length && <p>{t("The answers to these give you the core of {0}.", inCollection ? t("the documents") : t("the document"))}</p>}
          <ul className="starters" role="group" aria-label={t("Suggested questions")} onKeyDown={steer}>
            {left.map((s) => (
              <li key={s}>
                <button disabled={running !== null} onClick={() => void pick(s)}>
                  <Plus />
                  {curly(s)}
                </button>
              </li>
            ))}
          </ul>
          {suggesting && (
            <p className="coming" role="status">
              {t("Writing the next one…")}
            </p>
          )}
        </div>
      )}
    </>
  );
  /** The edge of what is open, which the reader takes hold of to make it wider, where the pages let its width be changed. */
  const edge = margin?.widen && !folded && <Edge width={margin.slip} onWidth={margin.widen} alone={margin.narrow} />;
  const showing = inMargin && !folded && (field !== null || (questions.length === 0 && ready && left.length > 0));
  useLayoutEffect(() => onBeside?.(showing), [showing]);
  /** What went wrong while nothing is open. It stands in a corner of the window, so beside the pages, which move, it is not among what is drawn with them. */
  const strip = seen === null && alert && (
    <div className="trouble">
      {alert}
      <button className="btn icon" aria-label={t("Close")} title={t("Close")} onClick={() => setError(null)}>
        <Close />
      </button>
    </div>
  );
  /** What a screen reader is told of an answer: that it is on its way, and that it is there. */
  const wasRunning = useRef(false);
  if (running !== null) wasRunning.current = true;
  const told = running !== null ? t("Answering") : !wasRunning.current ? "" : error || questions.some((q) => q.n === open && q.turns.at(-1)?.status === "failed") ? t("The answer could not be finished") : t("The answer is there");
  const invite = ready && questions.length === 0 && !folded && !(inMargin && draft);

  return (
    <section ref={root} className={`conversation ${inMargin ? "margin" : "list"}`} aria-label={t("Questions")} data-narrow={margin?.narrow || undefined} data-tabs={margin?.narrow || folded || undefined} data-wide={margin?.wide || undefined} style={margin ? ({ left: `${margin.edge}px`, "--slip": `${margin.slip}px`, "--flags": `${margin.flags}px`, "--reach": `${REACH}px` } as CSSProperties) : undefined} hidden={margin === null}>
      <p className="unseen" aria-live="polite">
        {told}
      </p>
      {invite && (
        <div className="invite">
          {!(inMargin && left.length > 0) && <p>{inCollection ? t("Ask a question of these documents.") : t("Select a passage and ask about it, or just ask.")}</p>}
          {inMargin && suggestions(false)}
        </div>
      )}
      <ol className="questions">
        {questions.map((q) => {
          const isOpen = seen === q.n;
          const last = q.turns.length - 1;
          const read = isOpen && past !== null && numbers.has(idOf(q.n, past)) ? past : 0;
          // It stands beneath the last answer, and is read as leading on from that: one that leads on from another is left to the map.
          const lastOne = q.turns[last]?.stands ? pointsOf(all).findLast((p) => p.n === q.n)?.id : undefined;
          const offer = running === q.n ? undefined : offers.find((o) => o.under.id === lastOne);
          const below = isOpen && offer !== undefined && offerBelow(offer.under.id, q.n);
          const deeper = offer && (
            // The reader is writing just above it: a press beside the question itself does not take them out of the field.
            <div className="deeper" onMouseDown={(e) => below && !(e.target as Element).closest("button") && (e.preventDefault(), box.current?.focus({ preventScroll: true }))}>
              <p>{t("One level deeper")}</p>
              <ul className="starters">
                <li>
                  <button disabled={running !== null} onClick={() => (tooSoon() ? box.current?.focus({ preventScroll: true }) : void goDeeper(offer.text, offer.under.id))}>
                    <Plus />
                    {offer.text}
                  </button>
                </li>
              </ul>
            </div>
          );
          return (
            <li key={q.n} data-flag={q.n} data-turn={`${q.n}.0`} data-open={isOpen || undefined} data-lengthy={(isOpen && lengthy(q.turns[read]?.question ?? "")) || undefined} data-past={(isOpen && past !== null) || undefined}>
              {isOpen && edge}
              <button className="flag" aria-expanded={isOpen} title={(margin?.narrow || folded || (inMargin && q.turns[0] && folding(q.turns[0]) !== q.turns[0].question)) && !isOpen ? q.turns[0]?.question : undefined} onClick={() => toggle(q.n)} onPointerEnter={() => setPointed(q.n)} onPointerLeave={() => setPointed(null)} onFocus={(e) => e.currentTarget.matches(":focus-visible") && setPointed(q.n)} onBlur={() => setPointed(null)}>
                <span className="num">{numbers.get(idOf(q.n, read)) ?? numbers.get(idOf(q.n, 0))}</span>
                <span className="text">{curly(q.turns[read] ? (isOpen ? (lengthy(q.turns[read]!.question) ? briefly(q.turns[read]!) : q.turns[read]!.question) : inMargin ? folding(q.turns[read]!) : briefly(q.turns[read]!)) : "")}</span>
                {running === q.n && !isOpen && <span className="arriving" role="img" aria-label={t("Its answer is arriving")} />}
              </button>
              {isOpen && (
                <button className="fold" aria-label={t("Fold")} title={t("Fold (Esc)")} onClick={() => toggle(q.n)}>
                  <Close />
                </button>
              )}
              {isOpen && (
                <button className="remove-question" aria-label={t("Remove question")} title={t("Remove question")} onClick={() => void remove(q.n)}>
                  <Bin />
                </button>
              )}
              {isOpen && running !== q.n && (
                <button className="copy-question" aria-label={copied === q.n ? t("Copied") : t("Copy question and answer")} title={copied === q.n ? t("Copied") : t("Copy question and answer")} onClick={() => void copy(q)}>
                  {copied === q.n ? <Check /> : <Copy />}
                </button>
              )}
              {isOpen && (
                <div className="slip">
                  <div className="thread" ref={thread} onScroll={(e) => passing(e.currentTarget, q)}>
                    {q.suggested && <p className="from">{t("Suggested by the app")}</p>}
                    {lengthy(q.turns[0]?.question ?? "") && <p className="whole">{curly(q.turns[0]!.question)}</p>}
                    {/* Beside the page the passage is in sight, marked. It is repeated only where it could not be found there. */}
                    {q.anchor && (!inMargin || boxesOf(q)?.length === 0) && (
                      <p className="passage">
                        <span className="page">{t("p. {0}", q.anchor.page)}</span> <span className="quote">{q.anchor.quote}</span>
                      </p>
                    )}
                    {q.turns.map((t, i) => (
                      <div className={i ? "follow-up" : "first"} key={i} {...(i ? { "data-turn": `${q.n}.${i}` } : {})}>
                        {i > 0 && (
                          <p className="asked">
                            {numbers.has(idOf(q.n, i)) && <span className="num">{numbers.get(idOf(q.n, i))}</span>}
                            {curly(t.question)}
                          </p>
                        )}
                        <TurnView turn={t} arriving={running === q.n && last === i} corrected={fixedOf(q.n, i).fixed} collection={collection && { ...collection, onCite: (s, page, from) => collection.onCite(s, page, { n: q.n, ...from }) }} onPage={inMargin ? onPage : undefined} />
                      </div>
                    ))}
                    {deeper && !below && deeper}
                    {inMargin && <div ref={room} aria-hidden="true" />}
                  </div>
                  <div className="foot">
                    {over}
                    <div className="ask">
                      {words(t("Ask a follow-up"))}
                      {actions}
                    </div>
                    {below && deeper}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {gone !== null && (
        <p className="removed-strip" role="status">
          {t("Question removed")} <button onClick={() => void putBack()}>{t("Undo")}</button>
        </p>
      )}
      {draft && !folded && (
        <div className="draft" data-flag={0} data-open="true" role="group" aria-label={t("New question")}>
          {edge}
          <div className="flag">{words(draft.about ? t("Ask about the selection") : inCollection ? t("Ask these documents") : t("Ask a question"))}</div>
          <button className="fold" aria-label={t("Close")} title={t("Close (Esc). What you typed is kept.")} onClick={() => toggle(null)}>
            <Close />
          </button>
          <div
            className="slip"
            onMouseDown={(e) => {
              // The whole of it is one sheet to write on.
              if ((e.target as Element).closest("button, a, [role=alert], input")) return;
              e.preventDefault();
              box.current?.focus();
            }}
          >
            <div className="foot">
              {over}
              <div className="ask">
                {actions}
              </div>
              {suggestions(questions.length > 0 || Boolean(typed[0]?.trim()))}
            </div>
          </div>
        </div>
      )}
      {!inMargin && <div ref={room} aria-hidden="true" />}
      {inMargin && strip ? createPortal(strip, document.body) : strip}
    </section>
  );
}
