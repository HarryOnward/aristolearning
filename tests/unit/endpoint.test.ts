import { describe, expect, it } from "vitest";
import { Endpointer } from "../../src/renderer/src/endpoint";

const RATE = 16_000;
/** Sound as a microphone gives it: a tone standing in for a voice, or a room's faint hiss. */
const sound = (seconds: number, loudness: number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => loudness * Math.sin((2 * Math.PI * 220 * i) / RATE));
const voice = (seconds: number) => sound(seconds, 0.3);
const quiet = (seconds: number) => sound(seconds, 0.002);

function listen() {
  const said: Float32Array[] = [];
  const speaking: boolean[] = [];
  const ear = new Endpointer({ onUtterance: (s) => said.push(s), onSpeaking: (on) => speaking.push(on) });
  /** Fed in pieces of 50 ms, as the microphone delivers it. */
  const feed = (...parts: Float32Array[]) => {
    for (const part of parts) for (let i = 0; i < part.length; i += 800) ear.feed(part.subarray(i, i + 800));
  };
  return { ear, said, speaking, feed, seconds: () => said.map((s) => +(s.length / RATE).toFixed(1)) };
}

describe("Endpointer", () => {
  it("hands over what was said once the speaker has been quiet for a moment", () => {
    const l = listen();
    l.feed(quiet(1), voice(2));
    expect(l.said).toHaveLength(0);
    expect(l.speaking).toEqual([true]);
    l.feed(quiet(1));
    expect(l.said).toHaveLength(0);
    l.feed(quiet(1));
    expect(l.said).toHaveLength(1);
    expect(l.speaking).toEqual([true, false]);
    // The two seconds of speech, with a little quiet kept either side of it and no more.
    expect(l.said[0]!.length / RATE).toBeGreaterThan(2.2);
    expect(l.said[0]!.length / RATE).toBeLessThan(3.2);
  });

  it("keeps a pause for thought inside one utterance", () => {
    const l = listen();
    l.feed(quiet(0.5), voice(1), quiet(1), voice(1), quiet(2));
    expect(l.said).toHaveLength(1);
    expect(l.said[0]!.length / RATE).toBeGreaterThan(3);
  });

  it("hears nothing in a quiet room, however long", () => {
    const l = listen();
    l.feed(quiet(30));
    expect(l.said).toHaveLength(0);
    expect(l.speaking).toEqual([]);
  });

  it("passes over a click or a knock", () => {
    const l = listen();
    l.feed(quiet(1), voice(0.08), quiet(3));
    expect(l.said).toHaveLength(0);
  });

  it("still hears a voice over a steady hum it has got used to", () => {
    const l = listen();
    const hum = (s: number) => sound(s, 0.02);
    l.feed(hum(5));
    expect(l.speaking).toEqual([]);
    l.feed(voice(1.5), hum(2));
    expect(l.said).toHaveLength(1);
  });

  it("hands over a very long utterance at its limit instead of holding it for ever", () => {
    const l = listen();
    // Someone who talks on and on: words with only the briefest gaps between them.
    for (let i = 0; i < 190; i++) l.feed(voice(0.4), quiet(0.1));
    expect(l.seconds()).toEqual([90]);
  });
});
