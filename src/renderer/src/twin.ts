import type { Box } from "../../shared/types";
import type { Pointed } from "./passages";

export type { Pointed };

/**
 * Draws the passage that answers to what the reader points at beside the pages, on whichever of its pages exist,
 * in place of the one drawn before. It has a layer of its own on each page, put before that of the reader's marks:
 * over the page's picture, under the marks and the text.
 */
export function paintTwin(host: HTMLElement, twin: readonly Box[]): void {
  for (const old of host.querySelectorAll(".page > .twins")) old.remove();
  const drawn = new Map<number, HTMLElement[]>();
  for (const b of twin) {
    const el = document.createElement("div");
    el.className = "twin";
    Object.assign(el.style, { left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
    drawn.set(b.page, [...(drawn.get(b.page) ?? []), el]);
  }
  for (const [page, els] of drawn) {
    const marks = host.querySelector(`.page[data-page="${page}"] > .marks`);
    if (!marks) continue;
    const layer = document.createElement("div");
    layer.className = "twins";
    // As the marks' layer is: nothing a selection dragged past the page's edge can come to rest in.
    layer.inert = true;
    layer.append(...els);
    marks.before(layer);
  }
}

/**
 * Tells where on the pages the pointer is, at most once a frame, and null once it is on none of them. While a mouse
 * button is held nothing is told, as a selection is then being dragged out, and the press itself says null: what
 * was shown for the place goes. Returns how to stop.
 */
export function watchPointer(host: HTMLElement, tell: (at: Pointed | null) => void): () => void {
  let frame = 0;
  let last: { on: Element | null; x: number; y: number } | null = null;
  const say = () => {
    frame = 0;
    if (!last) return;
    const page = last.on?.closest<HTMLElement>("[data-page]");
    const rect = page?.getBoundingClientRect();
    tell(page && rect && rect.width > 0 && rect.height > 0 ? { page: Number(page.dataset["page"]), x: (last.x - rect.left) / rect.width, y: (last.y - rect.top) / rect.height } : null);
  };
  const none = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = null;
    tell(null);
  };
  const move = (e: MouseEvent) => {
    if (e.buttons !== 0) return;
    last = { on: e.target instanceof Element ? e.target : null, x: e.clientX, y: e.clientY };
    if (!frame) frame = requestAnimationFrame(say);
  };
  host.addEventListener("mousemove", move);
  host.addEventListener("mousedown", none);
  host.addEventListener("mouseleave", none);
  return () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = null;
    host.removeEventListener("mousemove", move);
    host.removeEventListener("mousedown", none);
    host.removeEventListener("mouseleave", none);
  };
}
