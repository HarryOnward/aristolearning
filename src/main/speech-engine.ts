import { utilityProcess, type UtilityProcess } from "electron";
import type { Transcriber } from "../core/speech/transcriber";

/** The recognition process is ended after this long without use, to give back the memory the model takes. */
const IDLE_MS = 5 * 60_000;

/**
 * Whisper, in a process of its own (see speech-worker.ts). The process starts at the first recording,
 * keeps the model loaded between recordings, and is ended when idle or when the app quits.
 */
export function createWhisperEngine(opts: { worker: string; root: string; model: string; prompts: Record<string, string> }): Transcriber & { close(): void } {
  let child: UtilityProcess | null = null;
  let next = 1;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Map<number, { resolve: (text: string) => void; reject: (e: Error) => void }>();

  const close = () => {
    clearTimeout(idle);
    child?.kill();
    child = null;
  };

  const start = (): UtilityProcess => {
    const started = utilityProcess.fork(opts.worker, [opts.root, opts.model, JSON.stringify(opts.prompts)], { serviceName: "Speech recognition" });
    started.on("message", (m: { id: number; text?: string; error?: string }) => {
      const job = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error !== undefined) job?.reject(new Error(`The speech could not be recognised: ${m.error}`));
      else job?.resolve(m.text ?? "");
    });
    started.on("exit", () => {
      if (child === started) child = null;
      for (const job of waiting.values()) job.reject(new Error("Speech recognition stopped unexpectedly. Try again."));
      waiting.clear();
    });
    return started;
  };

  return {
    // The model takes the processor some two seconds over a look at a recording, on a fast laptop of 2026: shown while they
    // were said, the words came three and a half seconds after the speaker, a sentence late. They are given at the end.
    keepsUp: false,
    transcribe(samples, words = [], sofar = false) {
      clearTimeout(idle);
      child ??= start();
      const id = next++;
      const process = child;
      return new Promise<string>((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        process.postMessage({ id, samples, words, sofar });
      }).finally(() => {
        if (waiting.size === 0) idle = setTimeout(close, IDLE_MS);
      });
    },
    close,
  };
}
