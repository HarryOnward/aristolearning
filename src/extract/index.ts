/**
 * Runs inside a hidden browser window, where there is a DOM: takes the article out of a page, and cleans HTML
 * down to what a text is made of. Built as one file with nothing to load, and run in a world of its own, where
 * the page's scripts cannot reach it.
 */
import { Readability } from "@mozilla/readability";
import type { Cleaned } from "../shared/cleaned";

export { fill } from "./fill";

/** Left out with everything in them. */
const DROPPED = new Set("script style noscript template iframe frame frameset object embed applet head meta link base title input button select textarea dialog canvas audio video source track map area portal annotation annotation-xml".split(" "));
const KEPT = new Set("p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code em strong b i u s del ins sub sup small mark br hr table caption thead tbody tfoot tr th td colgroup col figure figcaption a abbr cite q kbd samp var time ruby rt rp details summary wbr".split(" "));
/** What only groups other things. */
const GROUPS = new Set("div section article main aside header footer nav address center form fieldset hgroup".split(" "));
const FORMULA = "http://www.w3.org/1998/Math/MathML";
const DRAWING = "http://www.w3.org/2000/svg";

const ATTRIBUTES: Record<string, string[]> = { td: ["colspan", "rowspan"], th: ["colspan", "rowspan"], col: ["span"], colgroup: ["span"], ol: ["start", "reversed", "type"], li: ["value"] };

const isHidden = (el: Element) => el.hasAttribute("hidden") || /(?:^|;)\s*display\s*:\s*none/i.test(el.getAttribute("style") ?? "");
const size = (el: Element, name: string) => parseFloat(el.getAttribute(name) ?? "") || null;

/** The address of a picture. Pages that load pictures as they are scrolled to keep the real one aside. */
function addressOf(img: Element): string | null {
  const src = img.getAttribute("src")?.trim() ?? "";
  if (src && !src.startsWith("data:") && !img.hasAttribute("data-src")) return src;
  for (const name of ["data-src", "data-original", "data-lazy-src", "data-actualsrc"]) {
    const kept = img.getAttribute(name)?.trim();
    if (kept) return kept;
  }
  const set = (img.getAttribute("srcset") ?? img.getAttribute("data-srcset"))?.split(/,\s+/).at(-1)?.trim().split(/\s+/)[0];
  return set || src || null;
}

/** A drawing as a picture, which can neither run nor load anything; an icon is left out. */
function drawingOf(svg: Element): string | null {
  const inner = svg.querySelector("image");
  const named = inner?.getAttribute("href") ?? inner?.getAttribute("xlink:href");
  if (named && !svg.querySelector("path, text, rect, circle, polygon, line")) return named;
  const box = (svg.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const width = size(svg, "width") ?? box[2] ?? 0;
  if (width <= 64) return null;
  const copy = svg.cloneNode(true) as Element;
  for (const el of [copy, ...copy.querySelectorAll("*")]) {
    if (/^(script|foreignObject)$/i.test(el.localName)) el.remove();
    for (const a of [...el.attributes]) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
  }
  copy.setAttribute("xmlns", DRAWING);
  return `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
}

/** What scripts draw a formula as: MathJax, KaTeX, and the wrapper Wikipedia puts round both. */
const DRAWN = "mjx-container, .MathJax, .MathJax_SVG, .katex, span.mwe-math-element";

/**
 * Puts every formula in the place of whatever a script has drawn of it. What is drawn cannot be read as text, or is
 * not there yet; the formula itself is beside it or inside it, usually hidden.
 */
function uncoverFormulas(doc: Document): void {
  const uncovered = new Set<Node>();
  for (const math of doc.querySelectorAll("math")) {
    // The outermost hidden thing that has nothing in it but this formula.
    let cover: Element | null = null;
    for (let el: Element | null = math; el && el.textContent!.trim() === math.textContent!.trim(); el = el.parentElement) if (isHidden(el)) cover = el;
    if (!cover) continue;
    math.removeAttribute("hidden");
    math.removeAttribute("style");
    if (cover !== math) cover.replaceWith(math);
    uncovered.add(math);
  }
  for (const drawn of doc.querySelectorAll(DRAWN)) {
    if (!drawn.isConnected) continue;
    const math = drawn.querySelector("math");
    if (drawn.previousSibling && uncovered.has(drawn.previousSibling)) drawn.remove();
    else if (math) drawn.replaceWith(math);
    // A gap would read as if nothing were missing.
    else if (!drawn.textContent?.trim()) drawn.replaceWith("[formula not shown]");
  }
}

/** A copy of `root` with only what is listed above, built in a document of its own where nothing loads. */
function scrub(root: Node, base: string | null): Pick<Cleaned, "html" | "pictures" | "heading" | "chars" | "opening"> {
  const doc = document.implementation.createHTMLDocument("");
  const pictures: string[] = [];
  const whole = (address: string) => {
    if (!base || address.startsWith("data:")) return address;
    try {
      return new URL(address, base).href;
    } catch {
      return address;
    }
  };
  /** The page's own address, without a place in it: a link to that leads nowhere but the page itself. */
  const own = base ? whole("") : null;
  const picture = (address: string | null, from: Element, to: Node) => {
    const [w, h] = [size(from, "width"), size(from, "height")];
    if (!address || (w !== null && w <= 2) || (h !== null && h <= 2)) return;
    const img = doc.createElement("img");
    // The address is a number until the app has fetched the picture. Written in this order: the app looks for it so.
    img.setAttribute("src", `picture:${pictures.push(whole(address)) - 1}`);
    img.setAttribute("alt", (from.getAttribute("alt") ?? "").replace(/\s+/g, " ").trim().slice(0, 500));
    if (w && from.localName === "img" && !from.getAttribute("width")!.includes("%")) img.setAttribute("width", String(Math.round(w)));
    to.appendChild(img);
  };
  const copy = (from: Node, to: Node) => {
    for (const node of from.childNodes) {
      if (node.nodeType === 3 || node.nodeType === 4) to.appendChild(doc.createTextNode(node.nodeValue ?? ""));
      if (node.nodeType !== 1) continue;
      const el = node as Element;
      const name = el.localName.toLowerCase();
      if (DROPPED.has(name) || isHidden(el)) continue;
      if (name === "svg") picture(drawingOf(el), el, to);
      else if (name === "img") picture(addressOf(el), el, to);
      else if (el.namespaceURI === FORMULA || name === "math") {
        const made = doc.createElementNS(FORMULA, name);
        for (const a of el.attributes) if (!/^on|href|^src|^style$|^class$|^id$|^xmlns/i.test(a.name)) made.setAttribute(a.name, a.value);
        copy(el, to.appendChild(made));
      } else if (KEPT.has(name) || GROUPS.has(name)) {
        const href = name === "a" ? whole(el.getAttribute("href") ?? "") : "";
        // A link that leads nowhere on paper (within the page, or to a script) is only its words.
        if (name === "a" && (!/^https?:\/\//i.test(href) || href.split("#")[0] === own)) {
          copy(el, to);
          continue;
        }
        const made = doc.createElement(GROUPS.has(name) ? "div" : name);
        if (href) made.setAttribute("href", href);
        for (const a of ATTRIBUTES[name] ?? []) if (el.hasAttribute(a)) made.setAttribute(a, el.getAttribute(a)!);
        if (name === "details") made.setAttribute("open", "");
        copy(el, to.appendChild(made));
      } else copy(el, to);
    }
  };
  copy(root, doc.body);
  const text = (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
  const heading = doc.querySelector("h1")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 300) || null;
  return { html: doc.body.innerHTML, pictures, heading, chars: text.length, opening: text.slice(0, 2000) };
}

const line = (text: string | null | undefined, most: number) => text?.replace(/\s+/g, " ").trim().slice(0, most) || null;

/** The article of a document, which is left as it is. */
function articleOf(whole: Document, base: string | null): Cleaned {
  const doc = whole.cloneNode(true) as Document;
  uncoverFormulas(doc);
  // What a wiki puts round its article: "edit" beside each heading, where it is from, and what else has its name.
  for (const el of doc.querySelectorAll(".mw-editsection, #siteSub, #contentSub, .noprint, .hatnote")) el.remove();
  const found = new Readability<Node>(doc.cloneNode(true) as Document, { serializer: (node) => node }).parse();
  // A page's title often ends in the site's name; its one main heading, when the title holds it, does not.
  const mains = [...doc.querySelectorAll("h1")].map((h) => line(h.textContent, 300)).filter((t) => t !== null);
  const stated = line(found?.title, 300) ?? line(doc.title, 300);
  const title = mains.length === 1 && stated?.includes(mains[0]!) ? mains[0]! : stated;
  // The title is printed over the text. The article does not need to begin with it again.
  if (found?.content) {
    const first = (found.content as Element).querySelector("h1, h2");
    if (first && line(first.textContent, 300) === title) first.remove();
  }
  const body = found?.content ? scrub(found.content, base) : null;
  // Where no article stands out, all that the page shows is taken.
  const best = body && body.chars >= 100 ? body : scrub(doc.querySelector("main, article") ?? doc.body, base);
  return { ...best, title, byline: line(found?.byline?.replace(/^Contributors to .*/, ""), 200), site: line(found?.siteName, 100), lang: found?.lang ?? (doc.documentElement.lang || null) };
}

/** Cleans HTML that was not loaded: it is read in a document where nothing runs or loads. */
export function clean(html: string, article: boolean): Cleaned {
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (article) return articleOf(doc, null);
  uncoverFormulas(doc);
  return { ...scrub(doc.body, null), title: null, byline: null, site: null, lang: doc.documentElement.lang || null };
}

/** The article of the page that is open in this window. */
export function take(): Cleaned {
  // The browser has chosen which size of each picture suits the window; the copy that is cleaned does not know.
  for (const img of document.images) if (/^https?:/.test(img.currentSrc) && !img.hasAttribute("data-src")) img.setAttribute("src", img.currentSrc);
  return articleOf(document, document.baseURI);
}
