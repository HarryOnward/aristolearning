/*
 * Every sound here is worked out by the program, but for the rain: that is a recording, which is only made lighter or
 * heavier here.
 * Weather is made event by event (bubbles, crackles) over shaped noise, as loops whose end runs into their
 * beginning. Instruments are models of a string and a body, one note at a time, and a score that never repeats
 * gives them their notes; all of them read the same chords, so any of them can be put with any other.
 */
const TAU = Math.PI * 2;

/** Numbers from 0 to 1, always the same ones for the same seed. */
const dice = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** A second-order filter: lp, hp, bp (peak at 1), or hs (a high shelf of `db`). */
function filter(kind, f, q, rate, db = 0) {
  let b0, b1, b2, a0, a1, a2, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const set = (f) => {
    const w = (TAU * Math.min(f, rate * 0.47)) / rate, c = Math.cos(w), al = Math.sin(w) / (2 * q);
    if (kind === "hs") {
      const A = 10 ** (db / 40), s = 2 * Math.sqrt(A) * al;
      b0 = A * (A + 1 + (A - 1) * c + s); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - s);
      a0 = A + 1 - (A - 1) * c + s; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - s;
    } else {
      if (kind === "lp") { b1 = 1 - c; b0 = b2 = b1 / 2; }
      else if (kind === "hp") { b1 = -(1 + c); b0 = b2 = -b1 / 2; }
      else { b0 = al; b1 = 0; b2 = -al; }
      a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
    }
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  };
  set(f);
  const run = (x) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
  run.set = set;
  return run;
}

/** Noise with as much in every octave as in the next. */
function pink(rand) {
  let a = 0, b = 0, c = 0;
  return () => {
    const w = rand() * 2 - 1;
    a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913;
    return (a + b + c + w * 0.1848) * 0.25;
  };
}

/** A slow change from 0 to 1 and back, between `lo` and `hi` times a second, that ends where it began. */
function wander(rand, n, rate, lo, hi) {
  const size = 4096, t = new Float32Array(size + 1), secs = n / rate;
  const from = Math.max(1, Math.round(lo * secs)), to = Math.max(from + 2, Math.round(hi * secs));
  for (let k = from; k <= to; k++) {
    const a = (0.4 + rand()) / Math.sqrt(k), p = rand() * TAU;
    for (let i = 0; i < size; i++) t[i] += a * Math.sin((TAU * k * i) / size + p);
  }
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < size; i++) { low = Math.min(low, t[i]); high = Math.max(high, t[i]); }
  for (let i = 0; i < size; i++) t[i] = (t[i] - low) / (high - low);
  t[size] = t[0];
  return (i) => {
    const x = ((((i % n) + n) % n) / n) * size, j = Math.floor(x);
    return t[j] + (t[j + 1] - t[j]) * (x - j);
  };
}

/** Something without events, `n` long, the last second and a half of which goes over into its own beginning. */
function round(n, rate, next) {
  const f = Math.floor(rate * 1.5), lead = Math.floor(rate * 0.3), out = new Float32Array(n);
  for (let i = -lead; i < 0; i++) next(i);
  for (let i = 0; i < n; i++) out[i] = next(i);
  for (let i = 0; i < f; i++) {
    const g = (i / f) * (Math.PI / 2);
    out[i] = out[i] * Math.sin(g) + next(n + i) * Math.cos(g);
  }
  return out;
}

/** Lays something short at `at`, from the left (-1) to the right (1), running over the end into the beginning. */
function lay(L, R, at, pan, len, next) {
  const n = L.length, l = Math.cos((pan + 1) * Math.PI / 4), r = Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < len; i++) {
    const y = next(i), j = (at + i) % n;
    L[j] += y * l; R[j] += y * r;
  }
}

/** How loud it is to the ear, in decibels: the low end counts for less, the upper middle for more. */
export function loudness(ch, rate) {
  let sum = 0;
  for (const x of ch) {
    const a = filter("hp", 60, 0.5, rate), b = filter("hs", 1500, 0.7, rate, 4);
    for (let i = 0; i < x.length; i++) { const y = b(a(x[i])); sum += y * y; }
  }
  return 10 * Math.log10(sum / ch[0].length + 1e-12);
}

/** Brings a sound to a loudness, and rounds off any peak that would then stand too high. */
function even(ch, rate, want) {
  const g = 10 ** ((want - loudness(ch, rate)) / 20);
  for (const x of ch) for (let i = 0; i < x.length; i++) {
    const y = x[i] * g, a = Math.abs(y);
    x[i] = a < 0.5 ? y : Math.sign(y) * (0.5 + 0.4 * Math.tanh((a - 0.5) / 0.4));
  }
  return ch;
}

/** A value for a place `t` from 0 to 1, by way of what it is at each end and in the middle. */
const by = (t, a, b, c) => (t < 0.5 ? a + (b - a) * 2 * t : b + (c - b) * (2 * t - 1));
/** How far past the middle. */
const past = (t) => Math.max(0, 2 * t - 1);

/** Small ones are many and large ones few. */
const few = (rand, power) => rand() ** power;

const beds = {
  stream: { rate: 44100, seconds: 38, make(n, rate, rand, t) {
    const side = () => {
      const p = pink(rand), hp = filter("hp", 220, 0.6, rate), lp = filter("lp", by(t, 1000, 1300, 2700), 0.5, rate), much = by(t, 0.05, 0.16, 0.6), slow = wander(rand, n, rate, 0.1, 0.8);
      return round(n, rate, (i) => lp(hp(p())) * much * (0.7 + 0.5 * slow(i)));
    };
    const L = side(), R = side(), rush = wander(rand, n, rate, 0.15, 2);
    // A bubble closing in water rings at a pitch set by its size, and the pitch goes up as it nears the surface.
    for (let k = 0; k < (n / rate) * by(t, 120, 420, 760); k++) {
      const at = Math.floor(rand() * n);
      if (rand() > 0.5 + 0.5 * rush(at)) continue;
      const r = 0.0011 + 0.0058 * few(rand, by(t, 1.9, 2.4, 2)), f = 3 / r, damp = 0.13 / r + 0.0072 * r ** -1.5;
      const a = 0.2 * (r / 0.0076) ** 0.55 * (0.25 + few(rand, 2.5)), rise = rand() < 0.35 ? 0.1 * rand() : 0.015 * rand();
      const len = Math.floor((rate * 6) / damp), start = rate * 0.0012;
      let ph = 0;
      lay(L, R, at, (rand() * 2 - 1) * 0.85, len, (i) => {
        ph += (TAU * f * (1 + (rise * damp * i) / rate)) / rate;
        return Math.sin(ph) * Math.exp((-damp * i) / rate) * Math.min(1, i / start) * a;
      });
    }
    return [L, R];
  } },

  sea: { rate: 32000, seconds: 74, make(n, rate, rand, t) {
    // Seven waves, no two as far apart or as high. Each swells, breaks, and runs back hissing over the sand.
    const count = 7, waves = Array.from({ length: count }, (_, k) => ({
      at: ((k + 0.32 * (rand() - 0.5)) / count) * n, high: 0.5 + 0.5 * rand(), pan: rand() * 0.8 - 0.4, slow: 0.85 + 0.4 * rand() }));
    // The loop begins in the calm before its lowest wave, half way from the wave before: put on, the sea swells gently.
    // Begun at a wave, it would come in as one that has just broken and is running back.
    const heard = (w) => w.high * Math.hypot(1, w.pan), low = waves.reduce((a, w) => (heard(w) < heard(a) ? w : a)), before = waves[(waves.indexOf(low) + count - 1) % count];
    const from = low.at - ((low.at - before.at + n) % n) / 2;
    for (const w of waves) w.at = (w.at - from + 2 * n) % n;
    const step = 64, blocks = Math.ceil(n / step) + 1;
    const shape = (up, down, late, side) => {
      const t = new Float32Array(blocks);
      for (const w of waves) for (let b = 0; b < blocks; b++) {
        let d = (((b * step - w.at) / n + 1.5) % 1 - 0.5) * (n / rate) / w.slow - late;
        const e = d < 0 ? Math.exp(-((d / up) ** 2)) : 1 / (1 + (d / down) ** 2.4);
        t[b] += e * w.high * (1 + side * w.pan);
      }
      return (i) => { const x = (((i % n) + n) % n) / step, j = Math.floor(x); return t[j] + ((t[j + 1] ?? t[0]) - t[j]) * (x - j); };
    };
    const make = (side) => {
      const p = pink(rand), q = pink(rand), s = pink(rand);
      // The deep part ends under 400 Hz: by its first filter alone a tenth of its noise came through at 4 kHz, all the time.
      const deep = filter("bp", 130, 0.45, rate), deepLp = filter("lp", 380, 0.6, rate), body = filter("lp", 900, 0.5, rate), bodyHp = filter("hp", 160, 0.6, rate);
      const hiss = filter("hp", 1800, 0.6, rate), hissLp = filter("lp", 7500, 0.5, rate), drift = filter("lp", 5, 0.6, rate);
      const swell = shape(2.6, 1.6, -0.6, side), crash = shape(0.9, 1.5, 0.2, side), wash = shape(1.2, 2.6, 1.7, -side);
      return round(n, rate, (i) => {
        const c = crash(i), w = wash(i);
        if ((i & 63) === 0) {
          body.set(500 + by(t, 1200, 2600, 4300) * Math.min(1, c));
          // The hiss is the water running back, and it darkens as the water thins out.
          hissLp.set(2000 + 5500 * Math.min(1, w));
        }
        // Its level drifts slowly, as water moves: changed tens of times a second, it is heard to flutter.
        const live = 1 + 10 * drift(rand() * 2 - 1);
        // Between two waves next to none of it is left. A hiss that stands is taken for the hiss of a loudspeaker.
        return deepLp(deep(p())) * (by(t, 0.65, 0.5, 0.35) + 1.15 * swell(i)) + body(bodyHp(q())) * (0.13 + by(t, 0.3, 0.8, 1.4) * c) + hissLp(hiss(s())) * live * (0.01 + by(t, 0.35, 0.6, 1) * w);
      });
    };
    return [make(-1), make(1)];
  } },

  wind: { rate: 22050, seconds: 62, make(n, rate, rand, t) {
    const gust = wander(rand, n, rate, 0.03, 0.22), flutter = wander(rand, n, rate, 0.5, 2.5);
    const make = () => {
      const p = pink(rand), low = filter("lp", 220, 0.6, rate), a = filter("bp", 380, 1.1, rate), b = filter("bp", 700, 3.2, rate), c = filter("bp", 1500, 1.2, rate);
      const own = wander(rand, n, rate, 0.08, 0.6), up = by(t, 0.75, 1, 1.4), sing = by(t, 0.4, 1.3, 2.6), high = by(t, 0.2, 0.7, 1.6);
      return round(n, rate, (i) => {
        const g = gust(i) * 0.75 + own(i) * 0.25, x = p();
        if ((i & 31) === 0) { a.set((260 + 260 * g) * up); b.set((420 + 560 * g + 60 * flutter(i)) * up); c.set((900 + 1100 * g) * up); }
        return low(x) * (0.25 + 0.5 * g) + a(x) * (0.35 + 1.1 * g) + b(x) * sing * g ** 1.7 + c(x) * high * g ** 2.4 * (0.7 + 0.5 * flutter(i));
      });
    };
    return [make(), make()];
  } },

  fire: { rate: 44100, seconds: 46, make(n, rate, rand, t) {
    const flicker = wander(rand, n, rate, 1.5, 9), draw = wander(rand, n, rate, 0.05, 0.4);
    const side = () => {
      const p = pink(rand), q = pink(rand), low = filter("lp", 330, 0.6, rate), hp = filter("hp", 45, 0.7, rate), air = filter("bp", 2600, 0.5, rate);
      const much = by(t, 1, 1, 0.5);
      return round(n, rate, (i) => hp(low(p())) * much * (0.4 + 0.35 * flicker(i) + 0.35 * draw(i)) + air(q()) * 0.045 * (0.5 + draw(i)));
    };
    const L = side(), R = side();
    const crack = (at, a, pan) => {
      a *= by(t, 0.45, 1, 1);
      const f = 900 + 4200 * rand(), bp = filter("bp", f, 1.2, rate), d = rate * (0.0006 + 0.005 * few(rand, 2)), thud = a > 0.6 ? 0.4 : 0;
      const deep = 130 + 160 * rand(), dd = rate * 0.018;
      lay(L, R, at % n, pan, Math.floor(thud ? dd * 5 : d * 7), (i) =>
        (bp(rand() * 2 - 1) * 2 * Math.exp(-i / d) + thud * 0.35 * Math.sin((TAU * deep * i) / rate) * Math.exp(-i / dd) * Math.min(1, i / 30)) * a);
    };
    for (let k = 0; k < (n / rate) * by(t, 2.5, 11, 26); k++) crack(Math.floor(rand() * n), 0.06 + 1.5 * few(rand, 5), rand() * 1.2 - 0.6);
    // Now and then a log gives, and several go off together.
    for (let k = 0; k < (n / rate) / by(t, 12, 3.2, 1.4); k++) {
      const at = Math.floor(rand() * n), pan = rand() - 0.5, many = 3 + Math.floor(rand() * 9);
      for (let j = 0; j < many; j++) crack(at + Math.floor(rate * 0.45 * few(rand, 1.7)), 0.12 + 1.3 * few(rand, 3), pan);
    }
    return [L, R];
  } },

  birds: { rate: 32000, seconds: 68, loud: -33, make(n, rate, rand, t) {
    const side = () => {
      const p = pink(rand), lp = filter("lp", 1500, 0.5, rate), hp = filter("hp", 140, 0.6, rate), slow = wander(rand, n, rate, 0.04, 0.25);
      return round(n, rate, (i) => hp(lp(p())) * 0.011 * (0.5 + 0.6 * slow(i)));
    };
    const L = side(), R = side(), farL = new Float32Array(n), farR = new Float32Array(n);
    const between = (a, b) => a + (b - a) * rand(), one = (list) => list[Math.floor(rand() * list.length)];
    /** One whistle, its pitch going through `path`. A bird's voice is nearly pure: a little of the octave, and no more. */
    const whistle = (bird, at, secs, path, a, { shake = 0, often = 0, soft = 0.014 } = {}) => {
      const len = Math.floor(rate * secs), rise = Math.min(soft, secs / 3) * rate, fall = Math.min(soft * 2.2, secs / 2) * rate, tune = bird.sharp ?? 1;
      const y = new Float32Array(len);
      let ph = 0;
      for (let i = 0; i < len; i++) {
        const x = (i / len) * (path.length - 1), j = Math.min(path.length - 2, Math.floor(x)), g = 0.5 - 0.5 * Math.cos(Math.PI * (x - j));
        ph += (TAU * tune * (path[j] + (path[j + 1] - path[j]) * g) * (1 + shake * Math.sin((TAU * often * i) / rate))) / rate;
        const up = Math.min(1, i / rise), down = Math.min(1, (len - i) / fall);
        y[i] = (Math.sin(ph) + 0.07 * Math.sin(2 * ph)) * Math.sin((up * Math.PI) / 2) ** 2 * Math.sin((down * Math.PI) / 2) ** 2 * a * bird.a;
      }
      const start = ((Math.floor(at * rate) % n) + n) % n;
      lay(L, R, start, bird.pan, len, (i) => y[i] * (1 - bird.far));
      lay(farL, farR, start, bird.pan * 0.5, len, (i) => y[i] * (0.12 + 0.6 * bird.far));
    };
    /* Each sings from `at`, in seconds, in its own way. */
    const songs = {
      /** A blackbird: a few unhurried, fluted notes, then a thin scribble that is mostly lost. */
      blackbird(bird, at) {
        bird.known ??= Array.from({ length: 6 }, () => Array.from({ length: 3 + Math.floor(rand() * 4) }, () => {
          const f = one([1650, 1850, 1980, 2200, 2350, 2480, 2750]), bend = one([[1, 1], [1, 1.12], [1.1, 1], [0.94, 1.06, 0.97], [1.05, 0.92, 1.04]]);
          return { secs: between(0.1, 0.34), path: bend.map((b) => b * f), a: between(0.6, 1), rest: between(0.015, 0.09), warble: rand() < 0.3 };
        }));
        bird.last = one(bird.known.filter((k) => k !== bird.last));
        for (const w of bird.last) {
          whistle(bird, at, w.secs, w.path, w.a, w.warble ? { shake: 0.035, often: 17 } : {});
          at += w.secs + w.rest;
        }
        for (let k = 0, many = Math.floor(between(0, 8)); k < many; k++, at += between(0.045, 0.08)) whistle(bird, at, 0.04, [between(3600, 5400), between(3400, 5800)], 0.13, { soft: 0.007 });
      },
      /** A robin: high and silvery, a long thin note or two that spill over into quick falling ones. */
      robin(bird, at) {
        for (let k = 0, many = 1 + Math.floor(rand() * 2); k < many; k++) {
          const f = between(4300, 5600), secs = between(0.16, 0.36);
          whistle(bird, at, secs, [f, f * between(0.93, 1.05)], 0.5, { soft: 0.03 });
          at += secs + between(0.03, 0.1);
        }
        for (let run = 0, runs = 2 + Math.floor(rand() * 2); run < runs; run++) {
          const top = between(3300, 5000), step = between(0.92, 0.985), secs = between(0.045, 0.1), many = 4 + Math.floor(rand() * 7);
          for (let k = 0; k < many; k++, at += secs * 1.15) whistle(bird, at, secs, [top * step ** k * 1.09, top * step ** k * 0.93], 0.35 + 0.35 * Math.sin((Math.PI * (k + 0.5)) / many), { soft: 0.01 });
          at += between(0.05, 0.22);
        }
      },
      /** A tit: two notes, high and low, over and over like a little pump. */
      tit(bird, at) {
        for (let k = 0, many = 3 + Math.floor(rand() * 3); k < many; k++, at += 0.4) {
          whistle(bird, at, 0.13, [4150, 4250, 4100], 0.6);
          whistle(bird, at + 0.17, 0.16, [3250, 3200], 0.8);
        }
      },
      /** A pigeon in the wood: five low, breathed notes, the second the longest. */
      pigeon(bird, at) {
        for (let k = 0, many = 2 + Math.floor(rand() * 2); k < many; k++) for (const [secs, f, a, rest] of [[0.24, 455, 0.7, 0.07], [0.52, 492, 1, 0.07], [0.44, 468, 0.85, 0.2], [0.2, 470, 0.7, 0.09], [0.26, 452, 0.7, 0.42]]) {
          whistle(bird, at, secs, [f * 0.95, f, f * 0.96], a, { soft: 0.06, shake: 0.006, often: 24 });
          at += secs + rest;
        }
      },
      /** Sparrows in a hedge: short chirps, never quite together. */
      sparrow(bird, at) {
        for (let k = 0, many = 3 + Math.floor(rand() * 5); k < many; k++, at += between(0.18, 0.5)) {
          const f = between(3100, 4300);
          whistle(bird, at, between(0.05, 0.09), [f * 0.86, f * 1.12, f * 0.84], between(0.4, 0.8), { soft: 0.008 });
        }
      },
    };
    const some = Math.min(1, 2 * t), dawn = past(t);
    const birds = [
      { song: "blackbird", every: by(t, 7.5, 7.5, 6), a: 0.11, pan: -0.35, far: 0.3 },
      { song: "robin", every: 11, a: 0.05 * some, pan: 0.6, far: 0.55 },
      { song: "pigeon", every: 23, a: 0.075 * some, pan: 0.15, far: 0.75 },
      { song: "tit", every: 17, a: 0.032 * some, pan: -0.8, far: 0.6 },
      { song: "blackbird", every: 8.5, a: 0.06 * dawn, pan: 0.8, far: 0.75, sharp: 1.07 },
      { song: "robin", every: 7, a: 0.045 * dawn, pan: -0.6, far: 0.65, sharp: 0.94 },
      { song: "sparrow", every: 4.5, a: 0.035 * dawn, pan: 0.4, far: 0.5 },
      { song: "tit", every: 9.7, a: 0.028 * dawn, pan: 0.95, far: 0.8, sharp: 1.12 },
    ];
    for (const bird of birds) {
      if (!bird.a) continue;
      const turns = Math.round(n / rate / bird.every), gap = n / rate / turns, first = rand() * gap;
      for (let k = 0; k < turns; k++) songs[bird.song](bird, first + (k + 0.45 * rand()) * gap);
    }
    // What comes back from the trees. It is gone round twice, so that the end of the loop is still heard in its beginning.
    for (const [from, to, spread] of [[farL, L, 1], [farR, R, 1.07]]) for (const secs of [0.0413, 0.0537, 0.0671, 0.0833]) {
      const size = Math.floor(secs * spread * rate), line = new Float32Array(size), keep = 10 ** ((-3 * size) / rate / 0.9);
      let j = 0, dull = 0;
      for (let i = 0; i < 2 * n; i++) {
        const y = line[j];
        dull += 0.45 * (y - dull);
        line[j] = from[i % n] + dull * keep;
        j = j + 1 === size ? 0 : j + 1;
        if (i >= n) to[i - n] += y * 0.3;
      }
    }
    return [L, R];
  } },

  night: { rate: 32000, seconds: 44, make(n, rate, rand, t) {
    const side = () => {
      const p = pink(rand), lp = filter("lp", 700, 0.5, rate), hp = filter("hp", 90, 0.6, rate), slow = wander(rand, n, rate, 0.04, 0.2);
      return round(n, rate, (i) => hp(lp(p())) * 0.045 * (0.6 + 0.5 * slow(i)));
    };
    const L = side(), R = side();
    const crickets = [
      { f: 4150, pan: -0.55, a: 0.05, every: 0.62, pulses: 3 }, { f: 4480, pan: 0.6, a: 0.032, every: 0.55, pulses: 4 },
      { f: 3900, pan: 0.1, a: 0.017, every: 0.71, pulses: 3 }, { f: 4720, pan: -0.9, a: 0.012, every: 0.5, pulses: 3 }];
    crickets.forEach((c, k) => { if (k) c.a *= Math.min(1, 2 * t); });
    for (const [f, pan, every] of [[4270, 0.35, 0.58], [4030, -0.25, 0.66], [4610, 0.85, 0.47], [3780, -0.7, 0.75], [4390, 0, 0.6]]) if (past(t)) crickets.push({ f, pan, a: 0.036 * past(t), every, pulses: 3 });
    for (const c of crickets) {
      const mood = wander(rand, n, rate, 0.03, 0.12), chirps = Math.round(n / rate / c.every), gap = n / chirps;
      for (let k = 0; k < chirps; k++) {
        const at = k * gap + rate * 0.02 * rand(), loud = Math.min(1, Math.max(0, (mood(at) - 0.22) * 3)) * (0.85 + 0.3 * rand());
        if (!loud) continue;
        for (let p = 0; p < c.pulses; p++) {
          const len = Math.floor(rate * 0.02), f = c.f * (1 + 0.004 * (rand() - 0.5));
          lay(L, R, Math.floor(at + p * rate * 0.036), c.pan, len, (i) => {
            const e = Math.sin((Math.PI * i) / len) ** 2;
            return Math.sin((TAU * f * (1 - (0.012 * i) / len) * i) / rate) * e * c.a * loud * (0.6 + 0.2 * p);
          });
        }
      }
    }
    return [L, R];
  } },

  hush: { rate: 22050, seconds: 24, make(n, rate, rand, t) {
    const make = () => {
      const p = pink(rand), lp = filter("lp", t < 0.5 ? 140 * (480 / 140) ** (2 * t) : 480 * (8000 / 480) ** (2 * t - 1), 0.45, rate), hp = filter("hp", 35, 0.6, rate);
      return round(n, rate, () => hp(lp(p())));
    };
    return [make(), make()];
  } },
};

/** One loop, as its two sides. One that is mostly rests is brought to less, as what is heard between them would be too loud. */
export function bed(name, t = 0.5, seed = 7) {
  const b = beds[name], n = Math.floor(b.rate * b.seconds);
  return { rate: b.rate, ch: even(b.make(n, b.rate, dice(seed), t), b.rate, b.loud ?? -27) };
}

/**
 * The sounds that are recordings, and where each loop lies in its file: after `lead` seconds, for `seconds`. What comes
 * before it there is its own end, and after it as much of its beginning, so that whatever a decoder leaves in front of
 * a file or takes off it, what is cut out at this place comes round. scripts/make-rain.mjs makes the file by these.
 */
export const LOOPS = { rain: { lead: 0.5, seconds: 60 } };

/** Something that comes round already, `n` long, through filters that have heard its end before its beginning. */
function through(n, rate, next) {
  const out = new Float32Array(n);
  for (let i = -Math.floor(rate * 0.3); i < 0; i++) next(i);
  for (let i = 0; i < n; i++) out[i] = next(i);
  return out;
}

/** What is made of each recording along its slider. `at(side, i)` is the recording, which comes round. */
const recordings = {
  rain(at, n, rate, t) {
    // Towards a drizzle it is the same rain from further off: less arrives of what is high in it, and of what is deep.
    const far = Math.max(0, 1 - 2 * t);
    // Towards a downpour it is more rain: that of two other moments falls with it, one of them with its sides changed
    // about, since the nearest drops were all on one side of the microphones. And it is deeper.
    const more = past(t), second = Math.floor(n * 0.382), third = Math.floor(n * 0.691);
    return [0, 1].map((side) => {
      const lp = filter("lp", 2200, 0.5, rate), hp = filter("hp", 250, 0.5, rate), deep = filter("hs", 300, 0.7, rate, -4 * more);
      return through(n, rate, (i) => {
        let x = at(side, i);
        if (far) x += far * (lp(hp(x)) - x);
        if (more) x = deep(x + more * (at(1 - side, i + second) + at(side, i + third)));
        return x;
      });
    });
  },
};

/** One loop that is a recording, as its two sides, made to be as `t` says. In the middle it is the recording itself. */
export function recorded(name, from, t = 0.5) {
  const n = from.ch[0].length, at = (side, i) => from.ch[side][((i % n) + n) % n];
  return { rate: from.rate, ch: even(recordings[name](at, n, from.rate, t), from.rate, -27) };
}

export const RATE = 44100;
export const pitch = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** The body of a stringed instrument: many small resonances, and little above the bridge's own. Same body every time. */
const cello = (() => {
  const rand = dice(31), peaks = [[98, 6, 0.09], [185, 8, 0.1], [240, 5, 0.09], [400, 5, 0.16], [900, 3, 0.3], [2100, 5, 0.32]];
  for (let f = 280; f < 4200; f *= 1.09 + 0.09 * rand()) peaks.push([f, (rand() - 0.45) * 9, 0.028]);
  const t = new Float32Array(1200);
  for (let i = 0; i < t.length; i++) {
    const f = 40 * 2 ** (i / 140);
    let db = -9 * Math.max(0, Math.log2(f / 2300)) - 5 * Math.max(0, Math.log2(110 / f));
    for (const [at, by, wide] of peaks) db += by * Math.exp(-((Math.log2(f / at) / wide) ** 2) / 2);
    t[i] = 10 ** (db / 20);
  }
  return (f) => t[Math.max(0, Math.min(1199, Math.round(140 * Math.log2(f / 40))))];
})();

/** What a pickup and an amplifier make of a string: a peak at three thousand, and the loudest of it rounded over. */
function electric(x, f, much) {
  const under = Math.max(1, Math.round((RATE / f) * 0.24)), peak = filter("bp", 2900, 1.3, RATE), was = Float32Array.from(x);
  let top = 0;
  for (let i = 0; i < x.length; i++) {
    const y = was[i] - 0.75 * (was[i - under] ?? 0);
    x[i] = was[i] + much * (y + 0.9 * peak(y) - was[i]);
    top = Math.max(top, Math.abs(x[i]));
  }
  const push = 2.6 * much;
  for (let i = 0; i < x.length; i++) x[i] = top * (Math.tanh((x[i] / top) * (1 + push) + 0.12 * much) - Math.tanh(0.12 * much)) / Math.tanh(1 + push);
}

const notes = {
  /**
   * A plucked string. At 0 it is nylon, touched with the flesh of the finger, on a wooden body; half way, steel, with
   * a pick; at 1 there is no body, but a pickup under the string and an amplifier turned up a little.
   */
  guitar(midi, t = 0) {
    const rand = dice(midi * 97), f = pitch(midi), secs = 5.2, n = Math.floor(RATE * secs), out = new Float32Array(n);
    const ring = by(t, 5.6, 7.5, 10) - (midi - 38) * 0.05, amp = past(t);
    for (const [cents, part, last] of [[0, 0.72, 1], [1.3, 0.28, 1.35]]) {
      const hz = f * 2 ** (cents / 1200), dull = by(t, 0.32, 0.15, 0.17) + by(t, 0.004, 0.0015, 0.001) * (76 - midi), keep = 10 ** (-3 / (hz * ring * last));
      const whole = RATE / hz - dull, size = Math.floor(whole - 0.3), frac = whole - size, k = (1 - frac) / (1 + frac);
      const line = new Float32Array(size), pick = Math.max(1, Math.round(by(t, 0.19, 0.13, 0.16) * size)), touch = Math.round(RATE * (0.0006 + 0.00001 * (74 - midi)) * by(t, 1, 0.45, 0.5)), soft = filter("lp", by(t, 2600, 6500, 5000), 0.6, RATE);
      const push = new Float32Array(size);
      for (let i = 0; i < size; i++) push[i] = soft((i < touch ? 0.5 - 0.5 * Math.cos((TAU * i) / touch) : 0) + by(t, 0.05, 0.08, 0.04) * (rand() * 2 - 1));
      let mean = 0;
      for (let i = 0; i < size; i++) { line[i] = push[i] - push[(i - pick + size) % size]; mean += line[i] / size; }
      for (let i = 0; i < size; i++) line[i] -= mean;
      let j = 0, x1 = 0, a1 = 0, y1 = 0;
      for (let i = 0; i < n; i++) {
        const x = line[j], low = keep * ((1 - dull) * x + dull * x1), y = k * low + a1 - k * y1;
        x1 = x; a1 = low; y1 = y; line[j] = y; j = (j + 1) % size;
        out[i] += x * part;
      }
    }
    const body = [[104, 9, 1.5], [208, 8, 1.1], [395, 7, 0.7], [560, 6, 0.45]].map(([at, q, a]) => [filter("bp", at, q, RATE), a]), top = filter("lp", by(t, 4200, 7500, 4600), 0.6, RATE), wood = by(t, 1, 0.75, 0);
    if (amp) electric(out, f, amp);
    for (let i = 0; i < n; i++) {
      let y = top(out[i]) * by(t, 0.8, 1, 1);
      for (const [r, a] of body) y += r(out[i]) * a * wood;
      out[i] = y * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, i / by(t, 110, 45, 60)))) * Math.min(1, (n - i) / (RATE * 0.8));
    }
    return out;
  },

  /**
   * At 0 an upright with a strip of felt between hammers and strings; half way, a grand with its lid up; at 1 an
   * electric piano, where a hammer strikes a metal tine that hums one note and chimes for a moment far above it.
   */
  piano(midi, t = 0) {
    const rand = dice(midi * 131), f = pitch(midi), secs = 7.5, n = Math.floor(RATE * secs), out = new Float32Array(n);
    const stiff = 0.00035 * 2 ** ((midi - 60) / 9), tine = past(t), open = by(t, 1150, 6000, 3000);
    const partial = (hz, a, fall, ph) => {
      const w = (TAU * hz) / RATE, r = Math.exp(-fall / RATE), c = 2 * r * Math.cos(w), r2 = r * r;
      let y1 = Math.sin(ph - w) / r, y2 = Math.sin(ph - 2 * w) / r2;
      for (let i = 0; i < n; i++) { const y = c * y1 - r2 * y2; y2 = y1; y1 = y; out[i] += y * a; }
    };
    if (tine) for (const [many, a, fall] of [[1, 1, 0.55], [2, 0.24, 0.9], [3, 0.09, 1.5], [4, 0.03, 2.5], [7.13, 0.13, 7], [1.002, 0.25, 0.5]]) if (f * many < 9000) partial(f * many, a * tine, fall, 0);
    for (let p = 1; p < 40 && tine < 1; p++) {
      const hz = f * p * Math.sqrt((1 + stiff * p * p) / (1 + stiff));
      if (hz > by(t, 7000, 9500, 9500)) break;
      const a = (Math.abs(Math.sin((Math.PI * p) / 8.4)) / p ** 0.75) * Math.exp(-hz / open) * (1 - tine), fall = 0.32 + 0.0011 * hz;
      // Two strings a hair apart: together they die away quickly, and what is left of one sings on.
      for (const [cents, part, rate] of [[-0.35, 0.72, fall * 1.9], [0.45, 0.28, fall * 0.5]]) {
        partial(hz * 2 ** (cents / 1200), a * part, rate, rand() * 0.6);
      }
    }
    const thump = filter("lp", 210, 0.8, RATE), felt = filter("bp", 900, 0.7, RATE), knock = 0.5 * by(t, 1, 0.6, 0.15), tap = 0.06 * by(t, 1, 1.4, 0.6), soft = by(t, 0.005, 0.002, 0.003);
    for (let i = 0; i < n; i++) {
      const w = i < RATE * 0.25 ? rand() * 2 - 1 : 0, s = i / RATE;
      out[i] += thump(w * Math.exp(-s / 0.028)) * knock + felt(w * Math.exp(-s / 0.012)) * tap;
      if (tine) out[i] *= 1 + 0.2 * tine * Math.sin(TAU * 4.4 * s);
      out[i] *= 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, s / soft));
      out[i] *= Math.min(1, (n - i) / (RATE * 1.2));
    }
    return out;
  },

  /**
   * A long, quiet bow. The vibrato comes in late, and carries each partial over the body's resonances. At 0 there is
   * a mute on the bridge; at 1 three more players sit round the first, none of them quite together.
   */
  cello(midi, t = 0.5) {
    const out = bowed(midi, t, midi * 53, 0);
    if (past(t)) for (const [k, cents] of [[1, 8], [2, -9], [3, 4]]) {
      const other = bowed(midi, t, midi * 53 + k * 1009, cents), late = Math.floor(RATE * 0.05 * k);
      for (let i = late; i < out.length; i++) out[i] += other[i - late] * past(t) * 0.8;
    }
    return out;
  },
};

function bowed(midi, t, seed, cents) {
    const rand = dice(seed), f = pitch(midi) * 2 ** (cents / 1200), secs = 13, dim = by(t, 0.4, 0.075, 0.05), air = by(t, 0.018, 0.035, 0.03), n = Math.floor(RATE * secs), out = new Float32Array(n);
    const many = Math.min(46, Math.floor(6500 / f)), amp = new Float32Array(many + 1), to = new Float32Array(many + 1), step = 64;
    const drift = wander(rand, n, RATE, 0.3, 2.2), press = wander(rand, n, RATE, 0.12, 0.7), rate = 5 + 0.4 * rand();
    const breath = filter("bp", 1300, 0.5, RATE), hp = filter("hp", 60, 0.7, RATE);
    let ph = 0, vib = 0, hz = f;
    for (let i = 0; i < n; i++) {
      const s = i / RATE;
      if (i % step === 0) {
        const deep = 11 * Math.min(1, Math.max(0, (s - 0.7) / 1.6)) * (0.75 + 0.4 * press(i));
        vib += (TAU * rate * (0.94 + 0.12 * drift(i)) * step) / RATE;
        hz = f * 2 ** ((deep * Math.sin(vib) + 5 * (drift(i) - 0.5) - 14 * Math.exp(-s / 0.12)) / 1200);
        const bow = (1 - Math.exp(-((s / 0.55) ** 1.6))) * (0.72 + 0.4 * press(i)) * (0.8 + 0.2 * Math.sin(Math.PI * Math.min(1, s / 8)));
        for (let p = 1; p <= many; p++) {
          const want = (bow * Math.exp(-p * dim * (1.5 - bow)) * cello(hz * p)) / p;
          if (i === 0) amp[p] = want;
          to[p] = (want - amp[p]) / step;
        }
      }
      ph += (TAU * hz) / RATE; if (ph > TAU) ph -= TAU;
      const c = 2 * Math.cos(ph);
      let s2 = 0, s1 = Math.sin(ph), y = 0;
      for (let p = 1; p <= many; p++) { amp[p] += to[p]; y += s1 * amp[p]; const s0 = c * s1 - s2; s2 = s1; s1 = s0; }
      y += breath(rand() * 2 - 1) * air * Math.min(1, s / 0.4) * (0.6 + 0.4 * Math.sin(ph));
      out[i] = hp(y) * Math.min(1, (n - i) / (RATE * 1.6));
    }
    return out;
}

/** What to multiply a note by so that the three instruments stand level and no note sticks out of its own. */
const WANT = { guitar: -25, piano: -25, cello: -27 };
export function note(kind, midi, t) {
  const x = notes[kind](midi, t), head = x.subarray(kind === "cello" ? RATE * 2 : 0, kind === "cello" ? RATE * 8 : Math.floor(RATE * 1.2));
  const g = 10 ** ((WANT[kind] - loudness([head], RATE)) / 20);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return x;
}

/*
 * The score, in one of eight moods, two major and six minor. A mood is a handful of chords, each leading only to
 * those that follow it easily, and how fast and how thickly they are played. All are slow, and none has a tune to
 * follow: it is there to read by.
 */
const chord = (root, tones, next) => ({ root, tones, next: next.split(" ") });
const keys = {
  daylight: { beat: 1.06, beats: 8, first: "D", thick: 1, top: [64, 83], tune: 74, unsung: [1],
    at: [[2, 3.5, 5], [1.5, 4], [2, 4, 4.5, 6], [3, 5.5]],
    chords: { D: chord(2, [2, 6, 9, 4], "G Bm Em Fm G"), Bm: chord(11, [11, 2, 6, 9], "G Em Fm G"), G: chord(7, [7, 11, 2, 9], "D A Em D"),
      Em: chord(4, [4, 7, 11, 2], "A G Bm"), A: chord(9, [9, 2, 4, 11], "D Bm G D"), Fm: chord(6, [6, 9, 1, 4], "G Bm") } },
  // Half as many notes, a third slower, and no chord that wants to go anywhere.
  still: { beat: 1.42, beats: 8, first: "F", thick: 0.5, top: [65, 84], tune: 76, unsung: [],
    at: [[2], [3, 5.5], [1.5], [2, 5]],
    chords: { F: chord(5, [5, 9, 0, 4], "C Am C"), C: chord(0, [0, 4, 7, 2], "F Am G"), Am: chord(9, [9, 0, 4, 7], "F Dm"),
      Dm: chord(2, [2, 5, 9, 4], "F C"), G: chord(7, [7, 2, 9, 0], "F C") } },
  // Minor, and lower down.
  night: { beat: 1.2, beats: 8, first: "Am", thick: 0.85, top: [57, 76], tune: 67, unsung: [],
    at: [[2, 3.5], [1.5, 4, 5], [2.5, 6], [3]],
    chords: { Am: chord(9, [9, 0, 4, 11], "F Dm Em F"), F: chord(5, [5, 9, 0, 4], "Dm C Am"), Dm: chord(2, [2, 5, 9, 0], "Am Em F"),
      Em: chord(4, [4, 7, 11, 2], "Am F"), C: chord(0, [0, 4, 7, 11], "Em Dm F") } },
  dusk: { beat: 1.1, beats: 8, first: "Em", thick: 0.9, top: [62, 79], tune: 71, unsung: [],
    at: [[2, 3.5, 5], [1.5, 4], [2, 5.5], [3]],
    chords: { Em: chord(4, [4, 7, 11, 2], "C G Am C"), C: chord(0, [0, 4, 7, 2], "G D Am"), G: chord(7, [7, 11, 2, 9], "D Em C"),
      D: chord(2, [2, 6, 9, 4], "Em C Bm"), Am: chord(9, [9, 0, 4, 7], "Em C"), Bm: chord(11, [11, 2, 6, 9], "Em C") } },
  mist: { beat: 1.32, beats: 8, first: "Dm", thick: 0.65, top: [62, 79], tune: 69, unsung: [],
    at: [[2, 4.5], [3], [1.5, 5], [2.5]],
    chords: { Dm: chord(2, [2, 5, 9, 0], "F C G Am"), F: chord(5, [5, 9, 0, 7], "C Dm"), C: chord(0, [0, 4, 7, 2], "Dm F Am"),
      G: chord(7, [7, 11, 2, 9], "Dm C"), Am: chord(9, [9, 0, 4, 7], "Dm F") } },
  snow: { beat: 1.4, beats: 8, first: "Bm", thick: 0.55, top: [66, 85], tune: 78, unsung: [],
    at: [[2], [1.5, 4.5], [3, 5.5], [2.5]],
    chords: { Bm: chord(11, [11, 2, 6, 9], "G D Em"), G: chord(7, [7, 11, 2, 9], "D Em Bm"), D: chord(2, [2, 6, 9, 4], "Bm A G"),
      Em: chord(4, [4, 7, 11, 2], "Bm Fm"), Fm: chord(6, [6, 9, 1, 4], "Bm G"), A: chord(9, [9, 1, 4, 11], "Bm D") } },
  embers: { beat: 1.24, beats: 8, first: "Cm", thick: 0.75, top: [58, 75], tune: 67, unsung: [],
    at: [[2, 3.5], [1.5, 5], [3], [2, 4.5]],
    chords: { Cm: chord(0, [0, 3, 7, 10], "Ab Eb Fm"), Ab: chord(8, [8, 0, 3, 10], "Eb Bb Cm"), Eb: chord(3, [3, 7, 10, 5], "Bb Ab Cm"),
      Bb: chord(10, [10, 2, 5, 0], "Cm Gm"), Fm: chord(5, [5, 8, 0, 3], "Cm Ab"), Gm: chord(7, [7, 10, 2, 5], "Cm Ab") } },
  harbour: { beat: 1.16, beats: 8, first: "Gm", thick: 0.8, top: [62, 79], tune: 70, unsung: [],
    at: [[2, 3.5, 5.5], [1.5, 4], [2.5], [3, 5]],
    chords: { Gm: chord(7, [7, 10, 2, 5], "Eb Bb Cm"), Eb: chord(3, [3, 7, 10, 5], "Bb F Gm"), Bb: chord(10, [10, 2, 5, 0], "F Gm Eb"),
      F: chord(5, [5, 9, 0, 7], "Gm Dm"), Cm: chord(0, [0, 3, 7, 10], "Gm Eb"), Dm: chord(2, [2, 5, 9, 0], "Gm Eb") } },
};
const within = (tones, lo, hi) => { const out = []; for (let m = lo; m <= hi; m++) if (tones.includes(m % 12)) out.push(m); return out; };
const nearest = (list, to) => list.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a));

export function score(seed, mood = "daylight") {
  const M = keys[mood], half = M.beats / 2, bar = M.beat * M.beats;
  const walk = [M.first], rand = dice(seed), tune = [M.tune], line = [50];
  const chord = (i) => { while (walk.length <= i) { const c = M.chords[walk.at(-1)]; walk.push(c.next[Math.floor(rand() * c.next.length)]); } return M.chords[walk[i]]; };
  /** The notes an instrument has in bar `i`: when, in seconds from the bar's beginning, which, how strongly, how long. */
  const part = (kind, i) => {
    const c = chord(i), r = dice(seed * 31 + i * 7919 + kind.length * 101 + kind.charCodeAt(0)), out = [], late = () => 0.004 + 0.022 * r();
    const add = (beat, midi, hard, long = 0) => out.push({ at: beat * M.beat + late(), midi, hard: hard * (0.88 + 0.24 * r()), long });
    if (kind === "guitar") {
      const bass = nearest(within([c.root], 38, 50), 43), up = within(c.tones, 55, 74), from = Math.floor(r() * 3), thin = i % 4 === 3;
      const tone = (k) => up[Math.min(up.length - 1, from + k)];
      add(0, bass, 0.75);
      if (r() < 0.7) add(half, nearest(within([(c.root + 7) % 12], 43, 56), bass + 7), 0.5);
      const way = r() < 0.5 ? [0, 1, 2, 3, 2, 1] : [0, 2, 1, 3, 2, 4];
      for (let s = 1, k = 0; s < M.beats * 2; s++) {
        if (s === M.beats || r() > (thin ? 0.32 : s % 2 ? 0.62 : 0.74) * M.thick) continue;
        add(s / 2, tone(way[k++ % way.length]), s % 4 === 0 ? 0.6 : 0.42);
      }
    } else if (kind === "piano") {
      const low = nearest(within([c.root], 41, 53), 46), up = within(c.tones.filter((t) => !M.unsung.includes(t)), ...M.top);
      add(0, low, 0.5);
      if (r() < 0.6) add(1 + (r() < 0.4 ? 0.5 : 0), nearest(within(c.tones.slice(1, 3), 55, 65), 60), 0.34);
      const at = i % 4 === 3 ? [M.at[0][0]] : M.at[Math.floor(r() * 4)];
      let last = tune[i] ?? M.tune;
      for (const b of at) {
        const near = up.filter((m) => m !== last && Math.abs(m - last) <= 7);
        last = near.length ? near[Math.floor(r() * near.length)] : nearest(up, M.tune);
        add(b, last, b === at[0] ? 0.62 : 0.46);
      }
      tune[i + 1] = last;
    } else {
      const to = within(c.tones, 45, 62), first = nearest(to.filter((m) => m !== line[i]).concat(to[0]), (line[i] ?? 50) + (r() < 0.5 ? 2 : -2));
      line[i + 1] = first;
      // A rest, now and then; in the sparser moods only half a one, for a silence that ends is something to notice.
      if (i % 5 === 4) { if (M.thick < 0.7) add(half, first, 0.45, half * M.beat + 0.9); return out; }
      if (r() < 0.3) {
        const then = nearest(to.filter((m) => m !== first), first + (r() < 0.5 ? 3 : -3));
        add(0, first, 0.6, half * M.beat + 0.7); add(half, then, 0.6, half * M.beat + 0.9); line[i + 1] = then;
      } else add(0, first, 0.62, bar + 0.9);
    }
    return out;
  };
  /** A low note of the chord, for an instrument that comes in between two of its own. */
  const low = (i) => nearest(within([chord(i).root], 43, 55), 48);
  return { part, low, bar };
}

/** A room, for the instruments to be in: its answer to a single clap. */
export function room(seed = 5) {
  const rand = dice(seed), n = Math.floor(RATE * 2.6);
  return [0, 1].map(() => {
    const x = new Float32Array(n), dark = filter("lp", 5200, 0.5, RATE), hp = filter("hp", 180, 0.6, RATE);
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      if (i % 512 === 0) dark.set(900 + 4300 * Math.exp(-t / 0.5));
      x[i] = hp(dark(rand() * 2 - 1)) * Math.exp(-t / 0.42) * Math.min(1, t / 0.012);
    }
    return x;
  });
}

export const moods = Object.keys(keys);
