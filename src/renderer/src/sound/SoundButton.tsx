import { t } from "../../../shared/i18n";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Note } from "../icons";
import { appDesk, type Desk } from "./desk";
import { pour, type Pour } from "./pour";
import { SoundPanel } from "./SoundPanel";
import "./sound.css";

/** In the window's lower left corner: opens the background sound's panel, which stands on it. The sound goes on when the panel is closed. */
export function SoundButton({ desk = appDesk() }: { desk?: Desk }) {
  const { playing } = useSyncExternalStore(desk.subscribe, () => desk.state);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** The picture of the panel on its way into the button, or back out of it. */
  const pouring = useRef<Pour | null>(null);

  const close = useCallback(() => {
    if (pouring.current) pouring.current.down();
    else if (panel.current && button.current) pouring.current = pour(panel.current, button.current, false, () => (pouring.current = null));
    setOpen(false);
  }, []);
  useEffect(() => () => pouring.current?.stop(), []);

  // It is there to be used at once, but seen only when its picture has come up out of the button. One that is still
  // on its way down turns round.
  useLayoutEffect(() => {
    if (open) panel.current!.style.opacity = "0";
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const el = panel.current!;
    const show = () => void (el.style.opacity = "");
    pouring.current ??= pour(el, button.current!, true, () => (pouring.current = null));
    if (pouring.current) pouring.current.up(show);
    else show();
    el.focus();
    const press = (e: PointerEvent) => {
      if (e.target instanceof Node && !panel.current?.contains(e.target) && !button.current?.contains(e.target)) close();
    };
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
  }, [open, close]);

  return (
    <>
      <button
        ref={button}
        className="sound-button"
        aria-label={playing ? t("Background sound, playing") : t("Background sound")}
        title={t("Background sound")}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-playing={playing || undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Note />
      </button>
      {open && (
        <div
          ref={panel}
          className="sound"
          role="dialog"
          aria-labelledby="sound-name"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            close();
            button.current?.focus();
          }}
        >
          <SoundPanel desk={desk} />
        </div>
      )}
    </>
  );
}
