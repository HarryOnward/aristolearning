import { describe, expect, it } from "vitest";
import { MOODS } from "../../src/renderer/src/sound/mixes";
import { RATE, bed, loudness, moods, note, pitch, score } from "../../src/renderer/src/sound/synth.js";

/** How strongly a sound has the pitch `f`, as against one a semitone off. */
const has = (x: Float32Array, f: number) => {
  const at = (hz: number) => {
    let c = 0, s = 0;
    for (let i = 0; i < RATE; i++) {
      const v = x[RATE / 2 + i]!;
      c += v * Math.cos((2 * Math.PI * hz * i) / RATE);
      s += v * Math.sin((2 * Math.PI * hz * i) / RATE);
    }
    return Math.hypot(c, s);
  };
  return at(f) / at(f * 2 ** (1 / 12));
};

describe("the sounds", () => {
  it("are loops at the loudness they are all brought to, that end where they begin", () => {
    const { rate, ch } = bed("hush");
    expect(loudness(ch, rate)).toBeCloseTo(-27, 0);
    const x = ch[0]!;
    const step = (i: number) => Math.abs(x[(i + 1) % x.length]! - x[i]!);
    const usual = Math.max(...Array.from({ length: 2000 }, (_, i) => step(i * 7)));
    expect(step(x.length - 1)).toBeLessThanOrEqual(usual * 1.5);
  });

  it("have a sea that begins in a calm and swells, its lowest wave the first to come, and not on a wave that has just broken", () => {
    for (const tone of [0, 0.45, 1]) {
      const { rate, ch } = bed("sea", tone);
      /** How loud each second of the loop is to the ear, in decibels. */
      const loud = Array.from({ length: Math.floor(ch[0]!.length / rate) }, (_, s) => loudness(ch.map((x) => x.subarray(s * rate, (s + 1) * rate)), rate));
      const middle = [...loud].sort((a, b) => a - b)[loud.length >> 1]!;
      // It begins among its quiet seconds, and from there it rises: a wave that has broken would be dying away.
      expect(loud[0]).toBeLessThan(middle - 1);
      expect(Math.max(...loud.slice(3, 7))).toBeGreaterThan(loud[0]! + 1.5);
      // Seven waves, one in each seventh of the loop: none of the others is as low as the first.
      const seventh = loud.length / 7;
      const crests = Array.from({ length: 7 }, (_, k) => Math.max(...loud.slice(Math.round(k * seventh), Math.round((k + 1) * seventh))));
      expect(crests.indexOf(Math.min(...crests))).toBe(0);
    }
  }, 60_000); // Three loops worked out whole: about twelve seconds on GitHub's Windows.

  it("have birds that sing and then are still, more of them from one end of the slider to the other", () => {
    /** The share of the time in which somebody sings, by tenths of a second, and the highest peak. */
    const heard = [0, 0.5, 1].map((tone) => {
      const { rate, ch: [L, R] } = bed("birds", tone);
      const size = rate / 10, loud: number[] = [];
      let peak = 0;
      for (let b = 0; b + size <= L.length; b += size) {
        let sum = 0;
        for (let i = b; i < b + size; i++) {
          sum += L[i]! ** 2 + R[i]! ** 2;
          peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
        }
        loud.push(Math.sqrt(sum / size / 2));
      }
      return { sung: loud.filter((v) => v > 0.012).length / loud.length, peak };
    });
    const [one, few, dawn] = heard.map((h) => h.sung) as [number, number, number];
    expect(one).toBeGreaterThan(0.1);
    expect(one).toBeLessThan(few);
    expect(few).toBeLessThan(dawn);
    // There are rests even with a few of them.
    expect(few).toBeLessThan(0.8);
    // No whistle is so loud that it is rounded off, which would make it harsh, or that it startles.
    for (const { peak } of heard) expect(peak).toBeLessThan(0.5);
  }, 20_000); // It makes three long sounds, which takes seconds on a busy computer.

  it.each(["guitar", "piano", "cello"] as const)("the %s is in tune, whatever it is made to sound like", (kind) => {
    for (const t of [0, 1]) expect(has(note(kind, 57, t), pitch(57))).toBeGreaterThan(5);
  });

  it("have a score for every mood there is to choose, and every note of it can be played", () => {
    expect(MOODS.map((m) => m.id).sort()).toEqual([...moods].sort());
    for (const m of moods) {
      const s = score(1, m);
      for (let i = 0; i < 24; i++) for (const kind of ["guitar", "piano", "cello"] as const) for (const n of s.part(kind, i)) {
        expect(n.midi).toBeGreaterThanOrEqual(36);
        expect(n.midi).toBeLessThanOrEqual(90);
        expect(n.at).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
