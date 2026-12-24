import { useEffect, useRef } from "react";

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
