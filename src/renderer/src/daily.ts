import { DAILY, wanted } from "../../shared/daily";
import { day } from "../../shared/day";
import { ready } from "./ready";

/** Brings the day's painting from its museum while the reader does other things, and the next day's with it, so that it is there when its day comes. */

/** Sent on the window when a painting has come. */
export const CAME = "painting-came";
/** Sent on the window when the reader has switched this on or off. */
const SWITCHED = "painting-switched";
const OFF_KEY = "painting.daily";

/** How long after the app has started, in milliseconds: it has better things to do first. */
const FIRST = 5_000;
/** How often it is seen to whether one is wanted. Where one could not be had, twice as long is waited each time, but never longer than `MOST`. */
const EVERY = 3_600_000;
const MOST = 6 * EVERY;

export const dailyOn = () => localStorage.getItem(OFF_KEY) !== "off";
export function setDaily(on: boolean) {
  if (on) localStorage.removeItem(OFF_KEY);
  else localStorage.setItem(OFF_KEY, "off");
  window.dispatchEvent(new Event(SWITCHED));
}

let under: Promise<boolean> | null = null;
/** Brings what is wanted and not there yet. False when some of it could not be had: the reader is not troubled with that, for there are other paintings. */
export function bringWanted(): Promise<boolean> {
  under ??= (async () => {
    let all = true;
    try {
      for (const key of wanted(await window.app.paintings.kept(), day(Date.now())))
        try {
          const { cut } = DAILY.find((p) => p.key === key)!;
          await window.app.paintings.keep(key, await ready(await window.app.paintings.bring(key), cut));
          window.dispatchEvent(new Event(CAME));
        } catch (e) {
          all = false;
          console.warn(`The painting ${key} could not be brought.`, e);
        }
    } catch (e) {
      all = false;
      console.warn("The paintings on this computer could not be listed.", e);
    } finally {
      under = null;
    }
    return all;
  })();
  return under;
}

/** Sees to it for as long as the app is open. Returns what stops it. */
export function keepBringing(): () => void {
  let [timer, wait, over] = [0, EVERY, false];
  const see = async () => {
    window.clearTimeout(timer);
    if (!dailyOn()) return;
    const all = await bringWanted();
    if (over) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void see(), wait);
    wait = all ? EVERY : Math.min(MOST, 2 * wait);
  };
  const anew = () => {
    wait = EVERY;
    void see();
  };
  timer = window.setTimeout(anew, FIRST);
  window.addEventListener("online", anew);
  window.addEventListener(SWITCHED, anew);
  return () => {
    over = true;
    window.clearTimeout(timer);
    window.removeEventListener("online", anew);
    window.removeEventListener(SWITCHED, anew);
  };
}
