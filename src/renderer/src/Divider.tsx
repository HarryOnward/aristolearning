import { t } from "../../shared/i18n";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";

/** How far one press of an arrow key moves it, in pixels. */
const STEP = 24;

type Width = (width: number | null) => void;

/** What taking hold of something and dragging it does to the width of what is open beside the pages: `width` is the one it has, and `onWidth` is told the new one; a double click gives back the usual one, and the arrow keys move it too. */
function useWidth(width: number, onWidth: Width) {
  const from = useRef<{ x: number; width: number } | null>(null);
  const end = () => {
    from.current = null;
    document.body.classList.remove("resizing");
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      from.current = { x: e.clientX, width };
      // Nothing glides after the pointer: while it is dragged, everything is where the pointer puts it.
      document.body.classList.add("resizing");
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (from.current) onWidth(from.current.width + from.current.x - e.clientX);
    },
    // Or it would begin to select the text it is dragged over.
    onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onDoubleClick: () => onWidth(null),
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      const by = e.key === "ArrowLeft" ? STEP : e.key === "ArrowRight" ? -STEP : 0;
      if (!by) return;
      e.preventDefault();
      onWidth(width + by);
    },
  };
}

/** What says, to whoever has the screen read out or uses the keyboard, that this is the line the width is changed by. `label` names it where what it gives a width to is something else. */
const line = (width: number, label = t("Width of what is beside the page")) => ({ role: "separator", "aria-orientation": "vertical", "aria-label": label, "aria-valuenow": width, tabIndex: 0, title: t("Drag to resize. Double-click for the usual width.") }) as const;

/**
 * The line between the pages and what is open beside them, at the page's edge. Dragging it (or the arrow keys,
 * when it has the focus) gives what is beside them a new width; a double click gives back the usual one.
 * It stays in sight while the pages scroll under it. `label` names it where what it gives a width to is something else.
 */
export function Divider({ at, height, width, onWidth, label }: { at: number; height: number; width: number; onWidth: Width; label?: string }) {
  return (
    <div className="divider-rail">
      <div className="divider" {...line(width, label)} style={{ left: `${at}px`, height: `${height}px` }} {...useWidth(width, onWidth)} />
    </div>
  );
}

/**
 * The edge of what is open itself, where a reader takes hold of it to make it wider: it does what the line does.
 * Beside the pages the line is there too, so this is for the pointer only; `alone`, where what is open lies over
 * the page and there is no line, it is the line.
 */
export function Edge({ width, onWidth, alone = false }: { width: number; onWidth: Width; alone?: boolean }) {
  const held = useWidth(width, onWidth);
  return alone ? <div className="edge" data-alone {...line(width)} {...held} /> : <div className="edge" aria-hidden tabIndex={-1} {...held} />;
}
