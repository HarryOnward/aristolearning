import { createContext, useCallback, useContext } from "react";
import type { Read } from "../../shared/api";

/** What is being read here: a document or a collection. Speech is recognised with its names and terms in mind. */
export const Reading = createContext<Read | null>(null);

/**
 * Turns a recording into text, as said by someone reading what is open here, with `said`, what they have just asked and been answered, before them.
 * With `sofar` it is a recording still being made, and the text is what can be made out of it so far.
 */
export function useTranscribe(): (samples: Float32Array, said?: string, sofar?: boolean) => Promise<string> {
  const about = useContext(Reading);
  return useCallback(
    (samples, said, sofar) => {
      const read = about && said ? { ...about, said } : (about ?? undefined);
      if (sofar) return window.app.speech.transcribe(samples, read, true);
      return read ? window.app.speech.transcribe(samples, read) : window.app.speech.transcribe(samples);
    },
    [about],
  );
}
