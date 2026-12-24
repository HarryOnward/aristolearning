import { Endpointer } from "./endpoint";

/** Where it is: waiting for the reader, hearing them, writing down what they said, or the listener thinking it over. */
export type TellState = "listening" | "hearing" | "writing" | "wondering";

export interface TellDeps {
  transcribe(samples: Float32Array): Promise<string>;
  /** Keeps what the reader said. */
  tell(text: string): Promise<void>;
  /** Has the listener think over what has been said. What it asks, if anything, is shown to the reader. */
  wonder(): Promise<unknown>;
  /** The reader goes on: what the listener is thinking over is dropped. */
  unwonder(): void;
  onState(state: TellState): void;
  onProblem(message: string | null): void;
}

const NOTHING_HEARD = "No speech was heard.";
const TOO_SHORT = /^That was too short/;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * A reader explaining something aloud. They have the floor: they are heard while what they said before is written
 * down, and while the listener thinks. The app itself says nothing aloud: what the listener asks is there to be read.
 */
export class Telling {
  private readonly ear: Endpointer;
  /** What is still to be written down, in the order it was said. */
  private writing: Promise<void> = Promise.resolve();
  private unwritten = 0;
  private speaking = false;
  private wondering = false;
  /** Something has been kept that the listener has not thought over. */
  private news = false;
  /** Counts the listener's thoughts, so that one that was dropped is recognised. */
  private thought = 0;
  private over = false;
  private shown: TellState | null = null;

  constructor(private readonly deps: TellDeps) {
    this.ear = new Endpointer({
      onSpeaking: (speaking) => {
        this.speaking = speaking;
        // What ends is handed over next, and that is what is shown.
        if (!speaking) return;
        deps.onProblem(null);
        this.drop();
        this.show();
      },
      onUtterance: (samples) => {
        this.unwritten++;
        this.writing = this.writing.then(() => this.write(samples));
        this.show();
      },
    });
    this.show();
  }

  /** Takes the next piece of sound from the microphone. */
  hear(chunk: Float32Array): void {
    if (!this.over) this.ear.feed(chunk);
  }

  /** Stops hearing. Resolves when all that was said, to the last word, has been written down and kept. */
  end(): Promise<void> {
    if (!this.over) {
      this.drop();
      this.over = true;
      this.ear.flush();
    }
    return this.writing;
  }

  private show(): void {
    const state: TellState = this.speaking ? "hearing" : this.unwritten > 0 ? "writing" : this.wondering ? "wondering" : "listening";
    if (this.over || state === this.shown) return;
    this.shown = state;
    this.deps.onState(state);
  }

  private drop(): void {
    if (!this.wondering) return;
    this.thought++;
    this.wondering = false;
    this.news = true;
    this.deps.unwonder();
  }

  private async write(samples: Float32Array): Promise<void> {
    try {
      const text = (await this.deps.transcribe(samples)).trim();
      if (text) {
        await this.deps.tell(text);
        this.news = true;
      }
    } catch (e) {
      // A cough, a door, a breath: sound, but nothing said. Not worth a word to the reader.
      // Nor is what was only just begun when the reader stopped: they can be told to speak longer only while they speak.
      if (message(e) !== NOTHING_HEARD && !(this.over && TOO_SHORT.test(message(e)))) this.deps.onProblem(message(e));
    }
    this.unwritten--;
    if (this.news && this.unwritten === 0 && !this.speaking && !this.over) void this.wonder();
    this.show();
  }

  private async wonder(): Promise<void> {
    const mine = ++this.thought;
    this.wondering = true;
    this.news = false;
    try {
      await this.deps.wonder();
    } catch (e) {
      if (mine === this.thought && !this.over) this.deps.onProblem(message(e));
    }
    if (mine !== this.thought || this.over) return;
    this.wondering = false;
    this.show();
  }
}
