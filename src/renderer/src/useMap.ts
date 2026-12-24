import { useEffect, useRef, useState } from "react";
import type { PointId, Question } from "../../shared/types";
import type { Desk, Suggested } from "./Conversation";
import type { MapOf } from "./QuestionMap";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * What stands between the questions of a document, or of a collection, and the map of them. The questions are kept by
 * the conversation: `conversation` is what it is given so as to tell of them, and `map` is what the map is given.
 */
export function useMap(id: string, collection = false): { conversation: { onAll: (questions: Question[], running: number | null, suggested: Suggested) => void; desk: React.RefObject<Desk | null> }; map: MapOf } {
  const [all, setAll] = useState<{ questions: Question[]; running: number | null } & Suggested>({ questions: [], running: null, ready: false, starters: [], canSuggest: false, suggesting: false });
  const desk = useRef<Desk | null>(null);
  const [placing, setPlacing] = useState(false);
  /** Why questions could not be put on the map. */
  const [lost, setLost] = useState<string | null>(null);
  const [auto, setAuto] = useState(true);
  /** The reader's words that are being compared with an answer, and why some could not be. */
  const [comparing, setComparing] = useState<MapOf["comparing"]>({});
  /** Which question is open on the map, while the reader is somewhere else. */
  const [opened, setOpened] = useState<PointId | null | undefined>(undefined);

  useEffect(() => void window.app.map.auto().then(setAuto, () => {}), []);
  useEffect(() => {
    setPlacing(false);
    setLost(null);
    setOpened(undefined);
    setComparing({});
    return window.app.map.onUpdate((u) => {
      if (u.docId !== id || (u.collection === true) !== collection) return;
      setPlacing(u.type === "placing");
      setLost(u.type === "failed" ? u.message : null);
    });
  }, [id, collection]);

  const failed = (e: unknown) => setLost(message(e));
  const compare = async (point: PointId) => {
    const mine = { failed: null };
    setComparing((c) => ({ ...c, [point]: mine }));
    let why: string | null = null;
    try {
      await desk.current?.compare(point);
    } catch (e) {
      why = message(e);
    }
    // Those begun after this one, or in another document, are not its to end.
    setComparing(({ [point]: now, ...others }) => (now === mine ? { ...others, ...(why === null ? {} : { [point]: { failed: why } }) } : { ...others, ...(now ? { [point]: now } : {}) }));
  };
  return {
    conversation: { onAll: (questions, running, suggested) => setAll({ questions, running, ...suggested }), desk },
    map: {
      ...all,
      own: `map/${collection ? "collection/" : ""}${id}`,
      opened,
      onOpened: setOpened,
      placing,
      problem: lost,
      auto,
      onAuto: (on) => {
        setAuto(on);
        void window.app.map.auto(on).catch(failed);
      },
      onSuggest: () => void desk.current?.suggest().catch(failed),
      onWriting: () => desk.current?.prepare(),
      onAsk: async (question, about) => desk.current?.ask(question, about),
      onBegin: async (question, suggested) => desk.current?.begin(question, null, suggested),
      onPlace: (ids) => void desk.current?.place(ids).catch(failed),
      onMove: async (point, move) => desk.current?.move(point, move),
      onSay: async (point, text) => desk.current?.say(point, text),
      onCompare: (point) => void compare(point),
      comparing,
    },
  };
}
