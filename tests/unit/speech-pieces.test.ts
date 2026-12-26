import { describe, expect, it } from "vitest";
import { joined, pieces } from "../../src/shared/speech";

const RATE = 16_000;
const at = (seconds: number) => Math.round(seconds * RATE);
/** A recording of `seconds` in which someone speaks all the time but in the stretches given (from and to, in seconds), where they are as loud as `there`. */
function recording(seconds: number, pauses: readonly [number, number][] = [], there = 0.001): Float32Array {
  const samples = new Float32Array(at(seconds));
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    // A voice of sorts: a tone that comes and goes several times a second, as syllables do.
    samples[i] = (pauses.some(([from, to]) => t >= from && t < to) ? there : 0.3) * Math.sin(2 * Math.PI * 180 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t));
  }
  return samples;
}
const PAUSES: [number, number][] = [[12, 12.5], [26, 26.6], [40, 40.5], [55, 55.4], [70, 70.5]];

describe("the pieces a recording is heard in", () => {
  it("are the whole of it when it is no longer than the model hears at once", () => {
    expect(pieces(recording(30, PAUSES))).toEqual([{ from: 0, to: at(30) }]);
    expect(pieces(new Float32Array(0))).toEqual([{ from: 0, to: 0 }]);
  });

  it("end where the speaker paused, as late as a piece may end, and leave nothing out", () => {
    const all = pieces(recording(80, PAUSES));
    expect(all.map((p) => p.from)).toEqual([0, ...all.slice(0, -1).map((p) => p.to)]);
    expect(all.at(-1)!.to).toBe(at(80));
    // Each ends in the last pause before its 28th second: at 26, 40 and 55 seconds.
    const ends = all.slice(0, -1).map((p) => p.to / RATE);
    expect(ends).toHaveLength(3);
    for (const [i, [from, to]] of [PAUSES[1]!, PAUSES[2]!, PAUSES[3]!].entries()) {
      expect(ends[i]).toBeGreaterThan(from);
      expect(ends[i]).toBeLessThan(to);
    }
  });

  it("are shorter where that is asked for, as of a recording still being made, and stay as they were cut while it grows", () => {
    const whole = recording(40, [[8, 8.5], [19, 19.4], [31, 31.5]]);
    const cut = pieces(whole, at(15));
    expect(cut.map((p) => p.from)).toEqual([0, ...cut.slice(0, -1).map((p) => p.to)]);
    expect(cut.at(-1)!.to).toBe(at(40));
    // Each ends in the last pause before its 13th second.
    const ends = cut.slice(0, -1).map((p) => p.to / RATE);
    expect(ends).toHaveLength(3);
    for (const [i, [from, to]] of ([[8, 8.5], [19, 19.4], [31, 31.5]] as const).entries()) {
      expect(ends[i]).toBeGreaterThan(from);
      expect(ends[i]).toBeLessThan(to);
    }
    for (const seconds of [10, 15.5, 22, 30, 36]) {
      const some = pieces(whole.subarray(0, at(seconds)), at(15));
      expect(some.slice(0, -1)).toEqual(cut.slice(0, some.length - 1));
      expect(some.every((p) => p.to - p.from <= at(15))).toBe(true);
    }
  });

  it("end where the speaker is quietest when they never stop", () => {
    const [first] = pieces(recording(40, [[20, 20.4]], 0.1));
    expect(first!.to / RATE).toBeGreaterThan(20);
    expect(first!.to / RATE).toBeLessThan(20.4);
  });

  it("are none of them longer than the model hears at once, nor the last a scrap", () => {
    for (const seconds of [30.1, 31, 45, 62, 80, 119]) {
      const all = pieces(recording(seconds, PAUSES));
      for (const p of all) expect((p.to - p.from) / RATE, String(seconds)).toBeLessThanOrEqual(30);
      expect((all.at(-1)!.to - all.at(-1)!.from) / RATE, String(seconds)).toBeGreaterThanOrEqual(2);
    }
  });

  it("stay as they were cut while the recording goes on", () => {
    const whole = recording(80, PAUSES);
    const all = pieces(whole);
    for (const seconds of [31, 35, 56, 57, 62, 71]) {
      const so = pieces(whole.subarray(0, at(seconds)));
      expect(so.slice(0, -1), String(seconds)).toEqual(all.slice(0, so.length - 1));
    }
  });
});

describe("what was said in the pieces, put together", () => {
  it("has a space between two of them, and none where a language is written without", () => {
    expect(joined(["Hello there.", " How are you? "])).toBe("Hello there. How are you?");
    expect(joined(["第一句话。", "第二句话。"])).toBe("第一句话。第二句话。");
    expect(joined(["これは", "テストです"])).toBe("これはテストです");
    expect(joined(["이것은", "시험입니다"])).toBe("이것은 시험입니다");
  });
  it("leaves out a piece in which nothing was said", () => {
    expect(joined(["", "Only this.", "  "])).toBe("Only this.");
    expect(joined([])).toBe("");
  });
});
