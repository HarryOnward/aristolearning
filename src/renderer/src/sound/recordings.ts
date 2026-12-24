import { PIECES } from "./mixes";

/** The breath between two pieces, as there would be in a room. */
const BREATH = 2500;

/** The recordings, one after another, through a wall as thick as the reader has made it. */
export class Recordings {
  private readonly wall: BiquadFilterNode;
  private readonly hand: GainNode;
  private piece: string;
  private wait?: ReturnType<typeof setTimeout>;
  private heard = false;

  constructor(
    private readonly ctx: AudioContext,
    private readonly audio: HTMLAudioElement,
    out: AudioNode,
    piece: string,
    tone: number,
    on: { playing: () => void; ended: () => void; failed: () => void },
  ) {
    this.wall = ctx.createBiquadFilter();
    this.wall.type = "lowpass";
    this.wall.Q.value = 0.5;
    this.hand = ctx.createGain();
    ctx.createMediaElementSource(audio).connect(this.wall).connect(this.hand).connect(out);
    audio.onplaying = on.playing;
    audio.onerror = on.failed;
    audio.onended = () => (this.wait = setTimeout(on.ended, BREATH));
    this.piece = piece;
    this.shade(tone);
    this.load();
  }

  /** From further away, the walls keep the high notes. */
  shade(tone: number): void {
    this.wall.frequency.setTargetAtTime(350 * (20000 / 350) ** tone, this.ctx.currentTime, 0.08);
  }

  /** Goes to a piece. What is playing goes down first. */
  to(piece: string): void {
    if (piece === this.piece) return;
    this.piece = piece;
    clearTimeout(this.wait);
    this.hand.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    this.wait = setTimeout(() => this.load(), this.audio.paused ? 0 : 350);
  }

  /** Runs only while it can be heard, so that a piece goes on from where it was left. */
  hear(on: boolean): void {
    this.heard = on;
    if (!on) this.audio.pause();
    // A play cut short by a pause, or by another piece, is refused; a file that cannot be read is told of by `onerror`.
    else if (!this.audio.ended) this.audio.play().catch(() => {});
  }

  close(): void {
    clearTimeout(this.wait);
    this.audio.pause();
  }

  private load(): void {
    this.audio.src = PIECES.find((p) => p.id === this.piece)!.url;
    this.hand.gain.cancelScheduledValues(0);
    this.hand.gain.setTargetAtTime(1, this.ctx.currentTime, 0.05);
    if (this.heard) this.hear(true);
  }
}
