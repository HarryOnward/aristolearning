export const WIDTH = 146;
export const HEIGHT = 20;
const SIDE = 6;
const STEP = 7;
const ROWS = 3;
const COLS = Math.floor((WIDTH + 1) / STEP);

/** A number from 0 to 1 that is always the same for the same square of the same strip. */
function chance(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 362437) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Draws a strip: as full of squares as the sound is loud, which come and go with what is heard of it. */
export function paint(pen: CanvasRenderingContext2D, { id, colour, level, glow, waits, still, t }: { id: string; colour: string; level: number; glow: number; waits: boolean; still: boolean; t: number }): void {
  const seed = id.length * 7 + id.charCodeAt(0);
  pen.clearRect(0, 0, WIDTH, HEIGHT);
  for (let x = 0; x < COLS; x++)
    for (let y = 0; y < ROWS; y++) {
      // The edge is ragged, as a mosaic's is.
      const full = level > 0 && (x + 0.5) / COLS + (chance(x, y, seed) - 0.5) * 0.075 < level;
      const swell = 0.5 + 0.5 * Math.sin(x * 0.42 + y * 0.7 - t / 420 + chance(x, y, seed + 40) * 2.4);
      pen.globalAlpha = !full ? 1 : waits ? 0.35 : 0.6 + (still ? 0.25 : 0.4 * glow * (0.35 + 0.65 * swell));
      pen.fillStyle = full ? colour : "#eaecef";
      pen.fillRect(x * STEP, y * STEP, SIDE, SIDE);
    }
}
