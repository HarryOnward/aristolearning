import { said, t, tIn, type Language } from "../../shared/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isTerm, HIGHLIGHT_COLORS, type HighlightColor } from "../../shared/notes";
import { NoteField, type NoteFieldHandle } from "./NoteField";
import { VoiceInput } from "./VoiceInput";
import "./page-tools.css";

export { isTerm };

/** A place in the pane the pages scroll in, in pixels from its top left corner. */
export interface Spot {
  left: number;
  top: number;
}

/** How far to the left and right something placed in the pane may reach. */
export interface Span {
  left: number;
  right: number;
}

/** Keeps what floats over the pages inside the pane, whatever width it turns out to have. */
function useKeptWithin(el: RefObject<HTMLElement | null>, left: number, within: Span | undefined, centred: boolean) {
  useLayoutEffect(() => {
    if (!el.current || !within) return;
    const width = el.current.offsetWidth;
    const lead = centred ? width / 2 : 0;
    el.current.style.left = `${Math.max(within.left + lead, Math.min(left, within.right - width + lead))}px`;
  });
}

const named = (c: HighlightColor) => c[0]!.toUpperCase() + c.slice(1);

function Swatches({ current, label, onPick }: { current: HighlightColor; label: (c: HighlightColor) => string; onPick: (c: HighlightColor) => void }) {
  return (
    <span className="swatches">
      {HIGHLIGHT_COLORS.map((c) => (
        <button key={c} className="swatch" data-color={c} aria-label={label(c)} title={label(c)} aria-pressed={c === current} /* The reader may be writing: the field is not left. */ onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c)} />
      ))}
    </span>
  );
}

/** Whether it is a sentence or a few, which can be asked for in simpler words. */
export const isPassage = (quote: string): boolean => /\p{L}/u.test(quote) && !isTerm(quote) && quote.trim().length <= 700;

const bare = (term: string): string => term.trim().replace(/^[\s“"(（]+|[\s.,;:!?”")。，；：！？）]+$/gu, "");

/** The words a passage begins with, by which one is told from another. */
const opening = (quote: string): string => {
  const text = quote.replace(/\s+/g, " ").trim();
  const first = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? text.slice(0, 10) : text.split(" ").slice(0, 5).join(" ");
  return first === text ? text.replace(/[.。]$/u, "") : `${first.replace(/[,;:.，；：。]$/u, "")}…`;
};

/** The question what a word means where it stands, or what a passage says, in the language the reader asks in. */
export const meaningOf = (term: string, asked: Language): string => (isTerm(term) ? tIn(asked, "What does “{0}” mean here?", bare(term)) : tIn(asked, "What does “{0}” say, in simpler words?", opening(term)));

/**
 * What can be done with the passage just selected, offered where the selection is: centred on `at`, and
 * standing on it when `above`, hanging from it otherwise. `color` is the colour used last. Where what is selected
 * cannot be marked or written on, as in a translation of the page, it is only asked about.
 */
export function SelectionBar({ at, above, within, color, onHighlight, onNote, onAsk, onMeaning, term = true }: { at: Spot; above: boolean; within?: Span; color?: HighlightColor; onHighlight?: (color: HighlightColor) => void; onNote?: () => void; onAsk: () => void; /** Asks what it means, or for it in simpler words. */ onMeaning?: () => void; /** It is a word or an expression, and not a passage. */ term?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useKeptWithin(el, at.left, within, true);
  return (
    // A press on the bar must not move the selection it is about.
    <div ref={el} className={`page-tool selection-bar${above ? " above" : ""}`} role="toolbar" aria-label={t("Selection")} style={{ left: `${at.left}px`, top: `${at.top}px` }} onMouseDown={(e) => e.preventDefault()}>
      <button className="main" title={t("Ask about this passage (A)")} onClick={onAsk}>
        {t("Ask")}
      </button>
      {onMeaning && (
        <button title={term ? t("Ask what it means here (M)") : t("Ask for it in simpler words (M)")} onClick={onMeaning}>
          {term ? t("Meaning") : t("Simpler")}
        </button>
      )}
      {onNote && (
        <button title={t("Highlight and write a note (N)")} onClick={onNote}>
          {t("Note")}
        </button>
      )}
      {color && onHighlight && (
        <>
          <span className="rule" aria-hidden="true" />
          <button title={t("Highlight (H)")} onClick={() => onHighlight(color)}>
            {t("Highlight")}
          </button>
          <Swatches current={color} label={(c) => t("Highlight in {0}", t(c))} onPick={onHighlight} />
        </>
      )}
    </div>
  );
}

/**
 * A highlight, opened where it lies on the page: the reader's note on it, typed or spoken, its colour, and what
 * can be done with it. "Save" (or Enter) keeps the note and closes this.
 */
export function NoteCard({
  at,
  within,
  note,
  focus,
  onSave,
  onColor,
  onRemove,
  onAsk,
  onClose,
}: {
  at: Spot;
  within?: Span;
  note: { id: number; text: string; color?: HighlightColor };
  focus: boolean;
  onSave: (text: string) => Promise<void>;
  onColor: (color: HighlightColor) => void;
  onRemove: () => void;
  onAsk: () => void;
  onClose: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const field = useRef<NoteFieldHandle>(null);
  /** Why voice input could not be used. */
  const [problem, setProblem] = useState<string | null>(null);
  useKeptWithin(el, at.left, within, false);
  // Under a passage low in the window it would begin below the window's edge, or come to reach under it as a note is written.
  useEffect(() => {
    const show = () => void el.current?.scrollIntoView?.({ block: "nearest" });
    show();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(show);
    observer.observe(el.current!);
    return () => observer.disconnect();
  }, []);
  const save = async () => {
    if (await field.current?.commit()) onClose();
  };
  return (
    <div ref={el} className="page-tool note-card" role="dialog" aria-label={t("Highlight")} style={{ left: `${at.left}px`, top: `${at.top}px` }}>
      <NoteField key={note.id} of={note.id} ref={field} label={t("Your note")} placeholder={t("Add a note")} value={note.text} autoFocus={focus} onSave={onSave} onDone={onClose} />
      {problem && (
        <p className="alert" role="alert">
          {said(problem)}
        </p>
      )}
      <div className="tools">
        {/* What is said is written into the note for the reader to read over; it is kept when they save. */}
        <VoiceInput disabled={false} onText={(text) => field.current?.append(text)} onError={setProblem} />
        <Swatches
          current={note.color ?? HIGHLIGHT_COLORS[0]}
          label={named}
          onPick={(c) => {
            onColor(c);
            field.current?.focus();
          }}
        />
      </div>
      <div className="actions">
        <button onClick={onAsk}>{t("Ask")}</button>
        <button onClick={onRemove}>{t("Remove")}</button>
        <button className="main" onClick={() => void save()}>
          {t("Save")}
        </button>
      </div>
    </div>
  );
}
