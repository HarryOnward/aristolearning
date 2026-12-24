import { readFileSync, writeFileSync } from "node:fs";

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Where the window was left, and whether it then filled the screen. */
export interface Place extends Area {
  maximized?: boolean;
}

/** As much of the window's top edge as has to be on a screen for the window to be taken hold of there. */
const HOLD = 120;

/** So few pixels are the system's own, and no change of the reader's. */
const CREEP = 8;

/** Where the window was left, from the file it is kept in; null when that says nothing. */
export function placeOf(file: string): Place | null {
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as Record<keyof Place, unknown> | null;
    const { x, y, width, height, maximized } = v ?? ({} as Record<keyof Place, unknown>);
    const [left, top, wide, high] = [x, y, width, height].map((n) => (Number.isFinite(n) ? (n as number) : null));
    if (left == null || top == null || wide == null || high == null) return null;
    return { x: left, y: top, width: wide, height: high, ...(maximized === true ? { maximized } : {}) };
  } catch {
    return null;
  }
}

/** Keeps where the window is, at once, as the app may be about to end. That it cannot be kept is no reason to hold that up. */
export function keepPlace(file: string, place: Place): void {
  try {
    writeFileSync(file, JSON.stringify(place) + "\n");
  } catch {
    // The window opens at its usual size.
  }
}

/**
 * Where a window was left that was opened at `opened` and is now said to be at `now`. On Windows, where the screen is
 * enlarged by half, a window is said to be some four pixels wider than it was asked to be. Kept as it is said to be, it
 * would be that much wider at every start; so what is nearly as it was opened is kept as it was opened.
 */
export function asLeft(opened: Partial<Area>, now: Area): Area {
  const of = (key: keyof Area) => (Math.abs(now[key] - (opened[key] ?? Infinity)) <= CREEP ? opened[key]! : now[key]);
  return { x: of("x"), y: of("y"), width: of("width"), height: of("height") };
}

/** Where to open a window that was left at `left`, given the screens there are now, the main one first. Without a position it is put in the middle. */
export function placeIn(left: Area, screens: readonly Area[], least: { width: number; height: number }): { x?: number; y?: number; width: number; height: number } {
  const on = screens.find((s) => left.y >= s.y && left.y < s.y + s.height - HOLD && Math.min(left.x + left.width, s.x + s.width) - Math.max(left.x, s.x) >= HOLD);
  const screen = on ?? screens[0];
  const size = (of: "width" | "height") => Math.max(least[of], Math.min(left[of], screen?.[of] ?? left[of]));
  return { ...(on ? { x: left.x, y: left.y } : {}), width: size("width"), height: size("height") };
}
