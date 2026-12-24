// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startEars } from "../../src/renderer/src/ears";
import { startRecording } from "../../src/renderer/src/recorder";
import { isHeld } from "../../src/renderer/src/sound/quiet";
import { FakeNode } from "./helpers/fake-audio";

const stream = { getTracks: () => [{ stop() {} }] };
let microphone: () => Promise<unknown>;

beforeEach(() => {
  microphone = async () => stream;
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => microphone() } });
});
afterEach(() => vi.unstubAllGlobals());

describe("the background sound is held down", () => {
  describe("while the reader explains something aloud", () => {
    beforeEach(() => {
      class Context {
        audioWorklet = { addModule: async () => {} };
        destination = new FakeNode();
        createMediaStreamSource = () => new FakeNode();
        async resume() {}
        async close() {}
      }
      vi.stubGlobal("AudioContext", Context);
    });

    it("until it ends", async () => {
      vi.stubGlobal("AudioWorkletNode", class extends FakeNode { port = {}; });
      const ears = await startEars(() => {});
      expect(isHeld()).toBe(true);
      ears.stop();
      ears.stop();
      expect(isHeld()).toBe(false);
    });

    it("but not when it could not begin", async () => {
      vi.stubGlobal("AudioWorkletNode", class { constructor() { throw new Error("no"); } });
      await expect(startEars(() => {})).rejects.toThrow();
      microphone = async () => Promise.reject(new Error("no"));
      await expect(startEars(() => {})).rejects.toThrow();
      expect(isHeld()).toBe(false);
    });
  });

  it("while something is dictated, until it is kept or thrown away", async () => {
    class Recorder extends EventTarget {
      state = "inactive";
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.dispatchEvent(new Event("stop"));
      }
    }
    vi.stubGlobal("MediaRecorder", Recorder);
    vi.stubGlobal("AudioContext", class { decodeAudioData = async () => Promise.reject(new Error("no")); close() {} });
    const thrown = await startRecording();
    expect(isHeld()).toBe(true);
    thrown.cancel();
    expect(isHeld()).toBe(false);
    const kept = await startRecording();
    expect(isHeld()).toBe(true);
    await expect(kept.stop()).rejects.toThrow();
    expect(isHeld()).toBe(false);
  });
});
