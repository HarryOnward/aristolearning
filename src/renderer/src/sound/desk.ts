import { t } from "../../../shared/i18n";
import { Band } from "./band";
import { createMaker, type Made, type Maker } from "./maker";
import { INSTRUMENTS, MIXES, MOODS, PIECES, SILENT, SOUNDS, isInstrument, isSilent, keepSettings, nameFor, plays, readSettings, type BedId, type Levels, type Mix, type Settings, type SoundId } from "./mixes";
import { isHeld, onHold } from "./quiet";
import { Recordings } from "./recordings";
import { RATE } from "./synth.js";

export interface DeskState extends Settings {
  playing: boolean;
  /** After how many minutes of playing it stops; 0 for never. */
  minutes: number;
  /** When it will stop, while it plays and is to stop. */
  ends: number | null;
  /** It has stopped because its time was up. */
  timeUp: boolean;
  problem: string | null;
}

export interface DeskParts {
  context(): AudioContext;
  maker(): Maker;
  recording(): HTMLAudioElement;
}

interface Channel {
  gain: GainNode;
  ear: AnalyserNode;
  /** Whether there is something to hear yet. */
  ready: boolean;
  /** For a loop: the one that plays, and when it began. */
  loop?: { source: AudioBufferSourceNode; away: GainNode; from: number };
  /** Counts the loops asked for, so that one overtaken by a later one is dropped. */
  turn: number;
  wait?: ReturnType<typeof setTimeout>;
  /** For a loop that could not be made: makes it, the next time it is wanted. */
  again?: () => void;
}

/** All that is there once something is to be heard. */
interface Engine {
  ctx: AudioContext;
  maker: Maker;
  master: GainNode;
  /** Goes down while the app listens. */
  held: GainNode;
  room: ConvolverNode;
  band: Band;
  recordings?: Recordings;
}

/** How long it stays down after the microphone has been let go, which may be taken up again at once. */
const LINGER = 1200;
/** While a slider moves a sound is not made again and again, but once it rests. */
const REST = 110;
/** A sound that was not there comes in over this many seconds. All at once, the sea would be a wave breaking. */
const ARRIVE = 2;

/** Even to the ear along the strip, which a plain multiplication is not. */
export const gainFor = (id: SoundId, v: number) => v * v * (isInstrument(id) ? 4.2 : 3);

/** The mixing desk: what is playing, how loud, and what it is like. There is one for the whole app, and it goes on from screen to screen. */
export class Desk {
  state: DeskState = { ...readSettings(), playing: false, minutes: 0, ends: null, timeUp: false, problem: null };
  /** How much of the sound is let through now, from 0 to 1. */
  held = 1;

  private engine: Engine | null = null;
  private readonly channels = new Map<SoundId, Channel>();
  private readonly told = new Set<() => void>();
  private resting?: ReturnType<typeof setTimeout>;
  private lingering?: ReturnType<typeof setTimeout>;
  private bell?: ReturnType<typeof setTimeout>;
  private beat?: ReturnType<typeof setInterval>;
  private readonly unhold = onHold(() => this.listen());

  constructor(private readonly parts: DeskParts) {
    this.listen();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.told.add(fn);
    return () => this.told.delete(fn);
  };

  /** Turns one sound up or down. */
  set(id: SoundId, v: number): void {
    const levels = { ...this.state.levels, [id]: v };
    // The instruments make up what they play, and would be in another key than a recording: it is one or the other.
    if (v > 0 && id === "classical") for (const other of INSTRUMENTS) levels[other] = 0;
    if (v > 0 && isInstrument(id)) levels.classical = 0;
    this.mix(levels);
  }

  /** Changes what a sound is like, from 0 to 1. */
  tone(id: SoundId, t: number): void {
    if (this.state.tones[id] === t) return;
    this.change({ tones: { ...this.state.tones, [id]: t } });
    const it = this.channels.get(id);
    if (!it) return;
    if (id === "classical") return this.engine!.recordings!.shade(t);
    clearTimeout(it.wait);
    it.wait = setTimeout(() => (isInstrument(id) ? this.engine!.band.retune(id) : void this.lay(id, it)), REST);
  }

  /** Goes over to a mix. */
  put(mix: Mix): void {
    if (plays(mix.levels)) this.toMood(mix.mood ?? MOODS[0]!.id);
    if (mix.levels.classical) this.toPiece(mix.piece ?? PIECES[0]!.id);
    for (const { id, start } of SOUNDS) if (mix.levels[id]) this.tone(id, mix.tones?.[id] ?? start);
    this.mix({ ...SILENT, ...mix.levels });
  }

  /** To the next key, or, while the recordings play, the next piece. */
  shift(): void {
    const { levels, mood } = this.state;
    if (levels.classical) this.nextPiece();
    else this.toMood(MOODS[(MOODS.findIndex((m) => m.id === mood) + 1) % MOODS.length]!.id);
  }

  save(): void {
    const { levels, tones, mood, piece, mixes } = this.state;
    const loud = SOUNDS.filter(({ id }) => levels[id]);
    const of = (from: Levels) => Object.fromEntries(loud.map(({ id }) => [id, from[id]]));
    this.change({ mixes: [...mixes, { name: nameFor(this.state), levels: of(levels), tones: of(tones), ...(plays(levels) ? { mood } : {}), ...(levels.classical ? { piece } : {}) }] });
  }

  /** Takes a mix away for good. What is playing goes on. */
  remove(mix: Mix): void {
    if (MIXES.includes(mix)) this.change({ gone: [...this.state.gone, mix.name] });
    else this.change({ mixes: this.state.mixes.filter((m) => m !== mix) });
  }

  /** Every sound off, and as it was to begin with. The mixes stay. */
  reset(): void {
    this.mix(SILENT);
    for (const { id, start } of SOUNDS) this.tone(id, start);
    this.toMood(MOODS[0]!.id);
    this.toPiece(PIECES[0]!.id);
  }

  play(): void {
    if (isSilent(this.state.levels)) return;
    const e = this.start();
    clearTimeout(this.resting);
    this.change({ playing: true, timeUp: false, problem: null });
    this.wind();
    for (const { id } of SOUNDS) if (this.state.levels[id]) this.level(id);
    e.ctx.resume().then(() => e.band.conduct(), () => {});
    this.beat ??= setInterval(() => e.band.conduct(), 400);
    this.fade(1, 0.35);
    e.recordings?.hear(this.state.levels.classical > 0);
  }

  /** Dies away, sooner or later, and then lets the loudspeaker rest. */
  pause(slow = 0.18): void {
    clearTimeout(this.bell);
    this.change({ playing: false, ends: null });
    const e = this.engine;
    if (!e) return;
    clearInterval(this.beat);
    delete this.beat;
    this.fade(0, slow);
    if (!this.state.levels.classical) e.recordings?.hear(false);
    // One rest at a time: a second one left standing would stop a sound that has been started again since.
    clearTimeout(this.resting);
    this.resting = setTimeout(() => {
      e.recordings?.hear(false);
      void e.ctx.suspend();
    }, slow * 6000);
  }

  stopAfter(minutes: number): void {
    this.change({ minutes, timeUp: false });
    this.wind();
  }

  /** How strongly a sound is heard at this moment, as against how loud it is set: 0 to 1. */
  heard(id: SoundId, room: Float32Array<ArrayBuffer>): number {
    const it = this.channels.get(id);
    const v = this.state.levels[id];
    if (!it?.ready || !this.state.playing || !v) return 0;
    it.ear.getFloatTimeDomainData(room);
    let sum = 0;
    for (const x of room) sum += x * x;
    return Math.min(1, Math.sqrt(sum / room.length) / (gainFor(id, v) * 0.075));
  }

  /** Whether a sound that is on is still being made. */
  waits = (id: SoundId): boolean => this.state.playing && this.state.levels[id] > 0 && !this.channels.get(id)?.ready;

  close(): void {
    this.unhold();
    for (const t of [this.resting, this.lingering, this.bell]) clearTimeout(t);
    this.channels.forEach((c) => clearTimeout(c.wait));
    clearInterval(this.beat);
    this.engine?.recordings?.close();
    void this.engine?.ctx.suspend();
  }

  private change(patch: Partial<DeskState>): void {
    this.state = { ...this.state, ...patch };
    keepSettings(this.state);
    this.told.forEach((fn) => fn());
  }

  /** Sets every level at once, so that going from one mix to another is not a stop and a start. */
  private mix(levels: Levels): void {
    const was = this.state.levels;
    this.change({ levels });
    if (isSilent(levels)) {
      if (this.engine) for (const { id } of SOUNDS) if (was[id]) this.level(id);
      return this.pause();
    }
    if (!this.state.playing) this.play();
    for (const { id } of SOUNDS) if (was[id] !== levels[id]) this.level(id);
    this.engine!.recordings?.hear(levels.classical > 0);
    this.engine!.band.conduct();
  }

  private level(id: SoundId): void {
    const v = this.state.levels[id];
    const it = v > 0 ? this.channel(id) : this.channels.get(id);
    it?.gain.gain.setTargetAtTime(gainFor(id, v), this.engine!.ctx.currentTime, 0.12);
    // What could not be made is tried again now that it is wanted again, and until that fails nothing is wrong.
    if (v > 0 && it?.again) {
      this.change({ problem: null });
      it.again();
    }
  }

  private toMood(mood: Settings["mood"]): void {
    if (mood === this.state.mood) return;
    this.change({ mood });
    this.engine?.band.compose(mood);
  }

  private nextPiece(): void {
    this.toPiece(PIECES[(PIECES.findIndex((p) => p.id === this.state.piece) + 1) % PIECES.length]!.id);
  }

  private toPiece(piece: string): void {
    this.change({ piece });
    this.engine?.recordings?.to(piece);
  }

  private wind(): void {
    clearTimeout(this.bell);
    const { minutes, playing } = this.state;
    if (!minutes || !playing) return this.change({ ends: null });
    this.change({ ends: Date.now() + minutes * 60_000 });
    this.bell = setTimeout(() => {
      this.pause(3);
      this.change({ timeUp: true });
    }, minutes * 60_000);
  }

  private fail(id: SoundId): void {
    this.change({ problem: t("{0} could not be played.", SOUNDS.find((s) => s.id === id)!.name) });
  }

  /** Down at once when the app listens, and back up, slowly, when it has done. */
  private listen(): void {
    clearTimeout(this.lingering);
    if (isHeld()) this.hold(0, 0.08);
    else if (this.held < 1) this.lingering = setTimeout(() => this.hold(1, 0.7), LINGER);
  }

  private hold(to: number, slow: number): void {
    this.held = to;
    if (this.engine) this.engine.held.gain.setTargetAtTime(to, this.engine.ctx.currentTime, slow);
  }

  private fade(to: number, slow: number): void {
    const { master, ctx } = this.engine!;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(to, ctx.currentTime, slow);
  }

  private buffer = ({ rate, ch }: Made): AudioBuffer => {
    const b = this.engine!.ctx.createBuffer(ch.length, ch[0]!.length, rate);
    ch.forEach((x, i) => b.copyToChannel(x, i));
    return b;
  };

  private start(): Engine {
    if (this.engine) return this.engine;
    const ctx = this.parts.context();
    const maker = this.parts.maker();
    const master = ctx.createGain();
    master.gain.value = 0;
    const held = ctx.createGain();
    held.gain.value = this.held;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -8;
    limit.ratio.value = 12;
    limit.attack.value = 0.004;
    limit.release.value = 0.25;
    // Last of all, a gentle rounding of whatever would still stand too high: nothing leaves here above 0.95.
    const end = ctx.createWaveShaper();
    end.curve = Float32Array.from({ length: 4097 }, (_, i) => {
      const x = i / 2048 - 1;
      const a = Math.abs(x);
      return a < 0.6 ? x : Math.sign(x) * (0.6 + 0.35 * Math.tanh((a - 0.6) / 0.35));
    });
    master.connect(limit).connect(end).connect(held).connect(ctx.destination);
    // The instruments are in a room, whose answer is mixed in under them.
    const room = ctx.createConvolver();
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    room.connect(wet).connect(master);
    const band = new Band(ctx, maker, this.buffer, () => this.state, (id) => this.fail(id), this.state.mood);
    this.engine = { ctx, maker, master, held, room, band };
    // Without it the instruments sound drier, and nothing is lost that the reader would need telling of.
    maker.room().then((r) => (room.buffer = this.buffer(r)), () => {});
    return this.engine;
  }

  /** A sound's own channel, made the first time it is wanted. */
  private channel(id: SoundId): Channel {
    const there = this.channels.get(id);
    if (there) return there;
    const e = this.engine!;
    const gain = e.ctx.createGain();
    gain.gain.value = 0;
    const ear = e.ctx.createAnalyser();
    ear.fftSize = 1024;
    gain.connect(ear);
    ear.connect(e.master);
    const it: Channel = { gain, ear, ready: isInstrument(id), turn: 0 };
    this.channels.set(id, it);
    if (isInstrument(id)) {
      ear.connect(e.room);
      e.band.seat(id, gain);
    } else if (id === "classical") {
      e.recordings = new Recordings(e.ctx, this.parts.recording(), gain, this.state.piece, this.state.tones.classical, {
        playing: () => (it.ready = true),
        ended: () => this.nextPiece(),
        failed: () => this.fail("classical"),
      });
    } else void this.lay(id, it);
    return it;
  }

  /** Makes a loop as it is wanted now, and goes over to it from the one before at the same place in it. */
  private async lay(id: BedId, it: Channel): Promise<void> {
    const { ctx, maker } = this.engine!;
    const turn = ++it.turn;
    delete it.again;
    let made: Made;
    try {
      made = await maker.bed(id, this.state.tones[id]);
    } catch {
      if (turn === it.turn) it.again = () => void this.lay(id, it);
      return this.fail(id);
    }
    if (turn !== it.turn) return;
    const now = ctx.currentTime;
    const was = it.loop;
    const source = ctx.createBufferSource();
    source.buffer = this.buffer(made);
    source.loop = true;
    // Coming in and going out are two gains, since the next change may begin while this one is still coming in.
    const come = ctx.createGain();
    const away = ctx.createGain();
    source.connect(come).connect(away).connect(it.gain);
    source.start(now, was ? (now - was.from) % source.buffer.duration : 0);
    it.loop = { source, away, from: was ? was.from : now };
    const up = Float32Array.from({ length: 32 }, (_, i) => Math.sin(((i / 31) * Math.PI) / 2));
    if (was) {
      come.gain.setValueCurveAtTime(up, now, 0.8);
      was.away.gain.setValueCurveAtTime(up.slice().reverse(), now, 0.8);
      was.source.stop(now + 0.85);
    } else come.gain.setValueCurveAtTime(up, now, ARRIVE);
    it.ready = true;
  }
}

let theOne: Desk | null = null;

/** The app's one desk. Nothing is opened or made until a sound is turned up. */
export const appDesk = (): Desk =>
  (theOne ??= new Desk({
    // At the rate the sounds are made at, whatever the loudspeaker runs at: a room will not take any other.
    context: () => new AudioContext({ sampleRate: RATE }),
    maker: createMaker,
    recording: () => new Audio(),
  }));
