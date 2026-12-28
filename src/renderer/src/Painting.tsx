import { day } from "../../shared/day";
import { t } from "../../shared/i18n";
import { PAINTINGS, type Painting as Card } from "../../shared/paintings";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DocSummary, OwnPicture } from "../../shared/types";
import { Gallery } from "./Gallery";
import { Grid, More, Swap } from "./icons";
import { once } from "./once";
import { KINDS, fromPhone, groundOf, meanOf, seedOf, small } from "./own";
import { BREATH_EVERY, lies, over, raised, swell } from "./breath";
import { CHANGE_EVERY, FADE, SPREAD, type Turn, ofDay, read, through, towards, which, write } from "./turn";
import { groundPicture } from "./ground-picture";
import "./painting.css";

/** The ground's own square. */
const SQUARE = 24;
/** How long the painting takes to come, and to go, in milliseconds. */
const COME = 520;
const GO = 420;
/** How fast the pointer goes, in squares a millisecond, when it begins to count as going fast (about 1000 pixels a second). */
const FAST = 0.042;
/**
 * How far ahead of the last place the pointer was heard of the patch is drawn, in milliseconds of the pointer's
 * own movement. What is drawn reaches the screen a frame or so after the pointer itself has moved on, so that a
 * patch drawn where the pointer was is seen trailing behind it.
 */
const LEAD = 16;
/** How many squares wide the edge of the change is, as it spreads from where the ground is pressed. */
const EDGE = 7;
/**
 * How much of the mosaic there is in the painting that is held up: each tile's one colour, laid this thin over the
 * painting. Its brushwork is seen through that, and yet it is of tiles.
 */
const TILED = 0.24;
/** The painting is laid out once the ground has been still for so long, in milliseconds, so that it is there when it is wanted and a window being drawn larger does not wait for it. */
const AT_REST = 200;
/** Where it is remembered how far on from the day's painting the reader went, and whether they keep changing. */
const TURN_KEY = "painting.turn";
const CHANGING_KEY = "painting.changing";
/** The day the paintings were first seen on this computer: the first of them was that day's own, and each day since has the next. */
const FIRST_KEY = "painting.first";
/** The picture the reader chose to keep on the ground whatever the day: a painting's key, or what one of their own is kept as. */
const CHOSEN_KEY = "painting.chosen";
/** The longest side of one of the reader's own pictures as the gallery shows it among the others. */
const TILE = 480;
/** How often it is looked whether another day has begun, in milliseconds. */
const DAY_CHECK = 60_000;
/** The reader has held the ground once to see the picture, and need not be told of it again. A press this long, in milliseconds, shows it. */
const SEEN_KEY = "painting.seen";
const HELD = 500;

/** A number from 0 to 1 that is always the same for the same square. */
const chance = (x: number, y: number, seed: number) => {
  let h = (x * 374761393 + y * 668265263 + seed * 362437) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Whether what the pointer is on is the ground itself and not something lying on it. */
const onGround = (target: EventTarget | null) =>
  target instanceof Element && !target.closest(".sheet, button, a, input, textarea, [role='dialog'], .ring, .painting-name, .painting-more");

const sheet = (w: number, h: number) => {
  const el = document.createElement("canvas");
  [el.width, el.height] = [w, h];
  return [el, el.getContext("2d")!] as const;
};

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A picture that takes its turn on the ground: a painting the app came with, or one of the reader's own. */
type Shown = { seed: number } & ({ painting: Card; own?: undefined } | { own: OwnPicture; painting?: undefined });
const ALL_PAINTINGS: Shown[] = PAINTINGS.map((painting) => ({ seed: seedOf(painting.key), painting }));
/** The pictures there are, in the order they come round in: the paintings, and after them the reader's own. */
const deckOf = (own: Shown[]): Shown[] => [...ALL_PAINTINGS, ...own];
/** What a picture is known by: a painting by its key, one of the reader's own by what it is kept as. */
const nameOf = (shown: Shown) => (shown.painting ? shown.painting.key : shown.own.id);

const byline = (p: { artist: string; date: string }) => [p.artist, p.date].filter(Boolean).join(", ");
const whereSeen = (page: string) => (page.includes("clevelandart.org") ? t("See it at the Cleveland Museum of Art") : t("See it at The Met"));

/**
 * The ground is a mosaic in the day's painting's colours: every square has the colour of some place in
 * the painting, taken at random, so that the picture itself is not there. It moves as a sea does: a slow swell
 * rolls across the ground aslant, its crests full of colour and its troughs nearly paper (breath.ts). Under the
 * pointer the swell is raised, so that the squares there are as squares on a crest. Pressing the ground brings the painting itself, brushwork and all, with a little of the mosaic in it, over the whole window, spreading from
 * where it is pressed; letting go takes it back to the mosaic. The reader can ask for another painting, or for
 * them to keep changing: the squares then go over to the new colours each in its own time. Everything is drawn as a few whole pictures laid
 * over one another and never tile by tile, so that a frame costs the same however large the window is.
 * Each day has its own painting, one after another in the order of the app's list, unless the reader chose a picture
 * to keep there: all of them, and the reader's own, are in the gallery (Gallery.tsx).
 * `localStorage["painting.sample"]` is "which:each", for looking at one: which painting, and how many of its
 * tiles go along one side of a square (4, as they are, makes them 6 pixels).
 */
export function Painting({ docs, onKept, onOpen, onError }: { docs: DocSummary[] | null; onKept: () => Promise<void>; onOpen: (id: string) => void; onError: (message: string | null) => void }) {
  const measured = () => [window.innerWidth, window.innerHeight, window.devicePixelRatio || 1] as const;
  const [size, setSize] = useState(measured);
  useEffect(() => {
    const on = () => setSize(measured());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const [width, height, dpr] = size;
  // Another screen can have finer or coarser pixels while the window is as large as it was.
  useEffect(() => {
    const pixels = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const on = () => setSize(measured());
    pixels.addEventListener("change", on);
    return () => pixels.removeEventListener("change", on);
  }, [dpr]);
  const [asked, eachAsked] = (localStorage.getItem("painting.sample") ?? "").split(":");
  const each = [3, 4, 6, 8].includes(Number(eachAsked)) ? Number(eachAsked) : 4;
  const [turn, setTurn] = useState<Turn | null>(() => read(localStorage.getItem(TURN_KEY)));
  const [chosen, setChosen] = useState(() => localStorage.getItem(CHOSEN_KEY));
  const [changing, setChanging] = useState(() => localStorage.getItem(CHANGING_KEY) === "1");
  // The reader's own come after the paintings. Until it is known which there are, nothing is on the ground: it
  // would only give way at once to another.
  const [own, setOwn] = useState<Shown[] | null>(null);
  const [today, setToday] = useState(() => day(Date.now()));
  const [first] = useState(() => {
    const kept = Number(localStorage.getItem(FIRST_KEY));
    if (Number.isInteger(kept) && kept > 0) return kept;
    localStorage.setItem(FIRST_KEY, String(today));
    return today;
  });
  useEffect(() => {
    let gone = false;
    window.app.pictures.list().then(
      (pictures) => !gone && setOwn(pictures.map((o) => ({ seed: seedOf(o.id), own: o }))),
      (e: unknown) => {
        if (gone) return;
        onError(said(e));
        setOwn([]);
      },
    );
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once, as the ground is laid
  }, []);
  const all = own && deckOf(own);
  /** The day's own painting: never one of the reader's own. */
  const firstOf = asked ? Number(asked) : ofDay(today, first, PAINTINGS.length);
  // A picture the reader chose stays there whatever the day, for as long as it is one of those there are.
  const keptAt = all && chosen !== null ? all.findIndex((shown) => nameOf(shown) === chosen) : -1;
  const at = all && (keptAt >= 0 ? keptAt : which(all.length, Date.now(), turn, firstOf));
  const now = all && all[at!]!;
  const p = now?.painting;
  /** Puts one of so many pictures on the ground for the day. */
  const goTo = (index: number, count: number) => setTurn(towards(index, count, Date.now(), firstOf));
  /**
   * The next picture, in place of this one. One that was chosen gives its place to the next, which is then the
   * chosen one; otherwise it is for the day, and what was asked for on another day does not count.
   */
  const another = () => {
    if (all && keptAt >= 0) return setChosen(nameOf(all[(keptAt + 1) % all.length]!));
    setTurn((was) => {
      const today = day(Date.now());
      return { day: today, by: (was?.day === today ? was.by : 0) + 1 };
    });
  };
  /** Keeps one picture on the ground whatever the day. It was asked for by itself, so the pictures no longer change of themselves. */
  const use = (name: string) => {
    setChosen(name);
    setChanging(false);
  };
  /** A new painting every day again, beginning with the day's own; or, turned off, the picture that is there stays. */
  const setDaily = (on: boolean) => {
    if (!on) return void (now && setChosen(nameOf(now)));
    setChosen(null);
    setTurn({ day: day(Date.now()), by: 0 });
  };
  // A day can begin while the library is open. Its painting is then on the ground, unless the reader keeps one
  // there; and none is taken away from one who is looking at it.
  useEffect(() => {
    let wait = 0;
    const look = () => {
      window.clearTimeout(wait);
      const begun = day(Date.now());
      if (begun === today) return;
      if (document.documentElement.classList.contains("painting-shown")) return void (wait = window.setTimeout(look, HELD));
      setToday(begun);
    };
    const timer = window.setInterval(look, DAY_CHECK);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(wait);
    };
  }, [today]);
  useEffect(() => {
    if (turn) localStorage.setItem(TURN_KEY, write(turn));
  }, [turn]);
  useEffect(() => {
    if (chosen === null) localStorage.removeItem(CHOSEN_KEY);
    else localStorage.setItem(CHOSEN_KEY, chosen);
  }, [chosen]);

  // They can be left to change of themselves. Each stays its whole time, counted from when it came, however it
  // came; and none goes while nobody is looking, or while the painting itself is held up to be looked at.
  useEffect(() => {
    if (changing) localStorage.setItem(CHANGING_KEY, "1");
    else localStorage.removeItem(CHANGING_KEY);
  }, [changing]);
  useEffect(() => {
    if (!changing) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && !document.documentElement.classList.contains("painting-shown")) another();
    }, CHANGE_EVERY);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- anew for each picture that comes, so that each has its whole time
  }, [changing, turn, chosen, own]);

  // A painting's small picture is asked for once: the ground's squares and the gallery are made from the same one.
  // One of the reader's own is kept large, and is made small for the gallery, once too.
  const smallOf = useRef(once((key: string) => window.app.paintings.small(key))).current;
  const tileOf = useRef(once((id: string) => window.app.pictures.get(id).then((picture) => small(picture, TILE)))).current;

  // The picture is kept with the painting it is of: while the next one's is not yet there, the ground is still
  // the last one's, and never one painting's squares in another's colours.
  const [loaded, setLoaded] = useState<{ of: { id: number; ground: readonly [number, number, number] }; img: HTMLImageElement }>();
  useEffect(() => {
    if (!now) return;
    let gone = false;
    const img = new Image();
    img.onload = () => !gone && setLoaded({ of: { id: now.seed, ground: groundOf(meanOf(img)) }, img });
    (now.painting ? smallOf(now.painting.key) : window.app.pictures.get(now.own.id)).then(
      (picture) => void (img.src = picture),
      (e: unknown) => !gone && onError(said(e)),
    );
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- for each picture, once
  }, [now?.seed]);

  // What else takes its colours from the painting is told which picture they are taken from.
  useEffect(() => groundPicture.set(loaded?.img ?? null), [loaded]);
  useEffect(() => () => groundPicture.set(null), []);

  // The colours of the ground are taken from a small picture, which is there at once. The painting that is held up
  // is a large one, brought after it; the small one stands in for it for as long as that takes.
  const large = useRef<{ of: number; img: HTMLImageElement } | null>(null);
  /** Lays the painting out again, now that there is a larger picture of it. */
  const finer = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!now?.painting || loaded?.of.id !== now.seed) return;
    let gone = false;
    const img = new Image();
    void window.app.paintings
      .large(now.painting.key)
      .then((src) => {
        img.src = src;
        return img.decode();
      })
      .then(
        () => {
          if (gone) return;
          large.current = { of: now.seed, img };
          finer.current?.();
        },
        (e: unknown) => console.error("The large picture could not be opened; the small one is shown.", e),
      );
    return () => {
      gone = true;
      large.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- for each picture, once
  }, [now?.seed, loaded]);

  // What is not needed at every look is behind "More": it is put away by a press elsewhere, by Escape, and once
  // something was chosen.
  const [more, setMore] = useState(false);
  // All the pictures there are, to choose from. When it is put away, the keyboard is back where it was opened from.
  const [gallery, setGallery] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !gallery) opener.current?.focus();
    wasOpen.current = gallery;
  }, [gallery]);
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN_KEY) !== null);
  const pressedAt = useRef(0);
  const label = useRef<HTMLParagraphElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more) return;
    const press = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !(label.current?.contains(e.target) || menu.current?.contains(e.target))) setMore(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMore(false);
      label.current?.querySelector<HTMLElement>("[aria-expanded]")?.focus();
    };
    document.addEventListener("pointerdown", press);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("keydown", key);
    };
  }, [more]);
  /** Does what was chosen, and puts the rest away. */
  const choose = (what: () => void) => () => {
    setMore(false);
    what();
  };

  const chooser = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  /** Adds what the reader chose, and keeps the first of it on the ground. */
  const add = async (files: File[]) => {
    if (files.length === 0) return;
    setAdding(true);
    onError(null);
    const [added, problems]: [Shown[], string[]] = [[], []];
    for (const file of files) {
      let picture;
      try {
        picture = await small(fromPhone(file.name) ? await window.app.pictures.convert(file) : file);
      } catch {
        problems.push(t("“{0}” could not be opened as a picture.", file.name));
        continue;
      }
      try {
        const kept = await window.app.pictures.add(file.name, picture);
        added.push({ seed: seedOf(kept.id), own: kept });
      } catch (e) {
        problems.push(said(e));
      }
    }
    if (added.length > 0) {
      setOwn([...(own ?? []), ...added]);
      use(nameOf(added[0]!));
    }
    if (problems.length > 0) onError(problems.join(" "));
    setAdding(false);
  };
  /** Takes one of the reader's own away. What else is on the ground stays there. */
  const remove = async ({ id }: OwnPicture) => {
    onError(null);
    try {
      await window.app.pictures.remove(id);
    } catch (e) {
      return onError(said(e));
    }
    const left = (own ?? []).filter((o) => o.own?.id !== id);
    setOwn(left);
    // It was kept on the ground: the day's painting is there again.
    if (chosen === id) return setChosen(null);
    if (keptAt >= 0 || !now) return;
    // It was there for the day: the next is there in its place. Any other keeps its place, though it is counted from the first.
    const deck = deckOf(left);
    const same = deck.findIndex((shown) => nameOf(shown) === nameOf(now));
    goTo(same >= 0 ? same : at! % deck.length, deck.length);
  };
  /** The colours that were on the ground last, for the next painting's to come out of. */
  const before = useRef<{ of: number; cols: number; rows: number; colours: Uint8ClampedArray } | null>(null);

  // The painting can be kept in the library to read about: the article about it, or a sheet of what its museum
  // says. Once it is there, the same place leads to it.
  const [keeping, setKeeping] = useState(false);
  const kept = p && docs?.find((d) => d.url !== undefined && (d.url === p.read || d.url === p.page));
  const keep = async (p: Card) => {
    setKeeping(true);
    onError(null);
    try {
      const { title, artist, date, medium, dimensions, credit, page, read } = p;
      const { id } = await window.app.library.addPainting({ title, artist, date, medium, dimensions, credit, page, read, picture: await smallOf(p.key) });
      await onKept();
      onOpen(id);
    } catch (e) {
      onError(said(e));
    } finally {
      setKeeping(false);
    }
  };

  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !loaded) return;
    const { of: p, img: picture } = loaded;
    const root = document.documentElement;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.style.setProperty("--ground", `rgb(${p.ground.join(" ")})`);
    const [cols, rows] = [Math.ceil(width / SQUARE), Math.ceil(height / SQUARE)];
    // Everything is drawn in the screen's own pixels, so that lines one pixel wide stay sharp.
    const cell = SQUARE * dpr;
    const [W, H] = [cols * cell, rows * cell];
    [el.width, el.height] = [Math.round(width * dpr), Math.round(height * dpr)];

    // The mosaic: one pixel a square. `solid` is each square's colour, from a place in the painting taken at
    // random; `faint` is the same with only as much of each as lies on the ground now. `amount` is how much of a
    // square lies there of itself, and `lying` how much does at this moment, under the swell.
    const n = cols * rows;
    // How much lies on a square, and when it is before or behind in the swell, are the ground's and not the
    // painting's: when the painting changes, only the colours do.
    const amount = Float32Array.from({ length: n }, (_, k) => 0.05 + 0.28 * chance(k % cols, Math.floor(k / cols), 3) ** 2);
    const [solid, onSolid] = sheet(cols, rows);
    const [faint, onFaint] = sheet(cols, rows);
    for (let k = 0; k < n; k++) {
      const [x, y] = [k % cols, Math.floor(k / cols)];
      onSolid.drawImage(picture, chance(x, y, p.id + 1) * (picture.width - 3), chance(x, y, p.id + 2) * (picture.height - 3), 3, 3, x, y, 1, 1);
    }
    const whole = onSolid.getImageData(0, 0, cols, rows);
    const colours = whole.data;
    // Where another painting was on this same ground a moment ago, its colours are what is there to begin with,
    // and each square goes over to its new colour in its own time.
    const was = before.current;
    const to = Uint8ClampedArray.from(colours);
    let from = !still && was && was.of !== p.id && was.cols === cols && was.rows === rows ? was.colours : null;
    const turned = performance.now();
    if (from) {
      colours.set(from);
      onSolid.putImageData(whole, 0, 0);
      root.classList.add("painting-turning");
    }
    const lying = Float32Array.from(amount);
    /** How high the swell stands on each square now. */
    const stands = new Float32Array(n);
    const laid = onFaint.createImageData(cols, rows);
    for (let k = 0; k < n; k++) laid.data.set(colours.subarray(4 * k, 4 * k + 3), 4 * k);
    /** Lays the mosaic as it is at a time, or, with no time, as it is with no swell on it. */
    const lay = (at: number | null) => {
      if (from && at !== null) {
        const since = at - turned;
        for (let k = 0; k < n; k++) {
          const m = through(since, chance(k % cols, Math.floor(k / cols), 5));
          for (let c = 4 * k; c < 4 * k + 3; c++) laid.data[c] = colours[c] = from[c]! + (to[c]! - from[c]!) * m;
        }
        onSolid.putImageData(whole, 0, 0);
        if (since >= SPREAD + FADE) from = null;
      }
      for (let k = 0; k < n; k++) {
        if (at !== null) stands[k] = swell(k % cols, Math.floor(k / cols), at, 7);
        lying[k] = at === null ? amount[k]! : lies(amount[k]!, stands[k]!);
        laid.data[4 * k + 3] = Math.round(255 * lying[k]!);
      }
      onFaint.putImageData(laid, 0, 0);
    };
    // The painting, filling the window and cut where it is longer or taller than the window, and thinly over it its
    // tiles, of which one pixel is one. It is laid out as large as the window once. There is nothing between the
    // tiles: the ground is nearly paper, and seen through lines however fine it lies on the painting as a veil.
    const [tiles, onTiles] = sheet(cols * each, rows * each);
    const [painted, onPainted] = sheet(W, H);
    onTiles.imageSmoothingQuality = onPainted.imageSmoothingQuality = "high";
    let laidOut: HTMLImageElement | null = null;
    /** Lays it out from the best picture of it there is, unless that has been done. */
    const layOut = () => {
      const best = large.current?.of === p.id ? large.current.img : picture;
      if (laidOut === best) return;
      laidOut = best;
      const fill = Math.max(W / best.width, H / best.height);
      const [sw, sh] = [W / fill, H / fill];
      const part = [(best.width - sw) / 2, (best.height - sh) / 2, sw, sh] as const;
      onTiles.drawImage(best, ...part, 0, 0, tiles.width, tiles.height);
      onPainted.globalAlpha = 1;
      onPainted.imageSmoothingEnabled = true;
      onPainted.drawImage(best, ...part, 0, 0, W, H);
      onPainted.globalAlpha = TILED;
      onPainted.imageSmoothingEnabled = false;
      onPainted.drawImage(tiles, 0, 0, W, H);
    };
    let resting = window.setTimeout(layOut, AT_REST);
    // How far each square has gone over to the painting: one pixel a square, so that squares change whole.
    const [mask, onMask] = sheet(cols, rows);
    /** As much of the painting as there is while it comes and goes. */
    const [coming, onComing] = sheet(W, H);
    onComing.imageSmoothingEnabled = false;

    /** How far each square has risen under the pointer, 0 to 1. */
    const risen = new Float32Array(n);
    const pointer = { x: 0, y: 0, vx: 0, vy: 0, on: false, at: 0 };
    /** How fast the pointer is going, 0 (slowly) to 1 (very fast), smoothed so that the patch does not jump in size. */
    let swift = 0;
    const pressed = { x: cols / 2, y: rows / 2, reach: Math.hypot(cols, rows) };
    let [shown, wanted] = [0, 0];
    let [frame, last] = [0, 0];
    /** When the breath was last drawn, and the wait for the next time while nothing else is moving. */
    let [breathed, nap] = [0, 0];

    const draw = () => {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, el.width, el.height);
      // The mosaic lies under the painting and shows wherever the painting is not yet, or not wholly.
      ctx.globalAlpha = 1 - shown ** 4;
      ctx.drawImage(faint, 0, 0, W, H);
      ctx.globalAlpha = 1;
      // The ground's own ruled lines are left bare, as they are round every filled square. The painting comes over them.
      for (let x = 0; x < cols; x++) ctx.clearRect(x * cell, 0, dpr, H);
      for (let y = 0; y < rows; y++) ctx.clearRect(0, y * cell, W, dpr);
      if (shown >= 1) ctx.drawImage(painted, 0, 0);
      else if (shown > 0) {
        onMask.clearRect(0, 0, cols, rows);
        if (still) {
          onMask.fillStyle = `rgb(0 0 0 / ${shown})`;
        } else {
          // Fast at first and slower as it gets far from where it began.
          const front = (1 - (1 - shown) ** 2) * (pressed.reach + EDGE);
          const through = onMask.createRadialGradient(pressed.x, pressed.y, Math.max(0, front - EDGE), pressed.x, pressed.y, front);
          for (const [at, much] of [[0, 1], [0.25, 0.84], [0.5, 0.5], [0.75, 0.16], [1, 0]] as const) through.addColorStop(at, `rgb(0 0 0 / ${much})`);
          onMask.fillStyle = through;
        }
        onMask.fillRect(0, 0, cols, rows);
        onComing.globalCompositeOperation = "copy";
        onComing.drawImage(painted, 0, 0);
        onComing.globalCompositeOperation = "destination-in";
        onComing.drawImage(mask, 0, 0, W, H);
        ctx.drawImage(coming, 0, 0);
      }
      // The pointer raises the swell where it is: a square under it is as a square on a crest, in its own place
      // and of its own size, so that the patch is of a piece with the waves and no square stands out of line.
      for (let k = 0; k < n; k++) {
        const rise = risen[k]!;
        if (rise <= 0) continue;
        const [x, y] = [k % cols, Math.floor(k / cols)];
        ctx.globalAlpha = over(lying[k]!, raised(amount[k]!, stands[k]!, rise));
        ctx.drawImage(solid, x, y, 1, 1, x * cell + dpr, y * cell + dpr, cell - dpr, cell - dpr);
      }
    };

    finer.current = () => {
      window.clearTimeout(resting);
      // While it is held up it is seen to grow clear; otherwise there is time.
      if (shown === 0) resting = window.setTimeout(layOut, AT_REST);
      else {
        layOut();
        draw();
      }
    };

    const tick = (now: number) => {
      // Never less than nothing: `now` is when the frame began, which is a little before it was asked for when a
      // move of the pointer in the same frame asked for it. Taken as it is, that would drive `swift` away from
      // where it is going, further at every move, until it is no number at all and every square is drawn whole.
      const passed = Math.max(0, Math.min(100, now - last));
      last = now;
      if (wanted > shown) shown = Math.min(1, shown + passed / (still ? 180 : COME));
      else if (wanted < shown) shown = Math.max(0, shown - passed / (still ? 180 : GO));
      // The patch is always under the pointer, so that there is always an answer to moving it. It is drawn a
      // little ahead of where the pointer was last heard of, by as much as the pointer will have moved before
      // this frame is seen; and the faster the pointer goes the smaller and fainter the patch is, since a wide
      // one is seen smeared along the pointer's path. Once the pointer is heard of no more, it has stopped.
      const hovering = pointer.on && wanted === 0 && !still;
      const fresh = Math.max(0, 1 - (now - pointer.at) / 48);
      const speed = Math.hypot(pointer.vx, pointer.vy) * fresh;
      const going = Math.min(1, Math.max(0, (speed - FAST) / (2 * FAST)));
      swift += (going - swift) * Math.min(1, passed / 50);
      if (Math.abs(going - swift) < 0.01) swift = going;
      // Never more than two squares ahead: a pointer that stops short must not see the patch run on past it.
      const ahead = Math.min(LEAD, (2 / Math.max(speed, 1e-6)) * fresh) * fresh;
      const [px, py] = [pointer.x + pointer.vx * ahead, pointer.y + pointer.vy * ahead];
      const [wide, much] = [3.4 * (1 - 0.65 * swift), 1 - 0.3 * swift];
      const moving = shown !== wanted || (hovering && (fresh > 0 || swift !== going));
      // The breath is drawn only as often as it shows, and not under a painting that is all there.
      const due = !still && shown < 1 && now - breathed >= BREATH_EVERY;
      if (due) {
        lay(now);
        breathed = now;
      }
      if (moving || due) {
        for (let k = 0; k < n; k++) {
          const [dx, dy] = [(k % cols) + 0.5 - px, Math.floor(k / cols) + 0.5 - py];
          const near = hovering ? much * Math.exp(-(dx * dx + dy * dy) / wide) : 0;
          // Nothing eases down behind the patch: a square is risen by what the patch is in this frame, no more.
          risen[k] = near < 0.03 ? 0 : near;
        }
        draw();
      }
      frame = 0;
      if (moving) frame = requestAnimationFrame(tick);
      // With nothing else moving, the next frame is the next breath: nothing is done sixty times a second for it.
      else if (!still)
        nap = window.setTimeout(() => {
          nap = 0;
          wake();
        }, Math.max(0, BREATH_EVERY - (now - breathed)));
    };
    const wake = () => {
      if (frame) return;
      window.clearTimeout(nap);
      nap = 0;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const move = (e: PointerEvent) => {
      const [x, y] = [e.clientX / SQUARE, e.clientY / SQUARE];
      // How fast it is going, from the last two places it was; half of what it was before, so that one odd
      // reading does not throw the patch about.
      const passed = Math.max(4, e.timeStamp - pointer.at);
      const [vx, vy] = passed > 100 ? [0, 0] : [0.5 * pointer.vx + (0.5 * (x - pointer.x)) / passed, 0.5 * pointer.vy + (0.5 * (y - pointer.y)) / passed];
      Object.assign(pointer, { x, y, vx, vy, on: onGround(e.target), at: e.timeStamp });
      wake();
    };
    const away = () => {
      pointer.on = false;
      wake();
    };
    // The painting starts to come the moment the ground is pressed: waiting to see whether the press is a long
    // one is felt as the app being slow.
    // While the ring of colours is open, or the card that tells what was read, or the gallery, a press of the
    // ground puts that away and does no more. This hears of the press first, on its way down, since they are gone
    // once they have heard of it.
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !onGround(e.target) || document.querySelector(".ring, .your-reading, .gallery-ground")) return;
      const [x, y] = [e.clientX / SQUARE, e.clientY / SQUARE];
      Object.assign(pressed, { x, y, reach: Math.hypot(Math.max(x, cols - x), Math.max(y, rows - y)) });
      layOut();
      wanted = 1;
      pressedAt.current = performance.now();
      root.classList.add("painting-shown");
      wake();
    };
    const release = () => {
      if (wanted === 0) return;
      if (performance.now() - pressedAt.current > HELD) {
        localStorage.setItem(SEEN_KEY, "yes");
        setSeen(true);
      }
      wanted = 0;
      root.classList.remove("painting-shown");
      wake();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("blur", release);
    root.addEventListener("pointerleave", away);
    lay(still ? null : performance.now());
    draw();
    if (!still) wake();
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("blur", release);
      root.removeEventListener("pointerleave", away);
      cancelAnimationFrame(frame);
      window.clearTimeout(nap);
      window.clearTimeout(resting);
      finer.current = null;
      root.classList.remove("painting-shown", "painting-turning");
      root.style.removeProperty("--ground");
      before.current = { of: p.id, cols, rows, colours: Uint8ClampedArray.from(colours) };
    };
  }, [width, height, dpr, loaded, each]);

  return (
    <>
      <canvas ref={canvas} className="painting" style={{ width, height }} aria-hidden="true" />
      {now && (
        <p className="painting-name" ref={label}>
          {!seen && <span className="how-to">{t("Hold the background to see the picture")}</span>}
          {p ? (
            <a
              href={p.page}
              title={`${byline(p)}\n${whereSeen(p.page)}`}
              onClick={(e) => {
                // The window never goes anywhere itself: the page opens in the reader's own browser.
                e.preventDefault();
                void window.app.outside.open(p.page);
              }}
            >
              {p.title}
            </a>
          ) : (
            <span className="own-name">{now.own!.name}</span>
          )}
          {p?.artist && <span className="artist">, {p.artist}</span>}
          <button aria-label={t("Another")} title={t("Another picture")} onClick={() => (setMore(false), another())}>
            <Swap />
          </button>
          <button ref={opener} aria-label={t("All pictures")} title={t("All pictures")} aria-haspopup="dialog" onClick={() => (setMore(false), setGallery(true))}>
            <Grid />
          </button>
          <button aria-label={t("More")} title={t("More")} aria-expanded={more} onClick={() => setMore(!more)}>
            <More />
          </button>
        </p>
      )}
      {now && more && (
        <div className="painting-more" ref={menu} role="group" aria-label={t("This picture")}>
          {p && <p>{byline(p)}</p>}
          <button onClick={choose(() => setChanging(!changing))}>{changing ? t("Stop changing") : t("Keep changing")}</button>
          <button disabled={adding} onClick={choose(() => chooser.current!.click())}>
            {t("Add your own pictures")}
          </button>
          {now.own && (
            <button title={t("Your own file stays where it is.")} onClick={choose(() => void remove(now.own))}>
              {t("Remove")}
            </button>
          )}
          {p &&
            docs &&
            (kept ? (
              <button onClick={() => onOpen(kept.id)}>{t("Read about it")}</button>
            ) : (
              // It stays open until the article is there, for that takes a moment.
              <button onClick={() => void keep(p)} disabled={keeping} title={t("Adds an article on it to your library")}>
                {keeping ? t("Opening…") : t("Read about it")}
              </button>
            ))}
        </div>
      )}
      {now && gallery && (
        <Gallery
          own={own!.map((shown) => shown.own!)}
          using={nameOf(now)}
          daily={keptAt < 0}
          adding={adding}
          smallOf={smallOf}
          tileOf={tileOf}
          onDaily={setDaily}
          onUse={use}
          onAdd={() => chooser.current!.click()}
          onRemove={remove}
          onError={onError}
          onClose={() => setGallery(false)}
        />
      )}
      {/* Outside the app's root, which is out of reach while the gallery is open: pictures are added from there too. */}
      {createPortal(
        <input
          ref={chooser}
          type="file"
          accept={KINDS}
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = ""; // so that the same one can be chosen again
            void add(files);
          }}
        />,
        document.body,
      )}
    </>
  );
}
