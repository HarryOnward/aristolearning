import { RATE } from "./endpoint";
import { microphoneProblem } from "./microphone";
import { hold } from "./sound/quiet";
// Kept as a file of its own in the built app: the page may only run scripts that are files of the app.
import workletUrl from "./ears-worklet.js?url&no-inline";

/**
 * Listens to the default microphone for as long as the reader speaks, handing its sound to `hear` piece by piece:
 * one channel at 16 kHz. Rejects with a message for the reader when it cannot.
 */
export async function startEars(hear: (chunk: Float32Array) => void): Promise<{ stop(): void }> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    throw microphoneProblem(e);
  }
  // A sound context at the rate speech recognition takes; the microphone's own rate is converted on the way in.
  const context = new AudioContext({ sampleRate: RATE });
  const letGo = hold();
  const stop = () => {
    letGo();
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  };
  try {
    await context.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(context, "ears");
    node.port.onmessage = (e: MessageEvent<Float32Array>) => hear(e.data);
    // On to the output, which is what keeps the sound flowing through; the node itself passes on only silence.
    context.createMediaStreamSource(stream).connect(node).connect(context.destination);
    await context.resume();
    return {
      stop: () => {
        node.port.onmessage = null;
        stop();
      },
    };
  } catch (e) {
    stop();
    throw microphoneProblem(e);
  }
}
