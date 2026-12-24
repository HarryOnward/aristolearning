import { language, LANGUAGES, t } from "../../shared/i18n";
import { useCallback, useEffect, useState } from "react";
import type { ProviderInfo } from "../../shared/api";
import { Chooser, LanguageChooser, PlaceChooser } from "./Chooser";
import { whenChosen } from "./ChooseHere";
import { Collection } from "./Collection";
import { Keys } from "./Keys";
import { Library } from "./Library";
import { Mishap } from "./Mishap";
import { NewVersion } from "./NewVersion";
import { keepBringing } from "./daily";
import { Reading } from "./reading";
import { Reader } from "./Reader";
import { SoundButton } from "./sound/SoundButton";
import { YourReading } from "./your-reading/YourReading";
import type { PointId } from "../../shared/types";

/** Kept once the reader has put off choosing an AI: from then on it is for them to ask. */
const LATER = "reading-app.ai-later";

/** A document opened from a collection remembers it (`from`), and the question on its map (`mapAt`) or in its list (`listAt`) it was opened from, so that going back leads there. */
type View = { view: "library" } | { view: "doc"; id: string; page?: number; words?: string; note?: number; asked?: { n: number; i: number }; claim?: string; from?: string; mapAt?: PointId; listAt?: number } | { view: "collection"; id: string; mapAt?: PointId; listAt?: number };

export function App() {
  const [at, go] = useState<View>({ view: "library" });
  const [ais, setAis] = useState<ProviderInfo[]>([]);
  /** The card over the library: its language, where it is kept, and then who answers, as the app first opens; the language, or the other two, once the reader asks for it. */
  const [choosing, setChoosing] = useState<"first" | "language" | "place" | "ai" | "change" | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  /** Whether the card that tells what was read lies on the ground, where the library's sheet then is not. */
  const [reading, setReading] = useState(false);
  /** What is open in the library, so that coming back from a document leads there. */
  const [topic, setTopic] = useState<string | null>(null);
  const list = useCallback(async () => {
    const all = await window.app.providers.list();
    setAis(all);
    return all;
  }, []);
  // Asked as the app opens, until there is an answer or it is put off; with only one AI there is nothing to choose.
  const askWho = (all: ProviderInfo[]) => setChoosing(all.length > 1 && !all.some((a) => a.chosen) && !localStorage.getItem(LATER) ? "ai" : null);
  const askNext = (all: ProviderInfo[], root: string | null | undefined) => (root === null ? setChoosing("place") : askWho(all));
  useEffect(() => {
    void (async () => {
      // A library that cannot be asked about says so itself.
      const [all, root, tongue] = await Promise.all([list().catch(() => []), window.app.library.root().catch(() => undefined), window.app.language.get().catch(() => ({ chosen: true }))]);
      setPlace(root ?? null);
      if (!tongue.chosen) setChoosing("first");
      else askNext(all, root);
    })();
  }, [list]);
  useEffect(keepBringing, []);
  // The card is of the library: it is not open still when the reader comes back from a document, nor under a card that asks something.
  const away = at.view !== "library" || choosing !== null;
  useEffect(() => {
    if (away) setReading(false);
  }, [away]);
  // One chosen in a document is known in the library too.
  useEffect(() => whenChosen(() => void list().catch(() => {})), [list]);

  return (
    <>
      <Mishap key={JSON.stringify(at)} onBack={() => go({ view: "library" })}>
        {screen()}
      </Mishap>
      <Keys />
      {/* Of the whole app, so that it is in the same place on every screen. Not while a card asks who is to answer. */}
      {!(at.view === "library" && choosing) && <SoundButton />}
    </>
  );

  function screen() {
    if (at.view === "library") {
      const answers = ais.find((a) => a.chosen);
      return (
        <>
          <div className={choosing ? "choosing" : reading ? "reading-shown" : undefined} inert={choosing !== null}>
            <Library place={place} topic={topic} onTopic={setTopic} answers={answers?.name} onPlace={setPlace} onOpen={(id, hit) => go({ view: "doc", id, ...hit })} onOpenCollection={(id, n) => go({ view: "collection", id, ...(n !== undefined ? { listAt: n } : {}) })} />
            {!choosing && <NewVersion />}
            {!choosing && (
              <p className="painting-name answers-by">
                {ais.length > 1 && <button aria-label={answers && t("Answers by {0}, change", answers.name)} title={answers && t("Answers by {0}", answers.name)} onClick={() => setChoosing("change")}>
                  {answers ? answers.name : t("Choose an AI")}
                </button>}
                <button aria-label={t("Language: {0}, change", LANGUAGES.find((l) => l.value === language())!.label)} title={t("Language")} onClick={() => setChoosing("language")}>
                  {LANGUAGES.find((l) => l.value === language())!.label}
                </button>
              </p>
            )}
          </div>
          {/* In the corner, beside the sound's button. Not while a card asks something. */}
          {!choosing && <YourReading open={reading} onOpen={setReading} />}
          {(choosing === "first" || choosing === "language") && (
            <LanguageChooser
              first={choosing === "first"}
              onClose={() => setChoosing(null)}
              onChosen={(to) => {
                if (to !== language()) window.location.reload();
                else if (choosing === "first") askNext(ais, place);
                else setChoosing(null);
              }}
            />
          )}
          {choosing === "place" && (
            <PlaceChooser
              onClose={() => setChoosing(null)}
              onChosen={(root) => {
                setPlace(root);
                askWho(ais);
              }}
            />
          )}
          {(choosing === "ai" || choosing === "change") && (
            <Chooser
              ais={ais}
              {...(choosing === "change" && place ? { place, onPlace: setPlace } : {})}
              onClose={() => {
                if (choosing === "ai") localStorage.setItem(LATER, "yes");
                setChoosing(null);
              }}
              onChosen={() => {
                setChoosing(null);
                void list();
              }}
            />
          )}
        </>
      );
    }
    if (at.view === "collection") {
      const { id } = at;
      return (
        <Reading.Provider value={{ id, collection: true }}>
          <Collection id={id} {...(at.mapAt ? { mapAt: at.mapAt } : {})} {...(at.listAt !== undefined ? { listAt: at.listAt } : {})} onBack={() => go({ view: "library" })} onOpenDoc={(docId, page, left) => go({ view: "doc", id: docId, from: id, ...(page ? { page } : {}), ...left })} />
        </Reading.Provider>
      );
    }
    const { from, mapAt, listAt } = at;
    return (
      <Reading.Provider value={{ id: at.id }}>
        <Reader id={at.id} {...(at.asked ? { asked: at.asked } : {})} {...(at.page ? { page: at.page } : {})} {...(at.words ? { words: at.words } : {})} {...(at.note !== undefined ? { note: at.note } : {})} {...(at.claim ? { claim: at.claim } : {})} backLabel={!from ? t("Library") : mapAt || listAt !== undefined ? t("Back to the answer") : t("Collection")} onBack={() => go(from ? { view: "collection", id: from, ...(mapAt ? { mapAt } : listAt !== undefined ? { listAt } : {}) } : { view: "library" })} />
      </Reading.Provider>
    );
  }
}
