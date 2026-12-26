import type { Place } from "../../shared/types";

// What the reader left unfinished in a document, kept on this computer so that it is there when they come back:
// where they were reading, and what they had typed and not sent.

const PLACE = "reading-app.place.";
const TYPED = "reading-app.typed.";

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

export const placeLeft = (id: string): Place | null => {
  const at = read<Place>(PLACE + id);
  return at && Number.isInteger(at.page) && at.page > 0 && Number.isFinite(at.y) ? { page: at.page, y: at.y } : null;
};
/** The page the reader was told they were on: the top of the pane may still have shown the end of the one before. */
export const pageLeft = (id: string): number | null => {
  const at = placeLeft(id);
  const said = read<{ said?: unknown }>(PLACE + id)?.said;
  return at && (Number.isInteger(said) && (said as number) >= at.page ? (said as number) : at.page);
};
/** Keeps where the reader is. At the very beginning there is nothing to come back to. */
export function leavePlace(id: string, at: Place, said?: number): void {
  if (at.page === 1 && at.y < 0.01) localStorage.removeItem(PLACE + id);
  else localStorage.setItem(PLACE + id, JSON.stringify({ ...at, said }));
}

/** What was typed, under what it is for: beside the pages, the number of the question it follows up on, 0 for a new one. */
export type Typed = Record<string, string>;
export const typedLeft = (id: string): Typed => read<Typed>(TYPED + id) ?? {};
export function leaveTyped(id: string, typed: Typed): void {
  const some = Object.fromEntries(Object.entries(typed).filter(([, text]) => text.trim()));
  if (Object.keys(some).length === 0) localStorage.removeItem(TYPED + id);
  else localStorage.setItem(TYPED + id, JSON.stringify(some));
}

const VIEW = "reading-app.view.";
/** Which view of a document the reader was in; the pages, unless it was another. */
export type View = "read" | "map" | "explain";
export const viewLeft = (id: string): View => {
  const view = localStorage.getItem(VIEW + id);
  return view === "map" || view === "explain" ? view : "read";
};
export function leaveView(id: string, view: View): void {
  if (view === "read") localStorage.removeItem(VIEW + id);
  else localStorage.setItem(VIEW + id, view);
}

const NOTE = "reading-app.note.";
/** The words typed in a note and not kept yet, by the note's number; `new` is one on the whole document that is not there yet, `about/2/0.1` one on the section that begins there, and `3.1/gist` the reader's wording of that of a question. */
export const unsavedNotes = (id: string): Record<string, string> => read<Record<string, string>>(NOTE + id) ?? {};
export function leaveNote(id: string, note: number | string, text: string | null): void {
  const { [note]: _was, ...rest } = unsavedNotes(id);
  const left = text === null ? rest : { ...rest, [note]: text };
  if (Object.keys(left).length === 0) localStorage.removeItem(NOTE + id);
  else localStorage.setItem(NOTE + id, JSON.stringify(left));
}

const OPENED = "reading-app.opened.";
/** Keeps when a document was last opened. */
export const openedNow = (id: string, now = new Date()): void => localStorage.setItem(OPENED + id, now.toISOString());
/** When a document was last opened, as text that sorts by time; null when that is not known. */
export const lastOpened = (id: string): string | null => localStorage.getItem(OPENED + id);

const TRANSLATION = "reading-app.translation.";
/** Whether the reader had the translation beside the pages of a document. */
export const translationLeft = (id: string): boolean => localStorage.getItem(TRANSLATION + id) === "on";
export function leaveTranslation(id: string, on: boolean): void {
  if (on) localStorage.setItem(TRANSLATION + id, "on");
  else localStorage.removeItem(TRANSLATION + id);
}
