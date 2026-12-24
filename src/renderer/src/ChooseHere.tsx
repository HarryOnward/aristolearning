import { said, t } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProviderInfo } from "../../shared/api";
import { Chooser } from "./Chooser";

/** What is said where an answer was wanted and the reader has put off choosing who gives it. */
export const NO_AI = "No AI has been chosen yet.";

const listeners = new Set<(id: string) => void>();
/** Has `then` told each time an AI is chosen from where one was missed. Gives back the way to stop it. */
export function whenChosen(then: (id: string) => void): () => void {
  listeners.add(then);
  return () => void listeners.delete(then);
}

/** Whether what went wrong is that nobody is signed in to the AI. */
export const signedOut = (text: string): boolean => /\bis not signed in\b/.test(text);

/** What went wrong. When it is that no AI has been chosen, or nobody is signed in to it, that can be done there and then. */
export function Problem({ text }: { text: string }) {
  return text === NO_AI || signedOut(text) ? (
    <ChooseHere text={text} />
  ) : (
    <p className="alert" role="alert">
      {said(text)}
    </p>
  );
}

/** `text` is what is wrong, unless that is said already. */
export function ChooseHere({ text }: { text?: string }) {
  const [ais, setAis] = useState<ProviderInfo[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const open = ais !== null;
  // Nothing behind the card can be reached while it is there; after it the reader is back at the button.
  useEffect(() => {
    const behind = document.getElementById("root");
    if (!open || !behind) return;
    behind.inert = true;
    return () => {
      behind.inert = false;
      opener.current?.focus();
    };
  }, [open]);

  if (done) return null;
  return (
    <div className="choose-here">
      {(failed ?? text) && (
        <p className="alert" role="alert">
          {said((failed ?? text)!)}
        </p>
      )}
      <button
        className="btn"
        ref={opener}
        onClick={() => {
          setFailed(null);
          window.app.providers.list().then(setAis, (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)));
        }}
      >
        {text === NO_AI ? t("Choose an AI") : t("Sign in")}
      </button>
      {open &&
        createPortal(
          // The keys pressed on the card are not for the page beneath it.
          <div className="choosing-here" onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <Chooser
              ais={ais}
              onClose={() => setAis(null)}
              onChosen={(id) => {
                setAis(null);
                setDone(true);
                listeners.forEach((tell) => tell(id));
              }}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
