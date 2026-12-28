import { said, t } from "../../shared/i18n";
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { askings, briefly, correctedBy, numbersOf, type Asking } from "../../shared/map";
import { holds, inBrief, notebookOf, type Entry, type Item } from "../../shared/notebook";
import { HIGHLIGHT_COLORS, worthSettingOut } from "../../shared/notes";
import { curly, kept } from "../../shared/answer";
import type { Section } from "../../shared/sections";
import type { ExportAs, ExportWhat, Mine, Note, Place, PointId, Question, Stated, WrapUp } from "../../shared/types";
import { askedSince, between, ending, wrappable } from "../../shared/wrap-up";
import { holdStill } from "./hold-still";
import { Close, Larger, Smaller } from "./icons";
import { unsavedNotes } from "./left";
import { NoteField, type NoteFieldHandle } from "./NoteField";
import { Exporter } from "./Exporter";
import { usePutAway } from "./put-away";
import { Reading } from "./reading";
import { Views } from "./Views";
import { VoiceInput } from "./VoiceInput";
import "./notebook.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const HOLDS = {
  notes: t("Your notes and highlights, and every question with its whole answer."),
  summary: t("Every question with its answer in a sentence, and the passages you wrote on."),
};
const WITH_HIGHLIGHTS = { ...HOLDS, highlights: t("Your highlights, with the notes you wrote on them.") };

type View = "everything" | "questions" | "highlights" | "wrap-up";
const VIEW = "notebook shows";
/** Whether what the reader writes is set out by the AI; theirs to say, and remembered. */
const TIDY = "notebook tidies";
/** The note that is being written, where it will stand among the others: the last of its place. */
const DRAFT = Number.MAX_SAFE_INTEGER;
const viewLast = (): View => {
  const was = localStorage.getItem(VIEW);
  return was === "questions" || was === "highlights" || was === "wrap-up" ? was : "everything";
};

/** A marked passage, between what is before and after it: for a word, the rest of its sentence. */
function inSentence({ anchor, sentence = "" }: Note): [string, string, string] {
  const at = sentence.indexOf(anchor!.quote);
  return at < 0 ? ["", anchor!.quote, ""] : [sentence.slice(0, at), anchor!.quote, sentence.slice(at + anchor!.quote.length)];
}

/** The notebook is being written in. Otherwise it is there to be read: only words, and what leads somewhere. */
const Editing = createContext(false);

/** Something the reader can word: a field while they are writing in the notebook, else the words alone, those that could not be kept yet among them. */
function Field(field: ComponentProps<typeof NoteField>) {
  const editing = useContext(Editing);
  const doc = useContext(Reading)?.id;
  if (editing) return <NoteField {...field} />;
  const words = (doc && unsavedNotes(doc)[field.of]?.trim()) || field.value;
  return words ? <p className="words">{words}</p> : null;
}

/**
 * A place for the reader's own words on something, as many lines as they like, typed or spoken. The microphone comes
 * with the reader, beneath what they write. Where there are no words yet nothing waits to be filled in: the reader asks for the place.
 */
function Writing({ of, label, placeholder, value, onSave }: { of: string | number; label: string; placeholder: string; value: string; onSave: (text: string) => Promise<void> }) {
  const field = useRef<NoteFieldHandle>(null);
  const editing = useContext(Editing);
  const doc = useContext(Reading)?.id;
  const [entered, setEntered] = useState(false);
  const [asked, setAsked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) setAsked(false);
  }, [editing]);
  if (!editing) return <Field of={of} label={label} placeholder={placeholder} value={value} onSave={onSave} />;
  // What was typed and could not be kept is not hidden behind a button.
  if (value === "" && !asked && !(doc && unsavedNotes(doc)[of]))
    return (
      <button className="add" onClick={() => setAsked(true)}>
        {placeholder}
      </button>
    );
  return (
    <div className="writing" data-empty={value === "" || undefined} onFocus={() => setEntered(true)}>
      <NoteField of={of} ref={field} label={label} placeholder={placeholder} value={value} autoFocus={asked} lines onSave={onSave} />
      {entered && (
        // The reader stays in the field while they speak: what is said goes where they are writing.
        <div className="speak" onMouseDown={(e) => e.preventDefault()}>
          <VoiceInput disabled={false} onText={(text) => field.current?.append(text)} onError={setProblem} />
        </div>
      )}
      {problem && (
        <p className="alert" role="alert">
          {said(problem)}
        </p>
      )}
    </div>
  );
}

/** A note as it is read: its lines, and those that begin with "- " as a list. */
function Words({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const item = /^\s*[-•]\s+(.*)$/.exec(line);
    const last = blocks.at(-1);
    if (last && last.list === Boolean(item)) last.lines.push(item ? item[1]! : line);
    else blocks.push({ list: Boolean(item), lines: [item ? item[1]! : line] });
  }
  return (
    <>
      {blocks.map(({ list, lines }, i) =>
        list ? (
          <ul key={i}>
            {lines.map((line, j) => (
              <li key={j}>{line}</li>
            ))}
          </ul>
        ) : (
          lines.join("\n").trim() && (
            <p key={i} className="words">
              {lines.join("\n").trim()}
            </p>
          )
        ),
      )}
    </>
  );
}

/**
 * Where a new note is written: room for several lines from the start, typed or spoken as it comes. Looking elsewhere
 * keeps nothing yet. It is kept by "Save", by Escape, and when the notebook is put away; "Cancel" keeps none of it.
 */
function Jot({ of, tidy, onTidy, onSave, onClose }: { of: string; tidy: boolean; onTidy: (on: boolean) => void; onSave: (text: string) => Promise<void>; onClose: () => void }) {
  const field = useRef<NoteFieldHandle>(null);
  const here = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // In braces: where scrolling answers with a promise, an effect that handed it on would have it taken for what undoes the effect.
  useEffect(() => {
    here.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div className="jot" ref={here}>
      <NoteField of={of} ref={field} label={t("Your note")} placeholder={t("Write or say it as it comes.")} value="" autoFocus lines stays onSave={onSave} onDone={onClose} />
      {/* The reader stays in the field while they use what is beneath it. */}
      <div className="tools" onMouseDown={(e) => e.preventDefault()}>
        <VoiceInput label={t("Speak")} disabled={false} onText={(text) => field.current?.append(text)} onError={setProblem} />
        <label className="tidy">
          <input type="checkbox" checked={tidy} onChange={(e) => onTidy(e.target.checked)} />
          {t("Tidy with AI")}
        </label>
        <span className="gap" />
        <button className="btn" onClick={() => (field.current?.drop(), onClose())}>
          {t("Cancel")}
        </button>
        <button className="btn primary" onClick={() => void field.current?.commit().then((kept) => kept && onClose())}>
          {t("Save")}
        </button>
      </div>
      {problem && (
        <p className="alert" role="alert">
          {said(problem)}
        </p>
      )}
    </div>
  );
}

/** What the rows of questions are drawn with. */
interface Book {
  numbers: Map<PointId, number>;
  /** The number of the question whose answer put this one's right. */
  fixed: (id: PointId) => number | undefined;
  /** The page a question is about, where that is known. */
  pages: Readonly<Record<number, number | null>>;
  onOpen: (n: number, i: number) => void;
  onReword: (id: PointId, change: Mine) => Promise<void>;
  onSay: (id: PointId, text: string) => Promise<void>;
}

/** One question: its number and words, what its answer comes to, and what the reader has to say of it. */
function Asked({ asking: { id, n, i, turn }, book }: { asking: Asking; book: Book }) {
  const editing = useContext(Editing);
  const num = book.numbers.get(id);
  const page = i === 0 ? book.pages[n] : null;
  const words = curly(briefly(turn));
  const fixed = book.fixed(id);
  const brief = curly(inBrief(turn));
  const beside = turn.said && turn.remark && turn.remark.is !== "fits" ? turn.remark.text : null;
  return (
    <div className="asking">
      <div className="topline">
        {editing ? (
          <div className="ask">
            {num !== undefined && <span className="num">{num}</span>}
            <NoteField of={`${id}/question`} label={t("Question")} placeholder={turn.question} value={words} or={words} clears={turn.mine?.question !== undefined} onSave={(question) => book.onReword(id, { question })} />
          </div>
        ) : (
          <button className="ask" onClick={() => book.onOpen(n, i)} aria-label={num === undefined ? undefined : `${num} ${words}`}>
            {num !== undefined && <span className="num">{num}</span>}
            <span>{words}</span>
          </button>
        )}
        <span className="side">
          {page != null && <span className="where">{t("p. {0}", page)}</span>}
        </span>
      </div>
      <div className="of">
        {brief && (
          <div className="gist" data-mine={turn.mine?.gist !== undefined || undefined} data-fixed={fixed !== undefined || undefined}>
            <Field of={`${id}/gist`} label={t("Answer in short")} placeholder="" value={brief} or={brief} onSave={(gist) => book.onReword(id, { gist })} clears={turn.mine?.gist !== undefined} />
          </div>
        )}
        {fixed !== undefined && <p className="fixed">{t("Corrected in {0}", fixed)}</p>}
        {turn.said && (
          <div className="own">
            <span className="whose">{t("In your words:")}</span>
            <Field of={`${id}/said`} label={t("In your own words")} placeholder="" value={turn.said} onSave={(text) => book.onSay(id, text)} />
          </div>
        )}
        {beside && (
          <p className="beside">
            <span className="whose">{t("Beside the answer:")}</span> {beside}
          </p>
        )}
        <Writing of={`${id}/note`} label={t("Your note")} placeholder={t("Add a note")} value={turn.mine?.note ?? ""} onSave={(note) => book.onReword(id, { note })} />
      </div>
    </div>
  );
}

/** A question, and beneath it what was asked about its answer. */
const Line = ({ entry, book }: { entry: Entry; book: Book }): ReactNode => (
  <li className="question">
    <Asked asking={entry.asking} book={book} />
    {entry.with.map((a) => (
      <Asked key={a.id} asking={a} book={book} />
    ))}
    {entry.under.length > 0 && (
      <ol>
        {entry.under.map((e) => (
          <Line key={e.asking.id} entry={e} book={book} />
        ))}
      </ol>
    )}
  </li>
);

/** The questions written up as one text, as the notebook is given them. */
export interface WrapUpOf {
  /** Null until the reader has had it done. */
  text: WrapUp | null;
  /** The finished paragraphs of the one that is being written now. Null when none is. */
  coming: Stated[][] | null;
  /** Why it could not be written, the last time it was asked for. */
  problem: string | null;
  /** Has it written, from all the questions that are answered now. */
  onWrite: () => void;
  /** Calls off the one that is being written: the one there was is there again. */
  onStop: () => void;
}

/** Lines where a text will stand that is still being written, a paragraph each: how much of the width each takes. */
const TO_COME: readonly (readonly number[])[] = [
  [100, 97, 100, 58],
  [100, 100, 94, 100, 36],
  [100, 72],
];

/**
 * What the reader's questions come to, as one text. An AI writes it from the questions and their answers when the reader
 * asks for it, and again only when they ask again; it is shown as it is written, a paragraph after the other, in the
 * place of the one there was. Each statement is followed by the questions it rests on, by the numbers they have now: a
 * press on one goes to that question.
 */
function WrappedUp({ of: { text, coming, onWrite, onStop }, questions, book }: { of: WrapUpOf; questions: Question[]; book: Book }) {
  const from = wrappable(questions);
  if (!text && !coming)
    return (
      <div className="wrap-up">
        {from.length === 0 ? (
          <p className="hint">{t("Questions you ask about the document can be written up here as one text.")}</p>
        ) : (
          <>
            <p className="hint">{from.length === 1 ? t("Your question and its answer, written up as one text.") : t("Your {0} questions and their answers, written up as one text.", from.length)}</p>
            <button className="btn" onClick={onWrite}>
              {t("Generate")}
            </button>
          </>
        )}
      </div>
    );
  const since = text ? askedSince(text, questions) : 0;
  const made = !text ? "" : text.from.length === 1 ? t("Written from 1 question.") : t("Written from {0} questions.", text.from.length);
  const known = new Map(from.map((a) => [a.id, a]));
  /** The questions a statement rests on, those that are still there. */
  const rests = ({ on }: Stated) => on.flatMap((id) => known.get(id) ?? []);
  const paragraphs = coming ?? text?.text ?? [];
  return (
    <div className="wrap-up">
      <div className="about">
        {coming ? (
          <>
            <p className="turn-note thinking" role="status">
              {t("Writing it up…")}
            </p>
            <button className="btn" onClick={onStop}>
              {t("Cancel")}
            </button>
          </>
        ) : (
          <>
            <p>
              {made}
              {since > 0 && `${between({ says: made, on: [] })}${since === 1 ? t("1 asked since.") : t("{0} asked since.", since)}`}
            </p>
            {since > 0 && (
              <button className="btn" onClick={onWrite}>
                {t("Refresh")}
              </button>
            )}
          </>
        )}
      </div>
      {paragraphs.length > 0 && (
        <div className="text">
          {paragraphs.map((paragraph, i) => {
            // It is set as an answer is, and for the whole of it: a quotation may open in a statement and close in the next.
            const says = kept(curly(paragraph.map((s) => s.says).join("\n"))).split("\n");
            return (
              <p key={i}>
                {paragraph.map((stated, j) => {
                  const on = rests(stated);
                  // Its numbers stay on the line of its last letters: no line begins with a number.
                  const [words, end] = on.length > 0 ? ending(says[j]!) : [says[j]!, ""];
                  return (
                    <Fragment key={j}>
                      {j > 0 && between(paragraph[j - 1]!, rests(paragraph[j - 1]!).length > 0)}
                      {words}
                      {on.length > 0 && (
                        <span className="end">
                          {end}
                          {on.map((a) => (
                            <button key={a.id} className="on" aria-label={`${a.num} ${curly(briefly(a.turn))}`} title={curly(briefly(a.turn))} onClick={() => book.onOpen(a.n, a.i)}>
                              {a.num}
                            </button>
                          ))}
                        </span>
                      )}
                    </Fragment>
                  );
                })}
              </p>
            );
          })}
        </div>
      )}
      {coming && (
        <div className="arriving" aria-hidden="true">
          {/* A paragraph that has come takes the place of one that was to come; the last of them stands for the one being written. */}
          {TO_COME.slice(Math.min(coming.length, TO_COME.length - 1)).map((lines, i) => (
            <div key={i}>
              {lines.map((share, j) => (
                <i key={j} style={{ width: `${share}%` }} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * What the reader asked of one document, marked in it and wrote about it, laid out as the document is: under each of
 * its sections their questions and highlights as they lie in it, what was asked about an answer beneath that answer.
 * It is there to be read when it is opened. "Add note" opens a place to write where they are in the document, and
 * what is written there stands among what they marked there; an AI sets it out if they want that, and sees nothing
 * else of theirs. Once they choose to edit they can change all of it, and add a note to a question or a highlight.
 * What their questions come to, written up as one text, has a view of its own: that is the AI's, and not theirs to change.
 */
export function Notebook({
  notes,
  questions,
  wrapUp,
  sections,
  pages,
  onOpenQuestion,
  onClose,
  place,
  onAdd,
  onSetOut,
  onEdit,
  onRemove,
  onReword,
  onSay,
  onGoTo,
  onSection,
  onCopy,
  onExport,
  large,
  onLarge,
}: {
  notes: readonly Note[];
  questions: Question[];
  wrapUp: WrapUpOf;
  /** The document's sections; null until they have been looked for. */
  sections: Section[] | null;
  /** The page each question is about, by its number. */
  pages: Readonly<Record<number, number | null>>;
  onOpenQuestion: (n: number, i: number) => void;
  onClose: () => void;
  /** Where the reader is in the document; null when that cannot be told. */
  place: () => Place | null;
  /** Keeps a note written at a place in the document, or, with none, on the whole of it. */
  onAdd: (text: string, at?: Place) => Promise<Note>;
  /** Has the AI set a note out. Rejects when it could not. */
  onSetOut: (id: number) => Promise<void>;
  onEdit: (id: number, text: string) => Promise<void>;
  onRemove: (id: number) => Promise<void>;
  /** Keeps how the reader puts a question or its answer in short, or their note on it. */
  onReword: (id: PointId, change: Mine) => Promise<void>;
  /** Keeps what they say of an answer in their own words. */
  onSay: (id: PointId, text: string) => Promise<void>;
  onGoTo: (note: Note) => void;
  onSection: (section: Section) => void;
  /** Puts the notebook on the clipboard. */
  onCopy: () => Promise<void>;
  /** Saves it all, or a summary, as a file. Gives the file's name, or null when the reader cancels. */
  onExport: (what: ExportWhat, as: ExportAs) => Promise<string | null>;
  /** It has the window to itself, and not only the room beside the pages. */
  large: boolean;
  onLarge: (large: boolean) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const foot = usePutAway<HTMLDivElement>(exporting, setExporting);
  const [view, setView] = useState<View>(viewLast);
  const [editing, setEditing] = useState(false);
  const leaves = useRef<HTMLDivElement>(null);
  /** The fields come and go between the lines, and the lines get longer or shorter: the reader stays at theirs. */
  const still = (change: () => void) => holdStill(leaves.current, "h3, .topline", change);
  /** Where a note is being written: a place in the document, or the whole of it. */
  const [jot, setJot] = useState<Place | "whole" | null>(null);
  const [tidy, setTidy] = useState(() => localStorage.getItem(TIDY) !== "no");
  /** The notes the AI is setting out. */
  const [settingOut, setSettingOut] = useState<ReadonlySet<number>>(new Set());
  const doc = useContext(Reading)?.id;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** What could not be kept is said by its field; by the notebook when that is gone, because the reader was done. */
  const reading = useRef(true);
  reading.current = !editing;
  /** Why the words left last were not kept. Leaving a field for "Done" may fail before the reader is done. */
  const unkept = useRef<string | null>(null);
  const heard = <T,>(kept: Promise<T>): Promise<T> =>
    kept.then(
      (given) => ((unkept.current = null), given),
      (e: unknown) => {
        unkept.current = message(e);
        if (reading.current) setError(unkept.current);
        throw e;
      },
    );

  const highlights = notes.filter((n) => n.anchor);
  const numbers = numbersOf(questions);
  const fixes = correctedBy(askings(questions));
  const book: Book = { numbers, fixed: (id) => numbers.get(fixes.get(id) ?? ""), pages, onOpen: onOpenQuestion, onReword: (...to) => heard(onReword(...to)), onSay: (...to) => heard(onSay(...to)) };
  /** What the reader wrote in the notebook is shown with everything else only. */
  const writing = view === "everything";
  /** What they asked and marked is listed, unless the view is of the text their questions come to. */
  const listed = view !== "wrap-up";
  /** Why that text could not be written is said where it stands. */
  const amiss = error ?? (listed ? null : wrapUp.problem);
  const drafted: Note[] = writing && jot && jot !== "whole" ? [{ id: DRAFT, anchor: null, boxes: [], text: "", at: jot, made: "" }] : [];
  const { whole, parts } = notebookOf(view === "highlights" ? [] : questions, [...(writing ? notes : view === "questions" ? [] : highlights), ...drafted], sections ?? []);
  const shown = parts.filter(holds);

  const setOut = async (id: number) => {
    setSettingOut((now) => new Set(now).add(id));
    try {
      await onSetOut(id);
    } catch (e) {
      // The note is kept all the same: a reader who sees why the AI failed is not left to think that it was lost.
      setError(`${t("Saved as you wrote it.")} ${said(message(e))}`);
    } finally {
      setSettingOut((now) => new Set([...now].filter((n) => n !== id)));
    }
  };
  /** Opens the place to write, where the reader is. */
  const begin = () => {
    const at = place();
    if (!writing) (localStorage.setItem(VIEW, "everything"), setView("everything"));
    still(() => setJot(at ?? "whole"));
  };
  const keep = async (text: string) => {
    const note = await heard(onAdd(text, jot && jot !== "whole" ? jot : undefined));
    if (tidy && worthSettingOut(text)) void setOut(note.id);
  };
  const composer = jot && (
    <Jot
      of={jot === "whole" ? "new" : `about/${jot.page}/${jot.y}`}
      tidy={tidy}
      onTidy={(on) => (localStorage.setItem(TIDY, on ? "yes" : "no"), setTidy(on))}
      onSave={keep}
      onClose={() => still(() => setJot(null))}
    />
  );

  const copy = async () => {
    try {
      await onCopy();
      setError(null);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setError(message(e));
    }
  };
  const remove = (id: number) => onRemove(id).catch((e: unknown) => setError(message(e)));

  /** A note the reader wrote in the notebook: read, with what the AI did to it; or, while they edit, to be changed or taken away. */
  const own = (note: Note) => {
    const words = (doc && unsavedNotes(doc)[note.id]?.trim()) || note.text;
    return (
      <div className="topline">
        <div>
          {editing ? <Writing of={note.id} label={t("Your note")} placeholder={t("Add a note")} value={note.text} onSave={(text) => heard(text ? onEdit(note.id, text) : onRemove(note.id))} /> : <Words text={words} />}
          {!editing && settingOut.has(note.id) && (
            <p className="after" role="status">
              {t("The AI is setting it out…")}
            </p>
          )}
          {!editing && note.wrote !== undefined && !settingOut.has(note.id) && (
            <p className="after">
              {t("Set out by the AI.")}
              <button className="quietly" onClick={() => void heard(onEdit(note.id, note.wrote!)).catch(() => {})}>
                {t("Show as I wrote it")}
              </button>
            </p>
          )}
        </div>
        <span className="side">
          {editing ? (
            <button className="quietly" aria-label={t("Remove note")} onClick={() => void remove(note.id)}>
              {t("Remove")}
            </button>
          ) : (
            note.at && <span className="where">{t("p. {0}", note.at.page)}</span>
          )}
        </span>
      </div>
    );
  };

  const row = (item: Item) =>
    "entry" in item ? (
      <Line key={item.entry.asking.id} entry={item.entry} book={book} />
    ) : item.note.id === DRAFT ? (
      <li className="jotted" key="jot">
        {composer}
      </li>
    ) : !item.note.anchor ? (
      <li className="jotted" key={`note ${item.note.id}`}>
        {own(item.note)}
      </li>
    ) : (
      <li className="marked" key={`note ${item.note.id}`}>
        <div className="topline">
          <button className="passage" data-color={item.note.color ?? HIGHLIGHT_COLORS[0]} title={t("Show on the page")} onClick={() => onGoTo(item.note)}>
            {inSentence(item.note).map((part, i) => (i === 1 ? <span key={i} className="quote">{part}</span> : part))}
          </button>
          <span className="side">
            {editing ? (
              <button className="quietly" aria-label={t("Remove highlight")} onClick={() => void remove(item.note.id)}>
                {t("Remove")}
              </button>
            ) : (
              <span className="where">{t("p. {0}", item.note.anchor!.page)}</span>
            )}
          </span>
        </div>
        <Writing of={item.note.id} label={t("Your note")} placeholder={t("Add a note")} value={item.note.text} onSave={(text) => heard(onEdit(item.note.id, text))} />
      </li>
    );

  return (
    <Editing.Provider value={editing}>
    <section className="notebook" aria-label={t("Notebook")} data-editing={editing || undefined}>
      <header>
        <div className="top">
          <p className="name">{t("Notebook")}</p>
          <div className="does">
            <button className="btn primary" disabled={jot !== null} onClick={begin}>
              {t("Add note")}
            </button>
            <button className="btn" disabled={view === "wrap-up" && !editing} onClick={() => (setError(editing ? unkept.current : null), still(() => setEditing((on) => !on)))}>
              {/* Both words are in it and one is shown: the button is as wide for either, so nothing beside it moves. */}
              <span className="either">
                <span aria-hidden={editing || undefined}>{t("Edit")}</span>
                <span aria-hidden={!editing || undefined}>{t("Done")}</span>
              </span>
            </button>
            <button className="btn icon" aria-label={large ? t("Back beside the page") : t("Enlarge the notebook")} title={large ? t("Back beside the page") : t("Enlarge the notebook")} onClick={() => still(() => onLarge(!large))}>
              {large ? <Smaller /> : <Larger />}
            </button>
            <button className="btn icon close" aria-label={t("Close")} title={large ? t("Close") : t("Close (Esc)")} onClick={onClose}>
              <Close />
            </button>
          </div>
        </div>
        <Views
          label={t("What the notebook shows")}
          value={view}
          options={[
            { value: "everything", label: t("Everything"), brief: t("All") },
            { value: "questions", label: t("Questions"), count: numbers.size },
            { value: "highlights", label: t("Highlights"), count: highlights.length },
            { value: "wrap-up", label: t("Wrap-up") },
          ]}
          onChange={(to) => (localStorage.setItem(VIEW, to), setView(to as View))}
        />
      </header>
      <div className="leaves" ref={leaves}>
        {view === "wrap-up" && <WrappedUp of={wrapUp} questions={questions} book={book} />}
        {writing && (whole.length > 0 || jot === "whole") && (
          <div className="whole">
            <h2>{t("Document note")}</h2>
            {whole.map((note) => (
              <div className="jotted" key={note.id}>
                {own(note)}
              </div>
            ))}
            {jot === "whole" && composer}
          </div>
        )}
        {listed && view !== "highlights" && questions.length === 0 && (view === "questions" || notes.length === 0) && <p className="hint">{t("Your questions are listed here as you ask them.")}</p>}
        {listed && view !== "questions" && highlights.length === 0 && (view === "highlights" || questions.length + notes.length === 0) && <p className="hint">{t("Select a passage on the page and choose Highlight.")}</p>}
        {(listed ? shown : []).map(({ section, items }) => {
          const list = items.length > 0 && <ol className="flow">{items.map(row)}</ol>;
          if (!section) return <Fragment key="">{list}</Fragment>;
          return (
            <section className="part" key={`${section.page} ${section.y} ${section.title}`} aria-label={section.title}>
              <h3>
                <button title={t("Show on the page")} onClick={() => onSection(section)}>
                  {section.title}
                </button>
              </h3>
              {list}
            </section>
          );
        })}
      </div>
      {(amiss || notes.length + questions.length > 0) && (
        <div className="foot" ref={foot}>
          {amiss && (
            <p className="alert" role="alert">
              {said(amiss)}
            </p>
          )}
          <div className="acts">
            <button className="btn" onClick={() => void copy()}>
              {copied ? t("Copied") : t("Copy as Markdown")}
            </button>
            <button className="btn" aria-expanded={exporting} onClick={() => setExporting((on) => !on)}>
              {t("Export")}
            </button>
          </div>
          {exporting && <Exporter holds={highlights.length > 0 ? WITH_HIGHLIGHTS : HOLDS} onExport={onExport} />}
        </div>
      )}
    </section>
    </Editing.Provider>
  );
}
