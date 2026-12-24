import { describe, expect, it, vi } from "vitest";
import { Telling, type TellState } from "../../src/renderer/src/telling";

const RATE = 16_000;
const sound = (seconds: number, loudness: number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => loudness * Math.sin((2 * Math.PI * 220 * i) / RATE));
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A reader explaining aloud, with everything around them stood in for: the recogniser, the record, the listener. */
function telling() {
  const states: TellState[] = [];
  const problems: (string | null)[] = [];
  const waiting: ((q: string | null) => void)[] = [];
  let heard = 0;
  const deps = {
    transcribe: vi.fn(async (_s: Float32Array) => `Part ${++heard}.`),
    tell: vi.fn(async (_text: string) => {}),
    wonder: vi.fn(() => new Promise<string | null>((r) => void waiting.push(r))),
    unwonder: vi.fn(() => {}),
    onState: (s: TellState) => void states.push(s),
    onProblem: (m: string | null) => void problems.push(m),
  };
  const t = new Telling(deps);
  const play = async (...parts: [number, number][]) => {
    for (const [seconds, loudness] of parts) {
      const all = sound(seconds, loudness);
      for (let i = 0; i < all.length; i += 800) t.hear(all.subarray(i, i + 800));
    }
    for (let i = 0; i < 5; i++) await tick();
  };
  return { t, deps, states, problems, waiting, play, state: () => states.at(-1), told: () => deps.tell.mock.calls.map((c) => c[0]) };
}
const ROOM: [number, number] = [0.5, 0.002];
const TALK: [number, number] = [1, 0.3];
const QUIET: [number, number] = [2, 0.002];

describe("explaining aloud", () => {
  it("writes down what is said, then has the listener think, and goes on listening when it has nothing to ask", async () => {
    const h = telling();
    await h.play(ROOM, TALK, QUIET);
    expect(h.told()).toEqual(["Part 1."]);
    expect(h.state()).toBe("wondering");
    h.waiting[0]!(null);
    await tick();
    expect(h.state()).toBe("listening");
    expect(h.states).toEqual(["listening", "hearing", "writing", "wondering", "listening"]);
  });

  it("hears the reader's answer as soon as the listener has asked something", async () => {
    const h = telling();
    await h.play(ROOM, TALK, QUIET);
    h.waiting[0]!("Why is that?");
    await tick();
    expect(h.state()).toBe("listening");
    await h.play(TALK, QUIET);
    expect(h.told()).toEqual(["Part 1.", "Part 2."]);
    expect(h.states).toEqual(["listening", "hearing", "writing", "wondering", "listening", "hearing", "writing", "wondering"]);
  });

  it("a reader who goes on speaking is not interrupted: what the listener was thinking over is dropped", async () => {
    const h = telling();
    await h.play(ROOM, TALK, QUIET);
    await h.play(TALK);
    expect(h.deps.unwonder).toHaveBeenCalledOnce();
    expect(h.state()).toBe("hearing");
    h.waiting[0]!("Why is that?");
    await tick();
    expect(h.state()).toBe("hearing");
    await h.play(QUIET);
    expect(h.told()).toEqual(["Part 1.", "Part 2."]);
    expect(h.deps.wonder).toHaveBeenCalledTimes(2);
  });

  it("goes on hearing while it writes down what came before, and keeps the order", async () => {
    const h = telling();
    const first: ((t: string) => void)[] = [];
    h.deps.transcribe.mockImplementationOnce(() => new Promise((r) => void first.push(r)));
    await h.play(ROOM, TALK, QUIET, TALK, QUIET);
    expect(h.told()).toEqual([]);
    expect(h.deps.wonder).not.toHaveBeenCalled();
    first[0]!("First.");
    for (let i = 0; i < 8; i++) await tick();
    expect(h.told()).toEqual(["First.", "Part 1."]);
    expect(h.deps.wonder).toHaveBeenCalledOnce();
  });

  it("ended in mid-sentence, it still writes down what was said, and asks nothing more", async () => {
    const h = telling();
    await h.play(ROOM, TALK);
    expect(h.told()).toEqual([]);
    await h.t.end();
    expect(h.told()).toEqual(["Part 1."]);
    expect(h.deps.wonder).not.toHaveBeenCalled();
    await h.play(TALK, QUIET);
    expect(h.told()).toHaveLength(1);
  });

  it("ended the moment a sound began, it lets go of that fragment without a word; while it goes on, the reader is told", async () => {
    const short = new Error("That was too short to hear. Speak a little longer and try again.");
    const h = telling();
    h.deps.transcribe.mockRejectedValueOnce(short);
    await h.play(ROOM, TALK, QUIET);
    expect(h.problems.at(-1)).toBe(short.message);
    h.deps.transcribe.mockRejectedValueOnce(short);
    await h.play(TALK);
    expect(h.problems.at(-1)).toBeNull();
    await h.t.end();
    expect(h.problems.at(-1)).toBeNull();
  });

  it("says when words could not be written down or the listener failed, and goes on; a cough is nothing", async () => {
    const h = telling();
    h.deps.transcribe.mockRejectedValueOnce(new Error("No speech was heard."));
    await h.play(ROOM, TALK, QUIET);
    expect(h.problems.filter(Boolean)).toEqual([]);
    expect(h.state()).toBe("listening");
    h.deps.transcribe.mockRejectedValueOnce(new Error("The model is broken."));
    await h.play(TALK, QUIET);
    expect(h.problems.at(-1)).toBe("The model is broken.");
    h.deps.wonder.mockRejectedValueOnce(new Error("No network."));
    await h.play(TALK, QUIET);
    expect(h.problems.at(-1)).toBe("No network.");
    expect(h.state()).toBe("listening");
  });
});
