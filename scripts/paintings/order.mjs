// The parts of making the app's paintings that need no picture and no network: which paintings they are and in which
// order, what the app is told of each, and which part of a museum's picture is the painting. scripts/paintings.mjs
// does the rest.

const fail = (why) => {
  throw new Error(why);
};

/**
 * The paintings the app comes with: those the plan names to come first, as it names them; then the year's list in its
 * own order, as far as there is room; and last the ones the app had before there was a list. `plan.count` is how many
 * there are in all: a number, or "all" for every painting there is, however many that comes to be.
 */
export function ordered({ year, before, plan }) {
  const all = new Map();
  for (const p of [...year, ...before]) all.has(p.key) ? fail(`${p.key} is there twice.`) : all.set(p.key, p);
  const count = plan.count === "all" ? all.size : plan.count;
  if (!Number.isInteger(count)) fail("How many paintings there are to be is a number, or “all”.");
  const led = new Set();
  for (const key of plan.first) led.has(key) ? fail(`${key} is named twice.`) : led.add(key);
  const first = plan.first.map((key) => all.get(key) ?? fail(`There is no painting ${key}.`));
  const last = before.filter((p) => !led.has(p.key));
  const room = count - first.length - last.length;
  if (room < 0) fail(`${first.length + last.length} paintings are named or were there before, which is more than ${count}.`);
  const rest = year.filter((p) => !led.has(p.key));
  if (room > rest.length) fail(`There are only ${all.size} paintings.`);
  return [...first, ...rest.slice(0, room), ...last];
}

/** What the app is told of a painting. Where its picture was fetched from is not its business. */
export const card = ({ key, title, artist, date, medium, dimensions, credit, page, read }) => ({ key, title, artist, date, medium, dimensions, credit, page, read });

/**
 * The part of a museum's picture that is the painting, in whole pixels: what is left without `cut`, which is how much
 * is left out at the left, top, right and bottom, as parts of the width or height (the frame, the mounting, the edge
 * of the canvas).
 */
export function within(width, height, [left, top, right, bottom]) {
  const [x, y] = [Math.round(width * left), Math.round(height * top)];
  return { left: x, top: y, width: Math.min(width - x, Math.round(width * (1 - left - right))), height: Math.min(height - y, Math.round(height * (1 - top - bottom))) };
}
