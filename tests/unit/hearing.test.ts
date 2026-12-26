import { describe, expect, it, vi } from "vitest";
import { Hearing, LIVE } from "../../src/renderer/src/hearing";
import { joined, pieces } from "../../src/shared/speech";

const RATE = 16_000;
const at = (seconds: number) => Math.round(seconds * RATE);
/** Someone speaking from `from` to `to` seconds, but in the pauses given, as the microphone hands it on: a twentieth of a second at a time. */
function speech(from: number, to: number, pauses: readonly [number, number][] = []): Float32Array[] {
  const chunks: Float32Array[] = [];
  for (let i = at(from); i < at(to); i += 800) {
    chunks.push(Float32Array.from({ length: 800 }, (_, k) => {
      const t = (i + k) / RATE;
      return (pauses.some(([a, b]) => t >= a && t < b) ? 0 : 0.3) * Math.sin(2 * Math.PI * 180 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t));
    }));
  }
  return chunks;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A listener whose questions are answered by hand. */
function listening() {
  const asked: Float32Array[] = [];
  const answers: ((text: string) => void)[] = [];
  const refusals: ((e: Error) => void)[] = [];
  const told: string[] = [];
  const recognise = vi.fn((samples: Float32Array) => {
    asked.push(samples);
    return new Promise<string>((resolve, reject) => {
      answers.push(resolve);
      refusals.push(reject);
    });
  });
  const hearing = new Hearing(recognise, (text) => told.push(text));
  const feed = (chunks: Float32Array[]) => chunks.forEach((chunk) => hearing.hear(chunk));
  return { asked, answers, refusals, told, recognise, hearing, feed };
}

describe("what is made out while the reader is still speaking", () => {
  it("is asked for once there is a second of speech, one thing at a time, and told as it comes", async () => {
    const { asked, answers, told, recognise, feed } = listening();
    feed(speech(0, 0.9));
    expect(recognise).not.toHaveBeenCalled();
    feed(speech(0.9, 1));
    expect(recognise).toHaveBeenCalledTimes(1);
    expect(asked[0]).toHaveLength(at(1));
    // More is said while that is being made out: it waits its turn.
    feed(speech(1, 3));
    expect(recognise).toHaveBeenCalledTimes(1);
    answers[0]!("Why does");
    await tick();
    expect(told).toEqual(["Why does"]);
    expect(recognise).toHaveBeenCalledTimes(2);
    expect(asked[1]).toHaveLength(at(3));
  });

  it("is not asked for again while nothing more is said", async () => {
    const { asked, answers, told, recognise, feed } = listening();
    feed(speech(0, 2));
    answers[0]!("Why");
    await tick();
    answers[1]!("Why does it");
    await tick();
    expect(asked[1]).toHaveLength(at(2));
    // The speaker stops to think, and then goes on: it is asked about again a second after they do.
    feed(speech(2, 8, [[2, 8]]));
    await tick();
    expect(recognise).toHaveBeenCalledTimes(2);
    feed(speech(8, 8.9));
    expect(recognise).toHaveBeenCalledTimes(2);
    feed(speech(8.9, 9));
    expect(recognise).toHaveBeenCalledTimes(3);
    expect(asked[2]).toHaveLength(at(9));
    expect(told).toEqual(["Why", "Why does it"]);
  });

  it("is made out a stretch at a time: what was said a while ago is heard once more, whole, and then left as it is", async () => {
    const pauses: [number, number][] = [[8, 8.5]];
    const whole = Float32Array.from(speech(0, 20, pauses).flatMap((chunk) => [...chunk]));
    const first = pieces(whole, LIVE)[0]!;
    expect(first.to / RATE).toBeGreaterThan(8);
    expect(first.to / RATE).toBeLessThan(8.5);

    const lengths: number[] = [];
    const told: string[] = [];
    const hearing = new Hearing(async (samples) => (lengths.push(samples.length), `[${samples.length}]`), (text) => told.push(text));
    for (let second = 0; second < 20; second++) {
      speech(second, second + 1, pauses).forEach((chunk) => hearing.hear(chunk));
      await tick();
    }
    // Until there was more than is heard at once, all of it was asked about; then the first stretch, once, and after it only what follows.
    const settled = lengths.indexOf(first.to);
    expect(settled).toBeGreaterThan(0);
    expect(lengths.filter((n) => n === first.to)).toHaveLength(1);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(LIVE);
    expect(lengths.slice(settled + 1).every((n) => n < at(20) - first.to + 1)).toBe(true);
    // After the pause it was asked about a second after the speaker went on, and from then on every second: last at 19.5 seconds.
    expect(lengths.at(-1)).toBe(at(19.5) - first.to);
    expect(told.at(-1)).toBe(joined([`[${first.to}]`, `[${at(19.5) - first.to}]`]));
  });

  it("is told no more once the reader has done speaking", async () => {
    const { answers, told, recognise, hearing, feed } = listening();
    feed(speech(0, 2));
    hearing.stop();
    answers[0]!("Why does");
    await tick();
    feed(speech(2, 5));
    await tick();
    expect(told).toEqual([]);
    expect(recognise).toHaveBeenCalledTimes(1);
  });

  it("is given up without a word when it cannot be made out", async () => {
    const { refusals, told, recognise, feed } = listening();
    feed(speech(0, 2));
    refusals[0]!(new Error("Speech recognition stopped unexpectedly. Try again."));
    await tick();
    feed(speech(2, 5));
    await tick();
    expect(told).toEqual([]);
    expect(recognise).toHaveBeenCalledTimes(1);
  });
});
