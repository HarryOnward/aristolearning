import { describe, expect, it } from "vitest";
import rainFile from "../../src/renderer/src/sound/loops/rain.m4a?inline";
import { MOODS } from "../../src/renderer/src/sound/mixes";
import { LOOPS, RATE, bed, loudness, moods, note, pitch, recorded, score } from "../../src/renderer/src/sound/synth.js";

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

/** What of a sound lies between two pitches: at each end two filters of the second order, one after the other. */
const between = (x: Float32Array, rate: number, lo: number, hi: number) => {
  const pass = (kind: "hp" | "lp", f: number) => {
    const w = (2 * Math.PI * f) / rate, cos = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2, a0 = 1 + alpha;
    const b1 = (kind === "lp" ? 1 - cos : -(1 + cos)) / a0, b0 = Math.abs(b1) / 2, a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (v: number) => {
      const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      return y;
    };
  };
  const chain = [pass("hp", lo), pass("hp", lo), pass("lp", hi), pass("lp", hi)];
  return Float32Array.from(x, (v) => chain.reduce((s, f) => f(s), v));
};

/** The power of each stretch of `size` samples, one after another. */
const powers = (x: Float32Array, size: number) => Array.from({ length: Math.floor(x.length / size) }, (_, b) => {
  let sum = 0;
  for (let i = b * size; i < (b + 1) * size; i++) sum += x[i]! ** 2;
  return sum / size;
});
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** The sea at three places of its slider. Each takes a second or two to make, so it is made once. */
const seas = new Map<number, ReturnType<typeof bed>>();
const sea = (tone: number) => seas.get(tone) ?? seas.set(tone, bed("sea", tone)).get(tone)!;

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
      const { rate, ch } = sea(tone);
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

  it("have a sea whose hiss comes and goes with its waves: none is left standing between them, which is heard as the hiss of a loudspeaker", () => {
    for (const tone of [0, 0.45, 1]) {
      const { rate, ch } = sea(tone);
      for (const x of ch) {
        const high = between(x, rate, 2000, 8000);
        // The quiet tenth of the loop, by twentieths of a second, against the loop as a whole, in decibels.
        const heard = powers(high, rate / 20).sort((a, b) => a - b), whole = powers(high, high.length)[0]!;
        expect(10 * Math.log10(heard[Math.floor(heard.length / 10)]! / whole)).toBeLessThan(-14);
      }
    }
  }, 20_000);

  it("have a sea whose hiss is not made to flutter: its level changes no more 15 to 50 times a second than 80 to 150 times, as it is with noise left alone", () => {
    /** How much of a second's changes of level come `f` times a second. */
    const changes = (v: number[], f: number) => {
      const m = mean(v);
      let c = 0, s = 0;
      for (let k = 0; k < v.length; k++) {
        const u = (v[k]! / m - 1) * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / v.length)), a = (2 * Math.PI * f * k) / v.length;
        c += u * Math.cos(a);
        s += u * Math.sin(a);
      }
      return c * c + s * s;
    };
    for (const tone of [0, 0.45, 1]) {
      const { rate, ch } = sea(tone);
      for (const x of ch) {
        const size = 40, per = rate / size, level = powers(between(x, rate, 2000, 8000), size);
        // Second by second, where the hiss is: the louder half of them.
        const seconds = Array.from({ length: Math.floor(level.length / per) }, (_, s) => level.slice(s * per, (s + 1) * per));
        const loud = seconds.sort((a, b) => mean(b) - mean(a)).slice(0, seconds.length >> 1);
        let slow = 0, quick = 0;
        for (const v of loud) {
          for (let f = 15; f <= 50; f++) slow += changes(v, f) / 36;
          for (let f = 80; f <= 150; f++) quick += changes(v, f) / 71;
        }
        expect(slow / quick).toBeLessThan(1.5);
      }
    }
  }, 20_000);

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

/** How much of a sound is at the pitch `hz`, which fits a whole number of times into it. */
const much = (x: Float32Array, hz: number, rate: number) => {
  let c = 0, s = 0;
  for (let i = 0; i < x.length; i++) {
    c += x[i]! * Math.cos((2 * Math.PI * hz * i) / rate);
    s += x[i]! * Math.sin((2 * Math.PI * hz * i) / rate);
  }
  return (2 * Math.hypot(c, s)) / x.length;
};
const decibels = (ratio: number) => 20 * Math.log10(ratio);

/** A stand-in for a recording of rain, two seconds that come round: four steady pitches on each side, and one loud drop, on the left. */
const DROP = 30_000;
const rain = (pitches = [200, 1000, 3000, 9000]) => {
  const n = 2 * RATE;
  const side = (turn: number) => Float32Array.from({ length: n }, (_, i) => pitches.reduce((sum, hz, k) => sum + 0.02 * Math.sin((2 * Math.PI * hz * i) / RATE + turn + k), 0));
  const [left, right] = [side(0), side(1.3)];
  for (let i = 0; i < 24; i++) left[DROP + i] = left[DROP + i]! + (i % 2 ? -1 : 1) * 0.9 * Math.exp(-i / 6);
  return { rate: RATE, ch: [left, right] };
};
/** Where a sound stands far out of itself, as steady pitches never do, however they meet: the beginnings of such places. */
const drops = (x: Float32Array) => {
  const high = 3.5 * Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length), at: number[] = [];
  x.forEach((v, i) => { if (Math.abs(v) > high && i - (at.at(-1) ?? -1e9) > 500) at.push(i); });
  return at;
};

describe("the rain, which is a recording", () => {
  it("is the recording itself in the middle of its slider, at the loudness the sounds are all brought to", () => {
    const from = rain(), { rate, ch } = recorded("rain", from, 0.5);
    expect(rate).toBe(from.rate);
    expect(loudness(ch, rate)).toBeCloseTo(-27, 0);
    const gain = ch[1]![777]! / from.ch[1]![777]!;
    ch.forEach((x, side) => {
      expect(x.length).toBe(from.ch[side]!.length);
      // But for the loud drop, which is rounded off where it would stand too high.
      for (let i = 0; i < x.length; i += 37) if (Math.abs(x[i]!) < 0.4) expect(Math.abs(x[i]! - gain * from.ch[side]![i]!)).toBeLessThan(1e-5);
    });
    // The recording is left as it was: it is asked for again each time the slider is moved.
    expect(from.ch[0]![DROP]).toBeCloseTo(rain().ch[0]![DROP]!, 6);
  });

  it("is softer towards a drizzle, as from further off: step by step there is less of what is high and of what is deep in it, and it is as loud", () => {
    const [drizzle, light, shower] = [0, 0.25, 0.5].map((tone) => recorded("rain", rain(), tone));
    const against = ({ rate, ch }: ReturnType<typeof recorded>, hz: number) => decibels(much(ch[1]!, hz, rate) / much(ch[1]!, 1000, rate));
    for (const hz of [9000, 200]) {
      expect(against(light!, hz)).toBeLessThan(against(shower!, hz) - 1.5);
      expect(against(drizzle!, hz)).toBeLessThan(against(light!, hz) - 1.5);
    }
    expect(against(drizzle!, 9000)).toBeLessThan(against(shower!, 9000) - 15);
    for (const { rate, ch } of [drizzle!, light!]) expect(loudness(ch, rate)).toBeCloseTo(-27, 0);
  });

  it("is more rain towards a downpour: every drop falls three times, one of them on the other side, and it is as loud", () => {
    const fallen = (tone: number) => recorded("rain", rain(), tone).ch.map((x) => drops(x).length);
    expect(fallen(0.5)).toEqual([1, 0]);
    expect(fallen(1)).toEqual([2, 1]);
    const { rate, ch } = recorded("rain", rain(), 1);
    expect(loudness(ch, rate)).toBeCloseTo(-27, 0);
    // And deeper: there is more below than in the recording, as against what is high. Told by a hiss, which is as much
    // itself at another moment; steady pitches from three moments meet as their turns fall.
    let seed = 1;
    const hiss = () => Float32Array.from({ length: 2 * RATE }, () => (((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1) * 0.05);
    const depth = (tone: number) => {
      const made = recorded("rain", { rate: RATE, ch: [hiss(), hiss()] }, tone);
      return 10 * Math.log10(mean(powers(between(made.ch[1]!, made.rate, 60, 200), RATE)) / mean(powers(between(made.ch[1]!, made.rate, 2000, 8000), RATE)));
    };
    expect(depth(1)).toBeGreaterThan(depth(0.5) + 2);
  });

  it("comes round at either end of its slider: there is no step from its end to its beginning", () => {
    for (const tone of [0, 1]) {
      // Low pitches only: a step would stand out of them.
      const x = recorded("rain", rain([150, 400]), tone).ch[1]!;
      const step = (i: number) => Math.abs(x[(i + 1) % x.length]! - x[i]!);
      const usual = Math.max(...Array.from({ length: 2000 }, (_, i) => step(i * 7)));
      expect(step(x.length - 1)).toBeLessThanOrEqual(usual * 1.5);
    }
  });

  it("has a file as long as the app takes it to be: the loop, with a little of its end before it and of its beginning after it", () => {
    const file = Uint8Array.from(atob(rainFile.slice(rainFile.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    // The file's own account of its length, in the heading of an MPEG-4 file: so many ticks, of which so many make a second.
    const at = file.findIndex((_, i) => [109, 118, 104, 100].every((letter, k) => file[i + k] === letter)); // "mvhd"
    expect(at).toBeGreaterThan(0);
    const read = new DataView(file.buffer), wide = file[at + 4] === 1;
    const [ticks, length] = wide ? [read.getUint32(at + 24), Number(read.getBigUint64(at + 28))] : [read.getUint32(at + 16), read.getUint32(at + 20)];
    const { lead, seconds } = LOOPS.rain;
    expect(lead).toBeGreaterThanOrEqual(0.25);
    expect(Math.abs(length / ticks - (lead + seconds + lead))).toBeLessThan(0.1);
  });
});
