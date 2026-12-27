import { language, said as told, t } from "../../shared/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Explained, Finding, Go, Said } from "../../shared/types";
import { startEars } from "./ears";
import { curly } from "../../shared/answer";
import { Check, Send } from "./icons";
import { MIC_REFUSED } from "./microphone";
import { Telling, type TellState } from "./telling";
import { useTranscribe } from "./reading";
import { VoiceInput } from "./VoiceInput";
import { NO_AI, Problem, whenChosen } from "./ChooseHere";
import { leaveTyped, typedLeft } from "./left";
import "./explain.css";

/** A passage of the document, to be shown on its page. */
export interface Passage {
  page: number;
  quote: string;
}

interface ExplainProps {
  docId: string;
  /** Opens the pages at a passage. */
  onRead: (at: Passage) => void;
  /** Asks a question that came out of a check, about the passage where the answer is found when that is known. */
  onAsk: (question: string, at: Passage | null) => void;
  /** Another view is before the reader. This one is kept behind it: what it waits for goes on, and they find it as they left it. */
  away?: boolean;
}

/** The questions being explained one after another, and the one it is at. */
interface Round {
  list: string[];
  at: number;
  /** The rest of the questions are still being chosen. */
  growing?: boolean;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const NUMBERS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (n: number) => (language() === "en" && NUMBERS[n]) || String(n);
const STATES: Record<TellState | "starting", string> = { starting: t("One moment"), listening: t("Listening"), hearing: t("Hearing you"), writing: t("Writing it down"), wondering: t("Thinking it over") };

/** The last go at a question, when it is still going on. */
const current = (e: Explained | undefined): Go | null => {
  const last = e?.goes.at(-1);
  return last && !last.findings ? last : null;
};

/**
 * Where the reader explains the document, its pages closed, a question about its core at a time. A listener who has not
 * read it asks when a reason is missing. Afterwards their words stand beside the document's, with what to go back to.
 */
export function Explain({ docId, onRead, onAsk, away = false }: ExplainProps) {
  const transcribe = useTranscribe();
  const [hasText, setHasText] = useState<boolean | null>(null);
  const [core, setCore] = useState<string[] | null>(null);
  const [explained, setExplained] = useState<Record<string, Explained>>({});
  const [providerId, setProviderId] = useState<string | null>(null);
  const [round, setRound] = useState<Round | null>(null);
  /** As much of the core as has been found while the rest is looked for. */
  const [soFar, setSoFar] = useState<string[]>([]);
  /** The core of the document is being found. */
  const [finding, setFinding] = useState(false);
  /** The reader has begun, and waits for the first question. */
  const [chosen, setChosen] = useState(false);
  const [draft, hold] = useState("");
  /** The question and the words as they are, for what comes back later than it was asked for. */
  const now = useRef<{ question: string | null; draft: string }>({ question: null, draft: "" });
  /** The words half typed, kept on this computer too until they have been told: the app may be closed. */
  const setDraft = (text: string) => {
    now.current.draft = text;
    hold(text);
    if (question) leaveTyped(`explain.${docId}`, text.trim() ? { [question]: text } : {});
  };
  const [hearing, setHearing] = useState<TellState | "starting" | null>(null);
  /** The speech model is not there, so the button that offers it is. */
  const [unready, setUnready] = useState(false);
  const [wondering, setWondering] = useState(false);
  /** The listener has thought over the last thing sent, and has nothing to ask. */
  const [followed, setFollowed] = useState(false);
  const [checking, setChecking] = useState<string[]>([]);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const talk = useRef<HTMLDivElement>(null);
  /** Whether the reader speaks or types: what they chose last holds for the next question. */
  const aloud = useRef(false);
  const voice = useRef<{ telling: Telling; ears: { stop(): void } } | null>(null);
  const question = round ? round.list[round.at]! : null;
  now.current.question = question;
  /** What has been said, as it is now, for what goes on after the screen has moved on. */
  const kept = useRef<Record<string, Explained>>({});
  const live = useRef(true);
  const keep = (e: Explained) => {
    kept.current = { ...kept.current, [e.question]: e };
    if (live.current) setExplained(kept.current);
  };

  useEffect(() => {
    live.current = true;
    void (async () => {
      try {
        // What is kept is shown without waiting to hear which AI answers.
        const asking = window.app.providers.list();
        asking.catch(() => {});
        const rec = await window.app.doc.record(docId);
        if (!live.current) return;
        kept.current = Object.fromEntries((rec.explained ?? []).map((e) => [e.question, e]));
        setExplained(kept.current);
        setCore(rec.starters?.core ? rec.starters.questions : null);
        setHasText(rec.hasText);
        // Typed when the app was closed, or could not be saved then.
        for (const [q, text] of Object.entries(typedLeft(`explain.${docId}`))) await tell(q, text).then(() => leaveTyped(`explain.${docId}`, {}), (e: unknown) => live.current && setError(message(e)));
        const providers = await asking;
        if (!live.current) return;
        const answers = providers.find((p) => p.chosen);
        setProviderId(answers?.id ?? null);
        if (!answers) {
          setError(NO_AI);
          return;
        }
        // A check that was going on when the document was left has gone on: it is waited for again, as if the reader had stayed.
        for (const q of await window.app.explain.checking(docId)) if (live.current) void check(q, answers.id);
      } catch (e) {
        if (live.current) setError(message(e));
      }
    })();
    return () => {
      live.current = false;
    };
  }, [docId]);

  useEffect(
    () =>
      whenChosen((id) => {
        setProviderId(id);
        setError((e) => (e === NO_AI ? null : e));
      }),
    [],
  );

  const tell = async (q: string, text: string) => keep(await window.app.explain.tell(docId, q, text));
  /** Has the listener think over what has been said, and shows what it asks. */
  const listen = async (q: string): Promise<string | null> => {
    if (!providerId) return null;
    const asked = await window.app.explain.listen(docId, q, providerId);
    const now = kept.current[q];
    const go = current(now);
    if (asked && now && go) keep({ ...now, goes: [...now.goes.slice(0, -1), { ...go, said: [...go.said, { by: "listener", text: asked }] }] });
    return asked;
  };
  /** Has a question's last go compared with the document, and waits for what comes of it. `by`: the AI, where this screen has not been told yet which one answers. */
  const check = async (q: string, by: string | null = providerId) => {
    if (!by) return;
    const at = (kept.current[q]?.goes.length ?? 0) - 1;
    setChecking((c) => (c.includes(q) ? c : [...c, q]));
    setFailed(({ [q]: _gone, ...rest }) => rest);
    try {
      const findings = await window.app.explain.check(docId, q, by);
      const now = kept.current[q]!;
      keep({ ...now, goes: now.goes.map((g, i) => (i === at ? { ...g, findings } : g)) });
    } catch (e) {
      if (live.current) setFailed((f) => ({ ...f, [q]: message(e) }));
    }
    if (live.current) setChecking((c) => c.filter((one) => one !== q));
  };

  // What the screen is left with is kept: the words half typed, and the last thing said aloud.
  const leaving = useRef(() => {});
  leaving.current = () => {
    const speaking = voice.current;
    voice.current = null;
    speaking?.ears.stop();
    void speaking?.telling.end();
    if (question && draft.trim()) void window.app.explain.tell(docId, question, draft).then(
        () => leaveTyped(`explain.${docId}`, {}),
        () => {}, // tried again when the document is next opened
      );
  };
  useEffect(() => () => leaving.current(), []);

  const typing = question !== null && hearing === null;
  useEffect(() => {
    if (typing && !away) box.current?.focus();
  }, [typing, question, away]);
  const attend = (q: string): Telling =>
    new Telling({
      transcribe,
      tell: (text) => tell(q, text),
      wonder: () => listen(q),
      unwonder: () => void window.app.explain.hush(docId).catch(() => {}),
      onState: (s) => live.current && setHearing(s),
      onProblem: (m) => live.current && setError(m),
    });
  const speak = async (q: string) => {
    aloud.current = true;
    setError(null);
    setHearing("starting");
    try {
      if (!(await window.app.speech.status()).ready) {
        setUnready(true);
        throw new Error(t("Explaining aloud needs the speech model. Use the microphone button once to download it."));
      }
      if (!(await window.app.speech.allowMicrophone())) throw new Error(MIC_REFUSED);
      const ears = await startEars((chunk) => voice.current?.telling.hear(chunk));
      if (!live.current) return ears.stop();
      voice.current = { telling: attend(q), ears };
    } catch (e) {
      if (!live.current) return;
      setError(message(e));
      setHearing(null);
    }
  };
  /** Lets go of the microphone. Resolves when all that was said has been kept. */
  const silence = async () => {
    const speaking = voice.current;
    voice.current = null;
    speaking?.ears.stop();
    await speaking?.telling.end();
  };

  const typeInstead = () => {
    aloud.current = false;
    void silence();
    setHearing(null);
  };
  // Behind another view nothing is heard: the microphone is let go, and what was said is kept. What is waited for goes on.
  useEffect(() => {
    if (!away) return;
    void silence();
    setHearing(null);
  }, [away]);

  /** The core being found, once for however many times it is wanted. */
  const search = useRef<Promise<string[] | null> | null>(null);
  const find = (): Promise<string[] | null> =>
    (search.current ??= (async () => {
      setFinding(true);
      setError(null);
      const deaf = window.app.ask.onSuggesting((so) => so.docId === docId && !so.collection && live.current && setSoFar(so.questions));
      try {
        const questions = await window.app.ask.suggest(docId, providerId!);
        if (live.current) setCore(questions);
        return questions;
      } catch (e) {
        search.current = null;
        if (live.current) setError(message(e));
        return null;
      } finally {
        deaf();
        if (live.current) (setFinding(false), setSoFar([]));
      }
    })());
  // The reader has come here to explain it: what they will be asked is looked for while they read what this is.
  useEffect(() => {
    if (hasText && providerId && !core && Object.keys(kept.current).length === 0) void find();
  }, [hasText, providerId]);

  const start = async (list: string[] | null, from = 0) => {
    setError(null);
    let questions = list;
    if (!questions) {
      if (!providerId) return;
      setChosen(true);
      if (!(await find()) && live.current) setChosen(false);
      return;
    }
    setRound({ list: questions, at: from });
    if (aloud.current) await speak(questions[from]!);
  };
  // It begins with the first question there is: the rest are chosen while that one is explained, and come after it.
  useEffect(() => {
    const there = core ?? soFar;
    if (chosen && there.length > 0) {
      setChosen(false);
      setRound({ list: there, at: 0, ...(core ? {} : { growing: true }) });
      if (aloud.current) void speak(there[0]!);
    } else if (round?.growing) {
      const more = there.filter((q) => !round.list.includes(q));
      if (core || !finding || more.length > 0) setRound({ list: [...round.list, ...more], at: round.at, ...(core || !finding ? {} : { growing: true }) });
    }
  }, [chosen, core, soFar, finding]);
  /** One chosen from the list is explained in its place among the others, so that the next one follows it. */
  const goOn = (q: string) => (core?.includes(q) ? start(core, core.indexOf(q)) : start([q]));
  /** The next one that has not been explained yet; -1 when there is none. */
  const onward = round ? round.list.findIndex((q, i) => i > round.at && !explained[q]?.goes.at(-1)?.findings) : -1;

  /** Dictated words go after those that are there by then; when the reader has gone on, to the question they were said about. */
  const dictated = (q: string, text: string) => {
    if (now.current.question !== q) return void tell(q, text).catch((e: unknown) => live.current && setError(message(e)));
    const { draft } = now.current;
    setDraft(draft.trim() ? `${draft.trimEnd()} ${text}` : text);
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || !question) return;
    setDraft("");
    setError(null);
    // Pressed with the mouse, the arrow would keep the keyboard: what is typed next belongs in the box.
    box.current?.focus();
    try {
      await tell(question, text);
    } catch (e) {
      setDraft(text);
      return setError(message(e));
    }
    setWondering(true);
    setFollowed(false);
    const asked = await listen(question).catch((e: unknown) => void (live.current && setError(message(e))));
    if (live.current) (setWondering(false), setFollowed(asked === null));
  };

  /** Done with a question: what was said of it is compared with the document while the reader goes on. */
  const leave = (next: boolean) => {
    if (!round || !question) return;
    const q = question;
    const rest = draft.trim();
    setFollowed(false);
    setDraft("");
    setError(null);
    setWondering(false);
    const speaking = voice.current;
    const told = (speaking ? speaking.telling.end() : Promise.resolve()).then(() => (rest ? tell(q, rest) : undefined));
    if (rest) void told.catch(() => leaveTyped(`explain.${docId}`, { [q]: rest }));
    void told.then(
      () => void (current(kept.current[q]) && check(q)),
      (e: unknown) => live.current && setError(message(e)),
    );
    if (next) {
      const to = round.list[onward]!;
      if (speaking) speaking.telling = attend(to);
      setRound({ ...round, at: onward });
    } else {
      void silence();
      setHearing(null);
      // Shown only once there is something to show: until then the words are still being written down.
      if (speaking || rest) setChecking((c) => [...c, ""]);
      void told.catch(() => {}).then(() => live.current && setChecking((c) => c.filter((one) => one !== "")));
      setRound(null);
    }
  };

  const said: Said[] = (question && current(explained[question])?.said) || [];
  useLayoutEffect(() => {
    if (talk.current) talk.current.scrollTop = talk.current.scrollHeight;
  }, [said.length, question]);

  const alert = error && <Problem text={error} />;
  if (hasText === null) return <section className="explain">{alert}</section>;
  if (!hasText)
    return (
      <section className="explain">
        <div className="open">
          <h2>{t("Explain it in your own words")}</h2>
          <p>{t("This PDF has no text that can be read, so there is nothing to check your words against.")}</p>
        </div>
      </section>
    );

  if (round && question) {
    const awaited = onward < 0 && round.growing === true;
    const last = onward < 0 && !awaited;
    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
      // Enter while an input method is composing confirms the composition; it is not "send".
      if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void send();
    };
    return (
      <section className="explain telling">
        <div className="talk" ref={talk} role="log">
          <h2>{curly(question)}</h2>
          {said.length === 0 && <p className="how">{t("Explain it as if to someone who has not read the document. The pages stay closed until you finish.")}</p>}
          {said.map((s, i) => (
            <p key={i} className={s.by === "reader" ? "mine" : "asks"}>
              {curly(s.text)}
            </p>
          ))}
        </div>
        <div className="say">
          {alert}
          {hearing ? (
            <p className="ear" data-state={hearing} role="status">
              <span className="bars" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
              {STATES[hearing]}
            </p>
          ) : (
            <textarea ref={box} rows={2} value={draft} placeholder={t("Explain it here")} aria-label={t("Your explanation")} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} />
          )}
          <div className="row">
            {round.list.length > 1 && !round.growing && (
              <span className="count">
                {t("{0} of {1}", round.at + 1, round.list.length)}
              </span>
            )}
            {wondering && !hearing && (
              <span className="count turn-note thinking" role="status">
                {t("Thinking it over")}
              </span>
            )}
            {followed && !wondering && !hearing && !draft.trim() && (
              <span className="count" role="status">
                {t("No question. It is checked at the end.")}
              </span>
            )}
            <span className="gap" />
            {hearing ? (
              <button className="btn" onClick={typeInstead}>
                {t("Type instead")}
              </button>
            ) : (
              <>
                {unready && <VoiceInput disabled={false} key={question} onText={(text) => dictated(question!, text)} onError={setError} />}
                <button className="quiet" onClick={() => void (draft.trim() ? send() : Promise.resolve()).then(() => speak(question))}>
                  {t("Speak instead")}
                </button>
                <button className="btn icon primary" aria-label={t("Send")} title={t("Send (Return)")} disabled={!draft.trim()} onClick={() => void send()}>
                  <Send />
                </button>
              </>
            )}
            {!last && (
              <button className="quiet" onClick={() => leave(false)}>
                {t("Finish")}
              </button>
            )}
            <button className={draft.trim() || said.length === 0 ? "btn" : "btn primary"} disabled={awaited} onClick={() => leave(!last)}>
              {last ? t("Finish") : t("Next")}
            </button>
          </div>
        </div>
      </section>
    );
  }

  const begin = (speaking: boolean) => {
    aloud.current = speaking;
    void start(core);
  };
  const begun = Object.values(explained).some((e) => e.goes.length > 0);
  if (!begun && checking.length === 0)
    return (
      <section className="explain">
        <div className="open">
          <h2>{t("Explain it in your own words")}</h2>
          <p>{t("You explain the core of the document, a question at a time, to a listener who has not read it and asks when a reason is missing. Then your words are compared with the document.")}</p>
          {/* Above the questions: they may still be on their way, and what is pressed stays where it is. */}
          <div className="ways">
            <button className="btn primary" disabled={chosen || !providerId} onClick={() => begin(true)}>
              {chosen ? t("One moment…") : t("Speak")}
            </button>
            {!chosen && (
              <button className="btn" disabled={!providerId} onClick={() => begin(false)}>
                {t("Type")}
              </button>
            )}
          </div>
          {alert}
          {core || soFar.length > 0 ? (
            <ol className="ahead" aria-label={t("What you will explain")}>
              {(core ?? soFar).map((q) => (
                <li key={q}>{curly(q)}</li>
              ))}
              {!core && (
                <li className="yet" role="status">
                  <span className="turn-note thinking">{t("Choosing the next…")}</span>
                </li>
              )}
            </ol>
          ) : (
            finding && (
              <p className="ahead" role="status">
                <span className="turn-note thinking">{t("Choosing the questions…")}</span>
              </p>
            )
          )}
        </div>
      </section>
    );

  const all = [...(core ?? []), ...Object.keys(explained).filter((q) => !core?.includes(q))];
  const found = all.flatMap((q) => {
    const findings = explained[q]?.goes.at(-1)?.findings;
    return findings ? [{ q, findings }] : [];
  });
  /** What the listener asked last and was not answered: the reason it asked for was not given. Where something is to be gone back to already, it was asked about that. */
  const unanswered = found.flatMap(({ q, findings }) => {
    if (findings.some((f) => f.is !== "clear")) return [];
    const last = explained[q]!.goes.at(-1)!.said.at(-1);
    return last?.by === "listener" ? [{ q, ask: last.text }] : [];
  });
  const whole = found.filter(({ q, findings }) => findings.every((f) => f.is === "clear") && !unanswered.some((u) => u.q === q)).length;
  const back = found.flatMap(({ q, findings }) => findings.flatMap((f) => (f.is === "clear" ? [] : [{ q, f }])));
  const clear = found.flatMap(({ findings }) => findings.filter((f) => f.is === "clear"));
  const waiting = all.filter((q) => current(explained[q]) && !checking.includes(q));
  const rest = all.filter((q) => !explained[q]);

  return (
    <section className="explain">
      <div className="came">
        <h2>{checking.length > 0 ? <span className="turn-note thinking">{t("Comparing your words with the document…")}</span> : heading(found.length, whole, all.length, clear.length, back.length + unanswered.length)}</h2>
        {alert}
        {checking.length === 0 && [...waiting.filter((q) => !failed[q]), ...rest][0] && (
          <button className="btn primary onward" onClick={() => void goOn([...waiting.filter((q) => !failed[q]), ...rest][0]!)}>
            {waiting.some((q) => !failed[q]) ? t("Go on where you stopped") : t("Explain the next one")}
          </button>
        )}
        <div className="cols" data-one={((found.length > 0 || waiting.length > 0) && checking.length === 0 && (back.length + unanswered.length + Object.keys(failed).length === 0 || clear.length + waiting.filter((q) => !failed[q]).length === 0)) || undefined}>
          <div>
            {Object.entries(failed).map(([q, why]) => (
              <div className="card" role="alert" key={q}>
                <h3>{curly(q)}</h3>
                <p>{t("Your words are kept, but they could not be compared with the document: {0}", told(why))}</p>
                <div className="acts">
                  <button className="btn" onClick={() => void check(q)}>
                    {t("Try again")}
                  </button>
                </div>
              </div>
            ))}
            {checking.map((q) => (
              <section className="card" aria-label={t("What you said")} key={q}>
                <h3>{curly(q)}</h3>
                {explained[q]?.goes.at(-1)?.said.filter((s) => s.by === "reader").map((s, i) => <p key={i}>{s.text}</p>)}
              </section>
            ))}
            {back.map(({ q, f }, i) => (
              <Back key={`${q}${i}`} finding={f} onRead={onRead} onAsk={onAsk} onAgain={() => void start([q])} />
            ))}
            {unanswered.map(({ q, ask }) => (
              <section className="card" aria-label={t("You left a question open")} key={q}>
                <h3>{t("You left a question open")}</h3>
                <p>{curly(ask)}</p>
                <div className="acts">
                  <button className="btn" onClick={() => void start([q])}>
                    {t("Explain again")}
                  </button>
                </div>
              </section>
            ))}
            {found.length > 0 && back.length + unanswered.length === 0 && checking.length === 0 && <p className="how">{t("Nothing you said differs from the document, and no reason was missing.")}</p>}
          </div>
          <div>
            {clear.length > 0 && (
              <>
                <h3 id="explain-clear">{t("What you had right")}</h3>
                <ul className="clear" aria-labelledby="explain-clear">
                  {clear.map((f, i) => (
                    <li key={i}>
                      <Check />
                      <span>{curly(f.title)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {waiting.filter((q) => !failed[q]).length > 0 && (
              <>
                <h3 id="explain-begun">{t("Begun")}</h3>
                <ul className="rest" aria-labelledby="explain-begun">
                  {waiting
                    .filter((q) => !failed[q])
                    .map((q) => (
                      <li key={q}>
                        <button aria-label={t("Go on: {0}", q)} onClick={() => void goOn(q)}>
                          {curly(q)}
                        </button>
                      </li>
                    ))}
                </ul>
              </>
            )}
          </div>
        </div>
        {rest.length > 0 && checking.length === 0 && (
          <div className="others">
            <h3 id="explain-rest">{t("Other questions to explain")}</h3>
            <ul className="rest" aria-labelledby="explain-rest">
              {rest.map((q) => (
                <li key={q}>
                  <button aria-label={t("Explain: {0}", q)} onClick={() => void goOn(q)}>
                    {curly(q)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function heading(compared: number, whole: number, of: number, right: number, back: number): string {
  if (compared === 0) return t("You began to explain this.");
  if (whole === of) return of === 1 ? t("You explained the core idea.") : of === 2 ? t("You explained both core ideas.") : t("You explained all {0} core ideas.", inWords(of));
  if (whole > 0) return t("You explained {0} of the {1} core ideas.", inWords(whole), inWords(of));
  if (right > 0 && back > 0) return `${right === 1 ? t("You had one thing right") : t("You had {0} things right", inWords(right))}${back === 1 ? t(", and there is one to go back to.") : t(", and there are {0} to go back to.", inWords(back))}`;
  if (compared < of || of === 1) return t("There is something to go back to.");
  return of === 2 ? t("Both core ideas are worth going back to.") : t("All {0} core ideas are worth going back to.", inWords(of));
}

/** One thing to go back to: what the reader said, and what the document says or what is missing. */
function Back({ finding: f, onRead, onAsk, onAgain }: { finding: Exclude<Finding, { is: "clear" }>; onRead: ExplainProps["onRead"]; onAsk: ExplainProps["onAsk"]; onAgain: () => void }) {
  const at = f.is !== "parts" && f.page !== undefined && f.text !== undefined ? { page: f.page, quote: f.text } : null;
  return (
    <section className="card" aria-label={f.title}>
      {f.is === "parts" && <p className="how">{t("You judge otherwise than the author")}</p>}
      <h3>{curly(f.title)}</h3>
      <dl>
        {f.said && (
          <>
            <dt>{t("You said")}</dt>
            <dd>“{curly(f.said)}”</dd>
          </>
        )}
        {f.is === "differs" ? (
          <>
            {f.why && (
              <>
                <dt>{t("Instead")}</dt>
                <dd>{curly(f.why)}</dd>
              </>
            )}
            <dt>{t("Page {0}", f.page)}</dt>
            <dd className="print">{f.text}</dd>
          </>
        ) : f.is === "parts" ? (
          f.open && (
            <>
              <dt>{t("Still to show")}</dt>
              <dd>{curly(f.open)}</dd>
            </>
          )
        ) : (
          <>
            <dt>{t("Missing")}</dt>
            <dd>{curly(f.missing)}</dd>
          </>
        )}
      </dl>
      <div className="acts">
        {f.is === "gap" && f.ask && (
          <button className="flagged" onClick={() => onAsk(f.ask!, at)}>
            {curly(f.ask)}
          </button>
        )}
        {at && (
          <button className="btn" onClick={() => onRead(at)}>
            {t("Open page {0}", at.page)}
          </button>
        )}
        <button className="btn" onClick={onAgain}>
          {t("Explain again")}
        </button>
      </div>
    </section>
  );
}
