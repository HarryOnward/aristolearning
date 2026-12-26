import { useCallback, useEffect, useRef, type RefCallback } from "react";

/** Something small that lies over the rest is put away by a press anywhere else, and by Escape, which then does nothing more. The element to keep it open for is given the ref. */
export function usePutAway<T extends HTMLElement>(open: boolean, setOpen: (open: false) => void) {
  const its = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const press = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.stopPropagation();
      setOpen(false);
    };
    const away = (e: Event) => !(e.target instanceof Node && its.current?.contains(e.target)) && setOpen(false);
    document.addEventListener("keydown", press, true);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", press, true);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);
  return its;
}

/** What is asked in a row's place, or in the line of the library's name, is put away by a press anywhere else. `active` is given only while nothing was typed or chosen in it, so that no words are lost to a stray press. The element to keep it for is given the ref. */
export function usePressElsewhere(active: boolean, close: () => void): RefCallback<HTMLElement> {
  const its = useRef<HTMLElement | null>(null);
  const put = useRef(close);
  put.current = close;
  useEffect(() => {
    if (!active) return;
    const away = (e: Event) => !(e.target instanceof Node && its.current?.contains(e.target)) && put.current();
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [active]);
  return useCallback((el: HTMLElement | null) => void (its.current = el), []);
}
