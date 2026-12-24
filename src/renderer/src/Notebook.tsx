import { said, t } from "../../shared/i18n";
import { createContext, Fragment, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { askings, briefly, correctedBy, numbersOf, type Asking } from "../../shared/map";
import { holds, inBrief, notebookOf, type Entry, type Item } from "../../shared/notebook";
import { HIGHLIGHT_COLORS } from "../../shared/notes";
import { curly } from "../../shared/answer";
import type { Section } from "../../shared/sections";
import type { ExportAs, ExportWhat, Mine, Note, PointId, Question } from "../../shared/types";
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

type View = "everything" | "questions" | "highlights";
const VIEW = "notebook shows";
const viewLast = (): View => {
  const was = localStorage.getItem(VIEW);
  return was === "questions" || was === "highlights" ? was : "everything";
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

/** A place for the reader's own words, as many lines as they like, typed or spoken. The microphone comes with the reader, beneath what they write. */
function Writing({ of, label, placeholder, value, onSave }: { of: string | number; label: string; placeholder: string; value: string; onSave: (text: string) => Promise<void> }) {
  const field = useRef<NoteFieldHandle>(null);
  const [entered, setEntered] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!useContext(Editing)) return <Field of={of} label={label} placeholder={placeholder} value={value} onSave={onSave} />;
  return (
    <div className="writing" data-empty={value === "" || undefined} onFocus={() => setEntered(true)}>
      <NoteField of={of} ref={field} label={label} placeholder={placeholder} value={value} lines onSave={onSave} />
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

/**
 * What the reader asked of one document, marked in it and wrote about it, laid out as the document is: under each of
 * its sections their questions and highlights as they lie in it, what was asked about an answer beneath that answer.
 * It is there to be read when it is opened. Once they choose to edit it they can write on all of it: the document, a
 * section, a question, a highlight; and change how a question and its answer in short are put. None of that is sent
 * to an AI.
 */
export function Notebook({
  notes,
  questions,
  sections,
  pages,
  onOpenQuestion,
  onClose,
  onAdd,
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
  /** The document's sections; null until they have been looked for. */
  sections: Section[] | null;
  /** The page each question is about, by its number. */
  pages: Readonly<Record<number, number | null>>;
  onOpenQuestion: (n: number, i: number) => void;
  onClose: () => void;
  /** Keeps a note on a section, or, with none, on the whole document. */
  onAdd: (text: string, about?: Section) => Promise<void>;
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
  /** The sections with nothing in them are shown too, to be written about. */
  const [every, setEvery] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** What could not be kept is said by its field; by the notebook when that is gone, because the reader was done. */
  const reading = useRef(true);
  reading.current = !editing;
  /** Why the words left last were not kept. Leaving a field for "Done" may fail before the reader is done. */
  const unkept = useRef<string | null>(null);
  const heard = (kept: Promise<void>) =>
    kept.then(
      () => void (unkept.current = null),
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
  const { whole, parts } = notebookOf(view === "highlights" ? [] : questions, view === "questions" ? notes.filter((n) => !n.anchor) : notes, sections ?? []);
  /** What the reader wrote on whole sections is shown with everything else only. */
  const writing = view === "everything";
  const shown = parts.filter((p) => (writing ? holds(p) || (editing && every && p.section) : p.items.length > 0));
  const more = editing && writing && !every && parts.some((p) => p.section && !holds(p));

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

  /** What the reader wrote of the whole, or of a section: a field for each note there is, or one for the first. */
  const written = (these: Note[], first: string | number, label: string, placeholder: string, onFirst: (text: string) => Promise<void>) =>
    // The first stays the same field when it is kept, so that the reader is not thrown out of it.
    (these.length > 0 ? these : [null]).map((n, i) => <Writing key={i === 0 ? "first" : n!.id} of={n?.id ?? first} label={label} placeholder={placeholder} value={n?.text ?? ""} onSave={async (text) => heard(n ? (text ? onEdit(n.id, text) : onRemove(n.id)) : text ? onFirst(text) : Promise.resolve())} />);

  const row = (item: Item) =>
    "entry" in item ? (
      <Line key={item.entry.asking.id} entry={item.entry} book={book} />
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
        <p className="name">{t("Notebook")}</p>
        <Views
          label={t("What the notebook shows")}
          value={view}
          options={[
            { value: "everything", label: t("Everything") },
            { value: "questions", label: t("Questions"), count: numbers.size },
            { value: "highlights", label: t("Highlights"), count: highlights.length },
          ]}
          onChange={(to) => (localStorage.setItem(VIEW, to), setView(to as View))}
        />
        <div className="does">
          <button className="btn" onClick={() => (setError(editing ? unkept.current : null), still(() => setEditing((on) => !on)))}>
            {editing ? t("Done") : t("Edit")}
          </button>
          <button className="btn icon" aria-label={large ? t("Back beside the page") : t("Enlarge the notebook")} title={large ? t("Back beside the page") : t("Enlarge the notebook")} onClick={() => still(() => onLarge(!large))}>
            {large ? <Smaller /> : <Larger />}
          </button>
          <button className="btn icon close" aria-label={t("Close")} title={large ? t("Close") : t("Close (Esc)")} onClick={onClose}>
            <Close />
          </button>
        </div>
      </header>
      <div className="leaves" ref={leaves}>
        {(editing || whole.length > 0) && (
          <div className="whole">
            <h2>{t("Document note")}</h2>
            {written(whole, "new", t("Document note"), t("A note on the whole document"), onAdd)}
          </div>
        )}
        {view !== "highlights" && questions.length === 0 && (view === "questions" || notes.length === 0) && <p className="hint">{t("Your questions are listed here as you ask them.")}</p>}
        {view !== "questions" && highlights.length === 0 && (view === "highlights" || questions.length + notes.length === 0) && <p className="hint">{t("Select a passage on the page and choose Highlight.")}</p>}
        {shown.map(({ section, written: its, items }) => {
          const list = items.length > 0 && <ol className="flow">{items.map(row)}</ol>;
          if (!section) return <Fragment key="">{its.length > 0 && writing && written(its, "", t("Your note"), t("Add a note"), async () => {})}{list}</Fragment>;
          return (
            <section className="part" key={`${section.page} ${section.y} ${section.title}`} aria-label={section.title}>
              <h3>
                <button title={t("Show on the page")} onClick={() => onSection(section)}>
                  {section.title}
                </button>
              </h3>
              {writing && <div className="about">{written(its, `about/${section.page}/${section.y}`, t("About this section"), t("Write about this section"), (text) => onAdd(text, section))}</div>}
              {list}
            </section>
          );
        })}
        {more && (
          <button className="another" onClick={() => setEvery(true)}>
            {t("Write about another section")}
          </button>
        )}
      </div>
      {(error || notes.length + questions.length > 0) && (
        <div className="foot" ref={foot}>
          {error && (
            <p className="alert" role="alert">
              {said(error)}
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
