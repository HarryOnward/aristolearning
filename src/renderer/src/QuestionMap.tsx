import { language, t, tIn } from "../../shared/i18n";
import { languageIn, lettersOf } from "../../shared/language";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { closed, curly, kept } from "../../shared/answer";
import { splitCites } from "../../shared/cites";
import { GROUND, LEVEL_MEANS, alikeOf, askings, briefly, byPart, correctedBy, explained, goesDeeper, hasPlace, idOf, isLong, laid, levelNames, nexts, numbersOf, ownAnswer, pointsOf, widthOf, type Asking, type Point, type Spot } from "../../shared/map";
import { sectionAt, startOf, type Section } from "../../shared/sections";
import type { Level, Move, Place, PointId, Question, SourceView } from "../../shared/types";
import { TurnView, type From, type InCollection, type ToPage } from "./Conversation";
import { Check, Close, Send } from "./icons";
import { leaveTyped, typedLeft, type Typed } from "./left";
import { MapChart, type Part } from "./MapChart";
import { Views } from "./Views";
import { VoiceInput } from "./VoiceInput";
import { Problem } from "./ChooseHere";
import "./map.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const SHOWS = [
  { value: "overview", label: t("Overview") },
  { value: "questions", label: t("Questions") },
  { value: "answers", label: t("Short answers") },
] as const;
type Shows = (typeof SHOWS)[number]["value"];
/** A map of no more questions than this needs less of the window than their answers do. */
const A_FEW = 4;
/** Where the map has less than half of a small window, as in map.css: there even a few answers would not all be in sight. */
const SMALL = "(max-width: 1080px) and (max-height: 760px)";
/** Where the reader's choice among them is kept. */
const SHOWN = "reading-app.map";
/** What the field under an open answer is for. */
const WRITES = [
  { value: "ask", label: t("Ask about this") },
  { value: "say", label: t("In your own words") },
] as const;
/** What is typed and not sent, by what it is for. A question of the reader's own that is about no answer is under NEW. */
const NEW = "new";

/** The questions, how placing them is going, and what can be done with them: see useMap. */
export interface MapOf {
  /** What the words typed here and not sent are kept under. */
  own: string;
  questions: Question[];
  /** Whether the questions have been read: until then, that there are none says nothing. */
  ready: boolean;
  /** The question whose answer is arriving. */
  running: number | null;
  /** The AI is saying where questions belong. */
  placing: boolean;
  problem: string | null;
  /** Whether each question is placed once it is answered. */
  auto: boolean;
  onAuto: (on: boolean) => void;
  /** The questions whose answers carry the core of it and that have not been asked, and whether they can be, or are being, chosen. */
  starters: string[];
  canSuggest: boolean;
  suggesting: boolean;
  onSuggest: () => void;
  /** The reader has begun to write a question. */
  onWriting: () => void;
  /** Asks something about the answer to a question. */
  onAsk: (question: string, about: PointId) => Promise<void>;
  /** Asks something about the whole: a question the app suggested, or the reader's own. */
  onBegin: (question: string, suggested: boolean) => Promise<void>;
  onPlace: (ids: PointId[] | null) => void;
  onMove: (id: PointId, move: Move) => Promise<void>;
  /** Keeps what the reader said of an answer in their own words. */
  onSay: (id: PointId, text: string) => Promise<void>;
  /** Has the AI hold those words against the answer. Those being compared are in `comparing`, and those that could not be, with why. */
  onCompare: (id: PointId) => void;
  comparing: Record<PointId, { failed: string | null }>;
  /** The question that was open when the reader was last on the map: null when they had closed it, undefined before there was one. */
  opened: PointId | null | undefined;
  onOpened: (id: PointId | null) => void;
}

interface MapProps extends MapOf {
  /** Goes to where a question stands beside the pages, or in a collection's list. */
  onRead: (n: number, i: number) => void;
  /** The parts of the document, empty when it has no headings, and null while that is not known. */
  sections?: Section[] | null;
  /** Where in the document the answer to a question about no passage is found, as far as that is known, by the question's `n`. */
  rests?: Readonly<Record<number, Place>>;
  /** Goes to where a part of the document begins. */
  onSection?: (at: Section) => void;
  /** Goes to a page an answer names. */
  onPage?: ToPage;
  /** Set for a collection: its documents, and what following a source marker does, told the question it was followed from. */
  collection?: { sources: SourceView[]; onCite: (source: SourceView, page: number, at: PointId, from: From) => void; /** One of them is opened by its name. */ onSource?: (source: SourceView) => void };
  /** The question that is open the first time. */
  openAt?: PointId | null;
  /** Raised to begin a question of the reader's own here. */
  asking?: number;
}

/** Where a question was asked, on the pages; null when it was about the whole. */
const placeOf = (q: Question): (Place & { x?: number }) | null => startOf(q.boxes ?? []) ?? q.at ?? (q.anchor ? { page: q.anchor.page, y: 0 } : null);

/** A question no wider than this is known again on the overview without a title. */
const TITLED = 40;

const COUNTS = ["none", "one", "two", "three", "four", "five"];
const inWords = (n: number) => (language() === "en" && COUNTS[n]) || String(n);
/** How much of what an answer rests on the reader's words give, said and not scored. */
function restsOn(rests: readonly string[], given: readonly string[] | undefined): string {
  const had = given?.filter((g) => rests.includes(g)).length ?? 0;
  if (!given || rests.length < 2 || had === 0) return t("The answer rests on these.");
  return had === rests.length ? t("Your words give everything the answer rests on.") : t("Your words give {0} of the {1} things the answer rests on.", inWords(had), inWords(rests.length));
}

/** The documents that an answer has marks for, by their numbers. */
const citedIn = (answer: string): number[] => [...new Set(splitCites(answer).flatMap((c) => ("source" in c ? [c.source] : [])))].sort((a, b) => a - b);
/** With no more documents than this in a collection, each is named beside its map. */
const FEW = 6;

/** So many questions of their own, and none from the list, and the reader has gone their own way. */
const OWN_WAY = 3;
/** Of the first page, what is in sight before anything has been read. */
const TOP = 0.1;

/** The parts of the text, as named beside the map, and which of them a question belongs to. */
function partsOf(questions: Question[], sections: Section[] | null, onSection: ((at: Section) => void) | undefined, collection: MapProps["collection"], rests: Readonly<Record<number, Place>>): { parts: Part[]; partOf: (p: Asking) => number } {
  /** A question about a passage belongs where that is, and one about none where its answer was found, wherever the reader was when they asked it. */
  const whereOf = (p: Asking) => {
    const q = questions.find((b) => b.n === p.n)!;
    if (q.anchor) return placeOf(q);
    const at = placeOf(q);
    // At the top of the document the reader had not begun: that says nothing of what they asked about.
    return rests[p.n] ?? (at && at.page === 1 && at.y < TOP ? null : at);
  };
  if (collection) {
    const here = collection.sources.filter((s) => !s.removed);
    return {
      // By the numbers the marks in the answers have.
      parts: [{ title: t("Several documents") }, ...here.map((s) => ({ title: `${s.n}. ${s.title}`, always: here.length <= FEW, go: () => collection.onSource?.(s) }))],
      // It belongs to one of them when its answer rests on that one alone.
      partOf: (p) => {
        const cited = citedIn(p.turn.answer);
        return cited.length === 1 ? here.findIndex((s) => s.n === cited[0]) + 1 : 0;
      },
    };
  }
  // All asked on one page: its number would say nothing.
  if (sections?.length === 0 && new Set(questions.map((q) => whereOf({ n: q.n } as Asking)?.page)).size <= 1) return { parts: [{ title: "" }], partOf: () => 0 };
  if (sections === null) return { parts: [{ title: "" }], partOf: () => 0 };
  if (sections.length === 0) {
    const pages = [...new Set(questions.flatMap((q) => whereOf({ n: q.n } as Asking)?.page ?? []))].sort((a, b) => a - b);
    return { parts: [{ title: t("The whole text") }, ...pages.map((page) => ({ title: t("Page {0}", page) }))], partOf: (p) => pages.indexOf(whereOf(p)?.page ?? -1) + 1 };
  }
  return {
    parts: [{ title: t("The whole text") }, { title: t("The opening") }, ...sections.map((s) => ({ title: s.title, go: () => onSection?.(s) }))],
    partOf: (p) => {
      const at = whereOf(p);
      return at ? sectionAt(sections, at) + 2 : 0;
    },
  };
}

/** The question of why an answer is so, in words that say what is asked about wherever it is read. */
function whyOf({ turn }: Asking): string {
  const gist = turn.core?.gist.replace(/[\s.。]+$/u, "");
  const asked = languageIn(lettersOf(turn.question), language());
  return gist ? tIn(asked, "Why is this so: {0}?", gist) : tIn(asked, "Why is the answer to “{0}” what it is?", turn.question);
}

/**
 * The shape of the reader's questioning. Each question is a flag beside the part of the text it began at, as deep as
 * its answer goes, on the line of questions it belongs to. What could be asked next is where it would stand. Beside the
 * map is the question that is open, with its answer, the reader's own words for it, and the ways on from there.
 */
export function QuestionMap({ own, questions, ready, running, placing, problem, auto, onAuto, starters, canSuggest, suggesting, onSuggest, onWriting, onAsk, onBegin, onPlace, onMove, onSay, onCompare, comparing, opened, onOpened, onRead, sections = null, rests = {}, onSection, onPage, collection, openAt = null, asking = 0 }: MapProps) {
  const [selected, setSelected] = useState<PointId | null>(opened === undefined ? openAt : opened);
  const [chosen, setShows] = useState<Shows | undefined>(() => SHOWS.find((s) => s.value === localStorage.getItem(SHOWN))?.value);
  /** What it shows to a reader who has never chosen: a few answers can be read at once, and of many only the shape. It stays so while more are asked. */
  const first = useRef<Shows | null>(null);
  const [moving, setMoving] = useState(false);
  const [typed, setTyped] = useState<Typed>(() => typedLeft(own));
  useEffect(() => leaveTyped(own, typed), [own, typed]);
  const [writes, setWrites] = useState<"ask" | "say">("ask");
  /** The answer is put away while it is said from memory, unless the reader asks for it. */
  const [peeks, setPeeks] = useState(false);
  useEffect(() => setPeeks(false), [writes, selected]);
  const [error, setError] = useState<string | null>(null);
  const [planted, setPlanted] = useState<PointId | null>(null);
  const frame = useRef<HTMLElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** The question whose own words have just been given, until they are brought into sight. */
  const given = useRef<PointId | null>(null);

  const numbers = numbersOf(questions);
  const LEVELS = levelNames(collection !== undefined);
  const all = askings(questions, running);
  // One just asked as it was offered is shown one step further down at once: that is where it leads. Where one the reader thought
  // of belongs is not known until it is answered, and a flag put somewhere meanwhile would be seen to jump. An empty map shows even that.
  const pending = new Set<PointId>();
  const none = !all.some((a) => hasPlace(a.turn.stands));
  const shown: Asking[] = [];
  for (const a of all) {
    const waiting = !a.turn.stands && (placing || running === a.n);
    // A follow-up typed beside the page does not say what it is about: it is taken to be the answer before it.
    const before = waiting ? (a.turn.about ? shown.filter((b) => b.id === a.turn.about) : shown.filter((b) => b.n === a.n && b.i < a.i)).findLast((b) => hasPlace(b.turn.stands)) : undefined;
    const over = before?.turn.stands;
    const led = none || (over && hasPlace(over) && over.next === a.turn.question);
    const stands = !led ? undefined : before && hasPlace(over) ? { level: Math.min(over.level + 1, GROUND) as Level, under: before.id, by: "ai" as const } : waiting && a.i === 0 ? { level: 0 as const, under: null, by: "ai" as const } : undefined;
    if (stands) pending.add(a.id);
    shown.push(stands ? { ...a, turn: { ...a.turn, stands } } : a);
  }
  const points = pointsOf(shown);
  if (points.length > 0) first.current ??= points.length <= A_FEW && !window.matchMedia?.(SMALL).matches ? "answers" : "overview";
  const shows = chosen ?? first.current ?? "overview";
  const offers = nexts(points, askings(questions)).filter((o) => !pending.has(o.under.id));
  /** One that was never answered has nothing to be placed by. */
  const unplaced = shown.filter((a) => !a.turn.stands && a.n !== running && a.turn.answer.trim() !== "");
  const { parts, partOf } = partsOf(questions, collection ? null : sections, onSection, collection, rests);
  const drawn = collection ? { points, partOf } : byPart(points, partOf, (p) => questions.find((q) => q.n === p.n)?.anchor != null || rests[p.n] !== undefined);
  const lanes = laid(drawn.points, offers.map((o) => ({ under: o.under.id, text: o.text })), drawn.partOf);

  const open = points.find((p) => p.id === selected) ?? null;
  const now: Asking | null = open ?? shown.find((a) => a.id === selected) ?? null;
  const choose = (id: PointId | null) => {
    setSelected(id);
    onOpened(id);
    setMoving(false);
    setWrites("ask");
    setError(null);
    if (side.current) side.current.scrollTop = 0;
  };
  const close = () => {
    const from = selected;
    choose(null);
    [...(frame.current?.querySelectorAll<HTMLElement>(".q") ?? [])].find((el) => el.dataset["key"] === from)?.focus({ preventScroll: true });
  };

  const begun = useRef(asking);
  useEffect(() => {
    if (begun.current === asking) return;
    begun.current = asking;
    choose(null);
    field.current?.focus();
  }, [asking]);
  const said = now?.turn.said;
  useEffect(() => {
    if (given.current === null || given.current !== now?.id || said === undefined) return;
    given.current = null;
    // Their words at the top, so that what is found about them comes into sight beneath.
    side.current?.querySelector(".say")?.scrollIntoView?.({ block: "start" });
  }, [said, now?.id]);

  /** Asks at once, and shows the question where it stands. What could not be asked goes back into the field. */
  const send = async (question: string, about: PointId | null, suggested = false) => {
    const text = question.trim();
    if (!text || running !== null) return;
    const kept = about ?? NEW;
    const from = about ? all.find((a) => a.id === about) : null;
    const id = from ? idOf(from.n, questions.find((q) => q.n === from.n)!.turns.length) : String(questions.reduce((max, q) => Math.max(max, q.n), 0) + 1);
    choose(id);
    setPlanted(id);
    try {
      await (about ? onAsk(text, about) : onBegin(text, suggested));
      setTyped((t) => ({ ...t, [kept]: "" }));
    } catch (e) {
      choose(about);
      setPlanted(null);
      setTyped((t) => ({ ...t, [kept]: text }));
      setError(message(e));
    }
  };
  const tryTo = async (work: () => Promise<void>) => {
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(message(e));
    }
  };
  const move = (id: PointId, to: Move) => tryTo(() => onMove(id, to));

  const say = (id: PointId) => `say ${id}`;
  const compare = (a: Asking) =>
    void tryTo(async () => {
      const text = (typed[say(a.id)] ?? "").trim();
      if (!text) return;
      given.current = a.id;
      await onSay(a.id, text);
      setTyped((t) => ({ ...t, [say(a.id)]: "" }));
      setWrites("ask");
      onCompare(a.id);
      // One placed before this was kept is only now asked about.
      if (!a.turn.core && !placing) onPlace([a.id]);
    });

  const cameTo = (s: Spot) => (shows === "answers" && s.point ? ownAnswer(s.point.turn) || closed(s.point.turn.core?.gist ?? "") : undefined);
  const words = (s: Spot) => kept(curly(cameTo(s) || (s.point ? ((shows === "overview" && s.point.turn.core?.name) || briefly(s.point.turn)) : s.offer!)));
  const whole = (s: Spot) => curly(cameTo(s) || (s.point?.turn.question ?? s.offer!));
  const came = (s: Spot) => Boolean(cameTo(s));
  const without = shows === "answers" ? points.filter((p) => !p.turn.core && !pending.has(p.id)) : [];
  const long = shows === "questions" ? points.filter((p) => p.turn.core && !p.turn.core.short && isLong(p.turn.question)) : [];
  /** Those that stand on the overview as they were asked, in more words than it has room for. */
  const untitled = shows === "overview" ? points.filter((p) => !p.turn.core?.name && widthOf(briefly(p.turn)) > TITLED && !pending.has(p.id)) : [];
  const fixes = correctedBy(all);
  /** The number of the question whose answer put this one's right. */
  const fixed = (id: PointId) => numbers.get(fixes.get(id) ?? "");
  const twins = open ? alikeOf(points, open.id) : [];

  /** A question that can be gone to, or asked, from the panel. */
  const goTo = (p: Asking) => (
    <button className="go" key={p.id} onClick={() => choose(p.id)}>
      <span className="mark" aria-hidden="true" data-said={explained(p.turn) || undefined}>
        {numbers.get(p.id)}
        {explained(p.turn) && <Check />}
      </span>
      <span className="brief" title={isLong(p.turn.question) ? p.turn.question : undefined}>
        {curly(briefly(p.turn))}
      </span>
    </button>
  );
  const offer = (text: string, about: PointId | null, suggested = false) => (
    <button className="go" key={text} data-ask aria-label={t("Ask this: {0}", text)} disabled={running !== null} onPointerEnter={onWriting} onFocus={onWriting} onClick={() => void send(text, about, suggested)}>
      <span className="mark" aria-hidden="true">
        +
      </span>
      <span>{curly(text)}</span>
    </button>
  );
  /** The one field there is, under whatever is open: for a question, or for the reader's own words. It stays in sight however long the answer is. */
  const composer = (a: Asking | null, done: boolean): ReactNode => {
    const saying = a !== null && done && writes === "say";
    const kept = saying ? say(a.id) : (a?.id ?? NEW);
    const text = typed[kept] ?? "";
    const submit = () => (saying ? compare(a) : void send(text, a?.id ?? null));
    return (
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          ref={field}
          rows={1}
          value={text}
          placeholder={saying ? t("What did it come to? One sentence is enough") : a ? t("Ask about this answer") : collection ? t("Ask about the documents") : t("Ask about the text")}
          aria-label={saying ? t("Say it in your own words") : t("Ask your own question")}
          onFocus={() => !saying && onWriting()}
          onChange={(e) => {
            if (!saying && !text.trim()) onWriting();
            setTyped((t) => ({ ...t, [kept]: e.target.value }));
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            submit();
          }}
        />
        {a && done && (
          <Views
            label={t("What you write")}
            value={writes}
            options={WRITES}
            onChange={(to) => {
              // What was said before is there to be changed.
              if (to === "say" && !typed[say(a.id)] && a.turn.said) setTyped((t) => ({ ...t, [say(a.id)]: a.turn.said! }));
              setWrites(to);
              field.current?.focus();
            }}
          />
        )}
        <div className="with">
          <VoiceInput key={kept} label={t("Speak")} disabled={false} onText={(heard) => setTyped((t) => ({ ...t, [kept]: [(t[kept] ?? "").trimEnd(), heard].filter(Boolean).join(" ") }))} onError={setError} />
          {saying ? (
            <button type="submit" className="btn primary" aria-label={t("Compare with the answer")} title={t("Compare with the answer")} disabled={!text.trim()}>
              {t("Compare")}
            </button>
          ) : (
            <button type="submit" className="btn icon primary" aria-label={t("Send")} disabled={running !== null || !text.trim()}>
              <Send />
            </button>
          )}
        </div>
      </form>
    );
  };
  const alert = error && <Problem text={error} />;

  const ownWords = (a: Asking): ReactNode => {
    const { said, core, remark } = a.turn;
    const going = comparing[a.id];
    const compared = remark ? (
      <p className="remark" role="status">
        {remark.is === "fits" ? remark.yours ? t("Nothing in this goes against the text. {0}", curly(remark.yours)) : t("This agrees with the answer.") : curly(remark.text)}
      </p>
    ) : going && going.failed === null ? (
      <p className="turn-note thinking" role="status">
        {t("Comparing it with the answer…")}
      </p>
    ) : (
      <>
        {going?.failed && <Problem text={going.failed} />}
        <button className="btn" onClick={() => onCompare(a.id)}>
          {going ? t("Compare again") : t("Compare it with the answer")}
        </button>
      </>
    );
    return (
      <div className="say">
        <h3>{t("In your words")}</h3>
        <p className="said">{said}</p>
        {compared}
        {!remark && going?.failed === null ? null : core && core.rests.length > 0 ? (
          <>
            <p>{remark ? restsOn(core.rests, remark.given) : t("The answer rests on these. Is one missing from yours?")}</p>
            <ul className="rests" aria-label={t("What the answer rests on")}>
              {core.rests.map((r) => (
                <li key={r} data-given={remark?.given?.includes(r) || undefined}>
                  {remark?.given?.includes(r) && <Check />}
                  {curly(r)}
                </li>
              ))}
            </ul>
            {remark?.also && (
              <>
                <p>{t("You also said, rightly:")}</p>
                <ul className="rests" aria-label={t("What else you said rightly")}>
                  {remark.also.map((r) => (
                    <li key={r} data-given="true">
                      <Check />
                      {curly(r)}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        ) : placing ? (
          <p className="turn-note thinking" role="status">
            {t("Finding what the answer rests on…")}
          </p>
        ) : (
          !core && (
            <button className="btn" onClick={() => onPlace([a.id])}>
              {t("Find what the answer rests on")}
            </button>
          )
        )}
      </div>
    );
  };

  /** The answer to a question has all arrived. */
  const arrived = (a: Asking) => !(running === a.n && a.i === questions.find((q) => q.n === a.n)!.turns.length - 1) && a.turn.answer.trim() !== "";
  const reading = (a: Asking): ReactNode => {
    const q = questions.find((b) => b.n === a.n)!;
    const done = arrived(a);
    const deeper = offers.find((o) => o.under.id === a.id);
    // Only where the map itself has no question to offer.
    const why = open && open.level !== GROUND && !goesDeeper(points, open) && !open.next && !pending.has(open.id) ? open : null;
    const passage = a.i === 0 ? q.anchor : null;
    const page = q.anchor?.page ?? rests[q.n]?.page;
    const short = a.turn.core?.short;
    return (
      <>
        <header>
          <h2 data-long={(!short && isLong(a.turn.question)) || undefined}>{curly(short ?? a.turn.question)}</h2>
          <button className="fold" aria-label={t("Close")} title={t("Close (Esc)")} onClick={close}>
            <Close />
          </button>
        </header>
        {short && <p>{curly(a.turn.question)}</p>}
        <button className="passage" onClick={() => onRead(a.n, a.i)}>
          {passage && <mark>{passage.quote}</mark>} <span>{collection ? t("Read it in the list") : page ? a.i === 0 ? t("Read it on page {0}", page) : t("Read it beside page {0}", page) : t("Read it on the page")}</span>
        </button>
        {done && writes === "say" && !peeks ? (
          <p className="away">
            {t("Say it without looking.")} <button className="btn" onClick={() => setPeeks(true)}>
              {t("Show the answer")}
            </button>
          </p>
        ) : (
          <Exchange onPage={collection ? undefined : onPage} collection={collection && { sources: collection.sources, onCite: (source, page, from) => collection.onCite(source, page, a.id, from) }} from={a} all={shown} running={running} questions={questions} fixed={fixed} onOwn={(id) => void move(id, { level: open?.level ?? 0, under: a.id })} />
        )}
        {done && a.turn.said !== undefined && ownWords(a)}
        {twins.length > 0 && (
          <div>
            <h3>{t("The same idea is at work here")}</h3>
            {twins.map(goTo)}
          </div>
        )}
        {done && (deeper || why) && (
          <div>
            <h3>{t("Go further")}</h3>
            {deeper && offer(deeper.text, a.id)}
            {why && (
              <button className="btn" disabled={running !== null} onClick={() => void send(whyOf(why), why.id)}>
                {t("Ask why this holds")}
              </button>
            )}
          </div>
        )}
        {done && (
          <footer>
            <button className="quiet" aria-expanded={moving} onClick={() => setMoving((m) => !m)} disabled={pending.has(a.id) || (placing && !a.turn.stands)}>
              {t("Change its place on the map")}
            </button>
          </footer>
        )}
        {moving && <Mover levels={LEVELS} at={a} point={open} all={shown} auto={auto} onAuto={onAuto} onMove={(to) => void move(a.id, to)} />}
      </>
    );
  };

  const home = (): ReactNode => {
    if (!ready) return <p role="status">{t("Opening your questions…")}</p>;
    // One that is still to be placed is on no part of the map, and would else seem lost.
    const last = shown.findLast((a) => !a.turn.stands && (placing ? a.turn.answer.trim() !== "" : a.n === running)) ?? points.at(-1);
    // What leads on from the latest questions, and what of the core has not been asked yet: a reader who went their own way may have asked that in other words.
    const core = points.length < OWN_WAY || questions.some((q) => q.suggested) ? starters.slice(0, 3) : [];
    // Those in the language they last asked in come first.
    const theirs = last && lettersOf(last.turn.question);
    const on = [...offers].reverse().sort((a, b) => Number(lettersOf(b.text) === theirs) - Number(lettersOf(a.text) === theirs)).slice(0, Math.max(1, 3 - core.length));
    return (
      <>
        <header>
          <h2>{last ? t("Where you left off") : t("Start wherever you like")}</h2>
        </header>
        {last && goTo(last)}
        {last && on.length + core.length > 0 && (
          <div>
            <h3>{t("You could ask next")}</h3>
            {on.map((o) => offer(o.text, o.under.id))}
            {core.map((s) => offer(s, null, true))}
          </div>
        )}
        {!last && starters.length > 0 && (
          <div>
            <p>{t("The answers to these give you the core of {0}.", collection ? t("the documents") : t("the text"))}</p>
            {starters.map((s) => offer(s, null, true))}
          </div>
        )}
        {!last && canSuggest && (
          <div>
            <p>{t("Have the few questions chosen whose answers carry the core of {0}, or ask your own.", collection ? t("the documents") : t("the text"))}</p>
            <button className="btn primary" disabled={suggesting} onClick={onSuggest}>
              {!suggesting ? t("Suggest questions") : collection ? t("Reading the documents…") : t("Reading the text…")}
            </button>
          </div>
        )}
      </>
    );
  };

  /** What is still to be written for the view that is shown, and how many wait for it. */
  const toWrite = untitled.length > 0 ? { ids: untitled, says: untitled.length === 1 ? t("One question has no short title yet.") : t("{0} questions have no short title yet.", untitled.length) } : without.length > 0 ? { ids: without, says: without.length === 1 ? t("One answer has no short form yet.") : t("{0} answers have no short form yet.", without.length) } : { ids: long, says: long.length === 1 ? t("One long question has no short form yet.") : t("{0} long questions have no short form yet.", long.length) };
  const notice = running !== null && !placing && pending.size === 0 && shown.some((a) => a.n === running && !a.turn.stands) ? (
    <p className="state" role="status">
      {t("The new question is put on the map once it is answered.")}
    </p>
  ) : placing ? (
    // To be seen, the flags of those being placed say it themselves.
    <p className={pending.size > 0 ? "unseen" : "state"} role="status">
      {shown.filter((a) => !a.turn.stands && a.turn.answer.trim() !== "").length === 1 ? t("Finding where your question belongs…") : t("Finding where your questions belong…")}
    </p>
  ) : (
    <>
      {problem && <Problem text={problem} />}
      {unplaced.length > 0 ? (
        <p className="state">
          <span>{unplaced.length === 1 ? t("One question has no place on the map yet.") : t("{0} questions have no place on the map yet.", unplaced.length)}</span>
          <button className="btn" onClick={() => onPlace(null)}>
            {unplaced.length === 1 ? t("Place it") : t("Place them")}
          </button>
        </p>
      ) : (
        toWrite.ids.length > 0 && (
          <p className="state">
            <span>{toWrite.says}</span>
            <button className="btn" onClick={() => onPlace(toWrite.ids.map((p) => p.id))}>
              {toWrite.ids.length === 1 ? t("Write it") : t("Write them")}
            </button>
          </p>
        )
      )}
    </>
  );

  return (
    <main className="map" data-few={(points.length > 0 && points.length <= A_FEW) || undefined} ref={frame} aria-label={t("Map of your questions")} onKeyDown={(e) => e.key === "Escape" && !e.nativeEvent.isComposing && selected && (e.stopPropagation(), close())}>
      <div className="head">
        {points.length > 0 && (
          <ul className="keys" aria-label={t("What the flags mean")}>
            {/* At the side of the depths, where the names of the parts have room for it. */}
            {parts.every((p) => !p.title) && <li>{t("Deeper to the right")}</li>}
            <li>
              <svg width="26" height="12" aria-hidden="true">
                <path className="thread" d="M1 6H25" />
              </svg>
              {t("Asks about that answer")}
            </li>
            {points.some((p) => explained(p.turn)) && (
              <li>
                <span className="mark" data-said>
                  <Check />
                </span>
                {t("Said in your own words")}
              </li>
            )}
            {twins.length > 0 && (
              <li>
                <span className="mark" data-alike />
                {t("Same idea at work")}
              </li>
            )}
          </ul>
        )}
        <div className="notice">{notice}</div>
        {points.length > 0 && <Views label={t("What the map shows")} value={shows} options={SHOWS} onChange={(to) => (localStorage.setItem(SHOWN, to), setShows(to))} />}
      </div>
      <MapChart
        levels={LEVELS}
        means={LEVEL_MEANS.map((m) => t(m))}
        numbers={numbers}
        parts={parts}
        lanes={lanes}
        overview={shows === "overview"}
        answers={shows === "answers"}
        open={open?.id ?? null}
        alike={new Set(twins.map((p) => p.id))}
        words={words}
        whole={whole}
        came={came}
        fixed={fixed}
        drew={(s) => {
          const cited = collection && s.point ? citedIn(s.point.turn.answer) : [];
          return cited.length > 1 ? t("Documents {0} and {1}", cited.slice(0, -1).join(t(", ")), cited.at(-1)!) : null;
        }}
        kept={(s) => (s.point ? keptWith(s.point, all).length : 0)}
        saying={(s) => comparing[s.key]?.failed === null && !s.point?.turn.remark}
        pending={pending}
        busy={running !== null}
        planted={planted}
        onChoose={choose}
        onOffer={(s) => void send(s.offer!, s.under)}
      />
      <section className="panel" data-home={(!now && points.length > 0) || undefined} aria-label={now ? now.turn.question : !ready ? t("Your questions") : points.length > 0 ? t("Where you left off") : t("Start wherever you like")}>
        <div className="reading" ref={side}>
          {now ? reading(now) : home()}
        </div>
        {alert}
        {composer(now, now !== null && arrived(now))}
      </section>
    </main>
  );
}

/** The follow-ups to a question that only ask for its answer again, and so have no place of their own. */
function keptWith(from: Asking, all: Asking[]): Asking[] {
  const mine: Asking[] = [];
  for (const a of all.filter((b) => b.n === from.n && b.i > from.i).sort((b, c) => b.i - c.i)) {
    if (!a.turn.stands || !("same" in a.turn.stands)) break;
    mine.push(a);
  }
  return mine;
}

/** A question's answer, with the follow-ups that only ask for it again. */
function Exchange({ onPage, collection, from, all, questions, running, fixed, onOwn }: { fixed: (id: PointId) => number | undefined; onPage: ToPage | undefined; collection: InCollection | undefined; from: Asking; all: Asking[]; questions: Question[]; running: number | null; onOwn: (id: PointId) => void }) {
  const last = questions.find((q) => q.n === from.n)!.turns.length - 1;
  const mine = keptWith(from, all);
  return (
    <div className="exchange">
      <TurnView turn={from.turn} arriving={running === from.n && from.i === last} corrected={fixed(from.id)} collection={collection} onPage={onPage} />
      {mine.map((a) => (
        <div className="follow-up" key={a.id}>
          <p className="asked">
            {curly(a.turn.question)}
            <button className="btn" onClick={() => onOwn(a.id)}>
              {t("Give it its own place")}
            </button>
          </p>
          <TurnView turn={a.turn} arriving={running === a.n && a.i === last} collection={collection} onPage={onPage} />
        </div>
      ))}
    </div>
  );
}

const cut = (s: string, most = 60) => (s.length > most ? `${s.slice(0, most)}…` : s);

/** Where the reader says a question belongs: how deep, and about which answer. And whether the AI is to say so first. */
function Mover({ levels, at, point, all, auto, onAuto, onMove }: { levels: readonly string[]; at: Asking; point: Point | null; all: Asking[]; auto: boolean; onAuto: (on: boolean) => void; onMove: (to: Move) => void }) {
  const earlier = all.slice(0, all.findIndex((a) => a.id === at.id)).filter((a) => hasPlace(a.turn.stands));
  const its = useRef<HTMLDivElement>(null);
  // It opens under the button, at the foot of what scrolls.
  useEffect(() => {
    its.current?.scrollIntoView?.({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, []);
  return (
    <div className="mover" ref={its}>
      <div className="views" role="group" aria-label={t("How deep it goes")}>
        {levels.map((name, level) => (
          <button key={name} aria-pressed={point?.level === level} onClick={() => onMove({ level: level as Level, under: point?.under ?? null })}>
            {name}
          </button>
        ))}
      </div>
      <label>
        {t("Asked about")}
        <select
          value={point?.under ?? ""}
          onChange={(e) => {
            const value = e.target.value;
            onMove(value === "same" ? { same: true } : { level: point?.level ?? 0, under: value || null });
          }}
        >
          <option value="">{t("nothing before it: a topic of its own")}</option>
          {earlier.map((a) => (
            <option key={a.id} value={a.id}>
              {cut(a.turn.question)}
            </option>
          ))}
          {at.i > 0 && <option value="same">{t("the same thing again: no place of its own")}</option>}
        </select>
      </label>
      <label className="auto">
        <input type="checkbox" checked={auto} onChange={(e) => onAuto(e.target.checked)} />
        {t("Place my questions by themselves, with a small extra request to your AI after each answer")}
      </label>
    </div>
  );
}
