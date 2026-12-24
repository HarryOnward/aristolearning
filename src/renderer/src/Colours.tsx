import { t } from "../../shared/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { COVERS } from "../../shared/covers";

/** The colours as they stand round the book, from the top: the light ones, then through the hues to the darkest. */
const ROUND = [3, 2, 11, 1, 7, 4, 8, 9, 5, 10, 6, 0];
/** From the middle of the ring to the edge of what it lies on, and how much more there is under it for a button. */
const REACH = 58;
const UNDER = 42;
const EDGE = 8;

const within = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The colours there are, in a ring round the book that was pressed. One press chooses and puts the ring away, and
 * so does a press of anything else, which changes nothing; until then a colour that is pointed at is only tried, on the
 * book in the middle, which lies over the one that was pressed. `look` is that book's class as it is.
 * `own` is the choice that leaves the colour to the app, and what the book is then like; without it there is none to offer.
 */
export function Colours({ of, book, look, current, own, onPick, onDone }: { of: string; book: HTMLElement; look: string; current: number | null; own: { name: string; look: string } | null; onPick: (cover: number | null) => void; onDone: () => void }) {
  const [tried, setTried] = useState<string | null>(null);
  const ring = useRef<HTMLDivElement>(null);
  const [at] = useState(() => {
    const r = (book.firstElementChild ?? book).getBoundingClientRect();
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    return { left: within(x, REACH + EDGE, innerWidth - REACH - EDGE), top: within(y, REACH + EDGE, innerHeight - REACH - EDGE - (own ? UNDER : 0)) };
  });

  const done = useRef(onDone);
  done.current = onDone;
  useLayoutEffect(() => {
    const el = ring.current!;
    (el.querySelector<HTMLElement>('[aria-pressed="true"]') ?? el).focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const press = (e: PointerEvent) => {
      // A press of the book itself is the book's to answer.
      if (e.target instanceof Node && !ring.current?.contains(e.target) && !book.contains(e.target)) done.current();
    };
    const away = () => done.current();
    document.addEventListener("pointerdown", press, true);
    // The book would move from under it.
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("blur", away);
    };
  }, [book]);

  const leave = () => {
    onDone();
    book.focus({ preventScroll: true });
  };
  const choose = (cover: number | null) => () => {
    onPick(cover);
    leave();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      return leave();
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...ring.current!.querySelectorAll<HTMLElement>("button.pick")];
    const here = all.indexOf(document.activeElement as HTMLElement);
    all[here < 0 ? 0 : (here + step + all.length) % all.length]!.focus();
  };
  const trying = (as: string) => ({ onPointerEnter: () => setTried(as), onPointerLeave: () => setTried(null), onFocus: () => setTried(as), onBlur: () => setTried(null) });

  // On the page itself, since the list it was opened from cuts off what runs out of it.
  return createPortal(
    <div
      ref={ring}
      className="ring"
      role="group"
      aria-label={t("Colour of {0}", of)}
      tabIndex={-1}
      style={at}
      onKeyDown={key}
      onClick={(e) => !(e.target as Element).closest("button") && leave()}
      onBlur={(e) => e.relatedTarget && !ring.current?.contains(e.relatedTarget) && !book.contains(e.relatedTarget) && onDone()}
    >
      <span className="middle" aria-hidden="true">
        <span className={`book ${tried ?? look}`} />
      </span>
      {ROUND.map((cover, n) => (
        <button key={cover} type="button" className={`pick cover-${cover}`} style={{ "--n": n } as CSSProperties} aria-label={t(COVERS[cover]!)} title={t(COVERS[cover]!)} aria-pressed={current === cover} onClick={choose(cover)} {...trying(`cover-${cover}`)} />
      ))}
      {own && (
        <button type="button" className="own" aria-pressed={current === null} onClick={choose(null)} {...trying(own.look)}>
          {own.name}
        </button>
      )}
    </div>,
    document.body,
  );
}
