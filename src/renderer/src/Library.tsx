import { said, t } from "../../shared/i18n";
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { FEWEST_TO_SORT } from "../../shared/topics";
import type { CollectionSummary, DocSummary, SearchHit, TopicsView } from "../../shared/types";
import { Lens } from "./icons";
import { Painting } from "./Painting";
import { coverOf } from "./cover";
import { lastOpened, pageLeft } from "./left";
import { Colours } from "./Colours";
import { SortOffer, ToTopic, TopicRow } from "./Topics";
import { BIN, documentCount, questionCount } from "./words";
import { regain } from "./focus";
import "./library.css";

/** The web address that a paste or a drop is, or null when it is something else. */
function addressIn(text: string): string | null {
  // A dragged link may come with lines of comment.
  const line = text.split(/\r?\n/).find((l) => l.trim() && !l.startsWith("#"))?.trim() ?? "";
  return /^https?:\/\/\S+$/i.test(line) ? line : null;
}

/** The site an address is at. */
const siteOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A list shorter than this is seen whole, with what was read last in it. */
const FEWEST_FOR_RECENT = 15;
/** With no more than this, all of them are in sight as it is, and none is named apart. */
const FEWEST_TO_GO_ON = 4;
const RECENT = 3;
/** A topic with fewer documents than this is looked through sooner than it is split. */
const FEWEST_TO_SPLIT = 12;
/** What can be open besides a topic: every document, and those that have no topic. */
const ALL = "all";
const UNSORTED = "unsorted";

/** What a line of the reader's own, or an answer to it, is called where words were found in it. */
const FOUND_IN = { question: t("Your question"), answer: t("An answer"), note: t("Your note") } as const;

/** The documents in the library folder. `root` is undefined until the app has answered. A new `place` is another folder, chosen on the card over the library; one chosen here is told to `onPlace`. `topic` is the one that is open, null for the whole library; `answers` is the AI's name, once one is chosen. */
export function Library({ place = null, topic = null, onTopic = () => {}, answers, onPlace, onOpen, onOpenCollection = () => {} }: { place?: string | null; topic?: string | null; onTopic?: (topic: string | null) => void; answers?: string | undefined; onPlace?: (root: string) => void; onOpen: (id: string, at?: { page?: number; words?: string; asked?: { n: number; i: number } }) => void; onOpenCollection?: (id: string, n?: number) => void }) {
  const [root, setRoot] = useState<string | null | undefined>(undefined);
  const [docs, setDocs] = useState<DocSummary[]>([]);
  /** The collections: documents asked about together. */
  const [cols, setCols] = useState<CollectionSummary[]>([]);
  /** The documents ticked for a new collection, while one is being made; null otherwise. */
  const [picking, setPicking] = useState<string[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Why the library folder could not be listed (it has been moved, or its drive is not connected). */
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** The web address being typed, while one is; null otherwise. */
  const [link, setLink] = useState<string | null>(null);
  /** What is typed in the find box, and what it found; `found` is null while nothing is being looked for. */
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<SearchHit[] | null>(null);
  const wanted = query.trim();
  useEffect(() => {
    if (!wanted) {
      setFound(null);
      return;
    }
    // Waits for a pause in typing; an answer to an earlier query is dropped.
    let live = true;
    const timer = setTimeout(() => {
      window.app.library.search(wanted).then(
        (hits) => live && setFound(hits),
        (e: unknown) => live && setError(message(e)),
      );
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [wanted, docs]);
  /** The library's topics; null while they are not known, or cannot be read. */
  const [sorted, setSorted] = useState<TopicsView | null>(null);
  /** An AI is sorting; why it could not; and whether the reader, who had said no, is being asked again. */
  const [sorting, setSorting] = useState(false);
  const [unsortable, setUnsortable] = useState<string | null>(null);
  const [offered, setOffered] = useState(false);
  const [splitting, setSplitting] = useState(false);
  /** The document being put under another topic; the topic being renamed, or merged with another. */
  const [moving, setMoving] = useState<string | null>(null);
  const [retitling, setRetitling] = useState<{ id: string; name: string } | null>(null);
  const [merging, setMerging] = useState<string | null>(null);
  /** The document or the topic whose colour is being chosen, and the button in its row, its book, that the colours stand round. */
  const [colouring, setColouring] = useState<{ doc?: string; topic?: string; recent?: boolean; book: HTMLElement } | null>(null);
  const topics = sorted?.on ? sorted.topics : [];
  const topicOf = new Map(topics.flatMap((t) => t.docs.map((id) => [id, t] as const)));
  const unsorted = docs.filter((d) => !topicOf.has(d.id));
  const inTopics = topics.length > 0;
  /** The colour of a book, wherever it is shown. */
  const look = (d: DocSummary): string => coverOf(d.id, d.cover, topicOf.get(d.id));
  /** The same for one of a collection's, which may have gone from the library. */
  const looks = (id: string): string => {
    const doc = docs.find((d) => d.id === id);
    return doc ? look(doc) : coverOf(id);
  };
  /** Nothing is being changed in place of a row any more. */
  const settle = () => {
    setMoving(null);
    setNaming(null);
    setLeaving(null);
    setRetitling(null);
    setMerging(null);
    setColouring(null);
  };
  /** What is open in place of the whole library. A topic that has gone leaves the library. */
  const opened = !inTopics || topic === null ? null : topic === ALL ? { name: t("All documents"), docs } : topic === UNSORTED ? (unsorted.length > 0 ? { name: t("Not sorted yet"), docs: unsorted } : null) : (topics.filter((t) => t.id === topic).map((t) => ({ name: t.name, docs: docs.filter((d) => t.docs.includes(d.id)), id: t.id }))[0] ?? null);
  const goTo = (to: string | null) => {
    setQuery("");
    settle();
    onTopic(to);
  };

  const hitOf = new Map((found ?? []).map((h) => [h.id, h]));
  /** A document that was found by its words is opened where they stand. */
  const openDoc = (id: string) => {
    const hit = hitOf.get(id);
    if (hit?.page || hit?.asked) onOpen(id, { ...(hit.page ? { page: hit.page } : {}), ...(hit.words ? { words: hit.words } : {}), ...(hit.note !== undefined ? { note: hit.note } : {}), ...(hit.asked ? { asked: hit.asked } : {}) });
    else onOpen(id);
  };
  const openCollection = (id: string) => {
    const asked = hitOf.get(id)?.asked;
    if (asked) onOpenCollection(id, asked.n);
    else onOpenCollection(id);
  };
  /** The collections that are shown: all of them at the top of the library, and when something is looked for in all of it, those it was found in. */
  const colsShown = found === null ? cols : opened ? [] : found.flatMap((h) => (h.collection && cols.find((c) => c.id === h.id)) || []);
  const within = opened?.docs ?? docs;
  const shown = found === null ? within : found.flatMap((h) => (!h.collection && within.find((d) => d.id === h.id)) || []);
  const words = wanted.toLocaleLowerCase().split(/\s+/);
  const named = found === null || opened ? [] : topics.filter((t) => words.every((w) => t.name.toLocaleLowerCase().includes(w)));

  /** The document, or the collection, being renamed, with the name as typed so far. */
  const [naming, setNaming] = useState<{ id: string; title: string; collection?: true } | null>(null);
  /** The document, or the collection, that the reader is being asked about before it is deleted. */
  /** The button that opened what took its row's place, by its name: the row is made anew when that is put away. */
  const cameBy = useRef<string | null>(null);
  const [leaving, setLeaving] = useState<{ id: string; title: string; collection?: true } | null>(null);
  /** Files are being dragged over the library. Counted, because every element the pointer crosses reports its own enter and leave. */
  const [dropping, setDropping] = useState(false);
  const dragDepth = useRef(0);

  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  const busy = useRef(false);
  /** Has the AI sort what is left, a part at a time, each shown as it comes. What is under way goes on when the reader leaves the library, and is taken up again when they come back. */
  const sort = useCallback(async (again: boolean) => {
    if (busy.current) return;
    busy.current = true;
    setSorting(true);
    setUnsortable(null);
    try {
      for (let next = again; live.current; next = false) {
        const now = await (next ? window.app.topics.sort(true) : window.app.topics.sort());
        setSorted(now);
        if (!now.on || now.left === 0) break;
      }
    } catch (e) {
      setUnsortable(message(e));
    } finally {
      busy.current = false;
      setSorting(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      setDocs(await window.app.library.list());
      setUnreadable(null);
    } catch (e) {
      setDocs([]);
      setCols([]);
      setSorted(null);
      setUnreadable(message(e));
      return;
    }
    await window.app.topics.get().then(
      (now) => {
        setSorted(now);
        if (now.on && now.left > 0) void sort(false);
      },
      (e: unknown) => {
        setSorted(null);
        setError(message(e));
      },
    );
    // The documents are shown even when the collections cannot be listed.
    await window.app.collection.list().then(setCols, (e: unknown) => setError(message(e)));
  }, [sort]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await window.app.library.root();
        if (!live) return;
        if (r) await refresh();
        if (live) setRoot(r);
      } catch (e) {
        if (!live) return;
        setRoot(null);
        setError(message(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [refresh]);
  useEffect(() => {
    // Until this has its own first answer, that answer will be the new folder already.
    if (!place || root === undefined || place === root) return;
    setError(null);
    setRoot(place);
    void refresh();
  }, [place]);

  const choose = async () => {
    setError(null);
    try {
      const chosen = await window.app.library.choose();
      if (!chosen) return;
      setRoot(chosen);
      onPlace?.(chosen);
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  };

  /** What was added is shown at the top of the library, wherever the reader was in it. */
  const seen = async () => {
    goTo(null);
    await refresh();
  };

  const add = async () => {
    setError(null);
    setLink(null);
    setAdding(true);
    try {
      if (await window.app.library.add()) await seen();
    } catch (e) {
      setError(message(e));
    } finally {
      setAdding(false);
    }
  };

  const addLink = async (address: string) => {
    if (adding || !address.trim()) return;
    setError(null);
    setAdding(true);
    try {
      await window.app.library.addLink(address);
      setLink(null);
      await seen();
    } catch (e) {
      setError(message(e));
    } finally {
      setAdding(false);
    }
  };

  useEffect(() => {
    if (naming || leaving || cameBy.current === null) return;
    const name = cameBy.current;
    cameBy.current = null;
    regain(() => [...document.querySelectorAll<HTMLElement>("button[aria-label]")].find((b) => b.getAttribute("aria-label") === name) ?? document.querySelector<HTMLElement>("input[type=search]"));
  }, [naming, leaving]);

  const rename = async () => {
    if (!naming) return;
    setError(null);
    try {
      await (naming.collection ? window.app.collection.rename(naming.id, naming.title) : window.app.doc.rename(naming.id, naming.title));
      setNaming(null);
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  };

  const remove = async () => {
    if (!leaving) return;
    setError(null);
    setLeaving(null);
    try {
      await (leaving.collection ? window.app.collection.remove(leaving.id) : window.app.doc.remove(leaving.id));
      await refresh();
    } catch (e) {
      setError(message(e));
    }
  };

  /** Changes the topics, and shows them as they then are. False when that could not be done; the reason is shown. */
  const retopic = async (how: () => Promise<TopicsView>): Promise<boolean> => {
    setError(null);
    try {
      setSorted(await how());
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  };
  const colour = async (id: string, cover: number | null) => {
    setError(null);
    try {
      await window.app.doc.setCover(id, cover);
      setDocs((all) => all.map(({ cover: had, ...d }) => (d.id === id ? { ...d, ...(cover === null ? {} : { cover }) } : { ...d, ...(had === undefined ? {} : { cover: had }) })));
    } catch (e) {
      setError(message(e));
    }
  };
  const allow = async (on: boolean) => {
    setOffered(false);
    if ((await retopic(() => window.app.topics.allow(on))) && on) await sort(false);
  };
  const split = async (id: string) => {
    setSplitting(true);
    if (await retopic(() => window.app.topics.split(id))) goTo(null);
    setSplitting(false);
  };
  /** Opens the collection of a topic's documents, making it the first time. */
  const together = async (name: string, ids: string[]) => {
    setError(null);
    try {
      const there = cols.find((c) => !c.broken && c.books.length === ids.length && c.books.every((b) => ids.includes(b)));
      onOpenCollection((there ?? (await window.app.collection.create(name, ids))).id);
    } catch (e) {
      setError(message(e));
    }
  };

  /** Makes a collection of the documents ticked, in the order they stand in the library, and opens it. */
  const create = async () => {
    if (!picking || picking.length < 2 || creating) return;
    setError(null);
    setCreating(true);
    try {
      const made = await window.app.collection.create("", docs.filter((d) => picking.includes(d.id)).map((d) => d.id));
      setPicking(null);
      onOpenCollection(made.id);
    } catch (e) {
      setError(message(e));
    } finally {
      setCreating(false);
    }
  };
  const tick = (id: string, on: boolean) => setPicking((p) => p && (on ? [...p, id] : p.filter((c) => c !== id)));

  /** Where a name is typed, in place of the row of the document or collection being renamed. */
  const namingForm = naming && (
    <form
      className="naming"
      onSubmit={(e) => {
        e.preventDefault();
        void rename();
      }}
    >
      <input className="line" aria-label={t("Name")} autoFocus value={naming.title} onChange={(e) => setNaming({ ...naming, title: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setNaming(null)} />
      <button type="submit" className="btn">
        {t("Save")}
      </button>
      <button type="button" className="btn" onClick={() => setNaming(null)}>
        {t("Cancel")}
      </button>
    </form>
  );

  /** What is asked, in place of its row, before a document or a collection is deleted. */
  const sure = () => {
    if (!leaving) return null;
    const missedBy = leaving.collection ? [] : cols.filter((c) => c.books.includes(leaving.id));
    return (
      <div className="leaving" role="group" aria-label={t("Delete {0}", leaving.title)} onKeyDown={(e) => e.key === "Escape" && setLeaving(null)}>
        <p>
          {leaving.collection ? t("Move “{0}” to the {1}, with its questions? Its documents stay in the library.", leaving.title, BIN) : t("Move “{0}” to the {1}, with its questions and notes?", leaving.title, BIN)}
          {missedBy.length === 1 && ` ${t("The collection “{0}” can no longer read it.", missedBy[0]!.title)}`}
          {missedBy.length > 1 && ` ${t("{0} collections can no longer read it.", missedBy.length)}`}
        </p>
        <button className="btn" autoFocus onClick={() => setLeaving(null)}>
          {t("Cancel")}
        </button>
        <button className="btn" onClick={() => void remove()}>
          {t("Move to {0}", BIN)}
        </button>
      </div>
    );
  };
  /** A book that opens the colours it can have, round it. */
  const colourButton = (name: string, it: { doc: string; recent: boolean } | { topic: string }, className: string, shows: ReactNode) => (
    <button
      type="button"
      className={className}
      aria-label={t("Colour of {0}", name)}
      aria-expanded={colouring !== null && ("doc" in it ? colouring.doc === it.doc && colouring.recent === it.recent : colouring.topic === it.topic)}
      title={t("Change colour")}
      onClick={(e) => {
        const book = e.currentTarget;
        const open = colouring?.book === book;
        settle();
        if (!open) setColouring({ ...it, book });
      }}
    >
      {shows}
    </button>
  );
  const colours = () => {
    if (!colouring) return null;
    const { book } = colouring;
    const close = () => setColouring(null);
    const its = topics.find((o) => o.id === colouring.topic);
    if (its) return <Colours key={its.id} of={its.name} book={book} look={its.cover === "mixed" ? "mixed" : `cover-${its.cover}`} current={its.cover === "mixed" ? null : its.cover} own={{ name: t("Mixed"), look: "mixed" }} onPick={(cover) => void retopic(() => window.app.topics.setCover(its.id, cover ?? "mixed"))} onDone={close} />;
    const d = docs.find((d) => d.id === colouring.doc);
    if (!d) return null;
    const topic = topicOf.get(d.id);
    return <Colours key={d.id} of={d.title} book={book} look={look(d)} current={d.cover ?? null} own={d.cover === undefined ? null : { name: topic ? t("Same as its topic") : t("Automatic"), look: coverOf(d.id, undefined, topic) }} onPick={(cover) => void colour(d.id, cover)} onDone={close} />;
  };
  /** What can be done to a document or a collection, at the end of its row. One that cannot be read can only be deleted. */
  const doings = (of: { id: string; title: string; broken?: string }, collection?: true) => {
    const it = { id: of.id, title: of.title, ...(collection ? { collection } : {}) };
    return (
      <span className="doings">
        {inTopics && !collection && (
          <button
            className="quiet"
            aria-label={t("Move {0}", of.title)}
            onClick={() => {
              settle();
              setMoving(of.id);
            }}
          >
            {t("Move")}
          </button>
        )}
        {!of.broken && (
          <button
            className="quiet"
            aria-label={t("Rename {0}", of.title)}
            onClick={() => {
              settle();
              cameBy.current = t("Rename {0}", of.title);
              setNaming(it);
            }}
          >
            {t("Rename")}
          </button>
        )}
        <button
          className="quiet"
          aria-label={t("Delete {0}", of.title)}
          onClick={() => {
            settle();
            cameBy.current = t("Delete {0}", of.title);
            setLeaving(it);
          }}
        >
          {t("Delete")}
        </button>
      </span>
    );
  };
  const isLeaving = (id: string, collection = false) => leaving?.id === id && (leaving.collection ?? false) === collection;

  const canTake = root != null && !unreadable;
  // An address pasted on the library, and not in one of its boxes, is an address to add. It is shown first, to be sent from there.
  useEffect(() => {
    if (!canTake || picking) return;
    const paste = (e: ClipboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea")) return;
      const address = addressIn(e.clipboardData?.getData("text/plain") ?? "");
      if (!address) return;
      e.preventDefault();
      setLink(address);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [canTake, picking]);

  // What is typed on the library, and not in one of its boxes, is looked for. The arrows go through what is listed.
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const field = sheet.current?.querySelector<HTMLInputElement>("input[type=search]");
      if (!field || e.defaultPrevented || e.isComposing || e.altKey) return;
      const on = e.target instanceof Element ? e.target : null;
      const command = e.metaKey || e.ctrlKey;
      if (command && !e.shiftKey && (e.key.toLowerCase() === "f" || e.key.toLowerCase() === "k")) {
        e.preventDefault();
        field.focus();
        return field.select();
      }
      if (command) return;
      const rows = [...sheet.current!.querySelectorAll<HTMLElement>("button.doc")];
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && (on === field || on === document.body || on?.matches("button.doc"))) {
        const from = rows.indexOf(on as HTMLElement);
        const to = from + (e.key === "ArrowDown" ? 1 : -1);
        if (from < 0 && e.key === "ArrowUp") return;
        e.preventDefault();
        return (rows[to] ?? (to < 0 ? field : rows[from]))?.focus();
      }
      if (on?.closest("input, textarea, select, [role=dialog]")) return;
      if (e.key === "/") {
        e.preventDefault();
        field.focus();
      } else if (e.key.length === 1 && e.key !== " ") field.focus();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);

  const carriesFiles = (e: DragEvent) => canTake && [...e.dataTransfer.types].some((t) => t === "Files" || t === "text/uri-list");
  const dragEnter = (e: DragEvent) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepth.current++;
    setDropping(true);
  };
  const dragLeave = (e: DragEvent) => {
    if (!carriesFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropping(false);
  };
  const drop = async (e: DragEvent) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDropping(false);
    const files = [...e.dataTransfer.files];
    if (files.length === 0) {
      const address = addressIn(e.dataTransfer.getData("text/uri-list"));
      if (address) {
        setLink(address);
        await addLink(address);
      }
      return;
    }
    setError(null);
    setAdding(true);
    try {
      const { problems } = await window.app.library.addDropped(files);
      await seen();
      if (problems.length > 0) setError(problems.map(said).join(" "));
    } catch (err) {
      setError(message(err));
    } finally {
      setAdding(false);
    }
  };

  /** Nothing is open, looked for or being ticked: the library is shown from its beginning. */
  const atTop = root != null && !opened && !picking && found === null;
  const progress = sorting && (
    <p className="sorting" role="status">
      {t("Sorting {0}…", documentCount(sorted?.left || unsorted.length))}
    </p>
  );
  /** The reader said no to sorting, and may think again. */
  const again = sorted?.on === false && !offered && Boolean(answers) && docs.length >= FEWEST_TO_SORT;
  // Under topics what was just added is not in sight otherwise, so it counts as recent too.
  const lately = (d: DocSummary): string => [lastOpened(d.id) ?? "", inTopics ? d.added : ""].sort().at(-1)!;
  const recent = docs.length < FEWEST_TO_GO_ON ? [] : docs.filter((d) => !d.broken && lately(d)).sort((a, b) => (lately(a) < lately(b) ? 1 : -1)).slice(0, RECENT);
  /** In a short list the one read last stands above the others and not among them too: both would be seen at one glance. */
  const alone = docs.length < FEWEST_FOR_RECENT && !inTopics;
  const listed = atTop && alone ? shown.filter((d) => !recent.includes(d)) : shown;
  /** The site or the file a document came from, unless the file is called what the document is. */
  const from = (d: DocSummary) => {
    if (d.url) return siteOf(d.url);
    const bare = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    return d.file && bare(d.file.replace(/\.[^.]+$/, "")) !== bare(d.title) ? d.file : undefined;
  };
  /** How far the reader has come in it, once they are past its beginning. */
  const reached = (d: DocSummary) => {
    const at = pageLeft(d.id);
    return at !== null && d.pages > 1 ? t("page {0} of {1}", at, d.pages) : null;
  };
  const inFull = (line: string | null) => line && line[0]!.toUpperCase() + line.slice(1);
  /** The words that were found, and where. */
  const foundIn = (hit: SearchHit) => <span className="found">{`${hit.in ? FOUND_IN[hit.in] : t("p. {0}", hit.page!)}${t(": ")}${hit.snippet}`}</span>;
  /** A document: its book, which opens its colours, then its name, to open it, and a line on it, or the words that were found in it. */
  const book = (d: DocSummary, about: string | undefined, recent = false) => {
    const hit = hitOf.get(d.id);
    return (
      <>
        {colourButton(d.title, { doc: d.id, recent }, "of-book", <span className={`book ${look(d)}`} data-asked={d.questions > 0 || undefined} aria-hidden="true" />)}
        <button className="doc" onClick={() => openDoc(d.id)}>
          <span className="what">
            <span className="title">{d.title}</span>
            {hit?.snippet ? (
              foundIn(hit)
            ) : (
              about && <span className="attached">{about}</span>
            )}
          </span>
          <span className={d.questions > 0 ? "count" : "count none-yet"}>{questionCount(d.questions)}</span>
        </button>
      </>
    );
  };

  const ways = (
    <>
      <button className="btn" onClick={() => setLink((l) => (l === null ? "" : l))} disabled={adding}>
        {t("Add link")}
      </button>
      <button className="btn primary" onClick={add} disabled={adding}>
        {adding && link === null ? t("Adding…") : t("Add file")}
      </button>
    </>
  );

  /** A document's row, with all that can be done with it. */
  const rowOf = (d: DocSummary, about = inFull(reached(d)) ?? from(d), recent = false) =>
    isLeaving(d.id) && !picking ? (
      <li key={d.id} className="row">
        {sure()}
      </li>
    ) : d.broken ? (
      <li key={d.id} className="row">
        <div className="doc broken">
          <div className="title">{d.title}</div>
          <div className="why">{said(d.broken)}</div>
        </div>
        {!picking && doings(d)}
      </li>
    ) : (
      <li key={d.id} className="row">
        {picking ? (
          <label className="doc pick">
            <input type="checkbox" aria-label={d.title} checked={picking.includes(d.id)} onChange={(e) => tick(d.id, e.target.checked)} />
            <span className={`book ${look(d)}`} data-asked={d.questions > 0 || undefined} aria-hidden="true" />
            <span className="what">
              <span className="title">{d.title}</span>
              {from(d) && <span className="attached">{from(d)}</span>}
            </span>
          </label>
        ) : naming && !naming.collection && naming.id === d.id ? (
          namingForm
        ) : moving === d.id ? (
          <ToTopic label={t("Move {0}", d.title)} topics={topics.filter((t) => t !== topicOf.get(d.id))} fresh action={t("Move")} onCancel={() => setMoving(null)} onChoose={(to) => void retopic(() => window.app.topics.move(d.id, to)).then((done) => done && setMoving(null))}>
            {t("Move “{0}” to", d.title)}
          </ToTopic>
        ) : (
          <>
            {book(d, about, recent)}
            {doings(d)}
          </>
        )}
      </li>
    );

  return (
    <>
    <Painting docs={root ? docs : null} onKept={refresh} onOpen={onOpen} onError={setError} />
    <main ref={sheet} className={dropping ? "library sheet dropping" : "library sheet"} data-topics={inTopics || undefined} onDragEnter={dragEnter} onDragOver={(e) => carriesFiles(e) && e.preventDefault()} onDragLeave={dragLeave} onDrop={drop}>
      {dropping && <p className="drop-here">{t("Drop here to add to the library.")}</p>}
      <header>
        {opened ? (
          <h1>
            <button className="up" onClick={() => goTo(null)}>
              {t("Library")}
            </button>
            <span className="of" aria-hidden="true">
              /
            </span>
            {opened.name}
          </h1>
        ) : (
          <h1>{t("Library")}</h1>
        )}
        {opened && "id" in opened && !picking && (
          <div className="tools">
            {opened.docs.length >= FEWEST_TO_SPLIT && (
              <button className="btn" disabled={splitting} title={t("Sort these into narrower topics")} onClick={() => void split(opened.id)}>
                {splitting ? t("Splitting…") : t("Split")}
              </button>
            )}
            {opened.docs.filter((d) => !d.broken).length >= 2 && (
              <button className="btn" onClick={() => void together(opened.name, opened.docs.filter((d) => !d.broken).map((d) => d.id))}>
                {t("Ask these together")}
              </button>
            )}
          </div>
        )}
        {root && docs.length > 0 && !picking && !opened && (
          <div className="tools">
            {docs.filter((d) => !d.broken).length >= 2 && (
              <button className="btn" onClick={() => setPicking([])}>
                {t("New collection")}
              </button>
            )}
            {ways}
          </div>
        )}
      </header>

      {link !== null && canTake && !picking && (
        <form
          className="linking"
          onSubmit={(e) => {
            e.preventDefault();
            void addLink(link);
          }}
        >
          <input className="line" type="text" inputMode="url" aria-label={t("Web address")} placeholder={t("Paste the address of an article or a file")} autoFocus spellCheck={false} value={link} readOnly={adding} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === "Escape" && !adding && setLink(null)} />
          <button type="submit" className="btn primary" disabled={adding || !link.trim()}>
            {adding ? t("Adding…") : t("Add")}
          </button>
          {!adding && (
            <button type="button" className="btn" onClick={() => setLink(null)}>
              {t("Cancel")}
            </button>
          )}
        </form>
      )}

      {picking && (
        <div className="picking" role="group" aria-label={t("New collection")}>
          <p>{t("Choose the documents to ask together.")}</p>
          <span className="tally">{t("{0} chosen", picking.length)}</span>
          <button className="btn" onClick={() => setPicking(null)}>
            {t("Cancel")}
          </button>
          <button className="btn primary" disabled={picking.length < 2 || creating} onClick={() => void create()}>
            {t("Create")}
          </button>
        </div>
      )}

      {error && (
        <p className="alert" role="alert">
          {said(error)}
        </p>
      )}

      {root === null && (
        <div className="start">
          <p>{t("Choose a folder to keep your documents and questions in.")}</p>
          <button className="btn primary" onClick={choose}>
            {t("Choose folder")}
          </button>
        </div>
      )}

      {root && unreadable && (
        <div className="start">
          <p className="alert" role="alert">
            {said(unreadable)}
          </p>
          <button className="btn primary" onClick={choose}>
            {t("Choose folder")}
          </button>
        </div>
      )}

      {root && !unreadable && docs.length === 0 && (
        <div className="start">
          <p>{t("Add a file or a web page to start reading.")}</p>
          <p className="kinds">{t("PDF, EPUB, Word, Markdown, text or HTML.")}</p>
          <div className="ways">{ways}</div>
        </div>
      )}

      {root && docs.length > 0 && (
        <div className="find">
          <Lens />
          <input className="line" type="search" aria-label={t("Find")} placeholder={opened ? t("Find in {0}", opened.name) : inTopics ? t("Find in topics, titles, texts and your questions") : t("Find in titles, texts and your questions")} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => (e.key === "Escape" ? setQuery("") : e.key === "Enter" && !e.nativeEvent.isComposing && found !== null && (colsShown[0] ? openCollection(colsShown[0].id) : shown[0] && !shown[0].broken && openDoc(shown[0].id)))} />
          {found !== null && shown.length > 0 && <span className="tally">{t("{0} of {1}", shown.length, within.length)}</span>}
        </div>
      )}

      {/* The one thing here that moves when there is more than the window holds. */}
      {root && docs.length + cols.length > 0 && (
        <div className="lists">
          {found !== null && shown.length + named.length + colsShown.length === 0 && <p className="none">{t("Nothing in {0} matches “{1}”.", opened ? opened.name : t("the library"), wanted)}</p>}

          {atTop && sorted && answers && docs.length >= FEWEST_TO_SORT && !sorting && (sorted.on === null || offered) && <SortOffer answers={answers} documents={docs.length} onAnswer={(yes) => void allow(yes)} />}

          {atTop && recent.length > 0 && (
            <>
              <h2>{docs.length < FEWEST_FOR_RECENT ? t("Where you left off") : t("Recent")}</h2>
              <ul className="docs" aria-label={docs.length < FEWEST_FOR_RECENT ? t("Where you left off") : t("Recent")}>
                {recent.map((d) => {
                  const at = pageLeft(d.id);
                  const where = [topicOf.get(d.id)?.name, at && d.pages > 0 && t("page {0} of {1}", at, d.pages)].filter(Boolean).join(", ");
                  return alone ? (
                    rowOf(d, where || from(d), true)
                  ) : (
                    <li key={d.id} className="row">
                      {book(d, where || from(d), true)}
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {(atTop || (found !== null && !picking)) && colsShown.length > 0 && (
            <>
              <h2>{t("Collections")}</h2>
              <ul className="docs" aria-label={t("Collections")}>
                {colsShown.map((c) => (
                  <li key={c.id} className="row">
                    {isLeaving(c.id, true) ? (
                      sure()
                    ) : c.broken ? (
                      <>
                        <div className="doc broken">
                          <div className="title">{c.title}</div>
                          <div className="why">{said(c.broken)}</div>
                        </div>
                        {doings(c, true)}
                      </>
                    ) : naming?.collection && naming.id === c.id ? (
                      namingForm
                    ) : (
                      <>
                        <button className="doc" onClick={() => openCollection(c.id)}>
                          <span className="books" aria-hidden="true">
                            {c.books.slice(0, 4).map((id) => (
                              <i key={id} className={looks(id)} />
                            ))}
                          </span>
                          <span className="what">
                            <span className="title">{c.title}</span>
                            {hitOf.get(c.id)?.snippet && foundIn(hitOf.get(c.id)!)}
                          </span>
                          <span className="count">
                            {documentCount(c.docs)}, {questionCount(c.questions)}
                          </span>
                        </button>
                        {doings(c, true)}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}

          {atTop && !inTopics && progress}
          {atTop && unsortable && (
            <p className="alert unsortable" role="alert">
              {said(unsortable)}{" "}
              <button className="btn" onClick={() => void sort(true)}>
                {t("Try again")}
              </button>
            </p>
          )}

          {!picking && (atTop && inTopics ? topics : named).length > 0 && (
            <>
              <div className="heading">
                <h2>{t("Topics")}</h2>
                {atTop && progress}
                {atTop && (
                  <button className="quiet" title={t("The AI is then sent no more documents to sort")} onClick={() => void allow(false)}>
                    {t("Show as one list")}
                  </button>
                )}
              </div>
              <ul className="docs topics" aria-label={t("Topics")}>
                {(atTop ? topics : named).map((its) => (
                  <li key={its.id} className="row">
                    {retitling?.id === its.id ? (
                      <form
                        className="naming"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void retopic(() => window.app.topics.rename(its.id, retitling.name)).then((done) => done && setRetitling(null));
                        }}
                      >
                        <input className="line" aria-label={t("Name")} autoFocus maxLength={60} value={retitling.name} onChange={(e) => setRetitling({ id: its.id, name: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setRetitling(null)} />
                        <button type="submit" className="btn">
                          {t("Save")}
                        </button>
                        <button type="button" className="btn" onClick={() => setRetitling(null)}>
                          {t("Cancel")}
                        </button>
                      </form>
                    ) : merging === its.id ? (
                      <ToTopic label={t("Merge {0}", its.name)} topics={topics.filter((o) => o.id !== its.id)} action={t("Merge")} onCancel={() => setMerging(null)} onChoose={(to) => "id" in to && void retopic(() => window.app.topics.merge(its.id, to.id)).then((done) => done && setMerging(null))}>
                        {t("Put all of “{0}” under", its.name)}
                      </ToTopic>
                    ) : (
                      <>
                        <TopicRow name={its.name} docs={docs.filter((d) => its.docs.includes(d.id))} look={look} onOpen={() => goTo(its.id)} />
                        <span className="doings">
                          {colourButton(its.name, { topic: its.id }, "of-topic", <i className={its.cover === "mixed" ? "mixed" : `cover-${its.cover}`} />)}
                          <button
                            className="quiet"
                            aria-label={t("Rename {0}", its.name)}
                            onClick={() => {
                              settle();
                              setRetitling({ id: its.id, name: its.name });
                            }}
                          >
                            {t("Rename")}
                          </button>
                          {topics.length > 1 && (
                            <button
                              className="quiet"
                              aria-label={t("Merge {0}", its.name)}
                              onClick={() => {
                                settle();
                                setMerging(its.id);
                              }}
                            >
                              {t("Merge")}
                            </button>
                          )}
                        </span>
                      </>
                    )}
                  </li>
                ))}
                {atTop && unsorted.length > 0 && (
                  <li className="row">
                    <TopicRow name={t("Not sorted yet")} docs={unsorted} look={look} onOpen={() => goTo(UNSORTED)} />
                  </li>
                )}
                {atTop && (
                  <li className="row">
                    <TopicRow name={t("All documents")} docs={docs} look={look} drawn={false} onOpen={() => goTo(ALL)} />
                  </li>
                )}
              </ul>
            </>
          )}

          {atTop && !inTopics && (recent.length + cols.length > 0 || again) && (
            <div className="heading">
              <h2>{t("Documents")}</h2>
              {again && (
                <button className="quiet" onClick={() => setOffered(true)}>
                  {t("Sort into topics")}
                </button>
              )}
            </div>
          )}

          {root && listed.length > 0 && !(atTop && inTopics) && (
            <>
              {!atTop && !picking && colsShown.length + named.length > 0 && <h2>{t("Documents")}</h2>}
              <ul className="docs" aria-label={t("Documents")}>
                {listed.map((d) => rowOf(d))}
              </ul>
            </>
          )}
        </div>
      )}
    </main>
    {colours()}
    </>
  );
}
