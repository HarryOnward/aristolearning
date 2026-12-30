import { language, LANGUAGES, said, t, type Language } from "../../shared/i18n";
import { tt } from "./tt";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { Models, ProviderInfo, Readiness } from "../../shared/api";
import { shortPath } from "./words";
import "./chooser.css";

/** A folder, which is broken into lines, when it has to be, after one of its parts. */
const Folder = ({ path }: { path: string }) =>
  shortPath(path)
    .split(/(?<=[\\/])/)
    .map((part, i) => (
      <Fragment key={i}>
        {i > 0 && <wbr />}
        {part}
      </Fragment>
    ));

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The card on which the reader chooses, before anything else, the language of the interface, each by its own name. */
export function LanguageChooser({ first, onChosen, onClose }: { first: boolean; onChosen: (to: Language) => void; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.focus(), []);
  const choose = (to: Language) => {
    setError(null);
    setBusy(true);
    window.app.language.choose(to).then(
      () => {
        // What was last asked tells nothing of someone who has just said which language is theirs.
        localStorage.removeItem("reading-app.asks");
        onChosen(to);
      },
      (e: unknown) => {
        setError(message(e));
        setBusy(false);
      },
    );
  };
  return (
    <div className="choosing-ground">
      <div className="chooser of-language" role="dialog" aria-modal="true" aria-labelledby="chooser-name" tabIndex={-1} ref={card} onKeyDown={(e) => e.key === "Escape" && !busy && !first && onClose()}>
        <h1 id="chooser-name">{t("Language")}</h1>
        {error && <p role="alert">{said(error)}</p>}
        <div className="ways">
          {LANGUAGES.map(({ value, label, tag }) => (
            <button key={value} className={value === language() ? "btn primary" : "btn"} lang={tag} aria-pressed={first ? undefined : value === language()} disabled={busy} onClick={() => choose(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The card on which the reader chooses, before anything else, the folder their library is kept in: the one the app offers to make, or any other. */
export function PlaceChooser({ onChosen, onClose }: { onChosen: (root: string) => void; onClose: () => void }) {
  const [usual, setUsual] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    card.current?.focus();
    window.app.library.usual().then(setUsual, (e: unknown) => setError(message(e)));
  }, []);
  const choose = async (asked: () => Promise<string | null>) => {
    setError(null);
    setBusy(true);
    try {
      const root = await asked();
      if (root) return onChosen(root);
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  };

  return (
    <div className="choosing-ground">
      <div className="chooser" role="dialog" aria-modal="true" aria-labelledby="chooser-name" tabIndex={-1} ref={card} onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}>
        <h1 id="chooser-name">{t("Where should your reading be kept?")}</h1>
        <div className="state" role="status">
          {error ? (
            <p>{said(error)}</p>
          ) : (
            <>
              <p>{t("Your documents, notes and questions go in this folder.")}</p>
              {usual && <p className="path"><Folder path={usual} /></p>}
            </>
          )}
        </div>
        <div className="ways">
          <button className="btn" disabled={busy} onClick={() => void choose(() => window.app.library.choose())}>
            {t("Another folder…")}
          </button>
          <button className="btn primary" disabled={busy || !usual} onClick={() => void choose(() => window.app.library.choose(true))}>
            {t("Keep it here")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The card on which the reader chooses which AI answers: over the painting as the app opens, over the library when it is to be changed, and over a page on which none was found to have been chosen.
 * With `place`, the folder the library is kept in, that can be seen and changed there too.
 */
export function Chooser({ ais, place, onPlace, onChosen, onClose }: { ais: ProviderInfo[]; place?: string; onPlace?: (root: string) => void; onChosen: (id: string) => void; onClose: () => void }) {
  const before = ais.find((a) => a.chosen)?.id;
  const [at, setAt] = useState(before ?? ais[0]!.id);
  /** What each was found to be; one that is still being asked is not here. */
  const [found, setFound] = useState<Record<string, Readiness>>({});
  /** The models of each that is ready, once it has named them, and the one picked for each: null is its own choice. */
  const [models, setModels] = useState<Record<string, Models>>({});
  const [picked, setPicked] = useState<Record<string, string | null>>(() => Object.fromEntries(ais.map((a) => [a.id, a.model])));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** The command that was put on the clipboard last. */
  const [copied, setCopied] = useState<string | null>(null);
  /** The one the reader is signing in to, and whether they asked for the way to do so by hand. */
  const [signing, setSigning] = useState<string | null>(null);
  /** Whether that is not signing in yet but having its program installed. */
  const [installing, setInstalling] = useState(false);
  const [byHand, setByHand] = useState(false);
  /** The site picked for each whose maker has several, and whether one who is signed in wants to be so with another account. */
  const [sites, setSites] = useState<Record<string, string>>({});
  const [again, setAgain] = useState(false);
  const now = useRef<string | null>(null);
  /** Why signing in to each, or having it installed, did not work: kept while another one is looked at. */
  const why = useRef<Record<string, string>>({});
  now.current = signing;
  const card = useRef<HTMLDivElement>(null);
  const live = useRef(true);
  const know = (id: string, r: Readiness) => {
    if (!live.current) return;
    setFound((f) => ({ ...f, [id]: r }));
    // Without its models it can be chosen all the same.
    if (r.state === "ready") window.app.providers.models(id).then((m) => live.current && setModels((all) => ({ ...all, [id]: m })), () => {});
  };
  const look = useCallback((id: string) => {
    setError(null);
    setFound(({ [id]: _old, ...rest }) => rest);
    window.app.providers.check(id).then(
      (r) => know(id, r),
      (e: unknown) => live.current && setError(message(e)),
    );
  }, []);
  useEffect(() => {
    live.current = true;
    ais.forEach((a) => look(a.id));
    card.current?.focus();
    return () => {
      live.current = false;
      if (now.current) void window.app.providers.stopSignIn(now.current).catch(() => {});
    };
  }, []);

  const stop = () => {
    if (!signing) return;
    void window.app.providers.stopSignIn(signing).catch(() => {});
    setSigning(null);
  };
  const begin = (id: string, what: "signIn" | "install") => {
    setError(null);
    delete why.current[id];
    setByHand(false);
    setInstalling(what === "install");
    setSigning(id);
    (what === "signIn" && where ? window.app.providers.signIn(id, where.name) : window.app.providers[what](id)).then(
      (r) => {
        if (!live.current || now.current !== id) return;
        setSigning(null);
        setAgain(false);
        know(id, r);
      },
      (e: unknown) => {
        if (!live.current || now.current !== id) return;
        setSigning(null);
        setError((why.current[id] = message(e)));
      },
    );
  };

  const name = ais.find((a) => a.id === at)!.name;
  const was = found[at];
  const is: Readiness | undefined = again && was?.state === "ready" && was.sites ? { state: "signed-out", how: "browser", command: was.sites[0]!.command, sites: was.sites } : was;
  const its = models[at];
  const model = picked[at] ?? null;
  const out = is?.state === "signed-out" && is.how !== "app" ? is : null;
  /** Where they sign in, for a maker with several sites. */
  const where = out?.sites && (out.sites.find((s) => s.name === sites[at]) ?? out.sites[0]);
  const command = where?.command ?? out?.command ?? "";
  const toGet = is?.state === "missing" ? is.install : undefined;
  const gone = model !== null && its !== undefined && its.list.length > 0 && !its.list.some((m) => m.id === model);
  const choose = async () => {
    setSaving(true);
    try {
      await window.app.providers.choose(at, gone ? null : model);
      onChosen(at);
    } catch (e) {
      setError(message(e));
      setSaving(false);
    }
  };

  const howTo = (home: string) => (
    <a
      href={home}
      onClick={(e) => {
        e.preventDefault();
        window.app.outside.open(home).catch((err: unknown) => setError(message(err)));
      }}
    >
      {t("How to install it")}
    </a>
  );

  return (
    <div className="choosing-ground">
      <div className="chooser of-ais" role="dialog" aria-modal="true" aria-labelledby="chooser-name" tabIndex={-1} ref={card} onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h1 id="chooser-name">{t("Who answers your questions?")}</h1>
        <div className="ais" role="group" aria-label={t("AI")}>
          {ais.map((a) => (
            <button key={a.id} aria-pressed={a.id === at} data-absent={found[a.id]?.state === "missing" || undefined} onClick={() => a.id !== at && (stop(), setError(why.current[a.id] ?? null), setAgain(false), setAt(a.id))}>
              {a.name}
            </button>
          ))}
        </div>
        <div className="state" role="status">
          {error ? (
            <p>{said(error)}</p>
          ) : !is ? (
            <p>{t("Looking for {0}…", name)}</p>
          ) : is.state === "ready" ? (
            <>
              <p>{gone ? t("The model you chose is no longer offered.") : t("Ready on this computer.")}</p>
              {its && its.list.length > 0 && (
                <label className="model">
                  <span>{t("Model")}</span>
                  <select value={gone ? "" : (model ?? "")} onChange={(e) => setPicked((p) => ({ ...p, [at]: e.target.value || null }))}>
                    <option value="">{its.usual ? t("Default ({0})", its.usual) : t("Default")}</option>
                    {its.list.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {is.sites && (
                <button className="btn copy" onClick={() => setAgain(true)}>
                  {t("Use another account")}
                </button>
              )}
            </>
          ) : is.state === "signed-out" && is.how === "app" ? (
            <p>{t("Not signed in yet. Open {0}, sign in there, then check again.", is.app)}</p>
          ) : is.state === "signed-out" && !signing ? (
            <>
              <p>{again ? t("Your browser will open, and you sign in there with the other account.") : is.how === "browser" ? t("Not signed in yet. Your browser will open, and you sign in there.") : t("Not signed in yet. A window will open, and then your browser, where you sign in.")}</p>
              {is.needs && <p>{said(is.needs)}</p>}
              {where && (
                <label className="model">
                  <span>{t("Account")}</span>
                  <select value={where.name} onChange={(e) => setSites((all) => ({ ...all, [at]: e.target.value }))}>
                    {is.sites!.map((s) => (
                      <option key={s.name}>{s.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </>
          ) : is.state === "signed-out" && !byHand ? (
            <>
              <p>{is.how === "browser" ? t("Continue in your browser. This card moves on once you are signed in.") : t("Press Return in the window that has opened, then continue in your browser. This card moves on once you are signed in.")}</p>
              <button className="btn copy" onClick={() => setByHand(true)}>
                {t("Nothing opened?")}
              </button>
            </>
          ) : is.state === "signed-out" ? (
            <>
              <p>{t("Open Terminal, paste this line and press Return.")}</p>
              <code>{command}</code>
              <button
                className="btn copy"
                onClick={() =>
                  void window.app.outside
                    .copy(command)
                    .then(() => setCopied(command))
                    .catch((err: unknown) => setError(message(err)))
                }
              >
                {copied === command ? t("Copied") : t("Copy the command")}
              </button>
            </>
          ) : toGet && signing ? (
            <p>
              {t("It is being installed in the window that has opened. This card moves on once it is done.")} {howTo(is.home)}
            </p>
          ) : toGet ? (
            <p>
              {is.old
                ? tt("The program {0} on this computer is too old. The newest can be installed from {1}, about {2} MB.", <b>{toGet.program}</b>, toGet.from, toGet.megabytes)
                : is.program
                ? // Shown to whoever has that app and to whoever has nothing: which of them it is, is not known.
                  tt("It needs the program {0}, which its desktop app does not bring. It can be installed from {1}, about {2} MB.", <b>{toGet.program}</b>, toGet.from, toGet.megabytes)
                : // Its name and the program's differ, as with ChatGPT and codex: what the one has to do with the other is said.
                  tt("{0} answers here through the program {1}, which was not found on this computer. It can be installed from {2}, about {3} MB. Then sign in with the account you use for {0}.", name, <b>{toGet.program}</b>, toGet.from, toGet.megabytes)}
            </p>
          ) : (
            <p>{is.old ? tt("The program {0} on this computer is too old. {1}", <b>{is.program ?? name}</b>, howTo(is.home)) : is.program ? tt("Not on this computer yet. It needs the program {0}, which its desktop app does not bring. {1}", <b>{is.program}</b>, howTo(is.home)) : tt("Not on this computer yet. {0}", howTo(is.home))}</p>
          )}
        </div>
        <div className="ways">
          <button className="btn" onClick={signing ? stop : again ? () => (setError(null), setAgain(false)) : onClose}>
            {signing ? (installing ? t("Stop waiting") : t("Stop")) : before || again ? t("Cancel") : t("Not now")}
          </button>
          {signing && (installing || !byHand) ? null : signing ? (
            <button className="btn primary" onClick={() => (stop(), look(at))}>
              {t("Check again")}
            </button>
          ) : out ? (
            <button className="btn primary" onClick={() => begin(at, "signIn")}>
              {t("Sign in")}
            </button>
          ) : toGet && !error ? (
            <button className="btn primary" onClick={() => begin(at, "install")}>
              {t("Install")}
            </button>
          ) : error || (is && is.state !== "ready") ? (
            <button className="btn primary" onClick={() => look(at)}>
              {t("Check again")}
            </button>
          ) : (
            <button className="btn primary" disabled={!is || saving} onClick={() => void choose()}>
              {before ? t("Use {0}", name) : t("Start reading")}
            </button>
          )}
        </div>
        {place && (
          <p className="kept">
            {tt("Kept in {0}", <button aria-label={t("Kept in {0}, use another folder", shortPath(place))} title={place} onClick={() => window.app.library.choose().then((root) => root && onPlace?.(root), (e: unknown) => setError(message(e)))}>
              <Folder path={place} />
            </button>)}
          </p>
        )}
      </div>
    </div>
  );
}
