import type { Level } from "../../../shared/readings";

/** A colour: how much red, green and blue, each from 0 to 255. */
export type Rgb = readonly [number, number, number];

/**
 * How light a day of each depth is, from little read to much. The same whatever the painting: its hue is the
 * painting's, and how light it is says how much was read, so that one depth is told from another on all of them.
 */
export const LIGHT = [226, 188, 140, 90] as const;

/** The yellows of the flags, from light to deep: what the days are coloured in while there is no painting to take colours from. */
export const FLAG = ["#fff0b8", "#ffe07a", "#f5c226", "#cf9a00"] as const;

/** How many points of a picture are looked at. */
const POINTS = 3000;
/** The longest side, in points, a picture is looked into at: the colours are wanted, and not the brushwork. */
const LONGEST = 800;

/** A number from 0 up to 1 that is always the same for the same two numbers, and is spread as chance would spread it. */
const chance = (n: number, seed: number): number => {
  let h = (n * 374761393 + seed * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** How light a colour is to the eye, from 0 to 255. */
export const lightOf = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * The colours a picture gives the days: those of points taken all over it (`pixels` holds four numbers a point, as a
 * canvas gives them), lightest first, and without the lightest and the darkest tenth: the glare and the shadow, which
 * are much the same in every painting.
 */
export function poolOf(pixels: ArrayLike<number>): Rgb[] {
  const points = Math.floor(pixels.length / 4);
  if (points === 0) return [];
  const picks = Array.from({ length: POINTS }, (_, k): Rgb => {
    const p = 4 * Math.floor(chance(k, 11) * points);
    return [pixels[p]!, pixels[p + 1]!, pixels[p + 2]!];
  }).sort((a, b) => lightOf(b) - lightOf(a));
  return picks.slice(Math.floor(0.1 * picks.length), Math.floor(0.9 * picks.length));
}

/** The points of a picture, or nothing where it cannot be looked into. */
export function pixelsOf(picture: HTMLImageElement): Uint8ClampedArray | null {
  const [w, h] = [picture.naturalWidth, picture.naturalHeight];
  if (!w || !h) return null;
  const scale = Math.min(1, LONGEST / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  } catch (e) {
    // The days are then yellow, as they are without a painting; why is for whoever looks into it.
    console.error("The painting's colours could not be taken for the days read.", e);
    return null;
  }
}

/** A colour of the same hue that is as light as `to`: darkened as it is, or lightened towards white. */
export function toned(hue: Rgb, to: number): Rgb {
  const now = Math.max(1, lightOf(hue));
  if (now >= to) return [Math.round((hue[0] * to) / now), Math.round((hue[1] * to) / now), Math.round((hue[2] * to) / now)];
  const t = (to - now) / (255 - now);
  return [Math.round(hue[0] + (255 - hue[0]) * t), Math.round(hue[1] + (255 - hue[1]) * t), Math.round(hue[2] + (255 - hue[2]) * t)];
}

/** A day as a number, so that the same day has the same colour of a painting whenever it is shown. */
const numberOf = (day: string): number => Math.round(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86_400_000);

/**
 * The colour of a day of this depth, as CSS writes it: one of the painting's (`pool`), made as light as the depth
 * says, or a yellow where there is no painting. Nothing for a day nothing was read on.
 */
export function colourOf(pool: readonly Rgb[] | null, day: string, level: Level): string | null {
  if (level === 0) return null;
  if (!pool?.length) return FLAG[level - 1]!;
  const hue = pool[Math.floor(chance(numberOf(day), 7) * pool.length)]!;
  return `rgb(${toned(hue, LIGHT[level - 1]!).join(" ")})`;
}
