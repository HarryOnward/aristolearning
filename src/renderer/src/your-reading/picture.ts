import iconSvg from "../../../../build/icon-small.svg?raw";
import { WEEKS } from "../../../shared/readings";

/** What the card shows, for whatever makes a picture of it. Nothing of what was read is in it by name. */
export interface Shown {
  title: string;
  /** The months named over the weeks they begin in. */
  months: { week: number; name: string }[];
  /** The colour of each day, week after week and each from its Monday; null for a day with nothing on it. */
  squares: (string | null)[];
  /** What is said of all that was read, sentence by sentence. */
  lines: string[];
  /** Whether a space parts one sentence from the next where they stand on one line, as the language has it. */
  spaced: boolean;
  /** How many documents and questions it was, where there are any. */
  sum: string | null;
}

export interface Font {
  size: number;
  weight: number;
  /** Set a hair closer, letter to letter, as the card sets what it says. */
  tight?: boolean;
}
/** How wide a piece of text is in a font, in the screen's points. */
export type Measure = (text: string, font: Font) => number;

/** Where everything in the picture is, in the screen's points from its upper left corner. */
export interface Plan {
  width: number;
  height: number;
  card: { x: number; y: number; width: number; height: number; round: number };
  /** Each from its left end, and with `y` at the middle of its line. */
  texts: { text: string; x: number; y: number; font: Font; colour: "ink" | "soft" }[];
  /** The days: the corner the rules begin at, how far apart they are, and how many weeks there are. */
  grid: { x: number; y: number; cell: number; weeks: number };
  /** The days something was read on. */
  cells: { x: number; y: number; size: number; colour: string }[];
  icon: { x: number; y: number; size: number };
}

// The card as the picture draws it. It follows your-reading.css, which lays the card out on the screen: what is
// changed there is changed here. The picture is not the screen's card photographed, for it has no button and it has
// the app's name, and it is to be as sharp on a screen of few points as on one of many.
const CELL = 18;
/** A day's square: what its rule leaves of the cell. What the card says is written as large. */
const SQUARE = CELL - 1;
const PAD = { x: 30, y: 26 };
const ROUND = 18;
/** How much of the ground is seen around the card. */
const AROUND = 44;
const HEAD = { height: 30, below: 20 };
const MONTHS = { height: 22, line: 20 };
const SAID = { above: 10, line: SQUARE * 1.5, below: 2 };
const SUM = 24;
const MARK = { above: 20, line: 20, icon: 18, gap: 7, below: -4 };
const FONT = {
  title: { size: 17, weight: 600 },
  small: { size: 14, weight: 400 },
  said: { size: SQUARE, weight: 500, tight: true },
  sum: { size: 16, weight: 400 },
  mark: { size: 14, weight: 500 },
} satisfies Record<string, Font>;
/** How many of the picture's points go to one of the screen's. */
const SCALE = 2;

/** Marks that open what follows them, and so do not end a line; and marks that close what is before them, and do not begin one. */
const OPENS = /^[([{‘“«‹（《「『〈【]+$/u;
const CLOSES = /^[,.;:!?%)\]}’”»›，。、；：！？）》」』〉】…—–-]+$/u;
/** Spaces a line is not broken at. */
const HOLDS = /^[\u00a0\u202f\u2060]+$/u;

/** A line as the pieces it can be broken between; `gap` says that a space stood before the piece. */
function piecesOf(text: string): { text: string; gap: boolean }[] {
  const pieces: { text: string; gap: boolean }[] = [];
  /** What goes before the next piece and is not parted from it, and whether a space stood before that. */
  let [lead, leadGap] = ["", false];
  let gap = false;
  /** The next piece is not parted from the last one. */
  let stick = false;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
    const last = pieces.at(-1);
    if (HOLDS.test(segment)) {
      if (lead !== "" || !last || gap) lead += segment;
      else {
        last.text += segment;
        stick = true;
      }
    } else if (/^\s+$/u.test(segment)) {
      if (lead !== "") lead += " ";
      else gap = true;
    } else if (OPENS.test(segment)) {
      if (lead === "") [leadGap, gap] = [gap, false];
      lead += segment;
    } else if (last && (stick || (CLOSES.test(segment) && lead === ""))) {
      last.text += (gap ? " " : "") + lead + segment;
      [lead, gap, stick] = ["", false, false];
    } else {
      pieces.push({ text: lead + segment, gap: lead !== "" ? leadGap : gap });
      [lead, gap] = ["", false];
    }
  }
  const last = pieces.at(-1);
  if (lead !== "" && last) last.text += lead;
  else if (lead !== "") pieces.push({ text: lead, gap: false });
  return pieces;
}

/**
 * A line broken to fit a width: into as few lines as the width allows, and those as even as they can be, so that no
 * word is left alone on the last one.
 */
function broken(text: string, width: (text: string) => number, max: number): string[] {
  const pieces = piecesOf(text);
  const fill = (limit: number): string[] => {
    const lines: string[] = [];
    let line = "";
    for (const piece of pieces) {
      const longer = line === "" ? piece.text : line + (piece.gap ? " " : "") + piece.text;
      if (line !== "" && width(longer) > limit) {
        lines.push(line);
        line = piece.text;
      } else line = longer;
    }
    return line === "" ? lines : [...lines, line];
  };
  const lines = fill(max);
  if (lines.length < 2) return lines;
  // The narrowest width that still gives as few lines.
  let [low, high] = [0, max];
  while (high - low > 1) {
    const mid = (low + high) / 2;
    if (fill(mid).length <= lines.length) high = mid;
    else low = mid;
  }
  return fill(high);
}

/** Where everything in the picture goes: the card, as high as what it holds, with some of the ground around it. */
export function planOf(shown: Shown, measure: Measure): Plan {
  /** As wide as the days, with the rule at their left. */
  const inner = WEEKS * CELL + 1;
  const card = { x: AROUND, y: AROUND, width: inner + 2 * PAD.x, height: 0, round: ROUND };
  const left = card.x + PAD.x;
  const texts: Plan["texts"] = [];
  let y = card.y + PAD.y;

  texts.push({ text: shown.title, x: left, y: y + HEAD.height / 2, font: FONT.title, colour: "ink" });
  y += HEAD.height + HEAD.below;

  for (const month of shown.months) texts.push({ text: month.name, x: left + month.week * CELL, y: y + MONTHS.line / 2, font: FONT.small, colour: "soft" });
  y += MONTHS.height;

  const grid = { x: left, y, cell: CELL, weeks: WEEKS };
  const cells = shown.squares.flatMap((colour, n) => (colour ? [{ x: left + 1 + Math.floor(n / 7) * CELL, y: y + 1 + (n % 7) * CELL, size: SQUARE, colour }] : []));
  y += 7 * CELL + 1 + SAID.above;

  // What it comes to, along the days' lower edge: two sentences on the one line where both fit, and else each from
  // the left, broken where it is longer than the days are wide.
  const wide = (text: string) => measure(text, FONT.said);
  const put = (text: string, x: number) => texts.push({ text, x, y: y + SAID.line / 2, font: FONT.said, colour: "ink" });
  /** Two sentences that fit on one line, and how far in the second begins: after the first, parted from it as the language parts them. */
  const together = ((): { first: string; second: string; after: number } | null => {
    const [first, second] = shown.lines;
    if (shown.lines.length !== 2 || first === undefined || second === undefined) return null;
    const after = wide(first) + (shown.spaced ? wide(" ") : 0);
    return after + wide(second) <= inner ? { first, second, after } : null;
  })();
  if (together) {
    put(together.first, left);
    put(together.second, left + together.after);
    y += SAID.line;
  } else
    for (const line of shown.lines)
      for (const part of broken(line, wide, inner)) {
        put(part, left);
        y += SAID.line;
      }
  y += SAID.below;

  if (shown.sum !== null)
    for (const part of broken(shown.sum, (text) => measure(text, FONT.sum), inner)) {
      texts.push({ text: part, x: left, y: y + SUM / 2, font: FONT.sum, colour: "soft" });
      y += SUM;
    }

  y += MARK.above;
  const icon = { x: left, y: y + (MARK.line - MARK.icon) / 2, size: MARK.icon };
  texts.push({ text: "Aristolearning", x: left + MARK.icon + MARK.gap, y: y + MARK.line / 2, font: FONT.mark, colour: "soft" });
  y += MARK.line + MARK.below + PAD.y;

  card.height = y - card.y;
  return { width: card.width + 2 * AROUND, height: card.height + 2 * AROUND, card, texts, grid, cells, icon };
}

/** The piece of the ground the card lies on, as large as the picture; where the window is smaller than that, all of the ground, drawn larger. */
function groundFor(plan: Plan): HTMLCanvasElement {
  const ground = document.createElement("canvas");
  ground.width = Math.round(plan.width * SCALE);
  ground.height = Math.round(plan.height * SCALE);
  const ctx = ground.getContext("2d");
  if (!ctx) throw new Error("The picture could not be drawn.");
  // Under it, and all of it where there is no painting: the colour the ground has before its squares are there.
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--ground").trim() || "#efebe4";
  ctx.fillRect(0, 0, ground.width, ground.height);
  const source = document.querySelector<HTMLCanvasElement>("canvas.painting");
  const [vw, vh] = [source?.clientWidth ?? 0, source?.clientHeight ?? 0];
  if (!source || !source.width || !source.height || !vw || !vh) return ground;
  const grow = Math.max(1, plan.width / vw, plan.height / vh);
  const [w, h] = [plan.width / grow, plan.height / grow];
  const on = document.querySelector(".your-reading")?.getBoundingClientRect();
  const [cx, cy] = on ? [on.left + on.width / 2, on.top + on.height / 2] : [vw / 2, vh / 2];
  const [x, y] = [Math.min(Math.max(0, cx - w / 2), vw - w), Math.min(Math.max(0, cy - h / 2), vh - h)];
  /** The ground's own points to one of the screen's. */
  const [px, py] = [source.width / vw, source.height / vh];
  // The squares keep their edges.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, x * px, y * py, w * px, h * py, 0, 0, ground.width, ground.height);
  return ground;
}

/**
 * A picture of the card, as a PNG: the card on the piece of the ground it lies on, with the app's name under what it
 * says, and without its button. Twice as many points as the screen has, so that it is sharp wherever it is looked at.
 */
export async function pictureOf(shown: Shown): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  // A canvas that is in no page has no language, and writes as for a reader of none: in other letters than the card's
  // where languages share theirs, and with a mark that closes right before another set a whole letter apart. So it
  // is told the page's.
  canvas.lang = document.documentElement.lang;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The picture could not be drawn.");
  const style = getComputedStyle(document.documentElement);
  const family = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
  /** Writes in a font from here on. What is measured is measured as it will be written. */
  const write = (font: Font) => {
    ctx.font = `${font.weight} ${font.size}px ${family}`;
    ctx.letterSpacing = font.tight ? `${-0.005 * font.size}px` : "0px";
  };
  const plan = planOf(shown, (text, font) => {
    write(font);
    return ctx.measureText(text).width;
  });
  const icon = new Image();
  icon.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg)}`;
  await icon.decode();
  const ground = groundFor(plan);

  canvas.width = ground.width;
  canvas.height = ground.height;
  ctx.drawImage(ground, 0, 0);
  ctx.scale(SCALE, SCALE);
  const { card, grid } = plan;

  // The card's shadows, as --float casts them: each by a shape that is itself out of the picture, so that only its
  // shadow is in it. (A shadow is as far off as it is told in the picture's own points, whatever the scale.)
  const cast = (inset: number, down: number, blur: number, alpha: number) => {
    const away = plan.width + 200;
    ctx.save();
    ctx.shadowColor = `rgba(27, 28, 32, ${alpha})`;
    ctx.shadowBlur = blur * SCALE;
    ctx.shadowOffsetX = away * SCALE;
    ctx.shadowOffsetY = down * SCALE;
    ctx.beginPath();
    ctx.roundRect(card.x + inset - away, card.y + inset, card.width - 2 * inset, card.height - 2 * inset, Math.max(0, card.round - inset));
    ctx.fill();
    ctx.restore();
  };
  cast(14, 18, 36, 0.32);
  cast(0, 2, 6, 0.08);
  ctx.strokeStyle = "rgba(27, 28, 32, 0.09)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(card.x - 0.5, card.y - 0.5, card.width + 1, card.height + 1, card.round + 0.5);
  ctx.stroke();

  // The card: frosted glass over the ground, thick enough that what is written is read on white.
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(card.x, card.y, card.width, card.height, card.round);
  ctx.clip();
  ctx.filter = `blur(${32 * SCALE}px) saturate(1.5)`;
  ctx.drawImage(ground, 0, 0, ground.width, ground.height, 0, 0, plan.width, plan.height);
  ctx.filter = "none";
  ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
  ctx.fillRect(card.x, card.y, card.width, card.height);
  ctx.restore();

  // The rules between the days, as one shape, so that none is darker where two cross.
  ctx.beginPath();
  ctx.rect(grid.x, grid.y, grid.weeks * grid.cell + 1, 1);
  ctx.rect(grid.x, grid.y + 1, 1, 7 * grid.cell);
  for (let week = 1; week <= grid.weeks; week++) ctx.rect(grid.x + week * grid.cell, grid.y + 1, 1, 7 * grid.cell);
  for (let day = 1; day <= 7; day++) ctx.rect(grid.x + 1, grid.y + day * grid.cell, grid.weeks * grid.cell, 1);
  ctx.fillStyle = "rgba(27, 28, 32, 0.09)";
  ctx.fill();
  for (const cell of plan.cells) {
    ctx.fillStyle = cell.colour;
    ctx.fillRect(cell.x, cell.y, cell.size, cell.size);
  }

  const colours = { ink: style.getPropertyValue("--ink").trim() || "#1b1c20", soft: style.getPropertyValue("--ink-2").trim() || "#55585f" };
  ctx.textBaseline = "middle";
  for (const text of plan.texts) {
    write(text.font);
    ctx.fillStyle = colours[text.colour];
    ctx.fillText(text.text, text.x, text.y);
  }
  ctx.drawImage(icon, plan.icon.x, plan.icon.y, plan.icon.size, plan.icon.size);

  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("The picture could not be drawn.");
  return new Uint8Array(await blob.arrayBuffer());
}
