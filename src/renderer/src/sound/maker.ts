import type { BedId, InstrumentId } from "./mixes";

/** A sound that has been made: its channels, and how many samples of them make a second. */
export interface Made {
  rate: number;
  ch: Float32Array<ArrayBuffer>[];
}

export interface Maker {
  bed(name: BedId, tone: number): Promise<Made>;
  note(name: InstrumentId, midi: number, tone: number): Promise<Made>;
  room(): Promise<Made>;
}

type Want = { kind: "bed"; name: BedId; tone: number } | { kind: "note"; name: InstrumentId; midi: number; tone: number } | { kind: "room" };
export type Asked = { id: number; want: Want };
export type Answered = { id: number; made: Made } | { id: number; wrong: string };

export function createMaker(): Maker {
  const waiting = new Map<number, { done: (made: Made) => void; failed: (e: Error) => void }>();
  // Two, so that a sound asked for while a slow one is being made need not wait for it.
  const hands = [0, 1].map(() => {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<Answered>) => {
      const who = waiting.get(data.id);
      waiting.delete(data.id);
      if ("made" in data) who?.done(data.made);
      else who?.failed(new Error(data.wrong));
    };
    // It could not even be started: nobody will be answered.
    w.onerror = () => {
      waiting.forEach((who) => who.failed(new Error("The sound maker stopped.")));
      waiting.clear();
    };
    return w;
  });
  let next = 0;
  const ask = (want: Want) =>
    new Promise<Made>((done, failed) => {
      const id = next++;
      waiting.set(id, { done, failed });
      hands[id % 2]!.postMessage({ id, want } satisfies Asked);
    });
  return {
    bed: (name, tone) => ask({ kind: "bed", name, tone }),
    note: (name, midi, tone) => ask({ kind: "note", name, midi, tone }),
    room: () => ask({ kind: "room" }),
  };
}
