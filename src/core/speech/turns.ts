/** Something to recognise. */
export interface Turn {
  /** It is a look at a recording that is still being made: nobody waits for it. */
  sofar: boolean;
  run(): Promise<void>;
  /** Asked of one that is in the way of what the reader waits for: to end as soon as it can, with whatever it has. */
  hurry(): void;
}

/**
 * Recognitions take turns, for the model hears one thing at a time. What the reader waits for goes before a look at what
 * is still being said, and hurries the look that is in its way.
 */
export class Turns {
  private readonly waiting: Turn[] = [];
  private now: Turn | null = null;

  take(turn: Turn): void {
    this.waiting.push(turn);
    if (!turn.sofar && this.now?.sofar) this.now.hurry();
    this.next();
  }

  private next(): void {
    if (this.now) return;
    const [turn] = this.waiting.splice(Math.max(0, this.waiting.findIndex((one) => !one.sofar)), 1);
    if (!turn) return;
    this.now = turn;
    const done = () => {
      this.now = null;
      this.next();
    };
    void turn.run().then(done, done);
  }
}
