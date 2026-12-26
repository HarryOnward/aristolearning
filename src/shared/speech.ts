/** Speech is recognised from one channel of sound at this rate. */
export const SAMPLE_RATE = 16_000;

export const loudest = (samples: Float32Array): number => samples.reduce((peak, v) => Math.max(peak, Math.abs(v)), 0);

/** Below this peak (of 1) there is only silence. Whisper answers silence with words nobody said, so it is not asked. */
export const SILENCE = 0.01;

/** What the model hears at once: thirty seconds. A longer recording is given to it in pieces. */
export const WINDOW = 30 * SAMPLE_RATE;
/** Sound is judged 20 ms at a time. */
const FRAME = SAMPLE_RATE / 50;
/**
 * A piece that may be `most` long ends between these: late enough to be worth hearing by itself, and soon enough that what is left
 * of a recording only just too long is not a scrap. Of the thirty seconds the model hears, that is between the 5th and the 28th.
 */
const soonest = (most: number) => Math.round(most / 6 / FRAME);
const latest = (most: number) => Math.round((most - 2 * SAMPLE_RATE) / FRAME);
/** A pause is this long at the least: less is the gap inside a word. */
const PAUSE = (0.3 * SAMPLE_RATE) / FRAME;
/** A moment is quiet when it is this much fainter than the loudest of its stretch, and whenever it is fainter than `FAINTEST`. */
const FAINTER = 0.1;
const FAINTEST = 0.008;

export interface Piece {
  from: number;
  to: number;
}

function loudness(samples: Float32Array, from: number): number {
  let sum = 0;
  for (let i = from; i < from + FRAME; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / FRAME);
}

/**
 * Where the piece that begins at `from` ends: in the middle of the last pause it may end in, or, of a speaker who never pauses,
 * where they are quietest. Nothing after the latest moment it may end at is looked at, so a piece once cut stays as it is
 * however much longer the recording grows.
 */
function end(samples: Float32Array, from: number, most: number): number {
  const [SOONEST, LATEST] = [soonest(most), latest(most)];
  const level = Array.from({ length: LATEST }, (_, i) => loudness(samples, from + i * FRAME));
  const quiet = Math.max(FAINTEST, FAINTER * Math.max(...level));
  let pause: [number, number] | null = null;
  let quietest = SOONEST;
  for (let i = SOONEST, began = -1; i <= LATEST; i++) {
    const still = i < LATEST && level[i]! < quiet;
    if (still && began < 0) began = i;
    if (!still && began >= 0) {
      if (i - began >= PAUSE) pause = [began, i];
      began = -1;
    }
    if (i < LATEST && level[i]! <= level[quietest]!) quietest = i;
  }
  return from + Math.round(pause ? (pause[0] + pause[1]) / 2 : quietest + 0.5) * FRAME;
}

/**
 * The pieces a recording is heard in, each no longer than `most`, which is what the model hears at once unless less is asked for:
 * all of it, in order, with nothing left out or heard twice.
 */
export function pieces(samples: Float32Array, most = WINDOW): Piece[] {
  const all: Piece[] = [];
  let from = 0;
  while (samples.length - from > most) {
    const to = end(samples, from, most);
    all.push({ from, to });
    from = to;
  }
  return [...all, { from, to: samples.length }];
}

/** Written without spaces between the words. */
const UNSPACED = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u3000-\\u303f\\uff00-\\uffef]";
const ENDS_UNSPACED = new RegExp(`${UNSPACED}$`, "u");
const BEGINS_UNSPACED = new RegExp(`^${UNSPACED}`, "u");

/** What was said in the pieces, as one text. */
export function joined(said: readonly string[]): string {
  let text = "";
  for (const piece of said.map((s) => s.trim()).filter(Boolean)) text += (text && !ENDS_UNSPACED.test(text) && !BEGINS_UNSPACED.test(piece) ? " " : "") + piece;
  return text;
}
