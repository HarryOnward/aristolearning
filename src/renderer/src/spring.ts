/**
 * A value drawn to where it is going as by a spring, so that what it moves has weight: it starts fast, lands
 * softly, and keeps its speed when it is sent somewhere else on the way. `stiffness` is how hard it is pulled;
 * `damping` is how much it is slowed: at 1 it arrives without passing, below 1 it passes a little and comes back.
 */
export interface Spring {
  at: number;
  speed: number;
  to: number;
  stiffness: number;
  damping: number;
  /** Time given to it that was too short to be a step of its own yet, in milliseconds. */
  owed: number;
}

export const spring = (at: number, stiffness: number, damping: number): Spring => ({ at, speed: 0, to: at, stiffness, damping, owed: 0 });

/** Moves it on by a time in seconds, a millisecond at a step, so that it goes the same way however the time is cut up. */
export function advance(s: Spring, seconds: number): void {
  s.owed += seconds * 1000;
  const steps = Math.floor(s.owed + 1e-6);
  s.owed -= steps;
  const friction = 2 * s.damping * Math.sqrt(s.stiffness);
  for (let i = 0; i < steps; i++) {
    s.speed += (-s.stiffness * (s.at - s.to) - friction * s.speed) * 0.001;
    s.at += s.speed * 0.001;
  }
}

/** Whether it is where it is going, to within so much, and no longer moving. */
export const atRest = (s: Spring, within: number): boolean => Math.abs(s.at - s.to) < within && Math.abs(s.speed) < within * 10;

/** Puts it where it is going, at once. */
export function settle(s: Spring): void {
  s.at = s.to;
  s.speed = 0;
  s.owed = 0;
}
