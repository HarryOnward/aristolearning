import type { BedId, InstrumentId, MoodId } from "./mixes";

type Samples = Float32Array<ArrayBuffer>;

export const RATE: 44100;
export const moods: MoodId[];
/** The frequency of a note, which is numbered as MIDI does: 69 is the A at 440 Hz. */
export function pitch(midi: number): number;
/** How loud it is to the ear, in decibels. */
export function loudness(ch: Samples[], rate: number): number;
/** The sounds that are recordings, and where each loop lies in its file: after `lead` seconds, for `seconds`. */
export const LOOPS: { rain: { lead: number; seconds: number } };
export type LoopId = keyof typeof LOOPS;
/** One loop that is worked out, as its two sides. `tone`, from 0 to 1, is what it is like. */
export function bed(name: Exclude<BedId, LoopId>, tone?: number, seed?: number): { rate: number; ch: [Samples, Samples] };
/** One loop that is a recording, as its two sides, made of the loop cut out of its file. In the middle of its slider it is the recording itself. */
export function recorded(name: LoopId, from: { rate: number; ch: Samples[] }, tone?: number): { rate: number; ch: [Samples, Samples] };
/** One note of an instrument. */
export function note(kind: InstrumentId, midi: number, tone?: number): Samples;
/** A room's answer to a single clap, left and right. */
export function room(seed?: number): Samples[];

/** A note in a bar: when, in seconds from its beginning, which, how strongly, and, for a bow, how long. */
export interface ScoreNote {
  at: number;
  midi: number;
  hard: number;
  long: number;
}
export interface Score {
  part(kind: InstrumentId, bar: number): ScoreNote[];
  /** A low note of the bar's chord. */
  low(bar: number): number;
  /** How long a bar is, in seconds. */
  bar: number;
}
export function score(seed: number, mood?: MoodId): Score;
