import { SAMPLE_RATE, SILENCE, joined, loudest, pieces } from "../../shared/speech";

/** A recording that is still being made is made out a stretch of this length at a time, so that the reader's latest words do not wait on all they said before. */
export const LIVE = 15 * SAMPLE_RATE;
/** So much more must have been said before it is made out again. */
const MORE = SAMPLE_RATE;

/**
 * What can be made out of a recording while it is still being made. It is handed the microphone's sound as it comes, asks
 * `recognise` for the words, never two things at once, and tells what it has so far. A stretch that is over is heard once more,
 * whole, and then left as it is: only the words of the one being spoken change.
 *
 * It is for the reader to see as they speak. The words they are given at the end are made out of the finished recording, anew.
 */
export class Hearing {
  private sound = new Float32Array(2 * LIVE);
  private length = 0;
  /** How much there was when it was last asked about. */
  private asked = 0;
  /** Where the first of what was said since then begins; null while nothing has been. */
  private since: number | null = null;
  private busy = false;
  private over = false;
  /** The words of the stretches that are over. */
  private readonly settled: string[] = [];

  constructor(
    private readonly recognise: (samples: Float32Array) => Promise<string>,
    private readonly tell: (text: string) => void,
  ) {}

  hear(chunk: Float32Array): void {
    if (this.over) return;
    if (this.length + chunk.length > this.sound.length) {
      const longer = new Float32Array(2 * this.sound.length);
      longer.set(this.sound.subarray(0, this.length));
      this.sound = longer;
    }
    this.sound.set(chunk, this.length);
    if (this.since === null && loudest(chunk) >= SILENCE) this.since = this.length;
    this.length += chunk.length;
    if (!this.busy && this.due()) void this.ask();
  }

  /** Nothing more is told: the reader has done speaking, or thrown the recording away. */
  stop(): void {
    this.over = true;
  }

  /** There is a second more of it since something new was said, and since it was last asked about. */
  private due(): boolean {
    return this.since !== null && this.length - Math.max(this.asked, this.since) >= MORE;
  }

  private async ask(): Promise<void> {
    this.busy = true;
    try {
      while (!this.over && this.due()) {
        this.asked = this.length;
        this.since = null;
        const all = this.sound.subarray(0, this.length);
        const cut = pieces(all, LIVE);
        for (const { from, to } of cut.slice(this.settled.length, -1)) {
          const text = await this.recognise(all.slice(from, to));
          if (this.over) return;
          this.settled.push(text);
        }
        const last = cut.at(-1)!;
        const text = await this.recognise(all.slice(last.from, last.to));
        if (this.over) return;
        this.tell(joined([...this.settled, text]));
      }
    } catch {
      // It was only for show. Whatever is wrong is said when the finished recording is made out.
      this.over = true;
    } finally {
      this.busy = false;
    }
  }
}
