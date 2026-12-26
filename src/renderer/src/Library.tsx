import { said, t } from "../../shared/i18n";
import { useCallback, useEffect, useRef, useState, type DragEvent as RowDrag, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FEWEST_TO_SORT, topicsShown } from "../../shared/topics";
import type { CollectionSummary, DocSummary, SearchHit, Topic, TopicsView } from "../../shared/types";
import { Lens } from "./icons";
import { Painting } from "./Painting";
import { coverOf } from "./cover";
import { lastOpened, pageLeft } from "./left";
import { Colours } from "./Colours";
import { Asking, SortOffer, ToTopic, TopicRow } from "./Topics";
import { Selecting } from "./Selecting";
import { BIN, documentCount, questionCount } from "./words";
import { regain } from "./focus";
import { usePressElsewhere } from "./put-away";
import { useFits } from "./hint";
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
/** A folder with fewer documents than this is looked through sooner than it is split. */
const FEWEST_TO_SPLIT = 12;
/** What can be open besides a folder: every document. */
const ALL = "all";
/** What a drag carries when it is a document of the library on its way to a folder: nothing another program takes, and no file for the library to add. */
const CARRIED = "application/x-aristolearning-document";
/** How far within its picture a carried row is held at the least, at the picture's far edges: the pointer is never off the picture, and stands past the last of its words. */
const HELD_WITHIN = 8;

/**
 * The picture of a row that is dragged, which the system takes and moves with the pointer: the row's own book and what is read
 * beside it, as they stand in the row, on a card. Its count and what can be done to it stay behind. The card lies where the row
 * lay, so that the row is seen to be lifted; taken hold of further along than the card reaches, the card comes under the pointer.
 * `x` and `y` say where in the picture the pointer is. The picture is put in the page, out of sight, for the system to draw.
 */
function carriedAs(row: HTMLElement, clientX: number, clientY: number): { picture: HTMLElement; x: number; y: number } {
  const picture = document.createElement("div");
  picture.className = "carried";
  const card = picture.appendChild(document.createElement("div"));
  // The card is drawn as the row's own name is, by the same rules.
  card.className = "doc";
  for (const part of [".book", ".doc .what"]) {
    const its = row.querySelector(part);
    if (its) card.append(its.cloneNode(true));
  }
  document.body.append(picture);
  const [lay, around, at] = [row.getBoundingClientRect(), picture.getBoundingClientRect(), card.getBoundingClientRect()];
  const within = (n: number, most: number) => Math.max(0, Math.min(n, most));
  return { picture, x: within(clientX - lay.left, at.width - HELD_WITHIN) + at.left - around.left, y: within(clientY - lay.top, at.height - HELD_WITHIN) + at.top - around.top };
}

/**
 * A row of the library's lists. What is asked in a row's place has the height the row had, so that nothing under it moves:
 * the height is taken at each press in the row, which comes before anything can be asked there.
 */
function Row({ asking, children, ...more }: { asking: boolean; children: ReactNode } & HTMLAttributes<HTMLLIElement>) {
  const [was, setWas] = useState(0);
  const kept = asking && was > 0;
  return (
    <li className="row" data-kept={kept || undefined} style={kept ? { minHeight: was } : undefined} onClickCapture={(e) => !asking && setWas(e.currentTarget.getBoundingClientRect().height)} {...more}>
      {children}
    </li>
  );
}

/** What a line of the reader's own, or an answer to it, is called where words were found in it. */
const FOUND_IN = { question: t("Your question"), answer: t("An answer"), note: t("Your note") } as const;

/** The documents in the library folder. `root` is undefined until the app has answered. A new `place` is another folder, chosen on the card over the library; one chosen here is told to `onPlace`. `topic` is the folder of the library that is open (in the code a folder of the library is still called a topic), null for the whole library; `answers` is the AI's name, once one is chosen. */
export function Library({ place = null, topic = null, onTopic = () => {}, answers, onPlace, onOpen, onOpenCollection = () => {} }: { place?: string | null; topic?: string | null; onTopic?: (topic: string | null) => void; answers?: string | undefined; onPlace?: (root: string) => void; onOpen: (id: string, at?: { page?: number; words?: string; asked?: { n: number; i: number } }) => void; onOpenCollection?: (id: string, n?: number) => void }) {
  const [root, setRoot] = useState<string | null | undefined>(undefined);
  const [docs, setDocs] = useState<DocSummary[]>([]);
  /** The collections: documents asked about together. */
  const [cols, setCols] = useState<CollectionSummary[]>([]);
  /**
   * Documents are being ticked, to be asked together or moved; null otherwise. `ids` are those ticked, `open` the folders opened
   * out where they stand, `moving` says that it is being asked where they are to go, and `tall` is how tall the line of the
   * library's name was when the ticking began, which it stays.
   */
  const [picking, setPicking] = useState<{ ids: string[]; open: string[]; moving: boolean; tall: number } | null>(null);
  const selecting = picking !== null;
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
  /** The library's folders; null while they are not known, or cannot be read. */
  const [sorted, setSorted] = useState<TopicsView | null>(null);
  /** An AI is sorting; why it could not; and whether the reader, who had said no or stopped it, is being asked again. */
  const [sorting, setSorting] = useState(false);
  const [unsortable, setUnsortable] = useState<string | null>(null);
  const [offered, setOffered] = useState(false);
  const [splitting, setSplitting] = useState(false);
  /** The document being put in another folder; the folder being renamed, merged with another, or removed. */
  const [moving, setMoving] = useState<string | null>(null);
  const [retitling, setRetitling] = useState<{ id: string; name: string } | null>(null);
  const [merging, setMerging] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  /** The name of the folder that is being made, as typed so far; null while none is. */
  const [making, setMaking] = useState<string | null>(null);
  /** The document or the folder whose colour is being chosen, and the button in its row, its book, that the colours stand round. */
  const [colouring, setColouring] = useState<{ doc?: string; topic?: string; recent?: boolean; book: HTMLElement } | null>(null);
  /** The folders in sight: the reader's own, and the AI's while it may sort. */
  const topics = topicsShown(sorted);
  const topicOf = new Map(topics.flatMap((t) => t.docs.map((id) => [id, t] as const)));
  /** The documents that are in none of them: listed under the folders. */
  const loose = docs.filter((d) => !topicOf.has(d.id));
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
    setRemoving(null);
    setMaking(null);
    setColouring(null);
  };
  /** Everything is offered as one list beside the folders once the library is no longer seen whole: some of it is in a folder. */
  const everything = topicOf.size > 0 && docs.length >= FEWEST_FOR_RECENT;
  /** What is open in place of the whole library. A folder that has gone leaves the library. */
  const opened = topic === null ? null : topic === ALL ? (everything ? { name: t("All documents"), docs } : null) : (topics.filter((t) => t.id === topic).map((t) => ({ name: t.name, docs: docs.filter((d) => t.docs.includes(d.id)), id: t.id, hand: t.hand === true }))[0] ?? null);
  /** Another list is another choice to make: what was ticked in this one is not kept. */
  const goTo = (to: string | null) => {
    setQuery("");
    settle();
    setPicking(null);
    onTopic(to);
  };
  // A folder that has gone is left for good: one of its number may come back (its name is used again), and the reader is not taken there unasked.
  const gone = sorted !== null && topic !== null && !opened;
  useEffect(() => {
    if (gone) onTopic(null);
  }, [gone]);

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
  /** The ticked documents that are listed here and can be read, in the library's order. One that is not found by what is typed is still among them. */
  const chosen = picking ? within.filter((d) => !d.broken && picking.ids.includes(d.id)) : [];

  /** The document, or the collection, being renamed, with the name as typed so far. */
  const [naming, setNaming] = useState<{ id: string; title: string; collection?: true } | null>(null);
  /** The document, or the collection, that the reader is being asked about before it is deleted. */
  /** The button that opened what took its row's place, by its name: the row is made anew when that is put away. */
  const cameBy = useRef<string | null>(null);
  const [leaving, setLeaving] = useState<{ id: string; title: string; collection?: true } | null>(null);
  /** What stands in a row's place with nothing typed in it is put away by a press anywhere else. A name that was changed is kept until the reader says what is to become of it. */
  const untyped = naming ? naming.title === (naming.collection ? cols.find((c) => c.id === naming.id)?.title : docs.find((d) => d.id === naming.id)?.title) : retitling ? retitling.name === topics.find((o) => o.id === retitling.id)?.name : leaving !== null || removing !== null;
  const inRow = usePressElsewhere(untyped, settle);
  const inNew = usePressElsewhere(making === "", () => setMaking(null));
  /** The document that is being dragged to a folder, and the folder it is held over. */
  const [carried, setCarried] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  /** Files are being held over the window. Counted, because every element the pointer crosses reports its own enter and leave. */
  const [dropping, setDropping] = useState(false);
  /** What the files held over the window last came over, while they are held over it. */
  const heldOver = useRef<EventTarget | null>(null);
  /** Whether what is being dragged began within the window: a link or a picture of the window's own is not brought to the library. */
  const ownDrag = useRef(false);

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
    if (naming || leaving || moving || retitling || merging || removing || making !== null || cameBy.current === null) return;
    const name = cameBy.current;
    cameBy.current = null;
    regain(() => [...document.querySelectorAll<HTMLElement>("button[aria-label]")].find((b) => b.getAttribute("aria-label") === name) ?? document.querySelector<HTMLElement>("input[type=search]"));
  }, [naming, leaving, moving, retitling, merging, removing, making]);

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

  /** Changes the folders, and shows them as they then are. False when that could not be done; the reason is shown. */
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
  /** Begins a new folder: its name is asked in the first row of the folders, at the library's top, whatever was being looked for. */
  const newFolder = () => {
    settle();
    setQuery("");
    cameBy.current = t("New folder");
    setMaking("");
  };
  /** Makes the folder that is being named. It is made with nothing in it, and the keyboard is then on its row. */
  const make = async () => {
    if (making === null || !making.trim()) return;
    setError(null);
    try {
      const had = new Set(sorted?.topics.map((o) => o.id));
      const now = await window.app.topics.create(making);
      const made = now.topics.find((o) => !had.has(o.id));
      if (made) cameBy.current = `${made.name}, ${documentCount(made.docs.length)}`;
      setSorted(now);
      setMaking(null);
    } catch (e) {
      setError(message(e));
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
  /** Opens the collection of these documents, making it the first time. Answers whether one was opened; if not, the reason is shown. */
  const together = async (name: string, ids: string[]): Promise<boolean> => {
    setError(null);
    try {
      const there = cols.find((c) => !c.broken && c.books.length === ids.length && c.books.every((b) => ids.includes(b)));
      onOpenCollection((there ?? (await window.app.collection.create(name, ids))).id);
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  };

  const header = useRef<HTMLElement>(null);
  /** Begins the ticking, or leaves it. What stood in a row's place and the address being typed are put away first. */
  const select = () => {
    if (picking) return setPicking(null);
    settle();
    setLink(null);
    setPicking({ ids: [], open: [], moving: false, tall: header.current?.offsetHeight ?? 0 });
  };
  /** Ticks these, or unticks them. Once nothing is ticked there is nothing to ask a place for. */
  const tick = (ids: string[], on: boolean) =>
    setPicking((p) => {
      if (!p) return p;
      const now = on ? [...new Set([...p.ids, ...ids])] : p.ids.filter((id) => !ids.includes(id));
      return { ...p, ids: now, moving: p.moving && now.length > 0 };
    });
  const openOut = (id: string) => setPicking((p) => p && { ...p, open: p.open.includes(id) ? p.open.filter((o) => o !== id) : [...p.open, id] });
  /** Asks the ticked documents together. When they are all that can be read of one folder, this is that folder's collection, under its name. */
  const askChosen = async () => {
    if (chosen.length < 2 || creating) return;
    const ids = chosen.map((d) => d.id);
    const whole = topics.find((o) => {
      const can = docs.filter((d) => !d.broken && o.docs.includes(d.id));
      return can.length === ids.length && can.every((d) => ids.includes(d.id));
    });
    setCreating(true);
    const done = await together(whole?.name ?? "", ids);
    setCreating(false);
    if (done) setPicking(null);
  };
  /** Where the ticked documents are to go, asked where the two buttons were. A folder that holds them all already is no place to move them to. */
  const whereToAll = () => {
    const ids = chosen.map((d) => d.id);
    return (
      <ToTopic bare label={t("Move")} topics={topics.filter((o) => !ids.every((id) => o.docs.includes(id)))} none={ids.some((id) => topicOf.has(id))} action={t("Move")} onCancel={() => setPicking((p) => p && { ...p, moving: false })} onChoose={(to) => void retopic(() => window.app.topics.move(ids, to)).then((done) => done && setPicking(null))} />
    );
  };

  /** Where a name is typed, in place of the row of the document or collection being renamed. */
  const namingForm = naming && (
    <form
      ref={inRow}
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
      <div ref={inRow} className="leaving" role="group" aria-label={t("Delete {0}", leaving.title)} onKeyDown={(e) => e.key === "Escape" && setLeaving(null)}>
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
    // A folder always has a colour: there is none to leave to the app, and nothing is offered under its ring.
    if (its) return <Colours key={its.id} of={its.name} book={book} look={`cover-${its.cover}`} current={its.cover} own={null} onPick={(cover) => void (cover !== null && retopic(() => window.app.topics.setCover(its.id, cover)))} onDone={close} />;
    const d = docs.find((d) => d.id === colouring.doc);
    if (!d) return null;
    const topic = topicOf.get(d.id);
    return <Colours key={d.id} of={d.title} book={book} look={look(d)} current={d.cover ?? null} own={d.cover === undefined ? null : { name: topic ? t("Same as its folder") : t("Automatic"), look: coverOf(d.id, undefined, topic) }} onPick={(cover) => void colour(d.id, cover)} onDone={close} />;
  };
  /** One of the things to do at a row's end. What it begins stands in the row's place: whatever stood in another's is put away first, and the keyboard comes back to this button afterwards. */
  const doing = (label: string, says: string, begin: () => void) => (
    <button
      className="quiet"
      aria-label={label}
      onClick={() => {
        settle();
        cameBy.current = label;
        begin();
      }}
    >
      {says}
    </button>
  );
  /** What can be done to a document or a collection, at the end of its row. A document can be moved where there is somewhere for it to go: into a folder, or out of the one it is in. One that cannot be read cannot be renamed. */
  const doings = (of: { id: string; title: string; broken?: string }, collection?: true) => {
    const it = { id: of.id, title: of.title, ...(collection ? { collection } : {}) };
    return (
      <span className="doings">
        {!collection && (inTopics || topicOf.has(of.id)) && doing(t("Move {0}", of.title), t("Move"), () => setMoving(of.id))}
        {!of.broken && doing(t("Rename {0}", of.title), t("Rename"), () => setNaming(it))}
        {doing(t("Delete {0}", of.title), t("Delete"), () => setLeaving(it))}
      </span>
    );
  };
  /** Where a document is to go, asked in place of its row. */
  const whereTo = (d: DocSummary) => {
    const now = topicOf.get(d.id);
    return (
      <ToTopic label={t("Move {0}", d.title)} topics={topics.filter((o) => o !== now)} none={now !== undefined} action={t("Move")} onCancel={() => setMoving(null)} onChoose={(to) => void retopic(() => window.app.topics.move([d.id], to)).then((done) => done && setMoving(null))}>
        <Asking text={t("Move “{0}” to", "{0}")} name={d.title} />
      </ToTopic>
    );
  };
  const isLeaving = (id: string, collection = false) => leaving?.id === id && (leaving.collection ?? false) === collection;
  /** Where a new folder is named: the first row of the folders. Escape puts it away and does nothing more. */
  const makingRow = making !== null && (
    <li className="row">
      <form
        ref={inNew}
        className="naming"
        role="group"
        aria-label={t("New folder")}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          setMaking(null);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <input className="line" aria-label={t("Name of the new folder")} placeholder={t("Name of the new folder")} autoFocus maxLength={60} value={making} onChange={(e) => setMaking(e.target.value)} />
        <button type="submit" className="btn" disabled={!making.trim()}>
          {t("Create")}
        </button>
        <button type="button" className="btn" onClick={() => setMaking(null)}>
          {t("Cancel")}
        </button>
      </form>
    </li>
  );

  /** What the find box says while it is empty: what it looks through. At the library's top, where that is longer than the box, it says only that it finds. In a folder the folder's name is what is cut. */
  const looksIn = inTopics ? t("Find in folders, titles, texts and your questions") : t("Find in titles, texts and your questions");
  const [findBox, saysAll] = useFits(looksIn);
  const hint = opened ? t("Find in {0}", opened.name) : saysAll ? looksIn : t("Find");

  const canTake = root != null && !unreadable;
  // An address pasted on the library, and not in one of its boxes, is an address to add. It is shown first, to be sent from there.
  useEffect(() => {
    if (!canTake || selecting) return;
    const paste = (e: ClipboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea")) return;
      const address = addressIn(e.clipboardData?.getData("text/plain") ?? "");
      if (!address) return;
      e.preventDefault();
      setLink(address);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [canTake, selecting]);

  // What is typed on the library, and not in one of its boxes, is looked for. The arrows go through what is listed.
  const sheet = useRef<HTMLElement>(null);
  // Escape leaves the ticking, unless something nearer took it (the question where to move them, words in the find box) or it was pressed in something that lies over the library.
  useEffect(() => {
    if (!selecting) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (e.target instanceof Node && e.target !== document.body && !sheet.current?.contains(e.target)) return;
      setPicking(null);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      // The boxes go, and with them what had the keyboard: it is back where the ticking was begun.
      regain(() => sheet.current?.querySelector<HTMLElement>(".find .sel"));
    };
  }, [selecting]);
  /** It is being asked where the ticked documents are to go. Given up, the question leaves the keyboard on the button that asked it. */
  const asking = picking !== null && picking.moving && chosen.length > 0;
  useEffect(() => (asking ? () => regain(() => sheet.current?.querySelector<HTMLElement>("header[data-selecting] .tools .btn")) : undefined), [asking]);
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

  /** Whether what is held over the window is for the library: files, or an address, and nothing lying over the library that has to be answered first. */
  const carriesFiles = (e: DragEvent) => canTake && !ownDrag.current && !sheet.current?.closest("[inert]") && [...(e.dataTransfer?.types ?? [])].some((t) => t === "Files" || t === "text/uri-list");
  const drop = async (e: DragEvent) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    heldOver.current = null;
    setDropping(false);
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length === 0) {
      const address = addressIn(e.dataTransfer?.getData("text/uri-list") ?? "");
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
  // The whole window is where files land, not the sheet alone: nobody aims a file at a part of a window.
  const taking = useRef({ carriesFiles, drop });
  taking.current = { carriesFiles, drop };
  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!taking.current.carriesFiles(e)) return;
      e.preventDefault();
      heldOver.current = e.target;
      setDropping(true);
    };
    // Without this the window refuses what is held over it, and nothing is dropped.
    const over = (e: DragEvent) => taking.current.carriesFiles(e) && e.preventDefault();
    // Each thing they cross says that they came over it before the one before says that they left: they have left the window when they leave what they last came over.
    const leave = (e: DragEvent) => {
      if (!taking.current.carriesFiles(e) || e.target !== heldOver.current) return;
      heldOver.current = null;
      setDropping(false);
    };
    const dropped = (e: DragEvent) => void taking.current.drop(e);
    const began = () => void (ownDrag.current = true);
    const ended = () => void (ownDrag.current = false);
    // While anything is dragged the pointer says nothing of itself. Once it does, nothing is held over the window, whatever was last heard: what a drag was over, or began at, may have been taken away under it, and its leaving or its end never told.
    const free = () => {
      ownDrag.current = false;
      if (heldOver.current === null) return;
      heldOver.current = null;
      setDropping(false);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", dropped);
    window.addEventListener("dragstart", began, true);
    window.addEventListener("dragend", ended, true);
    window.addEventListener("pointermove", free, { passive: true });
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", dropped);
      window.removeEventListener("dragstart", began, true);
      window.removeEventListener("dragend", ended, true);
      window.removeEventListener("pointermove", free);
    };
  }, []);

  /** Nothing is open, looked for or being ticked: the library is shown from its beginning. */
  const atTop = root != null && !opened && !picking && found === null;
  /** The folders listed as rows, each a place to drop a document on. */
  const rowed = opened || picking ? [] : atTop ? topics : named;
  /** A document's row is dragged to a folder: it is carried as itself, which the system takes a picture of. */
  const carry = (d: DocSummary): HTMLAttributes<HTMLLIElement> => ({
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.setData(CARRIED, d.id);
      e.dataTransfer.effectAllowed = "move";
      const { picture, x, y } = carriedAs(e.currentTarget, e.clientX, e.clientY);
      e.dataTransfer.setDragImage(picture, x, y);
      setTimeout(() => picture.remove());
      setCarried(d.id);
    },
    onDragEnd: () => {
      setCarried(null);
      setOver(null);
    },
    ...(carried === d.id ? { "data-carried": "" } : {}),
  });
  /** A folder's row takes a document that is not in it already, and says so while it is held over it. What else is dragged over it (a file to add) is not its to take. */
  const takes = (its: Topic): HTMLAttributes<HTMLLIElement> => {
    const doc = carried !== null && !its.docs.includes(carried) ? carried : null;
    const taken = (e: RowDrag) => doc !== null && [...e.dataTransfer.types].includes(CARRIED);
    const hold = (e: RowDrag) => {
      if (!taken(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setOver(its.id);
    };
    return {
      onDragEnter: hold,
      onDragOver: hold,
      onDragLeave: (e) => !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) && setOver((o) => (o === its.id ? null : o)),
      onDrop: (e) => {
        if (doc === null || !taken(e)) return;
        e.preventDefault();
        setCarried(null);
        setOver(null);
        void retopic(() => window.app.topics.move([doc], { id: its.id }));
      },
      ...(doc !== null && over === its.id ? { "data-over": "" } : {}),
    };
  };
  const progress = sorting && (
    <p className="sorting" role="status">
      {t("Sorting {0}…", documentCount(sorted?.left || loose.length))}
    </p>
  );
  /** The reader said no to the AI's sorting, or stopped it, and may think again. */
  const again = sorted?.on === false && !offered && Boolean(answers) && docs.length >= FEWEST_TO_SORT;
  /** The AI may sort and no folder is in sight to stop it at: what is added next would be sent to it. Below the number it sorts from, nothing is. */
  const unseen = sorted?.on === true && !inTopics && docs.length >= FEWEST_TO_SORT;
  // Where the AI files what is added, that is not in sight otherwise, so it counts as recent too.
  const lately = (d: DocSummary): string => [lastOpened(d.id) ?? "", sorted?.on === true && inTopics ? d.added : ""].sort().at(-1)!;
  const recent = docs.length < FEWEST_TO_GO_ON ? [] : docs.filter((d) => !d.broken && lately(d)).sort((a, b) => (lately(a) < lately(b) ? 1 : -1)).slice(0, RECENT);
  /** In a short list the one read last stands above the others and not among them too: both would be seen at one glance. */
  const alone = docs.length < FEWEST_FOR_RECENT;
  /** The documents listed one by one: at the top those that are in no folder, elsewhere all that is open or was found. */
  const listed = atTop ? loose.filter((d) => !(alone && recent.includes(d))) : shown;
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

  /** Where they may: at the heading of the folders, or of the documents when no folder is in sight. The same holds for stopping it. */
  const sortButton = (
    <button className="quiet" onClick={() => setOffered(true)}>
      {t("Let the AI sort")}
    </button>
  );
  const stopButton = (
    <button className="quiet" title={t("No more documents are sent to the AI. The folders it made are put away, and are back when it sorts again.")} onClick={() => void allow(false)}>
      {t("Stop AI sorting")}
    </button>
  );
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

  /** Why a document cannot be read, in place of its book and its name. */
  const broken = (title: string, why: string) => (
    <div className="doc broken">
      <div className="title">{title}</div>
      <div className="why">{said(why)}</div>
    </div>
  );
  /** A document's row, with all that can be done with it. */
  const rowOf = (d: DocSummary, about = inFull(reached(d)) ?? from(d), recent = false) => {
    const asking = isLeaving(d.id) || moving === d.id || (naming !== null && !naming.collection && naming.id === d.id);
    return (
      // It can be dragged wherever a folder is listed to drop it on, but not while something is asked in its place.
      <Row key={d.id} asking={asking} {...(rowed.length > 0 && !asking ? carry(d) : {})}>
        {isLeaving(d.id) ? (
          sure()
        ) : moving === d.id ? (
          whereTo(d)
        ) : d.broken ? (
          <>
            {broken(d.title, d.broken)}
            {doings(d)}
          </>
        ) : naming && !naming.collection && naming.id === d.id ? (
          namingForm
        ) : (
          <>
            {book(d, about, recent)}
            {doings(d)}
          </>
        )}
      </Row>
    );
  };
  /** The same row while documents are ticked: a box in place of all that can be done with it. One that cannot be read has none. */
  const tickRow = (d: DocSummary, inside: boolean) => (
    <li key={d.id} className={inside ? "row inside" : "row"}>
      {d.broken ? (
        broken(d.title, d.broken)
      ) : (
        <label className="doc pick">
          <input type="checkbox" aria-label={d.title} checked={picking?.ids.includes(d.id) ?? false} onChange={(e) => tick([d.id], e.target.checked)} />
          <span className={`book ${look(d)}`} data-asked={d.questions > 0 || undefined} aria-hidden="true" />
          <span className="what">
            <span className="title">{d.title}</span>
            {from(d) && <span className="attached">{from(d)}</span>}
          </span>
        </label>
      )}
    </li>
  );

  return (
    <>
    <Painting docs={root ? docs : null} onKept={refresh} onOpen={onOpen} onError={setError} />
    {dropping && createPortal(<p className="drop-veil">{t("Drop here")}</p>, document.body)}
    <main ref={sheet} className="library sheet">
      <header ref={header} data-selecting={picking ? "" : undefined} style={picking?.tall ? { minHeight: picking.tall } : undefined}>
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
            {!opened.hand && opened.docs.length >= FEWEST_TO_SPLIT && (
              <button className="btn" disabled={splitting} title={t("Sort these into narrower folders")} onClick={() => void split(opened.id)}>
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
        {root && docs.length > 0 && !picking && !opened && <div className="tools">{ways}</div>}
        {/* While documents are ticked: how many, and what can be done with them; or where they are to go. */}
        {picking &&
          (asking ? (
            whereToAll()
          ) : (
            <div className="tools" role="group" aria-label={t("Select")}>
              <span className="tally">{t("{0} chosen", chosen.length)}</span>
              {/* Only into folders there are, or out of one: with no folder in sight there is nowhere to move them. */}
              {inTopics && (
                <button className="btn" disabled={chosen.length < 1} onClick={() => setPicking({ ...picking, moving: true })}>
                  {t("Move")}
                </button>
              )}
              <button className="btn primary" disabled={chosen.length < 2 || creating} onClick={() => void askChosen()}>
                {t("Ask these together")}
              </button>
            </div>
          ))}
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
          <input
            className="line"
            type="search"
            aria-label={t("Find")}
            ref={findBox}
            placeholder={hint}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // With words in it, Escape clears them and does nothing more.
                if (query) e.preventDefault();
                setQuery("");
              } else if (e.key === "Enter" && !picking && !e.nativeEvent.isComposing && found !== null) {
                if (colsShown[0]) openCollection(colsShown[0].id);
                else if (shown[0] && !shown[0].broken) openDoc(shown[0].id);
              }
            }}
          />
          {found !== null && shown.length > 0 && <span className="tally">{t("{0} of {1}", shown.length, within.length)}</span>}
          {/* A folder is made here, by its name alone, and not by moving a document. There are no folders in folders. */}
          {!opened && (
            <button className="quiet" aria-label={t("New folder")} onClick={newFolder}>
              {t("New folder")}
            </button>
          )}
          {/* It is for the list below, wherever documents are listed: the top right only adds. While documents are ticked it says Cancel, and leaves the ticking. Both words are in it, one of them unseen, so that it is as wide as the wider and the find box does not move. */}
          {(picking || within.filter((d) => !d.broken).length >= 2) && (
            <button className="quiet sel" onClick={select}>
              <span aria-hidden={selecting || undefined}>{t("Select")}</span>
              <span aria-hidden={!selecting || undefined}>{t("Cancel")}</span>
            </button>
          )}
        </div>
      )}

      {/* The one thing here that moves when there is more than the window holds. */}
      {root && docs.length + cols.length > 0 && (
        <div className="lists">
          {found !== null && shown.length + named.length + (picking ? 0 : colsShown.length) === 0 && <p className="none">{t("Nothing in {0} matches “{1}”.", opened ? opened.name : t("the library"), wanted)}</p>}

          {/* Asked once, when there is something the AI could place; and again when the reader asks for it. */}
          {atTop && sorted && answers && docs.length >= FEWEST_TO_SORT && !sorting && ((sorted.on === null && sorted.left > 0) || offered) && <SortOffer answers={answers} own={topics.some((o) => o.hand)} onAnswer={(yes) => void allow(yes)} />}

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
                  <Row key={c.id} asking={isLeaving(c.id, true) || (naming?.collection === true && naming.id === c.id)}>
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
                  </Row>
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

          {!picking && ((atTop && inTopics ? topics : named).length > 0 || (making !== null && !opened)) && (
            <>
              <div className="heading">
                <h2>{t("Folders")}</h2>
                {/* What is said of the AI's sorting is said here once there are folders; until then it stays at the documents' heading, also while a first folder is named. */}
                {atTop && inTopics && progress}
                {atTop && inTopics && sorted?.on === true && stopButton}
                {atTop && inTopics && again && sortButton}
              </div>
              <ul className="docs topics" aria-label={t("Folders")}>
                {makingRow}
                {rowed.map((its) => (
                  <Row key={its.id} asking={retitling?.id === its.id || merging === its.id || removing === its.id} {...takes(its)}>
                    {retitling?.id === its.id ? (
                      <form
                        ref={inRow}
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
                      <ToTopic label={t("Merge {0}", its.name)} topics={topics.filter((o) => o.id !== its.id)} action={t("Merge")} onCancel={() => setMerging(null)} onChoose={(to) => to && "id" in to && void retopic(() => window.app.topics.merge(its.id, to.id)).then((done) => done && setMerging(null))}>
                        <Asking text={t("Put all of “{0}” in", "{0}")} name={its.name} />
                      </ToTopic>
                    ) : removing === its.id ? (
                      <div ref={inRow} className="leaving" role="group" aria-label={t("Remove the folder {0}", its.name)} onKeyDown={(e) => e.key === "Escape" && setRemoving(null)}>
                        <p>{t("Remove the folder “{0}”? Its documents stay in the library.", its.name)}</p>
                        <button className="btn" autoFocus onClick={() => setRemoving(null)}>
                          {t("Cancel")}
                        </button>
                        <button
                          className="btn"
                          onClick={() => {
                            setRemoving(null);
                            void retopic(() => window.app.topics.remove(its.id));
                          }}
                        >
                          {t("Remove folder")}
                        </button>
                      </div>
                    ) : (
                      <>
                        <TopicRow name={its.name} docs={docs.filter((d) => its.docs.includes(d.id))} cover={its.cover} look={look} onOpen={() => goTo(its.id)} />
                        <span className="doings">
                          {colourButton(its.name, { topic: its.id }, "of-topic", <i className={`cover-${its.cover}`} />)}
                          {doing(t("Rename {0}", its.name), t("Rename"), () => setRetitling({ id: its.id, name: its.name }))}
                          {topics.length > 1 && doing(t("Merge {0}", its.name), t("Merge"), () => setMerging(its.id))}
                          {doing(t("Remove the folder {0}", its.name), t("Remove"), () => setRemoving(its.id))}
                        </span>
                      </>
                    )}
                  </Row>
                ))}
                {atTop && everything && (
                  <li className="row">
                    <TopicRow name={t("All documents")} docs={docs} look={look} drawn={false} onOpen={() => goTo(ALL)} />
                  </li>
                )}
              </ul>
            </>
          )}

          {atTop && ((listed.length > 0 && (recent.length + cols.length > 0 || inTopics || making !== null)) || (again && !inTopics) || unseen) && (
            <div className="heading">
              <h2>{t("Documents")}</h2>
              {again && !inTopics && sortButton}
              {unseen && stopButton}
            </div>
          )}

          {root && !picking && listed.length > 0 && (
            <>
              {!atTop && colsShown.length + named.length > 0 && <h2>{t("Documents")}</h2>}
              <ul className="docs" aria-label={t("Documents")}>
                {listed.map((d) => rowOf(d))}
              </ul>
            </>
          )}

          {opened && "id" in opened && opened.docs.length === 0 && found === null && <p className="none">{t("This folder is empty.")}</p>}

          {/* While documents are ticked only what can be ticked is listed: the folders, and what is in none; in a folder or among all documents, what is there; and what was found. */}
          {picking && <Selecting folders={opened ? [] : (found === null ? topics : named).map((o) => ({ topic: o, docs: docs.filter((d) => o.docs.includes(d.id)) }))} docs={opened || found !== null ? shown : loose} picked={new Set(picking.ids)} open={picking.open} first={!opened && makingRow} row={tickRow} look={look} onTick={tick} onOpenOut={openOut} />}
        </div>
      )}
    </main>
    {colours()}
    </>
  );
}
