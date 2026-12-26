import { useContext, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { said } from "../../shared/i18n";
import { leaveNote, unsavedNotes } from "./left";
import { Reading } from "./reading";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What whatever holds a note field can ask of it. */
export interface NoteFieldHandle {
  /** Keeps what is typed, if it has changed. Resolves to false when it could not be kept (the field then says why). */
  commit(): Promise<boolean>;
  /** Puts words after what is already typed, and the reader in the field; nothing is kept yet. */
  append(text: string): void;
  /** Puts the reader in the field. */
  focus(): void;
  /** Lets go of what is typed and not kept: it is not kept later either. */
  drop(): void;
}

/**
 * The reader's own words on something, written in place: plain text, no markup. They are kept when the reader
 * presses Enter or Escape (Shift with Enter starts a new line; with `lines`, Enter does), moves on, or has the field taken away from under
 * them; until then they are kept on this computer, in case the app is closed or they cannot be saved: nothing typed is lost. `onDone` is called once the words of Enter or Escape are kept.
 */
export function NoteField({
  value,
  of,
  label,
  placeholder,
  autoFocus = false,
  lines = false,
  stays = false,
  or,
  clears = false,
  onSave,
  onDone,
  ref,
}: {
  value: string;
  /** The number of the note, or what it is that is written here (see left.ts). */
  of: number | string;
  label: string;
  placeholder: string;
  autoFocus?: boolean;
  /** The reader may write at length: Enter begins a new line. */
  lines?: boolean;
  /** Looking elsewhere keeps nothing yet: the reader may come back and write on. What is typed is kept when the field is asked to, or taken away. */
  stays?: boolean;
  /** What stands here again when the reader empties the field; that is then only kept where it `clears` something of theirs. */
  or?: string;
  clears?: boolean;
  onSave: (text: string) => Promise<void>;
  onDone?: () => void;
  ref?: Ref<NoteFieldHandle>;
}) {
  const doc = useContext(Reading)?.id;
  const [draft, setDraft] = useState(() => (doc && unsavedNotes(doc)[of]) ?? value);
  const leave = (text: string | null) => doc && leaveNote(doc, of, text);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Into the field, after what is written there; whoever is in it already stays where they are. */
  const enter = () => {
    const el = field.current;
    if (!el || document.activeElement === el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  };
  /** The words as they were last kept. */
  const kept = useRef(value);
  /** The words being kept right now: asked twice to keep the same words (Enter, then leaving the field), it keeps them once. */
  const saving = useRef<{ text: string; done: Promise<boolean> } | null>(null);

  const shown = useRef(value);
  useEffect(() => {
    if (shown.current === value) return; // as it opens it may hold words that were not kept
    const before = shown.current;
    shown.current = kept.current = value;
    // What was typed while these words were being kept stays.
    setDraft((now) => (now.trim() === before.trim() || now.trim() === value.trim() ? value : now));
  }, [value]);
  useEffect(() => {
    if (autoFocus) enter();
  }, [autoFocus]);

  const commit = (): Promise<boolean> => {
    const text = draft.trim();
    if (saving.current?.text === text) return saving.current.done;
    if (text === value || (text === "" && or !== undefined && !clears)) {
      leave(null);
      setDraft(value);
      return Promise.resolve(true);
    }
    const done: Promise<boolean> = onSave(text)
      .then(
        () => {
          kept.current = text;
          // Unless more was typed meanwhile.
          if (doc && unsavedNotes(doc)[of]?.trim() === text) leave(null);
          setError(null);
          return true;
        },
        (e: unknown) => (setError(message(e)), false),
      )
      .finally(() => {
        if (saving.current?.done === done) saving.current = null;
      });
    saving.current = { text, done };
    return done;
  };
  const last = useRef({ draft, commit });
  last.current = { draft, commit };
  useEffect(
    () => () => {
      if (last.current.draft.trim() !== kept.current) void last.current.commit();
    },
    [],
  );
  useImperativeHandle(ref, () => ({
    commit,
    focus: enter,
    drop: () => {
      leave(null);
      kept.current = last.current.draft.trim();
    },
    append: (text) => {
      const all = draft.trim() ? `${draft.trimEnd()} ${text}` : text;
      setDraft(all);
      leave(all);
      field.current?.focus();
    },
  }));

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Escape" && (e.key !== "Enter" || e.shiftKey || (lines && !e.metaKey && !e.ctrlKey))) return;
    // While an input method is composing these keys are about the composition; they are not "done".
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    void commit().then((kept) => kept && onDone?.());
    e.currentTarget.blur();
  };

  return (
    <div className="note-field">
      <textarea ref={field} rows={1} aria-label={label} placeholder={placeholder} value={draft} onChange={(e) => (setDraft(e.target.value), leave(e.target.value))} onBlur={() => void (stays || commit())} onKeyDown={onKeyDown} />
      {error && (
        <p className="alert" role="alert">
          {said(error)}
        </p>
      )}
    </div>
  );
}
