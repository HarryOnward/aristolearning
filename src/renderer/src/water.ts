/** The lines between the flags of the map. */

/** From one point to another by way of an upright at `x`, its corners rounded as far as there is room. */
export function by(x: number, a: { x: number; y: number }, b: { x: number; y: number }): string {
  const r = Math.min(8, Math.abs(b.y - a.y) / 2);
  const down = Math.sign(b.y - a.y);
  const [out, on] = [Math.min(r, Math.abs(x - a.x)) * Math.sign(x - a.x), Math.min(r, Math.abs(b.x - x)) * Math.sign(b.x - x)];
  return `M${a.x} ${a.y}L${x - out} ${a.y}Q${x} ${a.y} ${x} ${a.y + r * down}L${x} ${b.y - r * down}Q${x} ${b.y} ${x + on} ${b.y}L${b.x} ${b.y}`;
}
