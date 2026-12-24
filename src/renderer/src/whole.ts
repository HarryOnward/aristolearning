/**
 * How large the whole app is shown: its bar, menus and library, and the pages with them. The size of the text is
 * another matter (see TextSize.tsx): that is of the pages alone.
 */
export const SIZES = [1, 1.15, 1.3] as const;
const WHOLE = "reading-app.whole";
/** What the app is laid out for at the least, as in the main process. */
const NARROWEST = 720;

export const keptWhole = (): number => SIZES.find((s) => s === Number(localStorage.getItem(WHOLE))) ?? 1;

/** A window too small for the size that was chosen has the largest there is room for. Its own width is not changed by the size of what is in it. */
const fit = (): void => window.app.whole.scale(Math.max(1, Math.min(keptWhole(), window.outerWidth / NARROWEST)));

export function setWhole(size: number): void {
  localStorage.setItem(WHOLE, String(size));
  fit();
}

/** Holds it to that from now on, and has the keys that do this everywhere do it wherever nothing else has taken them. */
export function startWhole(): () => void {
  fit();
  const press = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.defaultPrevented) return;
    const by = e.key === "-" || e.key === "_" ? -1 : e.key === "=" || e.key === "+" ? 1 : e.key === "0" ? 0 : null;
    if (by === null) return;
    e.preventDefault();
    const at = SIZES.findIndex((s) => s === keptWhole());
    setWhole(by === 0 ? 1 : SIZES[Math.min(SIZES.length - 1, Math.max(0, at + by))]!);
  };
  window.addEventListener("resize", fit);
  window.addEventListener("keydown", press);
  return () => {
    window.removeEventListener("resize", fit);
    window.removeEventListener("keydown", press);
  };
}
