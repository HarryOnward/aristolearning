import { language, said, t } from "../../shared/i18n";
import { flushSync } from "react-dom";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { HIGHLIGHT_COLORS, isOffered, type HighlightColor } from "../../shared/notes";
import type { Section } from "../../shared/sections";
import { useRests } from "./useRests";
import { idOf, reworded } from "../../shared/map";
import type { Box, DocRecord, Mine, Note, NoteChange, Place, PointId, Stated, WrapUp } from "../../shared/types";
import { NO_AI } from "./ChooseHere";
import { Conversation, OnePage, type Listed } from "./Conversation";
import { TYPING } from "./Keys";
import { Translation, type FromPages } from "./Translation";
import { translationWidth } from "./beside";
import { Notebook } from "./Notebook";
import { PdfView, type Asked, type GoTo } from "./PdfView";
import { Explain, type Passage } from "./Explain";
import { Finder, type Sought } from "./Finder";
import { QuestionMap } from "./QuestionMap";
import { linkInkOf, printOf, TextSize, useTextSize, widestOf } from "./TextSize";
import { Views } from "./Views";
import { Whereabouts } from "./Whereabouts";
import { useMap } from "./useMap";
import { Chevron, Lens } from "./icons";
import { regain } from "./focus";
import { holdStill } from "./hold-still";
import { meaningOf } from "./PageTools";
import { LETTERS, readerAsksIn } from "../../shared/language";
import { useFit } from "./fit";
import { leaveNote, leavePlace, leaveTranslation, openedNow, leaveView, pageLeft, placeLeft, translationLeft, unsavedNotes, viewLeft, type View } from "./left";
import type { Selected } from "./selection";
import { type Left, useTrail } from "./trail";
import "./reader.css";

const VIEWS = [
  { value: "read", label: t("Read") },
  { value: "map", label: t("Question map"), brief: t("Map") },
  { value: "explain", label: t("Explain") },
] as const;
const NO_TEXT = t("This PDF has no selectable text. You can still ask questions about it.");
/** How long a removal can be taken back by the button that says so, in milliseconds. Cmd+Z goes on working after that. */
const UNDO_SHOWN = 10_000;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Where the colour the reader highlighted in last is kept, so the next highlight, in any document, is in it too. */
const COLOR_KEY = "reading-app.highlight-color";
/** Where the width the reader gave to what is opened beside the pages is kept. */
const WIDTH_KEY = "reading-app.beside-width";
/** The same while the pages share the window with the translation: they have less room then, and would give way to a width that was chosen without it. */
const SHARED_WIDTH_KEY = "reading-app.beside-width.translating";
/** And the width the reader gave to the column of the translation. */
const COLUMN_KEY = "reading-app.translation-width";
const lastWidth = (key = WIDTH_KEY): number | null => Number(localStorage.getItem(key)) || null;
const keepWidth = (key: string, width: number | null) => (width === null ? localStorage.removeItem(key) : localStorage.setItem(key, String(Math.max(1, Math.round(width)))));
const lastColor = (): HighlightColor => {
  const kept = localStorage.getItem(COLOR_KEY);
  return isOffered(kept) ? kept : HIGHLIGHT_COLORS[0];
};

/**
 * One document: its pages, and at their edge the questions asked about it. The reader's notebook opens over
 * the margin when it is wanted, and the map of the questions in place of the pages.
 * It opens where the reader left it, or, with `page`, at that page (counted from 1), and with `words` where those stand on it, or with `claim` where the sentence is that it seems to come from; `asked` is the question that is then open. `backLabel` names where going
 * back leads.
 */
/** Whether a highlight lies on the very words that are selected. */
const sameWords = (n: Note, s: Selected): boolean => {
  const [a, b] = [n.boxes[0], s.boxes[0]];
  return n.anchor?.page === s.anchor.page && n.anchor.quote === s.anchor.quote && (!a || !b || (a.page === b.page && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.005));
};

export function Reader({ id, page, asked: lookedFor, words, note: noted, claim, backLabel = t("Library"), onBack }: { id: string; page?: number; asked?: { n: number; i: number }; words?: string; /** The note that `page` is opened for. */ note?: number; claim?: string; backLabel?: string; onBack: () => void }) {
  const [record, setRecord] = useState<DocRecord | null>(null);
  /** What the questions come to, written up; the finished paragraphs of the one that is being written now, null when none is; and why it last could not be. Kept here, since the notebook comes and goes while it is written. */
  const [wrapUp, setWrapUp] = useState<WrapUp | null>(null);
  const [coming, setComing] = useState<Stated[][] | null>(null);
  const [unwrapped, setUnwrapped] = useState<string | null>(null);
  /** The document that is open now: what was asked of another one is not shown in it. */
  const openNow = useRef(id);
  openNow.current = id;
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selected | null>(null);
  /** The reader's highlights and their notes: drawn on the pages, and listed in the notebook. */
  const [notes, setNotes] = useState<Note[]>([]);
  const [goTo, setGoTo] = useState<GoTo | null>(null);
  /** The reader has come to look something up at `page`, and has not read on from there. */
  const visiting = useRef(false);
  const [color, setColor] = useState<HighlightColor>(lastColor);
  const [notebook, setNotebook] = useState(false);
  /** It has the window to itself, and the pages wait behind it. */
  const [large, setLarge] = useState(false);
  /** The view the notebook was opened from, to go back to when it is only closed again. */
  const openedFrom = useRef<View | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => (notebook ? () => regain(() => opener.current) : undefined), [notebook]);
  /** A question is open beside the pages. */
  const [asking, setAsking] = useState(false);
  /** The width the reader gave to what is opened there, null for the usual one, and the width it has. */
  const [chosen, setChosen] = useState(() => lastWidth());
  const [slip, setSlip] = useState(440);
  const choose = (width: number | null) => {
    setChosen(width);
    keepWidth(WIDTH_KEY, width);
  };
  const [size, resize] = useTextSize(record);
  /** The pages are as large as there is room for. */
  const [full, setFull] = useState(false);
  /** Raised to begin a question. */
  const [attention, setAttention] = useState(0);
  /** The words the question begun next starts with: those the reader selected in the translation. */
  const [opening, setOpening] = useState<string | null>(null);
  /** Whether the reader last chose to ask from where what is beside the pages could not be seen: in another view, or under the notebook. */
  const [unseen, setUnseen] = useState(false);
  /** The passages asked about, and the question the reader wants to see, having clicked one of them. */
  const [asked, setAsked] = useState<Asked[]>([]);
  const [questions, setQuestions] = useState<Listed[]>([]);
  const [show, setShow] = useState<{ n: number; i?: number } | null>(lookedFor ?? null);
  /** The pages, the map of what was asked about them, or the reader's own explanation. */
  const [view, setView] = useState<View>(() => (page === undefined && !lookedFor ? viewLeft(id) : "read"));
  const closeNotebook = useRef(() => {});
  closeNotebook.current = () => {
    setNotebook(false);
    if (openedFrom.current) setView(openedFrom.current);
    openedFrom.current = null;
  };
  /** Put away for the pages, which is where the reader then is, wherever it was opened from. */
  const leaveNotebook = () => {
    setNotebook(false);
    openedFrom.current = null;
  };
  useEffect(() => leaveView(id, view), [id, view]);
  /** The document the reader has gone to explain since it was opened. That view is kept behind the others from then on: what it waits for goes on, and they find it as they left it. */
  const [explaining, setExplaining] = useState<string | null>(null);
  useEffect(() => {
    if (view === "explain") setExplaining(id);
  }, [id, view]);
  /** The translation is beside the pages of this document: kept with the document it was chosen for, so that another one opened here is never taken to have it. */
  const [turned, setTurned] = useState(() => ({ id, on: translationLeft(id) }));
  const wanted = turned.id === id ? turned.on : translationLeft(id);
  /** How many times they have turned it on or off: the pages go over to their new place each time, and are not simply there. */
  const [turns, setTurns] = useState(0);
  const turn = (on: boolean) => {
    setTurned({ id, on });
    setTurns((n) => n + 1);
    leaveTranslation(id, on);
  };
  /** It has a column of its own, at the right of the window, in the view of the pages and where they have words to translate. */
  const translating = wanted && view === "read" && !error && record?.id === id && record.hasText;
  /** Put away by the button in its own corner, it leaves the keyboard nowhere: that goes back to where it is turned on. */
  const translator = useRef<HTMLButtonElement>(null);
  useEffect(() => (translating ? () => regain(() => translator.current) : undefined), [translating]);
  /** The window's width, the width the reader gave the column, and the one what is opened beside the pages has meanwhile, which starts as the usual one. */
  const whole = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = whole.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [column, setColumn] = useState(() => lastWidth(COLUMN_KEY));
  const [shared, setShared] = useState(() => lastWidth(SHARED_WIDTH_KEY));
  const columnWidth = translating ? translationWidth(width, column) : 0;
  /** The passage that is of the block pointed at in the translation, and what the pages tell the translation of the pointer on them. */
  const [twin, setTwin] = useState<Box[] | null>(null);
  const sheet = useRef<FromPages | null>(null);
  const { conversation, map } = useMap(id);
  /** Raised to begin a question on the map, which has its own place for one. */
  const [mapAsking, setMapAsking] = useState(0);
  /** The parts of the document, for the map; null until it has been looked at. */
  const [sections, setSections] = useState<Section[] | null>(null);
  const [laid, setLaid] = useState<{ doc: PDFDocumentProxy; here: () => number; at: () => Place; reading: () => Place } | null>(null);
  const rests = useRests(laid?.doc ?? null, map.questions, map.running, view === "map");
  /** Words are being looked for in the document, and where they stand; raised each time the field is asked for. */
  const [finding, setFinding] = useState(0);
  const [sought, setSought] = useState<Sought | null>(null);
  /** The page being read. */
  const [here, setHere] = useState(1);
  /** The contents have been asked for. */
  const [listing, setListing] = useState(false);
  /** Where the reader was before they were taken elsewhere, for as long as the way back is offered. */
  const { back, leave: keepWay, returned, forget } = useTrail(here);
  /** Where they were when they began to look for words. */
  const foundFrom = useRef<Left | null>(null);
  /** Where the reader is, and the page they are told they are on: the top of the pane may still show the end of the one before. */
  const leaving = (): Left | null => (laid ? { ...laid.at(), said: laid.here() } : null);
  /** Takes the reader to a place in the document, and keeps the way back when it is on another page. */
  const jump = (to: GoTo) => {
    const from = view === "read" ? leaving() : null;
    if (from && from.page !== to.page && from.said !== to.page) keepWay(from);
    setGoTo(to);
  };
  /** The document's own title is out of sight, so the bar gives it. */
  const [titled, setTitled] = useState(false);
  /** Why a highlight could not be made or removed from the page. */
  const [problem, setProblem] = useState<string | null>(null);
  /** The highlights made and the notes removed while this document was open, the last one last. */
  const deeds = useRef<{ did: "made" | "removed"; note: number }[]>([]);
  /** What is said of the one removed last, for a while. */
  const [undoable, setUndoable] = useState<string | null>(null);
  /** Taking the selection away also removes its highlight on the page, so what looks selected is what will be asked about. */
  const clearSelection = () => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  useEffect(() => {
    let live = true;
    setRecord(null);
    setWrapUp(null);
    setComing(null);
    setUnwrapped(null);
    setBytes(null);
    setError(null);
    setSelection(null);
    setNotes([]);
    openedNow(id);
    const place = placeLeft(id);
    setGoTo(page ? { page, y: 0, ...(words ? { quote: words } : claim ? { claim } : {}) } : place && { ...place, top: true });
    visiting.current = page !== undefined;
    deeds.current = [];
    setUndoable(null);
    setNotebook(false);
    setAttention(0);
    setAsking(false);
    setAsked([]);
    setQuestions([]);
    setShow(lookedFor ?? null);
    setTitled(false);
    setProblem(null);
    setView(page === undefined && !lookedFor ? viewLeft(id) : "read");
    setSections(null);
    setFinding(0);
    setSought(null);
    setLaid(null);
    setHere(1);
    setListing(false);
    forget();
    // They were reading elsewhere in it, and came to look something up.
    const was = pageLeft(id);
    if (page !== undefined && place && was !== null && was !== page && place.page !== page) keepWay({ ...place, said: was });
    void (async () => {
      try {
        const rec = await window.app.doc.record(id);
        if (!live) return;
        setRecord(rec);
        setWrapUp(rec.wrapUp ?? null);
        setNotes(rec.notes ?? []);
        // Being written when the document was left, it has gone on: it is waited for again, as if the reader had stayed.
        void window.app.doc.wrappingUp(id).then(
          (there) => {
            if (there && live) void writeUp(there);
          },
          () => {},
        );
        const at = noted === undefined ? undefined : rec.notes?.find((n) => n.id === noted)?.boxes[0];
        if (at) setGoTo({ page: at.page, y: at.y });
        // Before the questions are read from the record: some of it may be about them.
        await keepUnsaved(rec);
        const pdf = await window.app.doc.bytes(id);
        if (live) setBytes(pdf);
      } catch (e) {
        if (live) setError(message(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [id, page]);

  /** Keeps a passage as a highlight, in a colour that the next one is then made in too, and lets go of the selection. Gives the highlight's number, or null when it could not be kept. */
  const highlight = async (s: Selected, c: HighlightColor): Promise<number | null> => {
    setColor(c);
    localStorage.setItem(COLOR_KEY, c);
    try {
      const there = notes.find((n) => sameWords(n, s));
      if (there) {
        if (there.color !== c) await changeNote(there.id, { color: c });
        setProblem(null);
        clearSelection();
        return there.id;
      }
      const note = await window.app.doc.addNote(id, { anchor: s.anchor, boxes: s.boxes, text: "", color: c, ...(s.nth ? { nth: s.nth } : {}) });
      setNotes((ns) => [...ns, note]);
      deeds.current.push({ did: "made", note: note.id });
      setUndoable(null);
      setProblem(null);
      clearSelection();
      return note.id;
    } catch (e) {
      setProblem(message(e));
      return null;
    }
  };
  const addWritten = async (text: string, about?: Place): Promise<Note> => {
    const note = await window.app.doc.addNote(id, { anchor: null, boxes: [], text, ...(about ? { at: { page: about.page, y: about.y } } : {}) });
    setNotes((ns) => [...ns, note]);
    return note;
  };
  /** Has the AI that answers set out what the reader wrote in a note; the note stays as it was when there is nothing to set out. */
  const setOutNote = async (noteId: number) => {
    const answers = (await window.app.providers.list()).find((p) => p.chosen);
    if (!answers) throw new Error(NO_AI);
    const kept = await window.app.doc.setOutNote(id, noteId, answers.id);
    if (kept) setNotes((ns) => ns.map((n) => (n.id === noteId ? kept : n)));
  };
  // One that is not being waited for is not begun by what is still told of it.
  useEffect(() => window.app.doc.onWrappingUp((far) => far.docId === id && setComing((had) => had && far.text)), [id]);
  /**
   * Has the AI that answers write up what the questions come to. One that is on its way is waited for, with what there
   * is of it already. What there was stays when it is called off, and when it cannot be written, which the notebook
   * then gives the reason for.
   */
  const writeUp = async (there: Stated[][] = []) => {
    setComing(there);
    setUnwrapped(null);
    try {
      const answers = (await window.app.providers.list()).find((p) => p.chosen);
      if (!answers) throw new Error(NO_AI);
      const made = await window.app.doc.wrapUp(id, answers.id);
      if (made && openNow.current === id) setWrapUp(made);
    } catch (e) {
      if (openNow.current === id) setUnwrapped(message(e));
    } finally {
      if (openNow.current === id) setComing(null);
    }
  };
  const changeNote = async (noteId: number, change: NoteChange) => {
    const kept = await window.app.doc.editNote(id, noteId, change);
    setNotes((ns) => ns.map((n) => (n.id === noteId ? kept : n)));
  };
  /** What was being typed in a note when the app was closed, or could not be saved then, is saved now. */
  const keepUnsaved = async ({ notes: there = [], questions: were }: DocRecord) => {
    const asked = new Set(were.flatMap((q) => q.turns.map((_t, i) => idOf(q.n, i))));
    for (const [of, text] of Object.entries(unsavedNotes(id))) {
      const noteId = Number(of);
      try {
        const [what, ...more] = of.split("/");
        if (of === "new" && text.trim()) await addWritten(text);
        else if (what === "about" && text.trim()) await addWritten(text, { page: Number(more[0]), y: Number(more[1]) });
        else if (more.length === 1 && !asked.has(what!)) void 0; // It is gone, and what was written of it with it.
        else if (more[0] === "said") await window.app.map.say(id, what!, text);
        else if (more.length === 1) await window.app.doc.reword(id, what!, { [more[0]!]: text });
        else if (there.some((n) => n.id === noteId)) await editNote(noteId, text);
        leaveNote(id, of, null);
      } catch (e) {
        setProblem(message(e));
      }
    }
  };
  // Kept from here, and not by what shows the questions: that may be gone, with the document, when the reader is.
  const reword = async (point: PointId, change: Mine) => {
    await window.app.doc.reword(id, point, change);
    conversation.desk.current?.show(point, (turn) => reworded(turn, change));
  };
  const sayOf = async (point: PointId, text: string) => {
    await window.app.map.say(id, point, text);
    conversation.desk.current?.show(point, ({ said: _was, remark: _of, ...turn }) => ({ ...turn, ...(text.trim() ? { said: text.trim() } : {}) }));
  };
  const editNote = (noteId: number, text: string) => changeNote(noteId, { text });
  const removeNote = async (noteId: number) => {
    const note = notes.find((n) => n.id === noteId);
    await window.app.doc.removeNote(id, noteId);
    setNotes((ns) => ns.filter((n) => n.id !== noteId));
    deeds.current.push({ did: "removed", note: noteId });
    setUndoable(!note?.anchor ? t("Note removed") : note.text ? t("Highlight and note removed") : t("Highlight removed"));
  };
  const latest = useRef(notes);
  latest.current = notes;
  const undo = async (): Promise<void> => {
    const last = deeds.current.pop();
    if (!last) return;
    const noteId = last.note;
    setUndoable(null);
    try {
      if (last.did === "made") {
        // Words written in it since are the reader's own, and one that was removed is not there to be taken back.
        const made = latest.current.find((n) => n.id === noteId);
        if (!made || made.text.trim()) return undo();
        await window.app.doc.removeNote(id, noteId);
        setNotes((ns) => ns.filter((n) => n.id !== noteId));
        return;
      }
      const note = await window.app.doc.restoreNote(id, noteId);
      setNotes((ns) => [...ns, note].sort((a, b) => a.id - b.id));
    } catch (e) {
      setProblem(message(e));
    }
  };
  const bar = useRef<HTMLElement>(null);
  useFit(bar);
  /** While words are looked for, the way back is to where that began. */
  const way = finding > 0 ? (foundFrom.current && foundFrom.current.said !== here ? foundFrom.current : null) : back;
  useEffect(() => {
    if (undoable === null) return;
    const timer = setTimeout(() => setUndoable(null), UNDO_SHOWN);
    return () => clearTimeout(timer);
  }, [undoable, notes]);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || deeds.current.length === 0) return;
      // In a field it takes back what was typed there.
      if (e.target instanceof Element && e.target.closest("input, textarea")) return;
      e.preventDefault();
      void undo();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, [id]);
  // A question of the reader's own, at a key: with something selected the same key asks about that.
  const leave = useRef(onBack);
  leave.current = onBack;
  const begin = useRef(() => {});
  /** When a letter was last typed. */
  const typed = useRef(-Infinity);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const typing = performance.now() - typed.current < TYPING;
      // A letter that did something was no part of a word.
      if (e.key.length === 1 && !e.defaultPrevented) typed.current = performance.now();
      // The "a" of a word that is typed into nothing is not a wish to begin another question.
      if (typing || e.key.toLowerCase() !== "a" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      // With something selected the bar beside it has the same key.
      if (document.querySelector(".page-tool") || (e.target instanceof Element && e.target.closest("input, textarea, select, dialog, [contenteditable]"))) return;
      e.preventDefault();
      begin.current();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);
  // The three views by number, and finding words in the document, as in any program that shows one.
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const to = VIEWS[Number(e.key) - 1];
      if (to) setView(to.value);
      // To another document is by way of the library, where a letter typed begins a search.
      else if (e.key === "[" || e.key.toLowerCase() === "k") leave.current();
      else if (e.key.toLowerCase() === "f") {
        setView("read");
        setFinding((f) => f + 1);
      } else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);
  useEffect(() => {
    foundFrom.current = finding > 0 ? leaving() : null;
  }, [finding > 0]);
  const stopFinding = () => {
    const from = foundFrom.current;
    if (from && laid && laid.here() !== from.said) keepWay(from);
    setFinding(0);
    document.querySelector<HTMLElement>(".pdf")?.focus({ preventScroll: true });
  };
  /** Pages that have been before the reader long enough are kept as read; that this could not be done is said where what was read is shown. */
  const read = (pages: number[]) => void window.app.reading.read(id, pages).catch((e: unknown) => console.error("The pages read could not be kept.", e));
  /** Keeps where the reader is. Looking something up does not count, until they have read on from it. */
  const place = (at: Place) => {
    if (visiting.current && page !== undefined && Math.abs(at.page - page) <= 1) return;
    visiting.current = false;
    leavePlace(id, at, laid?.here());
  };
  /** A page that an answer names, and the words it quotes from there. The answer stays open. */
  const toPage = (n: number, quote?: string, claim?: string) => {
    setView("read");
    jump({ page: n, y: 0, ...(quote ? { quote } : claim ? { claim } : {}) });
  };
  const goToNote = (note: Note) => {
    const first = note.boxes[0];
    // A new object each time, so that going to the same note twice goes there twice.
    if (first) jump({ page: first.page, y: first.y });
    else if (note.anchor) jump({ page: note.anchor.page, y: 0 });
  };
  /** The reader chose to ask: the margin is cleared for it, and a question is begun there, with words to go on from when it is asked from the translation. */
  const ask = (from: string | null = null) => {
    setOpening(from);
    setUnseen(view !== "read" || notebook);
    setView("read");
    setNotebook(false);
    setAttention((a) => a + 1);
  };
  begin.current = () => (view === "map" ? setMapAsking((a) => a + 1) : ask());
  const openQuestion = (n: number, i = 0) => {
    setNotebook(false);
    setShow({ n, i });
  };
  /** One chosen from the list of them may be anywhere in the document. */
  const goToQuestion = (n: number, i = 0) => {
    const place = questions.find((q) => q.n === n)?.place;
    if (place) jump({ ...place });
    openQuestion(n, i);
  };
  useEffect(() => {
    if (!notebook) return;
    // In a field, Escape is about what is being written there.
    const press = (e: KeyboardEvent) => e.key === "Escape" && !e.isComposing && !(e.target instanceof Element && e.target.closest("input, textarea, .page-tool")) && (large ? holdStill(document.querySelector(".notebook .leaves"), "h3, .topline", () => setLarge(false)) : closeNotebook.current());
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, [notebook, large]);
  // Whatever takes the reader to a place on the pages has them see it.
  useEffect(() => setLarge(false), [notebook, goTo, finding]);
  /** A highlight's passage becomes what the next question is about. */
  const askAbout = (noteId: number) => {
    const note = notes.find((n) => n.id === noteId);
    if (!note?.anchor) return;
    window.getSelection()?.removeAllRanges();
    setSelection({ anchor: note.anchor, boxes: note.boxes });
    ask();
  };

  /** What a word means is asked at once, in the language of the reader's last question: about the passage it stands in, which on the pages is the word itself. */
  const askMeaning = (s: Selected | null, term = s?.anchor.quote ?? "") => {
    setNotebook(false);
    const question = meaningOf(term, readerAsksIn(LETTERS.find((l) => l === localStorage.getItem("reading-app.asks")) ?? null, questions.at(-1)?.text, language()));
    void conversation.desk.current?.begin(question, s, false).catch((e: unknown) => setProblem(message(e)));
  };

  /** A question that came out of the reader's explanation is asked where its answer is found. */
  const askOfPassage = async (question: string, at: Passage | null) => {
    const boxes = at ? await conversation.desk.current!.find(at) : [];
    // The pages are brought there first: a question is stood beside its passage as it then lies.
    flushSync(() => {
      setView("read");
      setNotebook(false);
      if (at) setGoTo({ page: at.page, y: boxes[0]?.y ?? 0 });
    });
    await conversation.desk.current!.begin(question, at && { anchor: at, boxes });
  };

  const kept = questions.reduce((sum, q) => sum + 1 + q.further.filter((f) => f.num !== null).length, 0) + notes.filter((n) => n.anchor).length;

  return (
    <OnePage.Provider value={record?.pages === 1}>
    <div className="reader" ref={whole} data-view={view} data-single={record?.pages === 1 || undefined} data-translating={translating || undefined} style={{ "--print": Math.max(1, size), "--t": `${columnWidth}px` } as CSSProperties}>
      <header className="bar" ref={bar}>
        <button className="back" aria-label={backLabel} onClick={onBack}>
          <Chevron back />
          <span className="where">{backLabel}</span>
        </button>
        {record && <h1 data-away={(view === "read" && !titled) || undefined}>{record.title}</h1>}
        {record && !error && laid && laid.doc.numPages > 1 && view === "read" && <Whereabouts page={here} at={laid.reading} pages={laid.doc.numPages} sections={sections} onWanted={() => setListing(true)} onGo={(to) => jump({ ...to, top: true })} />}
        {record && !error && view === "read" && (
          <>
            {way && (
              <button
                className="quiet return"
                aria-label={t("Back to page {0}", way.said)}
                onClick={() => {
                  setGoTo({ page: way.page, y: way.y, top: true });
                  if (way === back) returned();
                }}
              >
                <Chevron back />
                <span className="in-full">{t("Back to page {0}", way.said)}</span>
                <span className="in-short">{t("p. {0}", way.said)}</span>
              </button>
            )}
            <button className="quiet seek" aria-label={t("Find in the text")} title={t("Find in the text ({0}F)", "mac" in document.documentElement.dataset ? "⌘" : "Ctrl+")} aria-expanded={finding > 0} onClick={() => (finding > 0 ? stopFinding() : setFinding((f) => f + 1))}>
              <Lens />
            </button>
          </>
        )}
        {record && !error && (
          <>
            <TextSize size={size} full={full} onStep={resize} />
            {view === "read" && record.hasText && (
              <button className="quiet" ref={translator} aria-pressed={wanted} onClick={() => turn(!wanted)}>
                {t("Translate")}
              </button>
            )}
            <button
              className="quiet"
              ref={opener}
              aria-expanded={notebook && view === "read"}
              aria-controls="notebook"
              onClick={() => {
                if (view === "read" && notebook) return closeNotebook.current();
                // It lies beside the pages.
                openedFrom.current = view === "read" ? null : view;
                setNotebook(true);
                setView("read");
              }}
            >
              {t("Notebook")}
              {kept > 0 && <span className="count">{kept}</span>}
            </button>
            <Views label={t("View")} value={view} options={VIEWS} onChange={(to) => ((openedFrom.current = null), setView(to))} />
            <button className="btn primary" aria-label={t("Ask a question")} title={t("Ask a question (A)")} onClick={() => begin.current()}>
              <span className="in-full">{t("Ask a question")}</span>
              <span className="in-short">{t("Ask")}</span>
            </button>
          </>
        )}
      </header>
      {error ? (
        <p className="problem alert" role="alert">
          {said(error)}
        </p>
      ) : bytes && record ? (
        <PdfView
          bytes={bytes}
          notice={record.hasText ? undefined : NO_TEXT}
          onSelect={setSelection}
          marks={notes}
          asked={asked}
          goTo={goTo}
          beside={asking || notebook}
          turned={turns}
          chosen={translating ? shared : chosen}
          onChoose={
            translating
              ? (to) => {
                  setShared(to);
                  keepWidth(SHARED_WIDTH_KEY, to);
                }
              : choose
          }
          onArranged={setSlip}
          size={size}
          print={record ? printOf(record) : 1}
          widest={widestOf(record)}
          linkInk={linkInkOf(record)}
          onFull={setFull}
          color={color}
          onHighlight={highlight}
          onColorNote={(noteId, c) => void changeNote(noteId, { color: c }).catch((e: unknown) => setProblem(message(e)))}
          onAsk={() => ask()}
          onMeaning={(s) => askMeaning(s)}
          onAskAbout={askAbout}
          onEditNote={editNote}
          onRemoveNote={(noteId) => removeNote(noteId).catch((e: unknown) => setProblem(message(e)))}
          onOpenAsked={openQuestion}
          twin={(translating && twin) || undefined}
          onPoint={translating ? (at) => sheet.current?.point(at) : undefined}
          onPress={translating ? (at) => sheet.current?.press(at) : undefined}
          onFollow={({ page, url }) => void window.app.outside.follow(id, page, url).catch((e: unknown) => setProblem(message(e)))}
          onElsewhere={(onAsked) => {
            // What a press puts away is what was open when it came: a question begun in the moment after it is not what the reader pressed away from.
            const was = conversation.desk.current?.seen() ?? null;
            return () => {
              leaveNotebook();
              // The question whose passage was clicked has just been opened by that.
              if (!onAsked) conversation.desk.current?.aside(was);
            };
          }}
          onTitleGone={setTitled}
          onPlace={place}
          onRead={view === "read" ? read : undefined}
          looks={{ kept: () => window.app.doc.looks(id), keep: (n, shot) => window.app.doc.keepLook(id, n, shot) }}
          sought={view === "read" && finding > 0 ? sought : null}
          onDocument={(doc, here, at, reading) => setLaid({ doc, here, at, reading })}
          onHere={setHere}
          onSections={(view === "map" || listing || notebook) && sections === null ? setSections : undefined}
          margin={(margin) => <Conversation docId={id} margin={margin} selection={selection} onClearSelection={clearSelection} attention={attention} opening={opening} unseen={unseen} show={show} onAsked={setAsked} onQuestions={setQuestions} {...conversation} onBeside={setAsking} folded={notebook} onUnfold={() => setNotebook(false)} onPage={toPage} />}
        />
      ) : (
        <p className="waiting">{t("Opening…")}</p>
      )}
      {laid && finding > 0 && view === "read" && <Finder doc={laid.doc} from={laid.here} raised={finding} onShow={setSought} onClose={stopFinding} />}
      {problem && (
        <p className="problem-strip alert" role="alert">
          {said(problem)}
        </p>
      )}
      {undoable && (
        <p className="undo-strip" role="status">
          {undoable}
          <button onClick={() => void undo()}>{t("Undo")}</button>
        </p>
      )}
      {record && bytes && view === "map" && (
        <QuestionMap
          {...map}
          sections={sections}
          rests={rests}
          asking={mapAsking}
          onPage={(n, quote, claim) => {
            setNotebook(false);
            toPage(n, quote, claim);
          }}
          onSection={({ page: n, y }) => {
            setView("read");
            setNotebook(false);
            setGoTo({ page: n, y, top: true });
          }}
          onRead={(n, i) => {
            setView("read");
            goToQuestion(n, i);
          }}
        />
      )}
      {record && bytes && (view === "explain" || explaining === id) && (
        <Explain
          key={id}
          docId={id}
          away={view !== "explain"}
          onRead={({ page: n, quote }) => {
            setView("read");
            setNotebook(false);
            // What was asked before has nothing to do with the passage that is now looked up.
            conversation.desk.current?.fold();
            setGoTo({ page: n, y: 0, quote });
          }}
          onAsk={(question, at) => void askOfPassage(question, at).catch((e: unknown) => setProblem(message(e)))}
        />
      )}
      {translating && (
        <Translation
          key={id}
          docId={id}
          // Until the pages are laid out it is not known which of them the reader is at: the first is not translated for someone who left off at the ninth.
          page={laid ? here : null}
          pages={laid?.doc.numPages ?? record.pages}
          width={columnWidth}
          onWidth={(to) => {
            setColumn(to);
            keepWidth(COLUMN_KEY, to);
          }}
          onClose={() => turn(false)}
          // Reading on is not going elsewhere: no way back is kept for it.
          onTurn={(n) => setGoTo({ page: n, y: 0, top: true })}
          doc={laid?.doc ?? null}
          fromPages={sheet}
          onTwin={setTwin}
          // At once: what is then asked about the passage is stood beside it as it then lies.
          onShow={setGoTo}
          // As if the passage it translates had been selected on the page: the question stands beside that.
          onAsk={(about, quoted) => {
            window.getSelection()?.removeAllRanges();
            setSelection(about);
            ask(quoted);
          }}
          onMeaning={askMeaning}
        />
      )}
      {record && notebook && (
        <aside className="leaf" id="notebook" data-large={large || undefined} style={{ "--slip": `${slip}px` } as CSSProperties}>
          <Notebook
            notes={notes}
            questions={map.questions}
            wrapUp={{ text: wrapUp, coming, problem: unwrapped, onWrite: () => void writeUp(), onStop: () => void window.app.doc.stopWrapUp(id).catch(() => {}) }}
            sections={sections}
            pages={Object.fromEntries(questions.map((q) => [q.n, q.page]))}
            onOpenQuestion={goToQuestion}
            onClose={() => closeNotebook.current()}
            place={() => laid?.reading() ?? null}
            onAdd={addWritten}
            onSetOut={setOutNote}
            onEdit={editNote}
            onRemove={removeNote}
            onReword={reword}
            onSay={sayOf}
            onGoTo={goToNote}
            onSection={({ page: n, y }) => jump({ page: n, y, top: true })}
            onCopy={() => window.app.doc.copyNotebook(id, sections ?? [])}
            onExport={(what, as) => window.app.doc.export(id, what, as, sections ?? [])}
            large={large}
            onLarge={setLarge}
          />
        </aside>
      )}
    </div>
    </OnePage.Provider>
  );
}
