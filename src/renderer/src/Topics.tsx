import { t } from "../../shared/i18n";
import { useEffect, useState, type ReactNode } from "react";
import type { DocSummary, Topic } from "../../shared/types";
import { shelfOf } from "./cover";
import { Chevron } from "./icons";
import { usePressElsewhere } from "./put-away";
import { documentCount } from "./words";

/** The most books drawn in a folder's row: no row has room for more. */
const MOST_DRAWN = 44;

/** How tall a book stands among the others, always the same for the same one. */
const height = (id: string): number => 18 + ([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8);

/**
 * One folder, or another set of the library's documents: a small shelf in the folder's colour (`cover`; plain for a set that is no folder), its name,
 * and its books side by side, those asked about with their flag. `look` gives a book its colour.
 * How many there are is not written beside them: the books show it, and it is said to a reader who cannot see them.
 * With `expanded` the row does not lead to the folder: pressing it opens the folder out where it stands, and it says whether it is.
 */
export function TopicRow({ name, docs, cover, look, drawn = true, expanded, onOpen }: { name: string; docs: DocSummary[]; cover?: Topic["cover"]; look: (d: DocSummary) => string; drawn?: boolean; expanded?: boolean; onOpen: () => void }) {
  return (
    <button className="topic" aria-label={`${name}, ${documentCount(docs.length)}`} aria-expanded={expanded} onClick={onOpen}>
      <span className="name">
        <span className="shelf" aria-hidden="true">
          {shelfOf(cover).map((its, n) => (
            <i key={n} className={its} />
          ))}
        </span>
        {name}
      </span>
      <span className="run" aria-hidden="true">
        {drawn && docs.slice(0, MOST_DRAWN).map((d) => <i key={d.id} className={look(d)} style={{ height: height(d.id) }} data-asked={d.questions > 0 || undefined} />)}
      </span>
      {expanded !== undefined && <Chevron />}
    </button>
  );
}

/** What the reader is asked before anything is sent to be sorted. `own` says that they have folders they made themselves, which the AI leaves as they are. */
export function SortOffer({ answers, own, onAnswer }: { answers: string; own: boolean; onAnswer: (yes: boolean) => void }) {
  return (
    <div className="offer" role="group" aria-label={t("Let the AI sort")}>
      <p className="lead">{t("Let the AI sort your documents into folders?")}</p>
      <p>
        {t("{0} reads the title and the first lines of each document that is in no folder yet, and of each one you add later. You can change whatever it decides.", answers)}
        {own && ` ${t("The folders you made yourself stay as they are.")}`}
      </p>
      <div className="ways">
        <button className="btn primary" onClick={() => onAnswer(true)}>
          {t("Let the AI sort")}
        </button>
        <button className="btn" onClick={() => onAnswer(false)}>
          {t("Not now")}
        </button>
      </div>
    </div>
  );
}

/** How much of a name is always shown where it stands in a sentence that asks: its first letters. A name with only a few more is shown whole. */
const KEPT = 4;
const letters = new Intl.Segmenter();

/**
 * A sentence that asks what is to become of something, which it names: `text` is the sentence with `{0}` where the name goes.
 * It keeps to one line. Where room is wanting only the name is cut short, never to less than its first letters: the sentence so
 * shortened is what the room is kept for, and its own words are always read whole.
 */
export function Asking({ text, name }: { text: string; name: string }) {
  const [before = "", after = ""] = text.split("{0}");
  const all = [...letters.segment(name)].map((s) => s.segment);
  const least = all.length <= KEPT + 2 ? name : `${all.slice(0, KEPT).join("")}…`;
  return (
    <span className="asked" data-least={`${before}${least}${after}`}>
      <span className="said">
        {before}
        <span className="its">{name}</span>
        {after}
      </span>
    </span>
  );
}

const NONE = "";
const OUT = "out";

/**
 * Which folder something is to go in, asked in place of its row: `children` is the sentence that asks (an `Asking`). Only folders there are can be
 * chosen: a new one is made beside the find box, not here. With `none`, what is in a folder can be taken out of it, back to the library itself (told as null).
 * `bare` is the same asked in the line of the library's name: no sentence, and its button the one thing that line is for.
 * Untouched, it is put away by a press anywhere else. Escape puts it away and does nothing more.
 * What may be chosen can change while this is asked (the AI's folders are put away, another document is ticked): what was chosen
 * counts only while it is offered, and with nothing left to choose this is put away.
 */
export function ToTopic({ label, topics, none = false, bare = false, action, children, onChoose, onCancel }: { label: string; topics: Topic[]; none?: boolean; bare?: boolean; action: string; children?: ReactNode; onChoose: (to: { id: string } | null) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState(NONE);
  const id = (picked === OUT ? none : topics.some((o) => o.id === picked)) ? picked : NONE;
  const nothing = topics.length === 0 && !none;
  useEffect(() => {
    if (nothing) onCancel();
  }, [nothing]);
  const its = usePressElsewhere(id === NONE, onCancel);
  return (
    <form
      ref={its}
      className={bare ? "tools moving" : "naming"}
      role="group"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onCancel();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (id !== NONE) onChoose(id === OUT ? null : { id });
      }}
    >
      {children}
      <select className="line" aria-label={t("Folder")} autoFocus value={id} onChange={(e) => setPicked(e.target.value)}>
        {/* Nothing is chosen beforehand: a merge cannot be taken apart again. */}
        <option value={NONE} disabled>
          {t("Choose a folder")}
        </option>
        {/* Out of a folder is back in the library itself, which stands before the folders in it. */}
        {none && <option value={OUT}>{t("Library")}</option>}
        {topics.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <button type="submit" className={bare ? "btn primary" : "btn"} disabled={id === NONE}>
        {action}
      </button>
      <button type="button" className="btn" onClick={onCancel}>
        {t("Cancel")}
      </button>
    </form>
  );
}
