import rain from "./loops/rain.m4a?url";
import type { BedId, InstrumentId } from "./mixes";
import { LOOPS, RATE, type LoopId } from "./synth.js";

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

/** A sound that is a recording is made of its loop, which is given along. */
type Want =
  | { kind: "bed"; name: Exclude<BedId, LoopId>; tone: number; from?: undefined }
  | { kind: "bed"; name: LoopId; tone: number; from: Made }
  | { kind: "note"; name: InstrumentId; midi: number; tone: number }
  | { kind: "room" };
export type Asked = { id: number; want: Want };
export type Answered = { id: number; made: Made } | { id: number; wrong: string };

/** The files of the sounds that are recordings. Each is a loop that comes round, from someone who has given up every right in it (CC0); scripts/make-rain.mjs says whose the rain is. */
const FILES: Record<LoopId, string> = { rain };
const isLoop = (name: BedId): name is LoopId => name in LOOPS;

/** The bytes of a file that came with the app. */
const bytes = (url: string): Promise<ArrayBuffer> => fetch(url).then((got) => (got.ok ? got.arrayBuffer() : Promise.reject(new Error(`${url} could not be read: ${got.status}`))));

/** A loop out of its file as it was decoded: `seconds` of it from `lead` on, with two sides even if it was recorded with one. */
export function cut(file: Made, { lead, seconds }: { lead: number; seconds: number }): Made {
  const from = Math.round(lead * file.rate), n = Math.round(seconds * file.rate);
  // Played all the same, it would have a gap each time it came round.
  if (file.ch[0]!.length < from + n) throw new Error("The recording is shorter than its loop.");
  return { rate: file.rate, ch: [file.ch[0]!, file.ch[1] ?? file.ch[0]!].map((x) => x.slice(from, from + n)) };
}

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
  // Each recording is read once, the first time it is wanted, and decoded at the rate the sounds are made at.
  const read = new Map<LoopId, Promise<Made>>();
  const loop = (name: LoopId): Promise<Made> => {
    const there = read.get(name);
    if (there) return there;
    const it = bytes(FILES[name])
      .then((file) => new OfflineAudioContext(2, 1, RATE).decodeAudioData(file))
      .then((b) => cut({ rate: b.sampleRate, ch: Array.from({ length: b.numberOfChannels }, (_, side) => b.getChannelData(side)) }, LOOPS[name]));
    read.set(name, it);
    // One that could not be read is read again the next time it is wanted.
    it.catch(() => read.delete(name));
    return it;
  };
  return {
    bed: async (name, tone) => ask(isLoop(name) ? { kind: "bed", name, tone, from: await loop(name) } : { kind: "bed", name, tone }),
    note: (name, midi, tone) => ask({ kind: "note", name, midi, tone }),
    room: () => ask({ kind: "room" }),
  };
}
