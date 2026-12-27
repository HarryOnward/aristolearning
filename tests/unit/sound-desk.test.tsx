// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Desk } from "../../src/renderer/src/sound/desk";
import type { Maker } from "../../src/renderer/src/sound/maker";
import { MIXES, PIECES } from "../../src/renderer/src/sound/mixes";
import { hold } from "../../src/renderer/src/sound/quiet";
import { FakeContext, FakeRecording } from "./helpers/fake-audio";

let context: FakeContext;
let contexts: number;
let recording: FakeRecording;
let maker: Record<"bed" | "note" | "room", ReturnType<typeof vi.fn>>;
const desks: Desk[] = [];

function desk() {
  const d = new Desk({
    context: () => (contexts++, context as unknown as AudioContext),
    maker: () => maker as unknown as Maker,
    recording: () => recording as unknown as HTMLAudioElement,
  });
  desks.push(d);
  return d;
}
const on = (d: Desk) => Object.fromEntries(Object.entries(d.state.levels).filter(([, v]) => v > 0));
const trio = MIXES.find((m) => m.name === "Trio")!;
const rainy = MIXES.find((m) => m.name === "Rainy window")!;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  context = new FakeContext();
  contexts = 0;
  recording = new FakeRecording();
  const sound = async () => ({ rate: 44100, ch: [new Float32Array(44100), new Float32Array(44100)] });
  maker = { bed: vi.fn(sound), note: vi.fn(sound), room: vi.fn(sound) };
});
afterEach(() => {
  desks.splice(0).forEach((d) => d.close());
  vi.useRealTimers();
});

describe("the background sound", () => {
  it("is silent, and touches no loudspeaker, until a sound is turned up", () => {
    const d = desk();
    expect(d.state.playing).toBe(false);
    d.play();
    expect(contexts).toBe(0);
    d.set("rain", 0.5);
    expect(contexts).toBe(1);
    expect(d.state.playing).toBe(true);
    expect(maker.bed).toHaveBeenCalledWith("rain", 0.5);
  });

  it("stops when the last sound is turned down, and rests the loudspeaker a moment later", async () => {
    const d = desk();
    d.set("rain", 0.5);
    await vi.advanceTimersByTimeAsync(100);
    expect(context.state).toBe("running");
    d.set("rain", 0);
    expect(d.state.playing).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(context.state).toBe("suspended");
  });

  it("does not rest the loudspeaker when it was started again meanwhile", async () => {
    const d = desk();
    d.set("rain", 0.5);
    d.pause();
    d.pause();
    d.play();
    await vi.advanceTimersByTimeAsync(5000);
    expect(context.state).toBe("running");
  });

  it("plays either the recordings or the instruments, since they would be in different keys", () => {
    const d = desk();
    d.put(trio);
    d.set("rain", 0.3);
    d.set("classical", 0.6);
    expect(on(d)).toEqual({ rain: 0.3, classical: 0.6 });
    expect(recording.paused).toBe(false);
    d.set("cello", 0.4);
    expect(on(d)).toEqual({ rain: 0.3, cello: 0.4 });
    expect(recording.paused).toBe(true);
  });

  it("goes from one mix to another without a stop between", () => {
    const d = desk();
    d.put(trio);
    const playing: boolean[] = [];
    d.subscribe(() => playing.push(d.state.playing));
    d.put(rainy);
    expect(on(d)).toEqual(rainy.levels);
    expect(playing).not.toContain(false);
  });

  it("shifts the instruments to another key, and the recordings to another piece", async () => {
    const d = desk();
    d.put(trio);
    expect(d.state.mood).toBe("daylight");
    d.shift();
    expect(d.state.mood).toBe("night");
    d.set("classical", 0.5);
    d.shift();
    expect(d.state).toMatchObject({ mood: "night", piece: PIECES[1]!.id });
    await vi.advanceTimersByTimeAsync(500);
    expect(recording.src).toContain(PIECES[1]!.id);
  });

  it("goes on to the next piece when one has ended, and round to the first after the last", async () => {
    const d = desk();
    d.set("classical", 0.5);
    for (const { id } of [...PIECES.slice(1), PIECES[0]!]) {
      recording.onended!();
      await vi.advanceTimersByTimeAsync(3000);
      expect(d.state.piece).toBe(id);
    }
  });

  it("leaves the key alone when a piece ends just before the recordings are turned off", async () => {
    const d = desk();
    d.set("classical", 0.5);
    recording.onended!();
    d.set("guitar", 0.5);
    await vi.advanceTimersByTimeAsync(3000);
    expect(d.state.mood).toBe("daylight");
  });

  it("lets a sound that is turned up come in over a moment, and not all at once", async () => {
    const d = desk();
    d.set("sea", 0.5);
    await vi.advanceTimersByTimeAsync(0);
    const [loop] = context.sources;
    expect(loop!.started).toBe(true);
    // The first gain it goes through is the one it comes in by.
    const [come] = loop!.next;
    expect(come!.gain.curves).toHaveLength(1);
    expect(come!.gain.curves[0]).toMatchObject({ from: 0, to: 1 });
    expect(come!.gain.curves[0]!.over).toBeGreaterThanOrEqual(1.5);
  });

  it("makes a sound afresh once its slider has come to rest", async () => {
    const d = desk();
    d.set("rain", 0.5);
    for (const t of [0.6, 0.7, 0.8]) d.tone("rain", t);
    await vi.advanceTimersByTimeAsync(300);
    expect(maker.bed.mock.calls).toEqual([["rain", 0.5], ["rain", 0.8]]);
  });

  it("is as it was left when the app is opened again, but does not start by itself", async () => {
    const before = desk();
    before.put(trio);
    before.shift();
    before.tone("guitar", 1);
    before.save();
    const d = desk();
    expect(d.state).toMatchObject({ playing: false, mood: "night", levels: before.state.levels, tones: before.state.tones, mixes: before.state.mixes });
    expect(contexts).toBe(1);
    d.play();
    await vi.advanceTimersByTimeAsync(3000);
    expect(new Set(maker.note.mock.calls.map(([kind]) => kind))).toEqual(new Set(["guitar", "piano", "cello"]));
  });

  it("is silent while the microphone listens, and comes back a little afterwards", async () => {
    const d = desk();
    d.set("rain", 0.5);
    const heard = hold();
    expect(d.held).toBe(0);
    heard();
    // It does not come up between two things said one after the other.
    await vi.advanceTimersByTimeAsync(500);
    expect(d.held).toBeLessThan(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(d.held).toBe(1);
  });

  it("stops when the time that was set is up, counted from when it started playing", async () => {
    const d = desk();
    d.stopAfter(25);
    expect(d.state.ends).toBeNull();
    d.set("sea", 0.5);
    await vi.advanceTimersByTimeAsync(24 * 60_000);
    expect(d.state.playing).toBe(true);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(d.state).toMatchObject({ playing: false, ends: null, timeUp: true });
    d.play();
    expect(d.state).toMatchObject({ playing: true, timeUp: false });
  });

  it("says so when a sound cannot be made", async () => {
    maker.bed.mockRejectedValue(new Error("worker gone"));
    const d = desk();
    d.set("rain", 0.5);
    await vi.advanceTimersByTimeAsync(10);
    expect(d.state.problem).toBe("Rain could not be played.");
  });

  it("tries a sound again that could not be made, once it is turned up again, and no longer says that it could not be played", async () => {
    maker.bed.mockRejectedValueOnce(new Error("its file could not be read"));
    const d = desk();
    d.set("rain", 0.5);
    await vi.advanceTimersByTimeAsync(10);
    expect(d.state.problem).toBe("Rain could not be played.");
    expect(context.sources).toHaveLength(0);
    d.set("rain", 0.6);
    expect(d.state.problem).toBeNull();
    await vi.advanceTimersByTimeAsync(10);
    expect(maker.bed).toHaveBeenCalledTimes(2);
    expect(context.sources.map((s) => s.started)).toEqual([true]);
    expect(d.state.problem).toBeNull();
    // It is there now, and is not made once more for being turned further up.
    d.set("rain", 0.7);
    await vi.advanceTimersByTimeAsync(10);
    expect(maker.bed).toHaveBeenCalledTimes(2);
  });

  it("tries a sound again that could not be made, once the sound is played again", async () => {
    maker.bed.mockRejectedValueOnce(new Error("its file could not be read"));
    const d = desk();
    d.set("rain", 0.5);
    await vi.advanceTimersByTimeAsync(10);
    d.pause();
    d.play();
    await vi.advanceTimersByTimeAsync(10);
    expect(maker.bed).toHaveBeenCalledTimes(2);
    expect(context.sources.map((s) => s.started)).toEqual([true]);
    expect(d.state.problem).toBeNull();
  });

  it("goes on saying that a sound could not be played while it still cannot be made", async () => {
    maker.bed.mockRejectedValue(new Error("its file could not be read"));
    const d = desk();
    d.set("rain", 0.5);
    await vi.advanceTimersByTimeAsync(10);
    d.set("rain", 0.6);
    await vi.advanceTimersByTimeAsync(10);
    expect(maker.bed).toHaveBeenCalledTimes(2);
    expect(d.state.problem).toBe("Rain could not be played.");
  });

  it("says so when a recording cannot be read", () => {
    const d = desk();
    d.set("classical", 0.5);
    recording.onerror!();
    expect(d.state.problem).toBe("Classical could not be played.");
  });
});
