/**
 * Closes the panel as macOS puts a window into the Dock: its foot narrows to the button, and it is poured down along
 * the curve this makes. It opens by the same way back. What moves is a picture of the panel: its glass, which is one
 * piece cut to the curve, and on it what is written there, cut across into strips, each bent into a trapezium that
 * meets the next.
 */
interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** One line across the panel: where its two ends are in the window. */
interface Line {
  left: number;
  right: number;
  y: number;
}

const STRIPS = 24;
/** How round the panel's corners are, and how far its shadow reaches. */
const CORNER = 12;
const REACH = 40;
/** From open to closed at full speed, and how long it takes to come up to that speed, or to turn round. In ms. */
const TIME = 400;
const TURN = 45;

const between = (a: number, b: number, t: number) => a + (b - a) * t;
const part = (p: number, from: number, to: number) => Math.min(1, Math.max(0, (p - from) / (to - from)));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** The panel when it is `p` of the way into the button (0 to 1): gives the line that is `v` of the way down it. */
export function shapeOf(panel: Box, button: Box, p: number): (v: number) => Line {
  // It ends behind the button, a little narrower than it.
  const deep = button.top + button.height / 2;
  const [left, right] = [button.left + button.width * 0.2, button.left + button.width * 0.8];
  const bent = smooth(part(p, 0, 0.5));
  const gone = part(p, 0.1, 1) ** 1.9;
  return (v) => {
    const y = Math.min(deep, panel.top + v * panel.height + gone * (deep - panel.top));
    const e = bent * smooth(part(y, panel.top, deep));
    return { left: between(panel.left, left, e), right: between(panel.left + panel.width, right, e), y };
  };
}

/** The transform that lays a strip, `w` by `h` with its corner at 0, 0, between two lines. */
export function onto(w: number, h: number, a: Line, b: Line): string {
  const wide = (a.right - a.left) / w;
  const far = (a.right - a.left) / (b.right - b.left);
  const m = [wide, 0, 0, 0, (b.left * far - a.left) / h, (b.y * far - a.y) / h, 0, (far - 1) / h, 0, 0, 1, 0, a.left, a.y, 0, 1];
  return `matrix3d(${m.join(",")})`;
}

/** The edge of the panel in that shape, as an SVG path; nothing when there is no panel to be seen. */
export function outline(at: (v: number) => Line, height: number): string {
  const [head, foot] = [at(0), at(1)];
  const deep = foot.y - head.y;
  if (deep < 1) return "";
  // Its corners are round as long as there is room for them.
  const round = (l: Line) => Math.min(CORNER, deep / 2, (l.right - l.left) / 2);
  const [r, s] = [round(head), round(foot)];
  const sides = Array.from({ length: STRIPS + 1 }, (_, i) => at(i / STRIPS)).filter((l) => l.y >= head.y + r && l.y <= foot.y - s);
  const [a, b] = [at(r / height), at(Math.max(0, 1 - s / height))];
  const to = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  return [
    `M${to(head.left + r, head.y)}L${to(head.right - r, head.y)}Q${to(head.right, head.y)} ${to(a.right, head.y + r)}`,
    ...sides.map((l) => `L${to(l.right, l.y)}`),
    `L${to(b.right, foot.y - s)}Q${to(foot.right, foot.y)} ${to(foot.right - s, foot.y)}L${to(foot.left + s, foot.y)}Q${to(foot.left, foot.y)} ${to(b.left, foot.y - s)}`,
    ...sides.reverse().map((l) => `L${to(l.left, l.y)}`),
    `L${to(a.left, head.y + r)}Q${to(head.left, head.y)} ${to(head.left + r, head.y)}Z`,
  ].join("");
}

export interface Pour {
  /** Into the button, from wherever it is. */
  down(): void;
  /** Up out of it. `then` is called when it lies where the panel lies, just before the picture goes. */
  up(then: () => void): void;
  stop(): void;
}

/**
 * Starts moving a picture of the panel: from where the panel is into the button, or, with `out`, out of the button to
 * where the panel is. `end` is called when there is no picture any more. Null where nothing is to move.
 */
export function pour(panel: HTMLElement, button: HTMLElement, out: boolean, end: () => void): Pour | null {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const [box, into] = [panel.getBoundingClientRect(), button.getBoundingClientRect()];
  if (!box.height) return null;

  const host = document.createElement("div");
  host.className = "sound-pour";
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  const shade = shadow(box, into);
  const glass = document.createElement("div");
  glass.className = "sound-glass";
  Object.assign(glass.style, { width: `${box.right}px`, height: `${into.bottom}px` });
  const strips = cut(panel, box);
  host.append(shade.el, glass, ...strips.map((s) => s.el));
  document.body.append(host);

  let [p, way] = out ? [1, -1] : [0, 1];
  let [speed, frame] = [0, 0];
  let last: number | null = null;
  let back = () => {};
  const draw = () => {
    const at = shapeOf(box, into, p);
    const edge = outline(at, box.height);
    glass.style.clipPath = edge ? `path("${edge}")` : "inset(100%)";
    shade.draw(edge);
    for (const { el, top, height } of strips) {
      const [a, b] = [at(top / box.height), at((top + height) / box.height)];
      const seen = b.y - a.y > 0.1;
      el.style.visibility = seen ? "" : "hidden";
      if (seen) el.style.transform = onto(box.width, height, a, b);
    }
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    host.remove();
    end();
  };
  const step = (now: number) => {
    // A frame that came late does not make it leap.
    const dt = last === null ? 8 : Math.min(32, now - last);
    last = now;
    speed = between(way, speed, Math.exp(-dt / TURN));
    p = Math.min(1, Math.max(0, p + (speed * dt) / TIME));
    if (way < 0 && p === 0) {
      back();
      return stop();
    }
    if (way > 0 && p === 1) {
      // The button takes it in.
      button.animate?.({ scale: [1, 1.1, 1] }, { duration: 260, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
      return stop();
    }
    draw();
    frame = requestAnimationFrame(step);
  };
  draw();
  frame = requestAnimationFrame(step);
  return {
    down: () => void (way = 1),
    up(then) {
      back = then;
      way = -1;
    },
    stop,
  };
}

/**
 * What is written on the panel, in strips. Each has a copy of only those of the panel's parts that it shows, laid
 * where they are: a whole panel in each, with the blur behind every button, was too much to draw in a frame.
 */
function cut(panel: HTMLElement, box: DOMRect) {
  const parts = [...panel.children].map((el) => ({ el, at: el.getBoundingClientRect(), drawn: [...el.querySelectorAll("canvas")] }));
  return Array.from({ length: STRIPS }, (_, i) => {
    // (Each reaches a little under the next, or a line would be seen between them.)
    const [top, bottom] = [(i * box.height) / STRIPS, Math.min(box.height, ((i + 1) * box.height) / STRIPS + 0.5)];
    const el = document.createElement("div");
    el.className = "sound-strip";
    Object.assign(el.style, { width: `${box.width}px`, height: `${bottom - top}px` });
    for (const { el: part, at, drawn } of parts) {
      // (A little more than its box: a button's edge lies outside it.)
      if (at.bottom + 3 < box.top + top || at.top - 3 > box.top + bottom) continue;
      const copy = part.cloneNode(true) as HTMLElement;
      for (const one of [copy, ...copy.querySelectorAll("[id], [role], [tabindex]")]) for (const name of ["id", "role", "tabindex"]) one.removeAttribute(name);
      Object.assign(copy.style, { position: "absolute", margin: "0", left: `${at.left - box.left}px`, top: `${at.top - box.top - top}px`, width: `${at.width}px`, height: `${at.height}px` });
      // What is drawn on a canvas is not copied with it.
      copy.querySelectorAll("canvas").forEach((canvas, n) => drawn[n]!.width && canvas.getContext("2d")?.drawImage(drawn[n]!, 0, 0));
      el.append(copy);
    }
    return { el, top, height: bottom - top };
  });
}

/** The panel's shadow and the thin line round it (--float), drawn only outside its edge, since the glass would show them. */
function shadow(box: DOMRect, into: DOMRect) {
  const el = document.createElement("canvas");
  const pen = el.getContext("2d");
  const [w, h] = [Math.ceil(box.right + REACH), Math.ceil(into.bottom + REACH)];
  const top = Math.max(0, Math.floor(box.top - REACH));
  const dpr = devicePixelRatio;
  [el.width, el.height] = [w * dpr, (h - top) * dpr];
  Object.assign(el.style, { top: `${top}px`, width: `${w}px`, height: `${h - top}px` });
  return {
    el,
    draw(edge: string) {
      if (!pen) return;
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, el.width, el.height);
      if (!edge) return;
      const shape = new Path2D(edge);
      const outside = new Path2D(edge);
      outside.rect(0, 0, w, h);
      pen.setTransform(dpr, 0, 0, dpr, 0, -top * dpr);
      pen.save();
      pen.clip(outside, "evenodd");
      // (A canvas has its shadows in its own pixels.)
      for (const [y, blur, alpha] of [[2, 6, 0.08], [10, 26, 0.16]] as const) {
        Object.assign(pen, { shadowOffsetY: y * dpr, shadowBlur: blur * dpr, shadowColor: `rgb(27 28 32 / ${alpha})` });
        pen.fill(shape);
      }
      pen.shadowColor = "transparent";
      pen.strokeStyle = "rgb(27 28 32 / 9%)";
      pen.lineWidth = 2; // Its inner half is cut away.
      pen.stroke(shape);
      pen.restore();
    },
  };
}
