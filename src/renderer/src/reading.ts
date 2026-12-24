import { createContext, useCallback, useContext } from "react";
import type { Read } from "../../shared/api";

/** What is being read here: a document or a collection. Speech is recognised with its names and terms in mind. */
export const Reading = createContext<Read | null>(null);

/** Turns a recording into text, as said by someone reading what is open here. */
export function useTranscribe(): (samples: Float32Array) => Promise<string> {
  const about = useContext(Reading);
  return useCallback((samples) => (about ? window.app.speech.transcribe(samples, about) : window.app.speech.transcribe(samples)), [about]);
}
