/**
 * Fills the pages of a document that is about to be printed. A picture cannot be divided between two pages, so one
 * that does not fit on what is left of a page leaves the rest of it empty. As in a book, it is made somewhat smaller
 * if it then fits; otherwise, if it has a caption and so can stand apart from the text, what comes after it fills
 * the page first.
 *
 * The document is laid out in columns of the page's size meanwhile, which the browser divides in the same way as pages.
 */

/** The part of a page that may be left empty over a picture. */
const SPARE = 0.16;
/** How far a picture may be made smaller: one that can be moved instead, and one that cannot. */
const LEAST = 0.7;
const LEAST_FIXED = 0.45;
/** The most blocks of text that go before a picture. */
const MOST = 12;

interface Where {
  column: number;
  top: number;
  bottom: number;
}

const isShown = (el: Element) => el.getClientRects().length > 0;

/** The blocks of text in reading order: everything directly in the body, or in what only groups. */
function blocksIn(group: Element): HTMLElement[] {
  return [...group.children].flatMap((el) => (el.localName === "div" ? blocksIn(el) : [el as HTMLElement]));
}

const isHeading = (el: Element) => /^h[1-6]$/.test(el.localName);

/** A block that is there for its picture: a figure, or a paragraph with a single picture and no words. */
const pictureOf = (el: Element): HTMLImageElement | null => {
  const pictures = el.localName === "img" ? [el] : [...el.querySelectorAll("img")];
  if (pictures.length !== 1 || el.closest("table") || el.querySelector("table")) return null;
  return el.localName === "img" || el.localName === "figure" || !el.textContent?.trim() ? (pictures[0] as HTMLImageElement) : null;
};

/** Gives how many pictures were made smaller or moved. Stops after `most` milliseconds, with the pages as good as they then are. */
export async function fill(most: number): Promise<number> {
  const end = Date.now() + most;
  const page = [...document.styleSheets].flatMap((s) => [...s.cssRules]).find((r) => r instanceof CSSPageRule)?.style;
  const [wide, high] = (page?.getPropertyValue("size") ?? "").split(" ");
  if (!page || !wide || !high || document.images.length === 0) return 0;
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));

  const of = (name: string) => page.getPropertyValue(`margin-${name}`);
  const style = document.createElement("style");
  style.textContent = `body { box-sizing: border-box; width: calc(${wide} - ${of("left")} - ${of("right")}); height: calc(${high} - ${of("top")} - ${of("bottom")}); columns: 1; column-gap: 100px; column-fill: auto; }
    body > [data-aside] { display: none !important; } [data-first] { break-before: auto !important; }`;
  document.head.append(style);

  const body = document.body;
  const { width, height, left, top } = body.getBoundingClientRect();
  /** Where a block begins or ends, in which column. */
  const where = (el: Element, at: "start" | "end"): Where => {
    const rects = [...el.getClientRects()];
    const r = (at === "start" ? rects[0] : rects.at(-1))!;
    return { column: Math.round((r.left + scrollX - left) / (width + 100)), top: r.top + scrollY - top, bottom: r.bottom + scrollY - top };
  };

  let changed = 0;
  const pieces = [...body.children];
  const parts = pieces.filter((el) => el.classList.contains("part"));
  // Each part begins on a page of its own, so each is seen to by itself. What is printed over the first goes with it.
  for (const el of pieces) if (el !== parts[0] && el.classList.contains("part")) el.setAttribute("data-aside", "");
  for (const part of parts) {
    if (Date.now() > end) break;
    if (!part.querySelector("img")) continue;
    for (const el of pieces) el.toggleAttribute("data-aside", el !== part && (part !== parts[0] || el.classList.contains("part")));
    part.setAttribute("data-first", "");
    const opening = part === parts[0] ? pieces.filter((el) => !el.classList.contains("part")) : [];

    for (const block of blocksIn(part)) {
      if (Date.now() > end) break;
      const img = pictureOf(block);
      if (!img || !isShown(block)) continue;

      /** How much of the page before the picture is empty, and the block it ends with; null when the picture begins no page, or little is empty. */
      const gap = () => {
        const all = [...(opening as HTMLElement[]), ...blocksIn(part)].filter(isShown);
        let i = all.indexOf(block) - 1;
        // A heading goes with what it stands over.
        while (i >= 0 && isHeading(all[i]!)) i--;
        if (i < 0) return null;
        const over = where(all[i]!, "end");
        const here = where(all[i + 1]!, "start");
        const empty = height - over.bottom;
        return here.column > over.column && empty > height * SPARE ? { empty, start: here } : null;
      };
      const found = gap();
      if (!found) continue;

      const { height: tall } = img.getBoundingClientRect();
      const whole = where(block, "end").bottom - found.start.top;
      const fits = found.empty - (whole - tall) - 24;
      const captioned = block.localName === "figure" && Boolean(block.querySelector("figcaption")?.textContent?.trim());
      if (fits >= tall * (captioned ? LEAST : LEAST_FIXED)) {
        const was = img.style.maxHeight;
        img.style.maxHeight = `${Math.floor(fits)}px`;
        if (!gap()) {
          changed++;
          continue;
        }
        img.style.maxHeight = was;
      }
      if (!captioned) continue;

      let moved = 0;
      while (moved < MOST && gap()) {
        const all = blocksIn(part);
        const after = all.slice(all.indexOf(block) + 1);
        const next = after.findIndex((el) => !pictureOf(el) && !isHeading(el));
        if (next < 0) break;
        // The text, and the headings right over it.
        let first = next;
        while (first > 0 && isHeading(after[first - 1]!)) first--;
        block.before(...after.slice(first, next + 1));
        moved++;
      }
      if (moved) changed++;
    }
    part.removeAttribute("data-first");
  }
  for (const el of pieces) el.removeAttribute("data-aside");
  style.remove();
  return changed;
}
