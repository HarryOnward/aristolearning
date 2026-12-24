import type { Made, Maker } from "./maker";
import { INSTRUMENTS, type InstrumentId, type Levels, type MoodId } from "./mixes";
import { score, type Score } from "./synth.js";

/** A note given to an instrument: when it is to begin, in the context's time, and what is sounding of it, once it has been made. */
interface Given {
  midi: number;
  hard: number;
  long: number;
  when: number;
  gone?: boolean;
  playing?: { source: AudioBufferSourceNode; gain: GainNode };
}

interface Player {
  out: AudioNode;
  /** The notes it has made, in the tone it has now. */
  notes: Map<number, Promise<AudioBuffer>>;
  given: Given[];
  /** The last bar it has been given. */
  done: number;
}

const PAN: Record<InstrumentId, number> = { guitar: -0.28, piano: 0.22, cello: 0.06 };
/** How far ahead notes are given out, in seconds: enough for a page whose timers are slowed while it is not looked at. */
const AHEAD = 3;

/**
 * The instruments. They make up what they play as they go, all in the same bar of the same score, so that any of
 * them can be put with any other.
 */
export class Band {
  private readonly players = new Map<InstrumentId, Player>();
  private score!: Score;
  /** When the score's first bar began. */
  private from: number | null = null;

  constructor(
    private readonly ctx: AudioContext,
    private readonly maker: Maker,
    private readonly buffer: (made: Made) => AudioBuffer,
    private readonly now: () => { levels: Levels; tones: Levels; playing: boolean },
    private readonly failed: (id: InstrumentId) => void,
    mood: MoodId,
  ) {
    this.compose(mood);
  }

  /** Gives an instrument a place, whose sound goes to `out`. */
  seat(id: InstrumentId, out: AudioNode): void {
    this.players.set(id, { out, notes: new Map(), given: [], done: -1 });
  }

  /** A new piece in this mood: what was still to come is taken back, and what sounds is let ring. */
  compose(mood: MoodId): void {
    this.score = score(Math.floor(Math.random() * 1e6), mood);
    this.from = null;
    const now = this.ctx.currentTime;
    for (const p of this.players.values()) {
      for (const n of p.given) if (n.when > now || n.long) this.hush(n, now, 0.35);
      p.given = [];
      p.done = -1;
    }
    this.conduct();
  }

  /** The notes already given out are given again in the instrument's new tone; a bow being drawn goes on in it. */
  retune(id: InstrumentId): void {
    const p = this.players.get(id);
    if (!p) return;
    p.notes = new Map();
    const now = this.ctx.currentTime;
    for (const n of p.given) if (n.when > now + 0.02 || (n.long && n.when + n.long > now + 1.2)) void this.sound(id, p, n);
  }

  /** Gives the instruments that can be heard their notes, a little ahead of time. */
  conduct(): void {
    const { levels, playing } = this.now();
    if (!playing || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const { bar } = this.score;
    for (const id of INSTRUMENTS) {
      const p = this.players.get(id);
      if (!p || !levels[id]) continue;
      this.from ??= now + 0.25;
      p.given = p.given.filter((n) => n.when + n.long > now - 0.5);
      const at = Math.max(0, Math.floor((now - this.from) / bar));
      if (p.done < at - 1 || p.done < 0) {
        this.join(id, p, at, now);
        p.done = at;
      }
      while (this.from + (p.done + 1) * bar < now + AHEAD) {
        p.done++;
        for (const n of this.score.part(id, p.done)) this.give(id, p, n, this.from + p.done * bar + n.at);
      }
    }
  }

  /** An instrument that comes in when a bar is under way plays what is left of it, and something at once. */
  private join(id: InstrumentId, p: Player, i: number, now: number): void {
    const start = this.from! + i * this.score.bar;
    const rest = start + this.score.bar - now;
    const left = this.score.part(id, i).filter((n) => start + n.at >= now);
    for (const n of left) this.give(id, p, n, start + n.at);
    if (left.some((n) => start + n.at < now + 0.8)) return;
    if (id !== "cello" || rest > 2) this.give(id, p, { midi: this.score.low(i), hard: 0.6, long: id === "cello" ? rest + 0.8 : 0 }, now + 0.12);
  }

  private give(id: InstrumentId, p: Player, { midi, hard, long }: { midi: number; hard: number; long: number }, when: number): void {
    const n: Given = { midi, hard, long, when };
    p.given.push(n);
    void this.sound(id, p, n);
  }

  /** Lets a note die away from `at`, or takes it back if it has not begun. */
  private hush(n: Given, at: number, slow: number): void {
    n.gone = true;
    if (!n.playing) return;
    const { source, gain } = n.playing;
    delete n.playing;
    if (n.when > at) return source.stop();
    gain.gain.cancelScheduledValues(at);
    gain.gain.setTargetAtTime(0, at, slow);
    source.stop(at + slow * 6);
  }

  /** Has the note made if it is not there yet, then puts it in its place, or as near after it as still makes sense. */
  private async sound(id: InstrumentId, p: Player, n: Given): Promise<void> {
    const { notes } = p;
    const tone = this.now().tones[id];
    if (!notes.has(n.midi)) notes.set(n.midi, this.maker.note(id, n.midi, tone).then(this.buffer));
    let buffer: AudioBuffer;
    try {
      buffer = await notes.get(n.midi)!;
    } catch {
      notes.delete(n.midi);
      return this.failed(id);
    }
    if (n.gone || notes !== p.notes) return;
    const c = this.ctx;
    const now = c.currentTime;
    const late = Math.max(0, now + 0.01 - n.when);
    if (late > 0.3 && !(n.long && n.long - late > 1)) return;
    if (n.playing) {
      this.hush(n, now, 0.12);
      n.gone = false;
    }
    const source = c.createBufferSource();
    const gain = c.createGain();
    const soft = c.createBiquadFilter();
    const pan = c.createStereoPanner();
    const from = Math.max(n.when, now + 0.01);
    source.buffer = buffer;
    // A string struck gently is not only quieter but duller.
    soft.type = "lowpass";
    soft.Q.value = 0.5;
    soft.frequency.value = 1500 + (7000 + 6000 * tone) * n.hard;
    pan.pan.value = PAN[id] + (n.midi - 60) * 0.006;
    source.connect(soft).connect(gain).connect(pan).connect(p.out);
    if (n.long && late > 0.3) {
      // A bow taken up part of the way through is already drawn; it only comes in softly.
      gain.gain.setValueAtTime(0, from);
      gain.gain.linearRampToValueAtTime(n.hard, from + 0.4);
      source.start(from, late);
    } else {
      gain.gain.setValueAtTime(n.hard, now);
      source.start(from);
    }
    if (n.long) {
      const end = n.when + n.long;
      const lift = Math.max(from + 0.41, end - 0.9);
      gain.gain.setValueAtTime(n.hard, lift);
      gain.gain.setTargetAtTime(0, lift, 0.3);
      source.stop(end + 1.4);
    }
    n.playing = { source, gain };
  }
}
