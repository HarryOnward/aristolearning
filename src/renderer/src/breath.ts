/**
 * The mosaic moves as a sea does. A long swell rolls across the ground, aslant, from the upper left: where a crest is, the squares are
 * full of their colour, and in the troughs between they are nearly paper. A second, wider swell crosses it at an
 * angle, far lower, so that a crest is one line but higher in some places along it than in others, and never
 * comes the same twice;
 * the line of a crest bends slowly; and each square is a little before or behind its neighbours, so that the edge
 * of a crest is ragged, as squares must make it, and not ruled.
 */

/** How often the swell is drawn, in milliseconds: often enough that the front of a crest comes on without steps. */
export const BREATH_EVERY = 30;

/** A number from 0 to 1 that is always the same for the same square. */
const own = (x: number, y: number, seed: number) => {
  let h = (x * 374761393 + y * 668265263 + seed * 362437) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** How high the swell stands on the square at (x, y) at a time in milliseconds: 0 in a trough, 1 on a whole crest. */
export function swell(x: number, y: number, at: number, seed: number): number {
  // The long swell: a crest every twenty-four squares or so, one passing every seven seconds, going towards the
  // lower right at about three squares and a half a second. Its line leans by some thirty-five degrees and bends,
  // slowly, and each square is up to a third of a radian before or behind.
  const bend = 0.9 * Math.sin(0.045 * x - 0.03 * y + at / 4200);
  const long = Math.sin(0.15 * x + 0.21 * y - at / 1100 + bend + 0.6 * (own(x, y, seed) - 0.5));
  // The swell that crosses it: wider, slower, from the upper right, and a quarter as high.
  const cross = Math.sin(-0.1 * x + 0.12 * y - at / 1650 + 1.7);
  // Cubed, so that the crests are narrow and the troughs between them wide and flat, as on water.
  return ((0.78 * long + 0.22 * cross + 1) / 2) ** 3;
}

/**
 * How much of its colour lies on a square that of itself has `amount` of it there, where the swell stands at
 * `height`. In a trough it is under a third of what it has, nearly paper; on a whole crest it is all of that and
 * four tenths of what is wanting more, which is what makes a crest plain on the faintest squares and keeps the
 * strongest from being heavy. Over the whole ground it comes to about a sixth more than lay there with no swell.
 */
export function lies(amount: number, height: number): number {
  return amount * (0.3 + 0.7 * height) + 0.4 * height * (1 - amount);
}

/**
 * How much of its colour lies on a square under the pointer, which has come up by `by` (0 to 1): the pointer
 * raises the swell where it is, so that the square is as one on a crest is and never fuller than that.
 */
export function raised(amount: number, height: number, by: number): number {
  return lies(amount, Math.min(1, height + by));
}

/** How much of a colour, laid over `under` of the same colour, brings it to `wanted` of it. Nothing is taken away. */
export function over(under: number, wanted: number): number {
  return wanted <= under ? 0 : (wanted - under) / (1 - under);
}
