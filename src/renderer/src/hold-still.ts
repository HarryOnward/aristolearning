import { flushSync } from "react-dom";

/**
 * Makes a change to what a pane shows without the reader losing their place in it: the first of `places` in sight is
 * where it was once the change is made, whatever came or went above it. At the very top they stay at the top.
 */
export function holdStill(pane: HTMLElement | null, places: string, change: () => void): void {
  if (!pane || pane.scrollTop === 0) return change();
  const from = (el: Element) => el.getBoundingClientRect().top - pane.getBoundingClientRect().top;
  const first = [...pane.querySelectorAll(places)].find((el) => from(el) >= 0);
  const was = first && from(first);
  flushSync(change);
  if (first?.isConnected) pane.scrollTop += from(first) - was!;
}
