/** Finding where an utterance begins and ends in the sound a microphone gives, so nobody has to press a button. */

export const RATE = 16_000;
/** Sound is judged 20 ms at a time. */
const FRAME = 320;
const frames = (ms: number) => Math.round((ms / 1000) * RATE) / FRAME;

/** Speech has begun when this much of the last quarter second was voiced; less is a click or a knock. */
const START_WINDOW = frames(240);
const START_VOICED = frames(160);
/** Quiet kept before and after what was said. */
const MARGIN = frames(300);
/** How long the speaker must be quiet before they are taken to have finished: long enough to pause for thought mid-sentence. */
const QUIET = frames(1500);
/** An utterance is handed over at this length even if the speaker has not stopped. */
const LIMIT = frames(90_000);
/** The room's level is taken from the first moments, and never trusted to be louder than this. */
const SETTLE = frames(300);
const LOUDEST_ROOM = 0.02;
const LOUDEST_FLOOR = 0.05;
/** A frame is voiced when it is this many times louder than the room, and never when it is fainter than `FAINTEST`. */
const OVER_ROOM = 2.5;
const FAINTEST = 0.008;

function loudness(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i]! * frame[i]!;
  return Math.sqrt(sum / frame.length);
}

export class Endpointer {
  private rest = new Float32Array(0);
  /** The room's own level. It falls at once to anything quieter and creeps up towards anything steady, so a fan that comes on stops counting as a voice within seconds, while the gaps in real speech keep pulling it back down. */
  private floor: number | null = null;
  private settling: number[] = [];
  private recent: { frame: Float32Array; voiced: boolean }[] = [];
  private kept: Float32Array[] | null = null;
  private quiet = 0;

  constructor(private readonly on: { onUtterance: (samples: Float32Array) => void; onSpeaking?: (speaking: boolean) => void }) {}

  /** Takes the next piece of sound, of any length, at 16 kHz. */
  feed(chunk: Float32Array): void {
    const all = new Float32Array(this.rest.length + chunk.length);
    all.set(this.rest);
    all.set(chunk, this.rest.length);
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) this.frame(all.slice(at, at + FRAME));
    this.rest = all.slice(at);
  }

  /** Hands over an utterance in progress as it is: the speaker will not be heard further. */
  flush(): void {
    if (this.kept) this.hand();
  }

  private frame(frame: Float32Array): void {
    const level = loudness(frame);
    if (this.floor === null) {
      this.settling.push(level);
      if (this.settling.length >= SETTLE) this.floor = Math.min(LOUDEST_ROOM, [...this.settling].sort((a, b) => a - b)[Math.floor(this.settling.length / 2)]!);
    } else {
      this.floor = level < this.floor ? (level + this.floor) / 2 : Math.min(LOUDEST_FLOOR, this.floor * 1.002);
    }
    const voiced = level > Math.max(FAINTEST, (this.floor ?? LOUDEST_ROOM) * OVER_ROOM);

    if (this.kept === null) {
      this.recent.push({ frame, voiced });
      if (this.recent.length > START_WINDOW + MARGIN) this.recent.shift();
      if (this.recent.slice(-START_WINDOW).filter((f) => f.voiced).length < START_VOICED) return;
      this.kept = this.recent.map((f) => f.frame);
      this.recent = [];
      this.quiet = 0;
      this.on.onSpeaking?.(true);
      return;
    }

    this.kept.push(frame);
    this.quiet = voiced ? 0 : this.quiet + 1;
    if (this.quiet < QUIET && this.kept.length < LIMIT) return;
    this.hand();
  }

  private hand(): void {
    const said = this.kept!.slice(0, this.kept!.length - Math.max(0, this.quiet - MARGIN));
    this.kept = null;
    this.quiet = 0;
    const samples = new Float32Array(said.length * FRAME);
    said.forEach((f, i) => samples.set(f, i * FRAME));
    this.on.onSpeaking?.(false);
    this.on.onUtterance(samples);
  }
}
