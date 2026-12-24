import { t } from "../../shared/i18n";
import { useState, type ReactNode } from "react";
import type { DocSummary, Topic } from "../../shared/types";
import { documentCount } from "./words";

/** The most books drawn in a topic's row; the count beside them tells the rest. */
const MOST_DRAWN = 44;

/** How tall a book stands among the others, always the same for the same one. */
const height = (id: string): number => 18 + ([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8);

/** One topic, or another set of the library's documents: its name, and its books side by side, those asked about with their flag. `look` gives a book its colour. */
export function TopicRow({ name, docs, look, drawn = true, onOpen }: { name: string; docs: DocSummary[]; look: (d: DocSummary) => string; drawn?: boolean; onOpen: () => void }) {
  return (
    <button className="topic" aria-label={`${name}, ${documentCount(docs.length)}`} onClick={onOpen}>
      <span className="name">{name}</span>
      <span className="run" aria-hidden="true">
        {drawn && docs.slice(0, MOST_DRAWN).map((d) => <i key={d.id} className={look(d)} style={{ height: height(d.id) }} data-asked={d.questions > 0 || undefined} />)}
      </span>
      <span className="number">{docs.length}</span>
    </button>
  );
}

/** What the reader is asked before anything is sent to be sorted. */
export function SortOffer({ answers, documents, onAnswer }: { answers: string; documents: number; onAnswer: (yes: boolean) => void }) {
  return (
    <div className="offer" role="group" aria-label={t("Sort into topics")}>
      <p className="lead">{t("Sort your {0} into topics?", documentCount(documents))}</p>
      <p>{t("{0} reads the title and the first lines of each document, and of each one you add later. You can change whatever it decides.", answers)}</p>
      <div className="ways">
        <button className="btn primary" onClick={() => onAnswer(true)}>
          {t("Sort into topics")}
        </button>
        <button className="btn" onClick={() => onAnswer(false)}>
          {t("Not now")}
        </button>
      </div>
    </div>
  );
}

const NONE = "";
const NEW = "new";

/** Which topic something is to go under, asked in place of its row. With `fresh`, a new one can be named. */
export function ToTopic({ label, topics, fresh = false, action, children, onChoose, onCancel }: { label: string; topics: Topic[]; fresh?: boolean; action: string; children: ReactNode; onChoose: (to: { id: string } | { name: string }) => void; onCancel: () => void }) {
  const [id, setId] = useState(NONE);
  const [name, setName] = useState("");
  return (
    <form
      className="naming"
      role="group"
      aria-label={label}
      onKeyDown={(e) => e.key === "Escape" && onCancel()}
      onSubmit={(e) => {
        e.preventDefault();
        onChoose(id === NEW ? { name } : { id });
      }}
    >
      <span className="asked">{children}</span>
      <select className="line" aria-label={t("Topic")} autoFocus value={id} onChange={(e) => setId(e.target.value)}>
        {/* Nothing is chosen beforehand: a merge cannot be taken apart again. */}
        <option value={NONE} disabled>
          {t("Choose a topic")}
        </option>
        {topics.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
        {fresh && <option value={NEW}>{t("New topic…")}</option>}
      </select>
      {id === NEW && <input className="line" aria-label={t("Name of the new topic")} placeholder={t("Its name")} autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}
      <button type="submit" className="btn" disabled={id === NONE || (id === NEW && !name.trim())}>
        {action}
      </button>
      <button type="button" className="btn" onClick={onCancel}>
        {t("Cancel")}
      </button>
    </form>
  );
}
