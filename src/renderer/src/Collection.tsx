import { said, t } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { useFit } from "./fit";
import { usePutAway } from "./put-away";
import { topicsShown } from "../../shared/topics";
import type { CollectionView, DocSummary, PointId, Topic } from "../../shared/types";
import { Conversation, type From } from "./Conversation";
import { Exporter } from "./Exporter";
import { QuestionMap } from "./QuestionMap";
import { Views } from "./Views";
import { useMap } from "./useMap";
import { BIN, pageCount } from "./words";
import { Chevron } from "./icons";
import { coverOf } from "./cover";
import "./collection.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * One collection: its documents on the left, and the questions asked of them together. A source marker in
 * an answer, or a document's name in the list, opens that document; going back from it leads here again, to the
 * question on the map whose answer it was opened from (`mapAt`), if it was. The map lies over the rest.
 */
const HOLDS = {
  notes: t("Every question asked of these documents, with its whole answer."),
  summary: t("Every question, with its answer in a sentence."),
};
const VIEWS = [
  { value: "list", label: t("List") },
  { value: "map", label: t("Question map"), brief: t("Map") },
] as const;

/** Where the reader was when they opened a document: at a question on the map, or at one in the list; and the words that led there. */
export interface Left {
  mapAt?: PointId;
  listAt?: number;
  words?: string;
  claim?: string;
}

export function Collection({ id, mapAt, listAt, onBack, onOpenDoc }: { id: string; mapAt?: PointId; listAt?: number; onBack: () => void; onOpenDoc: (docId: string, page?: number, left?: Left) => void }) {
  const bar = useRef<HTMLElement>(null);
  useFit(bar);
  const [view, setView] = useState<CollectionView | null>(null);
  /** Why the collection could not be opened. */
  const [error, setError] = useState<string | null>(null);
  /** Why a change to it could not be made. */
  const [problem, setProblem] = useState<string | null>(null);
  /** The name as typed so far, while the collection is being renamed. */
  const [naming, setNaming] = useState<string | null>(null);
  /** The reader has chosen to delete the collection and is being asked whether they are sure. */
  const [deleting, setDeleting] = useState(false);
  /** The library's documents that could be added, and the ones ticked, while documents are being added. */
  const [adding, setAdding] = useState<{ choices: DocSummary[]; chosen: string[] } | null>(null);

  /** The library's folders that are in sight, which give its books their colours. */
  const [topics, setTopics] = useState<Topic[]>([]);
  useEffect(() => {
    let live = true;
    // Without them each book has a colour of its own, and nothing else is missed.
    window.app.topics.get().then(
      (now) => live && setTopics(topicsShown(now)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  const [mapped, setMapped] = useState(mapAt !== undefined);
  const { conversation, map } = useMap(id, true);
  /** A question to open in the list. */
  const [show, setShow] = useState<{ n: number; i?: number } | null>(listAt === undefined ? null : { n: listAt });
  /** Raised to begin a question. */
  const [attention, setAttention] = useState(0);
  /** The same on the map, which has its own place for one. */
  const [mapAsking, setMapAsking] = useState(0);

  /** What to export is being chosen. */
  const [exporting, setExporting] = useState(false);
  const exporter = usePutAway<HTMLSpanElement>(exporting, setExporting);

  useEffect(() => {
    let live = true;
    setView(null);
    setError(null);
    setProblem(null);
    setNaming(null);
    setAdding(null);
    setDeleting(false);
    window.app.collection.get(id).then(
      (v) => live && setView(v),
      (e: unknown) => live && setError(message(e)),
    );
    return () => {
      live = false;
    };
  }, [id]);

  /** Makes a change and shows the collection as it then is. The questions are the panel's own: only the rest is taken. */
  const change = async (work: () => Promise<CollectionView>) => {
    setProblem(null);
    try {
      const next = await work();
      setView((v) => (v ? { ...v, sources: next.sources } : next));
      return true;
    } catch (e) {
      setProblem(message(e));
      return false;
    }
  };

  const rename = async () => {
    if (naming === null) return;
    setProblem(null);
    try {
      const kept = await window.app.collection.rename(id, naming);
      setView((v) => v && { ...v, title: kept });
      setNaming(null);
    } catch (e) {
      setProblem(message(e));
    }
  };

  const remove = async () => {
    setProblem(null);
    try {
      await window.app.collection.remove(id);
    } catch (e) {
      setDeleting(false);
      return setProblem(message(e));
    }
    onBack();
  };

  const leaving = ({ n, quote, claim }: From): Left => ({ ...(n !== undefined ? { listAt: n } : {}), ...(quote ? { words: quote } : {}), ...(claim ? { claim } : {}) });
  const current = (view?.sources ?? []).filter((s) => !s.removed);

  const startAdding = async () => {
    setProblem(null);
    try {
      const here = new Set(current.map((s) => s.id));
      setAdding({ choices: (await window.app.library.list()).filter((d) => !d.broken && !here.has(d.id)), chosen: [] });
    } catch (e) {
      setProblem(message(e));
    }
  };
  const add = async () => {
    if (!adding || adding.chosen.length === 0) return;
    if (await change(() => window.app.collection.addDocs(id, adding.chosen))) setAdding(null);
  };

  return (
    <div className="collection" data-view={mapped ? "map" : "list"}>
      <header className="bar" ref={bar}>
        <button className="back" aria-label={t("Library")} onClick={onBack}>
          <Chevron back />
          <span className="where">{t("Library")}</span>
        </button>
        {view && naming === null && !deleting && (
          <>
            <h1>{view.title}</h1>
            <button className="quiet" onClick={() => setNaming(view.title)}>
              {t("Rename")}
            </button>
            <button className="quiet" onClick={() => setDeleting(true)}>
              {t("Delete")}
            </button>
            <span className="exporting" ref={exporter}>
              <button className="quiet" aria-expanded={exporting} onClick={() => setExporting((on) => !on)}>
                {t("Export")}
              </button>
              {exporting && <Exporter holds={HOLDS} onExport={(what, as) => window.app.collection.export(id, what, as)} />}
            </span>
            <Views label={t("View")} value={mapped ? "map" : "list"} options={VIEWS} onChange={(to) => setMapped(to === "map")} />
            <button
              className="btn primary"
              aria-label={t("Ask a question")}
              onClick={() => (mapped ? setMapAsking : setAttention)((a) => a + 1)}
            >
              <span className="in-full">{t("Ask a question")}</span>
              <span className="in-short">{t("Ask")}</span>
            </button>
          </>
        )}
        {deleting && (
          <div className="deleting" role="group" aria-label={t("Delete this collection")}>
            <p>{t("Move this collection and its questions to the {0}? Its documents stay in the library.", BIN)}</p>
            <button className="btn" autoFocus onClick={() => setDeleting(false)}>
              {t("Cancel")}
            </button>
            <button className="btn" onClick={() => void remove()}>
              {t("Move to {0}", BIN)}
            </button>
          </div>
        )}
        {naming !== null && (
          <form
            className="naming"
            onSubmit={(e) => {
              e.preventDefault();
              void rename();
            }}
          >
            <input className="line" aria-label={t("Name")} autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setNaming(null)} />
            <button type="submit" className="btn">
              {t("Save")}
            </button>
            <button type="button" className="btn" onClick={() => setNaming(null)}>
              {t("Cancel")}
            </button>
          </form>
        )}
      </header>
      {error ? (
        <p className="problem alert" role="alert">
          {said(error)}
        </p>
      ) : !view ? (
        <p className="waiting">{t("Opening…")}</p>
      ) : (
        <>
          <aside className="sources">
            <h2>{t("Documents")}</h2>
            {problem && (
              <p className="alert" role="alert">
                {said(problem)}
              </p>
            )}
            <ol role="list" aria-label={t("Documents")}>
              {current.map((s) => (
                <li key={s.n}>
                  <span className={`n book ${coverOf(s.id, s.cover, topics.find((t) => t.docs.includes(s.id)))}`}>{s.n}</span>
                  <span className="what">
                    {s.missing ? (
                      <span className="title">{s.title}</span>
                    ) : (
                      <button className="title" onClick={() => onOpenDoc(s.id, undefined)}>
                        {s.title}
                      </button>
                    )}
                    <span className="about">{s.missing ? t("No longer in the library") : s.hasText ? pageCount(s.pages) : t("No text that can be read")}</span>
                  </span>
                  <button className="quiet" aria-label={t("Remove {0} from this collection", s.title)} onClick={() => void change(() => window.app.collection.removeDoc(id, s.n))}>
                    {t("Remove")}
                  </button>
                </li>
              ))}
            </ol>
            {current.length === 0 && <p className="none">{t("No documents are in this collection now.")}</p>}
            {adding ? (
              <div className="adding" role="group" aria-label={t("Documents to add")}>
                {adding.choices.length === 0 ? (
                  <p className="none">{t("Every document in the library is already here.")}</p>
                ) : (
                  <ul>
                    {adding.choices.map((d) => (
                      <li key={d.id}>
                        <label>
                          <input
                            type="checkbox"
                            aria-label={d.title}
                            checked={adding.chosen.includes(d.id)}
                            onChange={(e) => setAdding({ ...adding, chosen: e.target.checked ? [...adding.chosen, d.id] : adding.chosen.filter((c) => c !== d.id) })}
                          />
                          <span>{d.title}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="actions">
                  <button className="btn" onClick={() => setAdding(null)}>
                    {t("Cancel")}
                  </button>
                  {adding.choices.length > 0 && (
                    <button className="btn" disabled={adding.chosen.length === 0} onClick={() => void add()}>
                      {t("Add")}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <button className="btn" onClick={() => void startAdding()}>
                {t("Add documents")}
              </button>
            )}
          </aside>
          <main className="asked">
            <Conversation docId={id} attention={attention} show={show} {...conversation} collection={{ sources: view.sources, onCite: (s, page, from) => onOpenDoc(s.id, page, leaving(from)) }} />
          </main>
          {mapped && (
            <QuestionMap
              {...map}
              collection={{ sources: view.sources, onCite: (s, page, at, from) => onOpenDoc(s.id, page, { ...leaving(from), mapAt: at }), onSource: (s) => onOpenDoc(s.id) }}
              openAt={mapAt ?? null}
              asking={mapAsking}
              onRead={(n, i) => {
                setMapped(false);
                setShow({ n, i });
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
