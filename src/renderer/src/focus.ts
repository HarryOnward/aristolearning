/** Nothing has the keyboard: what had it has gone from the page. */
const lost = () => document.activeElement === null || document.activeElement === document.body;

/** Gives the keyboard back to where the reader was before something opened, if closing that left it nowhere. To be called once it has closed. */
export function regain(find: () => HTMLElement | null | undefined): void {
  requestAnimationFrame(() => {
    if (lost()) find()?.focus({ preventScroll: true });
  });
}
