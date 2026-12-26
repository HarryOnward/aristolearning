import { t } from "../../shared/i18n";
import { listenTo } from "./ears";
import { microphoneProblem } from "./microphone";
import { hold } from "./sound/quiet";

/** A recording in progress. */
export interface Recording {
  /** Ends the recording and resolves with what was said: one channel at 16 kHz, as speech recognition takes it. */
  stop(): Promise<Float32Array>;
  /** Ends the recording and throws it away. */
  cancel(): void;
}

const RATE = 16_000;

/**
 * Starts recording from the default microphone. Rejects with a message for the reader when it cannot.
 * With `hear`, what is being said is also handed on as it comes, one channel at 16 kHz, for whoever shows it meanwhile.
 */
export async function startRecording(hear?: (chunk: Float32Array) => void): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    throw microphoneProblem(e);
  }
  const letGo = hold();
  let listening: { stop(): void } | null = null;
  let over = false;
  const release = () => {
    over = true;
    listening?.stop();
    listening = null;
    letGo();
    stream.getTracks().forEach((t) => t.stop());
  };
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch (e) {
    release();
    throw microphoneProblem(e);
  }
  const pieces: Blob[] = [];
  recorder.addEventListener("dataavailable", (e) => e.data.size > 0 && pieces.push(e.data));
  recorder.start();
  // The recording neither waits for this nor fails with it: it is kept whole either way.
  if (hear) {
    void listenTo(stream, hear).then(
      (ears) => (over ? ears.stop() : (listening = ears)),
      () => {},
    );
  }

  return {
    stop: () =>
      new Promise<Float32Array>((resolve, reject) => {
        recorder.addEventListener("error", () => reject(new Error(t("The recording failed."))), { once: true });
        recorder.addEventListener(
          "stop",
          () => {
            release();
            void (async () => {
              // The browser records compressed sound at the microphone's own rate; decode it, then resample to 16 kHz mono.
              const decoder = new AudioContext();
              try {
                const sound = await decoder.decodeAudioData(await new Blob(pieces, { type: recorder.mimeType }).arrayBuffer());
                const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(sound.duration * RATE)), RATE);
                const source = offline.createBufferSource();
                source.buffer = sound;
                source.connect(offline.destination);
                source.start();
                resolve((await offline.startRendering()).getChannelData(0));
              } finally {
                void decoder.close();
              }
            })().catch(() => reject(new Error(t("The recording could not be read."))));
          },
          { once: true },
        );
        recorder.stop();
      }),
    cancel: () => {
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
  };
}
