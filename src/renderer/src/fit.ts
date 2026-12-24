import { type RefObject, useLayoutEffect } from "react";

/** How many times a bar can be made to say less. What goes at each is in tokens.css, under `.bar`. */
const STEPS = 4;

/**
 * Has a bar say as much as there is room for, and no more: `data-tight` on it is how much is left out. It is found by
 * trying, since how long the words are depends on the language, the size of type, and what is in the bar just now.
 */
export function useFit(bar: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = bar.current!;
    const fits = () => {
      const last = el.lastElementChild;
      return !last || last.getBoundingClientRect().right <= el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight || "0") + 0.5;
    };
    const fit = () => {
      for (let step = 0; step <= STEPS; step++) {
        el.dataset["tight"] = String(step);
        if (fits()) return;
      }
    };
    fit();
    const words = new MutationObserver(fit);
    words.observe(el, { childList: true, characterData: true, subtree: true });
    if (typeof ResizeObserver === "undefined") return () => words.disconnect();
    // Its width, and that of what is in it: the type arrives after the words do, and can be made larger.
    const room = new ResizeObserver(fit);
    room.observe(el);
    void document.fonts?.ready.then(fit);
    return () => {
      words.disconnect();
      room.disconnect();
    };
  }, []);
}
