import { t } from "../../shared/i18n";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";

/** How far one press of an arrow key moves it, in pixels. */
const STEP = 24;

/**
 * The line between the pages and what is open beside them, at the page's edge. Dragging it (or the arrow keys,
 * when it has the focus) gives what is beside them a new width; a double click gives back the usual one.
 * It stays in sight while the pages scroll under it.
 */
export function Divider({ at, height, width, onWidth }: { at: number; height: number; width: number; onWidth: (width: number | null) => void }) {
  const from = useRef<{ x: number; width: number } | null>(null);
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, width };
    // Nothing glides after the pointer: while it is dragged, everything is where the pointer puts it.
    document.body.classList.add("resizing");
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (from.current) onWidth(from.current.width + from.current.x - e.clientX);
  };
  const end = () => {
    from.current = null;
    document.body.classList.remove("resizing");
  };
  const press = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = e.key === "ArrowLeft" ? STEP : e.key === "ArrowRight" ? -STEP : 0;
    if (!by) return;
    e.preventDefault();
    onWidth(width + by);
  };
  return (
    <div className="divider-rail">
      <div
        className="divider"
        role="separator"
        aria-orientation="vertical"
        aria-label={t("Width of what is beside the page")}
        aria-valuenow={width}
        tabIndex={0}
        title={t("Drag to resize. Double-click for the usual width.")}
        style={{ left: `${at}px`, height: `${height}px` }}
        onPointerDown={start}
        onPointerMove={move}
        // Or it would begin to select the text it is dragged over.
        onMouseDown={(e) => e.preventDefault()}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onDoubleClick={() => onWidth(null)}
        onKeyDown={press}
      />
    </div>
  );
}
