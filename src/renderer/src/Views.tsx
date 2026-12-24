import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Press } from "react";
import { advance, atRest, settle, spring } from "./spring";

/** One of the views a switch chooses between. */
export interface ViewOption<V> {
  value: V;
  label: string;
  /** The same in fewer words, for a bar that has no room for them all. */
  brief?: string;
  /** How many things there are in it. */
  count?: number;
}

/** Sent to the view that is chosen: quickly, and passing it by a hair. */
const CHOSEN = [400, 0.8] as const;
/** Under the pointer: close behind it, and never past it. */
const HELD = [900, 1] as const;
/** How small the thumb is while it is pressed. */
const PRESSED = 0.95;
/** How far a press may move, in pixels, and still be a press. */
const SLACK = 4;
/** How much of the way the thumb follows a pointer that has gone past either end. */
const GIVE = 0.25;

/** Where a name, or the thumb, lies in the switch. */
interface Span {
  left: number;
  right: number;
}
const middle = (s: Span) => (s.left + s.right) / 2;
const width = (s: Span) => s.right - s.left;
const nearest = (x: number, all: Span[]) => all.reduce((best, s, i) => (Math.abs(middle(s) - x) < Math.abs(middle(all[best]!) - x) ? i : best), 0);
const shown = (n: number) => Math.round(n * 1000) / 1000;
const lively = () => typeof matchMedia !== "function" || !matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where the thumb lies with its middle at x: as wide as the names it is between, and only a little way past the ends. */
function under(x: number, all: Span[]): Span {
  const [first, last] = [middle(all[0]!), middle(all.at(-1)!)];
  const at = x < first ? first - (first - x) * GIVE : x > last ? last + (x - last) * GIVE : x;
  const within = Math.min(last, Math.max(first, at));
  let i = 0;
  while (i < all.length - 2 && within > middle(all[i + 1]!)) i++;
  const [a, b] = [all[i]!, all[Math.min(i + 1, all.length - 1)]!];
  const along = middle(b) === middle(a) ? 0 : (within - middle(a)) / (middle(b) - middle(a));
  const wide = width(a) + (width(b) - width(a)) * along;
  return { left: at - wide / 2, right: at + wide / 2 };
}

/** What moves the thumb: its two edges and its size, each on a spring, drawn frame by frame until they are at rest. */
function mover(thumb: HTMLElement) {
  const [left, right, size] = [spring(0, ...CHOSEN), spring(0, ...CHOSEN), spring(1, 700, 0.75)];
  let [frame, last, placed] = [0, 0, false];
  const draw = () => {
    thumb.style.transform = `translateX(${shown(left.at)}px) scale(${shown(size.at)})`;
    thumb.style.width = `${shown(Math.max(0, right.at - left.at))}px`;
  };
  const tick = (now: number) => {
    const passed = last ? Math.min(0.032, (now - last) / 1000) : 1 / 60;
    last = now;
    for (const s of [left, right, size]) advance(s, passed);
    const done = atRest(left, 0.05) && atRest(right, 0.05) && atRest(size, 0.001);
    if (done) [left, right, size].forEach(settle);
    draw();
    frame = done ? 0 : requestAnimationFrame(tick);
  };
  const run = () => {
    if (frame) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  };
  return {
    /** Sends it to lie over a span. It is put there at once the first time, or when it is not to be seen moving. */
    to(span: Span, moving: boolean) {
      [left.to, right.to] = [span.left, span.right];
      if (placed && moving) return run();
      placed = true;
      settle(left);
      settle(right);
      draw();
    },
    /** There is no view for it to lie over: the next one it is sent to, it is put on. */
    away() {
      placed = false;
    },
    hold(held: boolean) {
      for (const s of [left, right]) [s.stiffness, s.damping] = held ? HELD : CHOSEN;
    },
    press(down: boolean) {
      size.to = down ? PRESSED : 1;
      if (lively()) return run();
      settle(size);
      draw();
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

/**
 * A switch between the views of one thing. Its thumb lies under the view that is on and slides to the one that
 * is chosen. It gives a little under a press, and it can be dragged: it goes with the pointer, and the view it
 * is let go nearest is chosen. Each view is still a button, for a press and for the keyboard.
 */
export function Views<V extends string | number>({ label, value, options, onChange }: { label: string; value: V | null; options: readonly ViewOption<V>[]; onChange: (to: V) => void }) {
  const group = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const moves = useRef<ReturnType<typeof mover> | null>(null);
  /** The press that is on the switch now: where it began, whether it has become a drag, and which view it is nearest. */
  const press = useRef<{ id: number; from: number; dragged: boolean; over: number } | null>(null);
  const swallow = useRef(false);
  const [near, setNear] = useState<number | null>(null);
  const on = options.findIndex((o) => o.value === value);
  // To the part of a pixel: a thumb a fraction narrower than its name is seen to sit off its middle.
  const spans = (): Span[] => {
    const from = group.current!.getBoundingClientRect().left;
    return [...group.current!.querySelectorAll("button")].map((b) => b.getBoundingClientRect()).map((r) => ({ left: r.left - from, right: r.right - from }));
  };

  useLayoutEffect(() => {
    moves.current = mover(thumb.current!);
    return () => moves.current?.stop();
  }, []);
  const lie = useRef((_moving: boolean) => {});
  lie.current = (moving) => {
    const span = spans()[on];
    if (span) moves.current!.to(span, moving && lively());
    else moves.current!.away();
  };
  useLayoutEffect(() => lie.current(true), [on, options.map((o) => `${o.label} ${o.count ?? ""}`).join("\n")]);
  // Its names may come to lie elsewhere: when their type arrives, or the window is made narrower.
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => !press.current?.dragged && lie.current(false));
    observer.observe(group.current!);
    return () => observer.disconnect();
  }, []);

  // A press is followed wherever the pointer goes, off the switch too, until it is let go.
  const live = useRef({ on, options, onChange });
  live.current = { on, options, onChange };
  const follow = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: (e: PointerEvent) => void } | null>(null);
  const unfollow = () => {
    if (!follow.current) return;
    window.removeEventListener("pointermove", follow.current.move);
    window.removeEventListener("pointerup", follow.current.up);
    window.removeEventListener("pointercancel", follow.current.cancel);
    follow.current = null;
  };
  useEffect(() => unfollow, []);
  const down = (e: Press) => {
    if (e.button !== 0 || on < 0 || press.current) return;
    press.current = { id: e.pointerId, from: e.clientX, dragged: false, over: on };
    moves.current!.press(true);
    const move = (at: PointerEvent) => {
      const p = press.current;
      if (!p || at.pointerId !== p.id) return;
      if (!p.dragged && Math.abs(at.clientX - p.from) < SLACK) return;
      if (!p.dragged) moves.current!.hold(true);
      p.dragged = true;
      const [all, x] = [spans(), at.clientX - group.current!.getBoundingClientRect().left];
      moves.current!.to(under(x, all), lively());
      p.over = nearest(x, all);
      setNear(p.over);
    };
    const end = (at: PointerEvent, chosen: boolean) => {
      const p = press.current;
      if (!p || at.pointerId !== p.id) return;
      press.current = null;
      unfollow();
      moves.current!.press(false);
      if (!p.dragged) return;
      moves.current!.hold(false);
      setNear(null);
      // Where a drag ends on the name it began on, a press on that name follows it: that is no press.
      swallow.current = true;
      setTimeout(() => (swallow.current = false), 0);
      const now = live.current;
      lie.current(true);
      if (chosen && p.over !== now.on && now.options[p.over]) now.onChange(now.options[p.over]!.value);
    };
    follow.current = { move, up: (at) => end(at, true), cancel: (at) => end(at, false) };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", follow.current.up);
    window.addEventListener("pointercancel", follow.current.cancel);
  };

  return (
    <div
      className="views"
      data-sliding=""
      data-held={near !== null || undefined}
      role="group"
      aria-label={label}
      ref={group}
      onPointerDown={down}
      onClickCapture={(e) => {
        if (!swallow.current) return;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <span className="views-thumb" ref={thumb} hidden={on < 0} aria-hidden="true" />
      {options.map((o, i) => (
        <button key={String(o.value)} aria-pressed={i === on} data-near={near === i || undefined} aria-label={o.brief && o.label} onClick={() => onChange(o.value)}>
          {o.brief ? (
            <>
              <span className="in-full">{o.label}</span>
              <span className="in-short">{o.brief}</span>
            </>
          ) : (
            o.label
          )}
          {o.count !== undefined && o.count > 0 && (
            <span className="count" aria-hidden="true">
              {o.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
