import { useEffect, useRef, useState } from "react";
import type { Place } from "../../shared/types";

/** A place the reader left, and the page the bar then said they were on. */
export interface Left extends Place {
  said: number;
}

/** So many places are remembered; the oldest is forgotten first. */
const MOST = 20;

/**
 * The places the reader was taken from, the last one first to go back to. A place is forgotten when the reader has gone
 * back to it, by the button or by themself. `here` is the page they are on.
 */
export function useTrail(here: number): { back: Left | null; leave: (from: Left) => void; returned: () => void; forget: () => void } {
  const [trail, setTrail] = useState<readonly Left[]>([]);
  const last = trail.at(-1) ?? null;
  const away = last !== null && here !== last.said;
  /** The place that the reader has indeed gone away from: when it is noted, they are still there. */
  const gone = useRef<Left | null>(null);
  useEffect(() => {
    if (away) gone.current = last;
    else if (last && gone.current === last) setTrail((t) => t.slice(0, -1));
  }, [away, last]);
  return { back: away ? last : null, leave: (from) => setTrail((t) => [...t, from].slice(-MOST)), returned: () => setTrail((t) => t.slice(0, -1)), forget: () => setTrail([]) };
}
