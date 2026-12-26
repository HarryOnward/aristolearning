import { useLayoutEffect, useState } from "react";

/**
 * Whether these words fit in a field as its hint, at the width the field has now. Where they do not, the field is given a
 * shorter hint, so that none is ever cut. It is found by measuring, since how long the words are depends on the language
 * and the size of type, and how wide the field is on the window and on what stands beside it.
 * True until the field is measured, and wherever nothing is laid out.
 */
export function useFits(words: string): [(field: HTMLInputElement | null) => void, boolean] {
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    if (!field || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const style = getComputedStyle(field);
      // Written out in the field's own letters, out of sight.
      const written = document.createElement("span");
      written.textContent = words;
      written.style.cssText = `position: absolute; visibility: hidden; white-space: pre; font: ${style.font}; letter-spacing: ${style.letterSpacing}`;
      document.body.append(written);
      const needs = written.getBoundingClientRect().width;
      written.remove();
      setFits(needs <= field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    };
    measure();
    const room = new ResizeObserver(measure);
    room.observe(field);
    // The type arrives after the words do.
    void document.fonts?.ready.then(measure);
    return () => room.disconnect();
  }, [field, words]);
  return [setField, fits];
}
