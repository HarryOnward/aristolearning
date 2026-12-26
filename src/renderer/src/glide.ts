/** Where something is drawn in the window: its left and top edges, and how wide it is. */
export interface Drawn {
  left: number;
  top: number;
  width: number;
}

/** An enlargement and a move: what would be drawn at a place is drawn at `scale` times that place, moved by `x` and `y`. */
export interface Carry {
  scale: number;
  x: number;
  y: number;
}

/** Something that stands beside the pages, and where it was drawn before they were arranged anew. */
export interface Stood {
  el: HTMLElement;
  was: Drawn;
}

/** How far a page's shadow reaches past its edge. */
const SHADOW = 16;

export const drawnAt = (el: Element): Drawn => {
  const { left, top, width } = el.getBoundingClientRect();
  return { left, top, width };
};

/** The room the pages have in their pane: what they are arranged in. Not the room the pane has while it still reaches past them (see `glide`). */
export const roomIn = (pane: HTMLElement): number => pane.clientWidth - (parseFloat(getComputedStyle(pane).paddingRight) || 0);

/** What draws a page that is now at `now` where it was `before`. None where it is drawn there as it is, or is not drawn at all. */
export function carry(before: Drawn, now: Drawn): Carry | null {
  if (!(before.width > 0 && now.width > 0)) return null;
  if (Math.abs(before.width - now.width) < 0.5 && Math.abs(before.left - now.left) < 0.5 && Math.abs(before.top - now.top) < 0.5) return null;
  const scale = before.width / now.width;
  return { scale, x: before.left - scale * now.left, y: before.top - scale * now.top };
}

const fixed = (n: number) => Math.round(n * 1000) / 1000 || 0;

/** The transform that carries something drawn at `at`, enlarged from its own top left corner. */
export const carried = (by: Carry, at: { left: number; top: number }): string =>
  `translate(${fixed((by.scale - 1) * at.left + by.x)}px, ${fixed((by.scale - 1) * at.top + by.y)}px) scale(${Math.round(by.scale * 1e6) / 1e6})`;

/**
 * The move that draws what stands beside the pages where it was. It is brought along and never enlarged: the pages are
 * made larger and smaller, and a flag or a question is the size it is. None where it is drawn there as it is.
 */
export function brought(before: Drawn, now: Drawn): string | null {
  const [x, y] = [fixed(before.left - now.left), fixed(before.top - now.top)];
  return Math.abs(x) < 0.5 && Math.abs(y) < 0.5 ? null : `translate(${x}px, ${y}px)`;
}

/** Whether something drawn there is in the window or not far from it: what is far from it is not seen to go anywhere. */
const near = (at: Drawn) => at.top > -window.innerHeight && at.top < 2 * window.innerHeight;

/** Whether this is taking its element from one place to another: a transition of its place, or an animation of it. */
const places = (a: Animation): boolean => {
  const property = (a as Partial<CSSTransition>).transitionProperty;
  if (property !== undefined) return property === "translate" || property === "transform";
  return ((a.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []).some((k) => "translate" in k || "transform" in k);
};

/**
 * For how long the pages go from one place to another, and how they slow: read from the transition they have for the
 * place they take when something is opened over their margin, so that every way they go over is the one way. Null
 * where they have none: for a reader who has asked for less motion, and while the window is being resized.
 */
export function timingOf(style: { transitionDuration: string; transitionTimingFunction: string }): { duration: number; easing: string } | null {
  const duration = Math.round(parseFloat(style.transitionDuration) * (/^\s*[\d.]+ms/.test(style.transitionDuration) ? 1 : 1000));
  const easing = /^\s*([a-z-]+(?:\([^)]*\))?)/.exec(style.transitionTimingFunction)?.[1];
  return duration > 0 && easing ? { duration, easing } : null;
}

/**
 * The pages have just been arranged anew, and `page`, one of them, was drawn at `was` before that: they are let go from
 * there to where they are now, and are not simply there. Nothing but how they are drawn changes while they go: where
 * they lie is settled from the start.
 *
 * What stood `beside` them goes from where it was drawn to where it is now in the same time and way, each thing by
 * itself: it keeps its own size, and so is at the page's edge and by its passage all the way. Whatever else was taking
 * it to its new place is stopped first, since that would be another way there.
 *
 * What was drawn past the pane's new edge would be cut off there at once. While it is still on its way out from there
 * the pane keeps reaching as far as it did (`data-leaving`, which the reader's styles answer to).
 *
 * Returns what stops them all where they are: to be called before they are measured again.
 */
export function glide(pane: HTMLElement, pages: HTMLElement, page: HTMLElement, was: Drawn, beside: readonly Stood[] = []): () => void {
  const timing = typeof pages.animate === "function" ? timingOf(getComputedStyle(pages)) : null;
  const by = timing && carry(was, drawnAt(page));
  if (!timing || !by) return () => {};
  const edge = pane.getBoundingClientRect().left + pane.clientLeft + roomIn(pane);
  const stood = beside.filter(({ el }) => el.isConnected && typeof el.animate === "function");
  for (const { el } of stood) for (const a of el.getAnimations?.() ?? []) if (places(a)) a.cancel();
  // All are measured before any of them is moved. `right` is how far each is drawn in the frame it sets out in.
  const moves = [{ el: pages, seen: page, from: carried(by, drawnAt(pages)), to: "translate(0px, 0px) scale(1)", right: was.left + was.width + SHADOW, reach: SHADOW }];
  for (const { el, was: at } of stood) {
    const now = drawnAt(el);
    const from = brought(at, now);
    if (from && (near(at) || near(now))) moves.push({ el, seen: el, from, to: "translate(0px, 0px)", right: at.left + now.width, reach: 0 });
  }
  const going = moves.map(({ el, from, to }) => el.animate([{ transform: from }, { transform: to }], timing));

  let [frame, timer, reaching] = [0, 0, false];
  const settle = () => {
    if (!reaching) return;
    reaching = false;
    delete pane.dataset["leaving"];
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  const past = moves.filter((m) => m.right > edge);
  if (past.length > 0) {
    reaching = true;
    pane.dataset["leaving"] = "";
    const look = () => {
      if (past.every((m) => m.seen.getBoundingClientRect().right + m.reach <= edge)) settle();
      else frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    // A window that is not drawn has no frames to look in.
    timer = window.setTimeout(settle, timing.duration + 100);
  }
  // Ended or stopped, it is over.
  void going[0]?.finished.then(settle, settle);
  return () => {
    going.forEach((a) => a.cancel());
    settle();
  };
}
