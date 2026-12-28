import { t } from "../../shared/i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { briefly, explained, isLong, ownAnswer, type Lane, type Spot } from "../../shared/map";
import type { PointId } from "../../shared/types";
import { curly } from "../../shared/answer";
import { Check, Chevron } from "./icons";
import { by } from "./water";

/** A part of the text, as it is named beside the map. One with nowhere to go to is only a name. */
export interface Part {
  title: string;
  go?: () => void;
  /** It is named also where nothing was asked about it. */
  always?: boolean;
}

/** The measures of the map, in pixels: the names of the depths, a flag, the way a line goes between two depths, and how far a question is set in. */
const NAMES = 64;
const FLAG = { w: 40, h: 20 };
const GUTTER = 30;
const LEAD = 24;
const STEP = 12; // half of it in columns narrower than NARROW
const NARROW = 150;
/** How far to the left of a flag the line stands that leads down from it, and the ones that lead to it from the depth before, asked and not. */
const STEM = 9;
/** How far apart two such lines stand that pass the same questions. */
const APART = 6;
const INTO = { asked: 17, offer: 21 };
/** How far above a flag a line that comes back to it runs. */
const ABOVE = 8;
const BETWEEN = 18;
const FOLDED = 13;
/** How many lines a question may take. A map that is too long for its pane is given fewer, as many as let all of it be seen at once; one that is too long even so keeps to `SCROLLED`. */
const LINES = [6, 4, 3];
/** And in the overview, where they stand closer, in smaller print (as in map.css). */
const GLANCE = [3, 2]; // One line in a narrow column is two words, by which no question is known again.
const SMALL = { under: 3, after: 9 };
const SCROLLED = 4;
/** An answer in short has as many as it needs, and is short enough to need few. */
const ENTIRE = [12]; // as in map.css, [data-came]
/** What the reader said in their own words may be long, and they know it by how it begins. */
const OWN = 6; // as in map.css, [data-own]
/** One with no short form is known again by how it begins, and one not asked yet stands whole in the panel. */
const BRIEF = 3;
/** With as few as this in a map with room to spare, they stand further apart: never more than so far. */
const SPREAD = 44;

/**
 * How far a map is scrolled so that what ends at `foot` is in sight: to where a question begins, since one that is
 * further up would be cut by the names of the depths. `starts` are those places, the last of them its own, and the map
 * ends at `end`. Where most of the pane would be left empty under it, the question before stands first, as long as the
 * flag of this one is still seen.
 */
export function stopAt(starts: number[], foot: number, room: number, end: number, names = NAMES): number {
  if (foot <= room) return 0;
  const its = starts.at(-1) ?? 0;
  const whole = Math.max(0, Math.min(its, ...starts.filter((y) => y >= foot - room)));
  if (whole + room - end <= room / 4) return whole;
  const before = Math.max(0, ...starts.filter((y) => y <= end - room));
  return its + names + 12 + 2 * FLAG.h <= before + room ? before : whole;
}
/**
 * How large the words on the map are: all of them alike, and told apart by their weight. The map is a drawing as wide as
 * its pane, so they go by the width of a column; the size the reader has their text at is given where there is room for it.
 */
export const typeFor = (zone: number, print: number): number => (zone <= 0 ? 15 * print : Math.max(13, Math.min(15 * print, Math.round(zone / 6) / 2)));

/** With no more parts than this, each is named, asked about or not. */
const ROOMY = 5;
/** Fewer than this in a row are named even in a long text: one line in their place would save nothing. */
const RUN = 2;

/** A part's name is no longer than this where two are given together. */
const SHORT = 24;

/** One row of the names beside the map: a part, or a run of parts that nothing was asked about. */
type Row = { key: string; part: number; lanes: Lane[] } | { key: string; run: number[]; lanes: [] };

/** What stands at the back of a paper and is not read: it is named only where something was asked of it. */
const BACK = /^[\d.\s]*(references|bibliography|works cited|acknowledge?ments?|funding|author contributions|参考文献|致谢)\s*$/i;

function rowsOf(parts: Part[], lanes: Lane[], opened: ReadonlySet<number>): Row[] {
  const rows: Row[] = [];
  let run: number[] = [];
  const end = () => {
    if (run.length >= RUN && parts.length > ROOMY && !opened.has(run[0]!)) rows.push({ key: `run ${run[0]}`, run, lanes: [] });
    else rows.push(...run.map((part) => ({ key: `part ${part}`, part, lanes: [] as Lane[] })));
    run = [];
  };
  parts.forEach((p, part) => {
    const here = lanes.filter((l) => l.part === part);
    if (here.length === 0 && !p.always) return p.go && !BACK.test(p.title) && run.push(part);
    end();
    rows.push({ key: `part ${part}`, part, lanes: here });
  });
  end();
  return rows;
}

/** A question's words, as they were set: the height of all of them, of one line, and of what is around them. A name on the shore has only the last. */
interface Measured {
  full: number;
  line: number;
  rest: number;
}
const heightOf = (m: Measured | undefined, lines: number) => (m ? m.rest + Math.min(m.full, m.line * lines) : 0);

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The map itself. The text is the shore on the left, its parts in order. From there the water deepens to the right, and
 * each question is a flag at its depth, on the line of questions it belongs to. It is as wide as the window lets it be
 * and scrolls only downwards.
 */
export function MapChart({
  levels,
  means,
  numbers,
  parts,
  lanes,
  overview = false,
  answers = false,
  open,
  alike,
  words,
  whole,
  came,
  fixed,
  drew,
  kept,
  saying,
  pending,
  busy,
  planted,
  onChoose,
  onOffer,
}: {
  levels: readonly string[];
  /** What each depth is, in a few words. */
  means: readonly string[];
  /** What each question is numbered. */
  numbers: ReadonlyMap<PointId, number>;
  parts: Part[];
  lanes: Lane[];
  /** Only the flags and their lines, so that the shape of it all is seen at once. */
  overview?: boolean;
  /** Each question has its answer in short beneath it, which is never cut off. */
  answers?: boolean;
  open: PointId | null;
  /** The questions in whose answers the same idea is at work as in the open one's. */
  alike: ReadonlySet<PointId>;
  /** What is written under a question's flag. */
  words: (s: Spot) => string;
  /** All of it, where there is no room for that. */
  whole: (s: Spot) => string;
  /** Whether that is what its answer came to, and not the question. */
  came: (s: Spot) => boolean;
  /** The number of the question whose answer put its answer right. */
  fixed: (id: PointId) => number | undefined;
  /** Which documents its answer drew on, where there are several. */
  drew: (s: Spot) => string | null;
  /** How many of its follow-ups only asked for its answer again, and are kept with it. */
  kept: (s: Spot) => number;
  /** Whether the reader's own words for it are still being held against its answer. */
  saying: (s: Spot) => boolean;
  pending: ReadonlySet<PointId>;
  /** An answer is arriving, so nothing else can be asked. */
  busy: boolean;
  /** The question asked from here last. */
  planted: PointId | null;
  onChoose: (id: PointId | null) => void;
  onOffer: (s: Spot) => void;
}) {
  const room = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** How much larger than usual the reader has the words. */
  const [print, setPrint] = useState(1);
  /** How tall the names of the depths are: in narrow columns, or in large print, they take two lines. */
  const [band, setBand] = useState(NAMES);
  const [sizes, setSizes] = useState<Record<string, Measured>>({});
  /** What has been in its place on the screen: only that is seen to move. */
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [folded, setFolded] = useState<ReadonlySet<number>>(new Set());
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  /** The question under the pointer. */
  const [pointed, setPointed] = useState<string | null>(null);
  /** The question the keys have gone to: the reader is there as they are at one under the pointer. */
  const [keyed, setKeyed] = useState<string | null>(null);
  /** Whether what was done last was done with the keys. */
  const byKeys = useRef(false);
  useEffect(() => {
    const keys = () => void (byKeys.current = true);
    const pointer = () => {
      byKeys.current = false;
      setKeyed(null);
    };
    document.addEventListener("keydown", keys, true);
    document.addEventListener("pointerdown", pointer, true);
    return () => {
      document.removeEventListener("keydown", keys, true);
      document.removeEventListener("pointerdown", pointer, true);
    };
  }, []);

  useLayoutEffect(() => {
    const [el, about] = [pane.current!, room.current!];
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === about.clientHeight ? s : { w: el.clientWidth, h: about.clientHeight }));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(about);
    return () => observer.disconnect();
  }, []);

  // A text with no parts has no names to put there, and leaves the room to its questions.
  const nameless = parts.every((p) => !p.title);
  const shore = nameless ? 0 : Math.round(Math.max(160, Math.min(240, size.w * 0.17)));
  // All as wide, whatever has come to them: a depth that made way for another would move every question on the map.
  const zones = levels.map(() => (size.w - shore) / levels.length);
  const type = typeFor(zones[0]!, print);
  /** Between two lines of a question, in the overview (as in map.css). */
  const line = Math.round(type * 1.28);
  /** How far one that came of another as deep stands in from it. */
  const step = zones[0]! < NARROW ? STEP / 2 : STEP;
  const startOf = (level: number) => shore + zones.slice(0, level).reduce((sum, w) => sum + w, 0);
  const xOf = (level: number) => Math.round(startOf(level) + LEAD);
  const rows = rowsOf(parts, lanes, opened);

  // A part that has the open question is never folded.
  const openIn = lanes.find((l) => l.items.some((s) => s.key === open))?.part;
  const isFolded = (part: number) => !overview && folded.has(part) && part !== openIn;

  /** Parts nothing was asked about, by the first and the last of them, as long as their names are short enough to be read so. */
  const nameOf = (run: number[]) => {
    // Two names in one line: without the sections' numbers.
    const [first, last] = [run[0]!, run.at(-1)!].map((r) => parts[r]!.title.replace(/^[\d.]+\s+/, "")) as [string, string];
    return first.length <= SHORT && last.length <= SHORT ? `${first}\u00a0– ${last}` : t("{0} sections without questions", run.length);
  };

  /** What could be asked next is drawn for the open question alone, and takes no room from the others: it is said in the panel, and here only that there is something. */
  const quiet = (s: Spot) => s.offer !== null && s.under !== open;
  const inOwn = (s: Spot) => came(s) && Boolean(s.point && ownAnswer(s.point.turn));
  const linesOf = (s: Spot, most: number) => (came(s) ? (inOwn(s) ? OWN : ENTIRE[0]!) : isLong(words(s)) ? Math.min(BRIEF, most) : most);

  const spots = new Map(lanes.flatMap((l) => l.items).map((s) => [s.key, s]));
  /** The question it came of, where that goes deeper than it: said in words, since no line goes back up. */
  const from = (s: Spot) => {
    const over = s.under ? spots.get(s.under) : undefined;
    return over && s.level < over.level ? over : undefined;
  };

  /** Where everything stands when a question may take so many lines. */
  const layOut = (most: number, tight: boolean, apart = 0) => {
    const at = new Map<string, { x: number; y: number; w: number; tall: number; spot: Spot }>();
    /** Each name, from where its questions begin to where they end: it stays in sight as long as they are. */
    const names: { row: Row; y: number; h: number }[] = [];
    let y = band + 18;
    for (const row of rows) {
      const before = names.at(-1)?.row;
      // A part that nothing was asked about stands clear of the next one's questions, as it does of the last one's.
      if (before) y += before.lanes.length === 0 && row.lanes.length > 0 ? BETWEEN : tight ? 8 : 14;
      const its = { row, y, h: 0 };
      names.push(its);
      const shut = "part" in row && isFolded(row.part);
      const name = sizes[row.key]?.rest ?? 0;
      const top = y;
      for (const lane of row.lanes) {
        let h = FLAG.h;
        for (const s of lane.items) {
          const m = sizes[s.key];
          const tall = shut ? FLAG.h : overview ? FLAG.h + ((from(s) ? 1 : 0) + (s.point?.turn.core?.stance ? 1 : 0)) * (SMALL.under + 2 + line) + SMALL.under + line * Math.min(most, m?.line ? Math.round(m.full / m.line) : 1) : heightOf(m, linesOf(s, most));
          at.set(s.key, { x: xOf(s.level) + Math.min(s.indent, 3) * step, y, w: Math.max(40, Math.round(zones[s.level]! - GUTTER - Math.min(s.indent, 3) * step)), tall, spot: s });
          if (s.point) h = Math.max(h, tall);
        }
        y += h + (shut ? FOLDED : overview ? SMALL.after : tight ? 13 : BETWEEN) + apart;
      }
      y = Math.max(y, top + name + (row.lanes.length ? FOLDED : 0));
      its.h = y - top;
    }
    return { most, at, names, end: y + 16 };
  };
  const fits = (l: ReturnType<typeof layOut>) => l.end <= size.h;
  const close = (overview ? GLANCE : answers ? ENTIRE : LINES).map((n) => layOut(n, n < 4)).find(fits);
  // Few questions in a tall map share out some of the room that is left.
  const many = lanes.filter((l) => !isFolded(l.part)).length;
  const { most, at, names, end } = close ? layOut(close.most, close.most < 4, Math.min(SPREAD, Math.floor((size.h - close.end) / 2 / Math.max(1, many)))) : layOut(overview ? 2 : answers ? ENTIRE[0]! : SCROLLED, overview);
  /** Where the map can be scrolled to with a question whole at its top, down to the one at `y`. */
  const starts = (y: number) => [...new Set([...at.values()].filter((p) => p.y <= y).map((p) => p.y - band - 12))].sort((a, b) => a - b);
  const latest = [...at.values()].filter((p) => p.spot.point).sort((a, b) => a.spot.point!.turn.asked.localeCompare(b.spot.point!.turn.asked) || a.spot.point!.n - b.spot.point!.n || a.spot.point!.i - b.spot.point!.i).at(-1);
  const seen = latest && !close ? stopAt(starts(latest.y), latest.y + latest.tall + 24, size.h, end, band) : 0;
  // As long as it takes for that place to be reached.
  const height = close ? Math.max(end, size.h) : Math.max(end, seen + size.h);

  useLayoutEffect(() => {
    setPrint(Number.parseFloat(getComputedStyle(pane.current!).fontSize) / 16 || 1);
    setBand(Math.max(NAMES, ...[...sheet.current!.querySelectorAll<HTMLElement>(".depths span")].map((el) => el.offsetHeight + 24)));
    const now: Record<string, Measured> = {};
    for (const el of sheet.current!.querySelectorAll<HTMLElement>("[data-key]")) {
      const its = el.querySelector<HTMLElement>(".words");
      // Folded, or not to be seen, the words have no size: what they had is kept.
      if (its && (its.offsetHeight === 0 || el.dataset["fold"]) && sizes[el.dataset["key"]!]) now[el.dataset["key"]!] = sizes[el.dataset["key"]!]!;
      else now[el.dataset["key"]!] = its ? { full: its.scrollHeight, line: parseFloat(getComputedStyle(its).lineHeight) || 0, rest: el.offsetHeight - its.clientHeight } : { full: 0, line: 0, rest: el.offsetHeight };
    }
    const keys = Object.keys(now);
    if (keys.length !== Object.keys(sizes).length || keys.some((k) => (["full", "line", "rest"] as const).some((m) => now[k]![m] !== sizes[k]?.[m]))) setSizes(now);
  });
  const here = [...at.keys()].join("\n");
  useEffect(() => {
    // Two frames on, what is new has been drawn where it stands.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setSettled(new Set(here.split("\n"))))));
    return () => cancelAnimationFrame(frame);
  }, [here]);

  const spot = open ? at.get(open) : undefined;
  /** How far down the map goes so that the open question is seen whole and moves as little as can be, with a question whole at the top. */
  const enough = (el: HTMLElement) => Math.min(...starts(spot!.y).filter((y) => y >= spot!.y + spot!.tall + 24 - el.clientHeight), Math.max(0, spot!.y - band - 12));
  /** The open question a third of the way down, or as near to that as the beginning of a question lets it be. */
  const middle = (el: HTMLElement) => starts(spot!.y).reduce((best, y) => (Math.abs(y - (spot!.y - el.clientHeight / 3)) < Math.abs(best - (spot!.y - el.clientHeight / 3)) ? y : best), Math.max(0, spot!.y - band - 12));
  /** Where the map stood before it moved for the open question, and where it went. */
  const moved = useRef<{ from: number; to: number } | null>(null);
  const move = (el: HTMLElement, to: number) => {
    const end = Math.min(Math.max(0, to), Math.max(0, el.scrollHeight - el.clientHeight));
    moved.current = { from: moved.current?.from ?? el.scrollTop, to: end };
    return to;
  };
  useEffect(() => {
    const el = pane.current!;
    if (!spot) {
      // Closed again, it goes back, unless the reader has gone somewhere on it since.
      const was = moved.current;
      moved.current = null;
      if (was && Math.abs(el.scrollTop - was.to) <= 2) el.scrollTo?.({ top: was.from, behavior: still() ? "auto" : "smooth" });
      return;
    }
    const [top, end] = [spot.y - band - 12, spot.y + spot.tall + 24];
    if (top >= el.scrollTop && end <= el.scrollTop + el.clientHeight) return;
    // Chosen where it stood in sight, it is only brought in whole: the map does not leap from under the pointer.
    const inSight = spot.y + FLAG.h > el.scrollTop + band && spot.y < el.scrollTop + el.clientHeight;
    el.scrollTo?.({ top: move(el, !inSight ? middle(el) : top < el.scrollTop ? Math.max(0, top) : enough(el)), behavior: still() ? "auto" : "smooth" });
    // Not before the words have been measured: until then nothing is in its place.
  }, [open, spot !== undefined, size.w > 0, Object.keys(sizes).length > 0]);
  /** The reader has gone somewhere on it themself. */
  const left = useRef(false);
  // Another way of showing it is another length: it begins at the top, unless a question is open.
  const as = useRef([overview, answers].join());
  /** The sizes it was last brought there by, until they are those the words now have. */
  const measured = useRef<typeof sizes | null>(null);
  useLayoutEffect(() => {
    const turned = as.current !== [overview, answers].join();
    as.current = [overview, answers].join();
    if (!turned && (measured.current === null || measured.current === sizes)) return void (measured.current = null);
    measured.current = sizes;
    left.current = true;
    if (spot) moved.current = { from: 0, to: 0 };
    pane.current!.scrollTop = spot ? move(pane.current!, middle(pane.current!)) : 0;
  });
  // A map longer than its pane opens at the question asked last, unless it opens at another.
  const sent = useRef(0);
  useEffect(() => {
    const el = pane.current!;
    // Until the reader goes elsewhere on it, it stays there while its questions find their places.
    if (spot) left.current = true;
    if (left.current || !latest || size.h === 0 || Object.keys(sizes).length === 0) return;
    if (seen > 0 && Math.abs(seen - el.scrollTop) > 1 && seen !== sent.current) el.scrollTo?.({ top: (sent.current = seen) });
  });

  /** Whether it hangs by a line led down from the flag of the one it came of, and is not led straight on from that one in its row. */
  const hangs = (s: Spot, top: number, over: { y: number; spot: Spot }) => s.level <= over.spot.level || top > over.y;
  /** Where the line from one to another ends that hangs from it: one less deep is come to from above. */
  const endOf = (s: Spot, top: number, over: { spot: Spot }) => (s.level < over.spot.level ? top - ABOVE : top + FLAG.h / 2);
  /**
   * Where the line stands that leads down from a question to those that came of it and stand lower: to the left of its
   * own flag and of every question of its depth that it passes on the way, so that it runs over nobody's words. Among
   * those it passes, what could be asked next counts whether it is drawn or not: opening a question brings no words
   * under a line. Where the line down from one of the questions it passes would stand in the same place, it stands to
   * the left of that one too, for as many as there is room for between two depths: four, before two lie on each other.
   */
  const stems = new Map<string, { x: number; from: number; to: number }>();
  for (const { y: top, spot: s } of at.values()) {
    const over = s.under ? at.get(s.under) : undefined;
    if (!over || quiet(s) || pending.has(s.key) || !hangs(s, top, over)) continue;
    stems.set(over.spot.key, { x: 0, from: over.y + FLAG.h - 3, to: Math.max(stems.get(over.spot.key)?.to ?? 0, endOf(s, top, over)) });
  }
  // The shortest first: one that passes others is the one to stand further out.
  const stood: { x: number; from: number; to: number }[] = [];
  for (const [key, stem] of [...stems].sort(([, a], [, b]) => a.to - a.from - (b.to - b.from))) {
    const { spot } = at.get(key)!;
    const passed = [...at.values()].filter((p) => p.spot.level === spot.level && p.y < stem.to && p.y + p.tall > stem.from);
    stem.x = Math.min(...passed.map((p) => p.x)) - STEM;
    const least = Math.round(startOf(spot.level)) - APART / 2;
    for (let beside; stem.x > least && (beside = stood.find((o) => o.to > stem.from && o.from < stem.to && Math.abs(o.x - stem.x) < APART)); ) stem.x = Math.max(least, beside.x - APART);
    stood.push(stem);
  }

  const lines = [...at.values()].flatMap(({ x, y: top, spot: s }) => {
    const over = s.under ? at.get(s.under) : undefined;
    if (!over) return [];
    const mid = FLAG.h / 2;
    const [stem, into, above] = [stems.get(over.spot.key)?.x ?? over.x - STEM, x + FLAG.w / 2, top - ABOVE];
    /** It leaves from the foot of the flag it came of: from the middle it would seem to branch off the line that comes to that flag. */
    const foot = over.y + FLAG.h - 3;
    const d = !hangs(s, top, over)
      ? by(xOf(over.spot.level + 1) - (s.offer === null ? INTO.asked : INTO.offer), { x: over.x + FLAG.w, y: over.y + mid }, { x, y: top + mid })
      : s.level < over.spot.level
        ? // One less deep is led down beside the words of the one it came of, then back between two questions, and to its flag from above.
          `M${over.x} ${foot}L${stem + 6} ${foot}Q${stem} ${foot} ${stem} ${foot + 6}L${stem} ${above - 6}Q${stem} ${above} ${stem - 6} ${above}L${into + 4} ${above}Q${into} ${above} ${into} ${above + 4}L${into} ${top}`
        : // One as deep, or deeper and lower, hangs from the foot of the flag it came of. Led out of the line to the first, a deeper one was read as coming of that one's end.
          `M${over.x} ${foot}L${stem + 6} ${foot}Q${stem} ${foot} ${stem} ${foot + 6}L${stem} ${top + mid - 6}Q${stem} ${top + mid} ${stem + 6} ${top + mid}L${x} ${top + mid}`;
    return [{ key: s.key, d, offer: s.offer !== null, quiet: quiet(s) }];
  });
  /**
   * The line of questions the pointer is on, or the keys have gone to: all that led to it, and all that came of it. The
   * open question is known by its flag alone: lines told apart with nothing pointed at were taken for a fault.
   */
  const lit = new Set<string>();
  const comingOf = (key: string) => {
    for (const { spot: s } of at.values()) if (s.under === key && s.point && !lit.has(s.key)) (lit.add(s.key), comingOf(s.key));
  };
  const middleOf = [pointed, keyed].find((key) => key !== null && at.has(key)) ?? null;
  if (middleOf !== null) {
    comingOf(middleOf);
    for (let s = at.get(middleOf)?.spot; s?.under; s = at.get(s.under)?.spot) lit.add(s.key);
  }
  const ring = planted ? at.get(planted) : undefined;

  const water = useMemo(
    () =>
      levels.map((name, l) => {
        const x = startOf(l);
        return (
          <g key={name}>
            <rect className="depth" data-level={l} x={x} y={0} width={Math.max(0, size.w - x)} height={height} />
          </g>
        );
      }),
    [levels.join(), zones.join(), shore, height, size.w],
  );

  const place = (key: string): CSSProperties => {
    const p = at.get(key)!;
    return { width: p.w, transform: `translate(${p.x}px, ${p.y}px)` };
  };
  const all = [...at.values()].filter(({ spot: s }) => !quiet(s));
  const partOf = (s: Spot) => lanes.find((l) => l.items.includes(s))!.part;
  const asked = all.filter(({ spot: s }) => s.point);
  const offers = [...at.values()].filter(({ spot: s }) => s.offer !== null);
  const shutIn = (s: Spot) => isFolded(partOf(s));

  // An arrow key pressed when nothing is chosen begins at the open question, or the one asked last.
  const begin = useRef<string | undefined>(undefined);
  begin.current = open ?? latest?.spot.key;
  useEffect(() => {
    const press = (e: globalThis.KeyboardEvent) => {
      if (!e.key.startsWith("Arrow") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      // Where the keys mean something else they keep that.
      if (document.activeElement?.closest("input, textarea, [contenteditable], [role=separator], dialog, .q")) return;
      const flag = [...sheet.current!.querySelectorAll<HTMLElement>(".q")].find((el) => el.dataset["key"] === begin.current);
      if (!flag) return;
      e.preventDefault();
      flag.focus();
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);

  /** The arrow keys go along the lines: right to what was asked next, left to what it was asked about, up and down to the nearest flag. */
  const steer = (e: KeyboardEvent) => {
    const from = at.get((e.target as HTMLElement).dataset?.["key"] ?? "");
    if (!from || !e.key.startsWith("Arrow") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    const nearest = (way: 1 | -1) => all.filter((p) => way * (p.y - from.y) > 0).sort((a, b) => Math.abs(a.y - from.y) * 3 + Math.abs(a.x - from.x) - Math.abs(b.y - from.y) * 3 - Math.abs(b.x - from.x))[0];
    const to = { ArrowRight: () => all.find((p) => p.spot.under === from.spot.key), ArrowLeft: () => (from.spot.under ? at.get(from.spot.under) : undefined), ArrowDown: () => nearest(1), ArrowUp: () => nearest(-1) }[e.key as "ArrowRight"]?.();
    if (!to) return;
    const flag = [...sheet.current!.querySelectorAll<HTMLElement>(".q")].find((el) => el.dataset["key"] === to.spot.key);
    flag?.focus({ preventScroll: to.spot.point !== null });
    if (to.spot.point) onChoose(to.spot.key);
  };

  /** How many questions stand higher than what is seen: a map that opens further down would seem to begin there. */
  const [past, setPast] = useState(0);
  const count = (el: HTMLElement) => setPast([...at.values()].filter((p) => p.spot.point && p.y + FLAG.h < el.scrollTop + band).length);
  useEffect(() => count(pane.current!));

  const flip = (set: ReadonlySet<number>, part: number) => {
    const next = new Set(set);
    if (!next.delete(part)) next.add(part);
    return next;
  };

  return (
    <div className="room" ref={room} style={{ "--names": `${band}px` } as CSSProperties} data-cut={(size.h > 0 && height > size.h + 1) || undefined}>
    {past > 0 && (
      <button className="btn past" onClick={() => pane.current!.scrollTo?.({ top: 0, behavior: still() ? "auto" : "smooth" })}>
        <Chevron />
        {t("{0} above", past)}
      </button>
    )}
    <div className="chart" ref={pane} onScroll={(e) => count(e.currentTarget)} onKeyDown={steer} onWheel={() => void (left.current = true)} onPointerDown={() => void (left.current = true)}>
      <div className="sheet" ref={sheet} data-overview={overview || undefined} style={{ height, "--lines": most, "--type": `${type}px`, "--line": `${line}px` } as CSSProperties}>
        <svg className="water" width={size.w} height={height} aria-hidden="true">
          {water}
          {/* Between two parts of the text: nearness alone does not say which of them a question belongs to. */}
          {names.map(({ row, y: top }, i) => {
            const above = names[i - 1];
            if (!above || above.row.lanes.length + row.lanes.length === 0) return null;
            // Under questions there is room already; under a name alone it goes halfway.
            const at = above.row.lanes.length > 0 ? above.y + above.h : (above.y + above.h + top - 4) / 2;
            return <line key={row.key} className="rule" x1={0} x2={size.w} y1={at} y2={at} />;
          })}
        </svg>
        <div className="depths">
          {!nameless && (
            <span className="way" style={{ left: 24, maxWidth: shore - 40 }}>
              {t("Deeper to the right")}
            </span>
          )}
          {levels.map((name, l) => (
            <span key={name} title={means[l]} style={{ left: xOf(l), maxWidth: Math.max(40, zones[l]! - LEAD - 6) }}>
              {name}
            </span>
          ))}
        </div>
        <svg className="lines" width={size.w} height={height} aria-hidden="true">
          {/* Where it will stand is not known yet, and a line would seem to say so. */}
          {lines.filter((l) => !l.quiet && !pending.has(l.key)).map((l) => (
            <path key={l.key} className={l.offer ? "thread offer" : "thread"} data-new={!settled.has(l.key) || undefined} d={l.d} style={{ d: `path("${l.d}")` } as CSSProperties} />
          ))}
          {/* Drawn again over the others, which would cut through them where they cross. */}
          {lines.filter((l) => lit.has(l.key) && !l.offer && !pending.has(l.key)).map((l) => (
            <path key={`lit ${l.key}`} className="thread" data-lit d={l.d} style={{ d: `path("${l.d}")` } as CSSProperties} />
          ))}
          {ring && settled.has(planted!) && <circle className="ripple" key={planted} cx={ring.x + FLAG.w / 2} cy={ring.y + FLAG.h / 2} r="0" />}
        </svg>
        {names.map(({ row, y: top, h }) => {
          const style = { top: top - 4, width: shore - 40, height: h };
          if ("run" in row)
            return (
              <div key={row.key} className="named" style={style}>
                <button className="part run" data-key={row.key} title={t("{0} sections without questions: show them", row.run.length)} onClick={() => setOpened((o) => new Set(o).add(row.run[0]!))}>
                  {nameOf(row.run)}
                </button>
              </div>
            );
          const { title, go } = parts[row.part]!;
          if (!title) return null;
          const shut = isFolded(row.part);
          const Name = go ? "button" : "span";
          return (
            <div key={row.key} className="named" style={style}>
              {row.lanes.length > 0 && !overview ? (
            <button className="part" data-key={row.key} aria-expanded={!shut} title={shut ? t("Show the questions") : t("Fold to the flags only")} onClick={() => (openIn === row.part ? (onChoose(null), setFolded((f) => new Set(f).add(row.part))) : setFolded((f) => flip(f, row.part)))}>
              {title}
            </button>
          ) : (
            <Name className={row.lanes.length > 0 ? "part" : "part bare"} data-key={row.key} {...(go ? { title: t("Read it on the page"), onClick: go } : {})}>
              {title}
            </Name>
              )}
            </div>
          );
        })}
        <ol aria-label={t("Questions, each with its depth")}>
          {asked.map(({ spot: s }) => {
            const over = s.under ? at.get(s.under) : undefined;
            const shut = shutIn(s);
            const text = words(s);
            return (
              <li key={s.key}>
                <button
                  className="q"
                  data-key={s.key}
                  data-new={!settled.has(s.key) || undefined}
                  data-pending={pending.has(s.key) || undefined}
                  data-said={explained(s.point!.turn) ? true : saying(s) && s.point!.turn.said !== undefined ? "going" : undefined}
                  data-fixed={fixed(s.key) !== undefined || undefined}
                  data-came={came(s) || undefined}
                  data-own={inOwn(s) || undefined}
                  data-long={(!came(s) && isLong(text)) || undefined}
                  data-short={(!came(s) && s.point!.turn.core?.short !== undefined) || undefined}
                  data-fold={shut || undefined}
                  data-brief={(overview && !shut) || undefined}
                  data-alike={alike.has(s.key) || undefined}
                  aria-pressed={s.key === open}
                  aria-label={`${text.replace(/\u00a0/g, " ")} ${levels[s.level]}${over ? t(", asked about: {0}", briefly(over.spot.point!.turn)) : parts[partOf(s)]!.title ? `, ${parts[partOf(s)]!.title}` : ""}`}
                  title={whole(s) !== text || isLong(text) ? whole(s) : undefined}
                  style={place(s.key)}
                  onClick={() => onChoose(s.key === open ? null : s.key)}
                  onPointerEnter={() => setPointed(s.key)}
                  onPointerLeave={() => setPointed(null)}
                  onFocus={() => byKeys.current && setKeyed(s.key)}
                  onBlur={() => setKeyed((key) => (key === s.key ? null : key))}
                >
                  <span className="mark">
                    {numbers.get(s.key)}
                    {explained(s.point!.turn) && <Check />}
                  </span>
                  {/* On a map seen whole, the line says it. */}
                  {over && !close && from(s) && <span className="from">{t("from {0}", numbers.get(over.spot.key)!)}</span>}
                  {came(s) && <span className="over">{curly(s.point!.turn.core?.name ?? briefly(s.point!.turn))}</span>}
                  {came(s) && s.point!.turn.core?.view && <span className="over">{t("You: “{0}”", curly(s.point!.turn.core.view))}</span>}
                  {!came(s) && s.point!.turn.core?.stance && <span className="over stance">{s.point!.turn.core.stance === "objects" ? t("Your doubt") : t("Your idea")}</span>}
                  <span className="words">{text}</span>
                  {drew(s) && <span className="over">{drew(s)}</span>}
                  {kept(s) > 0 && <span className="over kept">{kept(s) === 1 ? t("With 1 follow-up") : t("With {0} follow-ups", kept(s))}</span>}
                  {fixed(s.key) !== undefined && <span className="over">{t("Corrected in {0}", fixed(s.key)!)}</span>}
                  {pending.has(s.key) && <span className="over">{t("Finding its place…")}</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <ul aria-label={t("Questions that could be asked next")}>
          {offers.map(({ spot: s }) => (
            <li key={s.key}>
              <button className="q" data-key={s.key} data-new={!settled.has(s.key) || undefined} data-ask data-quiet={quiet(s) || undefined} data-fold={shutIn(s) || undefined} data-brief={overview || undefined} aria-label={t("Ask this: {0}", s.offer!)} title={s.offer!} disabled={busy} style={place(s.key)} onClick={() => onOffer(s)}>
                <span className="mark" aria-hidden="true">
                  +
                </span>
                <span className="words">{t("Go further")}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
    </div>
  );
}
