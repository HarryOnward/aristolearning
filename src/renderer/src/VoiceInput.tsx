import { t } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import type { SpeechStatus } from "../../shared/api";
import { MIC_REFUSED } from "./microphone";
import { useTranscribe } from "./reading";
import { startRecording, type Recording } from "./recorder";

/** A recording stops by itself after this long. */
const LIMIT_SECONDS = 120;

type State = { is: "idle" } | { is: "offer"; model: SpeechStatus["model"] } | { is: "downloading"; percent: number; model: SpeechStatus["model"] } | { is: "recording"; seconds: number } | { is: "transcribing" };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * The microphone button beside the question box. The reader speaks, says when they are done, and the words
 * are handed to `onText`; nothing is sent on their behalf. The first time, it offers the speech model. With a `label` the button says what it does.
 */
export function VoiceInput({ label, disabled, onText, onError }: { label?: string; disabled: boolean; onText: (text: string) => void; onError: (message: string | null) => void }) {
  const [state, setState] = useState<State>({ is: "idle" });
  const transcribe = useTranscribe();
  const recording = useRef<Recording | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      recording.current?.cancel();
    };
  }, []);

  const set = (s: State) => live.current && setState(s);

  const finish = async () => {
    const rec = recording.current;
    if (!rec) return;
    recording.current = null;
    set({ is: "transcribing" });
    try {
      onText(await transcribe(await rec.stop()));
    } catch (e) {
      onError(message(e));
    }
    set({ is: "idle" });
  };

  // Count the seconds of a recording, and end it at the limit.
  const isRecording = state.is === "recording";
  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      setState((s) => {
        if (s.is !== "recording") return s;
        if (s.seconds + 1 >= LIMIT_SECONDS) void finish();
        return { is: "recording", seconds: s.seconds + 1 };
      });
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecording]);

  const begin = async () => {
    onError(null);
    try {
      const status = await window.app.speech.status();
      if (!status.ready) return set({ is: "offer", model: status.model });
      if (!(await window.app.speech.allowMicrophone())) return onError(MIC_REFUSED);
      recording.current = await startRecording();
      if (!live.current) return recording.current.cancel();
      set({ is: "recording", seconds: 0 });
    } catch (e) {
      onError(message(e));
    }
  };

  const cancel = () => {
    recording.current?.cancel();
    recording.current = null;
    set({ is: "idle" });
  };

  const download = async (model: SpeechStatus["model"]) => {
    onError(null);
    set({ is: "downloading", percent: 0, model });
    const stop = window.app.speech.onProgress((p) => set({ is: "downloading", percent: Math.floor((p.received / p.total) * 100), model }));
    try {
      await window.app.speech.download();
      set({ is: "idle" });
    } catch (e) {
      onError(message(e));
      set({ is: "offer", model });
    } finally {
      stop();
    }
  };

  return (
    <>
      {state.is === "offer" && (
        <div className="voice-model">
          <p>
            {t("Voice input needs a speech model ({0}, {1}), downloaded once from {2}. Your voice stays on this computer.", state.model.name, megabytes(state.model.bytes), state.model.source)}
          </p>
          <div className="choices">
            <button type="button" className="btn" onClick={() => set({ is: "idle" })}>
              {t("Not now")}
            </button>
            <button type="button" className="btn" onClick={() => void download(state.model)}>
              {t("Download")}
            </button>
          </div>
        </div>
      )}
      {state.is === "downloading" && (
        <div className="voice-model" role="status">
          <p>{t("Downloading the speech model… {0}%", state.percent)}</p>
        </div>
      )}
      {state.is === "recording" ? (
        <>
          <button type="button" className="btn" onClick={cancel}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn recording" aria-label={t("Finish recording")} onClick={() => void finish()}>
            <span className="dot" aria-hidden="true" />
            {t("Done {0}", clock(state.seconds))}
          </button>
        </>
      ) : state.is === "transcribing" ? (
        <button type="button" className="btn" disabled>
          {t("Transcribing…")}
        </button>
      ) : (
        <button type="button" className={label ? "btn speak" : "btn icon"} aria-label={label ? undefined : t("Voice input")} title={t("Voice input")} disabled={disabled || state.is !== "idle"} onClick={() => void begin()}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="5.5" y="1.5" width="5" height="8" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M3 7.5a5 5 0 0010 0M8 12.5v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          {label}
        </button>
      )}
    </>
  );
}
