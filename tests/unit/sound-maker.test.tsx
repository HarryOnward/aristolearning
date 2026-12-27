// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMaker, cut, type Asked } from "../../src/renderer/src/sound/maker";
import { LOOPS, RATE } from "../../src/renderer/src/sound/synth.js";

/** In place of the two that make the sounds: they keep what they were asked, and answer at once with a second of silence. */
class Hand {
  static all: Hand[] = [];
  asked: Asked[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor() {
    Hand.all.push(this);
  }
  postMessage(m: Asked) {
    this.asked.push(m);
    queueMicrotask(() => this.onmessage?.({ data: { id: m.id, made: { rate: RATE, ch: [new Float32Array(RATE), new Float32Array(RATE)] } } }));
  }
}
const asked = () => Hand.all.flatMap((h) => h.asked).sort((a, b) => a.id - b.id).map((a) => a.want);

/** A file as it comes out of a decoder: each sample says where in the file it is. */
const decoded = (seconds: number, sides = 2) => {
  const x = Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => i);
  return { sampleRate: RATE, numberOfChannels: sides, length: x.length, getChannelData: (side: number) => (side ? x.map((v) => -v) : x) };
};
const { lead, seconds } = LOOPS.rain;
let fetched: ReturnType<typeof vi.fn>;
let decode: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Hand.all = [];
  fetched = vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) }));
  decode = vi.fn(async () => decoded(lead + seconds + lead));
  vi.stubGlobal("Worker", Hand);
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("OfflineAudioContext", class { decodeAudioData = decode; });
});
afterEach(() => vi.unstubAllGlobals());

describe("what makes the sounds", () => {
  it("reads the rain's recording from the app's own file once, and gives the loop out of it along whenever rain is asked for", async () => {
    const maker = createMaker();
    await maker.bed("rain", 0.5);
    await maker.bed("rain", 0.1);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(String(fetched.mock.calls[0]![0])).toMatch(/rain\.m4a/);
    expect(decode).toHaveBeenCalledTimes(1);
    const wants = asked();
    expect(wants.map((w) => w.kind === "bed" && [w.name, w.tone])).toEqual([["rain", 0.5], ["rain", 0.1]]);
    for (const w of wants) {
      const from = w.kind === "bed" ? w.from! : undefined;
      expect(from!.rate).toBe(RATE);
      expect(from!.ch.map((x) => x.length)).toEqual([seconds * RATE, seconds * RATE]);
      // The loop begins after the little of its end that comes before it in the file.
      expect(from!.ch[0]![0]).toBe(lead * RATE);
      expect(from!.ch[1]![0]).toBe(-lead * RATE);
    }
  });

  it("gives nothing along for a sound that is worked out, and reads no file for it", async () => {
    await createMaker().bed("sea", 0.5);
    expect(asked()).toEqual([{ kind: "bed", name: "sea", tone: 0.5 }]);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("says that the rain could not be made when its file cannot be read, and reads it again the next time", async () => {
    const maker = createMaker();
    fetched.mockResolvedValueOnce({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
    await expect(maker.bed("rain", 0.5)).rejects.toThrow();
    expect(asked()).toEqual([]);
    await maker.bed("rain", 0.5);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(asked()).toHaveLength(1);
  });

  it("refuses a file that is shorter than its loop, which would be played with a gap", async () => {
    decode.mockResolvedValueOnce(decoded(lead + seconds - 0.01));
    await expect(createMaker().bed("rain", 0.5)).rejects.toThrow(/shorter/);
  });
});

describe("a loop cut out of its file", () => {
  it("is as long as it is said to be, from where it is said to begin, whatever comes after it", () => {
    const file = { rate: 1000, ch: [Float32Array.from({ length: 5000 }, (_, i) => i), Float32Array.from({ length: 5000 }, (_, i) => 2 * i)] };
    const { rate, ch } = cut(file, { lead: 0.5, seconds: 3 });
    expect(rate).toBe(1000);
    expect(ch.map((x) => [x.length, x[0], x.at(-1)])).toEqual([[3000, 500, 3499], [3000, 1000, 6998]]);
  });

  it("has two sides though it was recorded with one", () => {
    const { ch } = cut({ rate: 1000, ch: [Float32Array.from({ length: 4000 }, (_, i) => i)] }, { lead: 0.5, seconds: 3 });
    expect(ch).toHaveLength(2);
    expect(ch[1]![0]).toBe(500);
    expect(ch[1]).not.toBe(ch[0]);
  });
});
