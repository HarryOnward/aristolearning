import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { said, t } from "../../../shared/i18n";
import { gridOf, type ReadingSummary } from "../../../shared/readings";
import { groundPicture } from "../ground-picture";
import { Days } from "../icons";
import { colourOf, pixelsOf, poolOf } from "./colours";
import { pictureOf, type Shown } from "./picture";
import { dayTold, monthName, readSaid, spaced, sumSaid } from "./words";
import "./your-reading.css";

export type { Shown } from "./picture";

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** How far the card keeps from the window's upper edge, and from its lower one, where the corner's buttons are with a little air over them. */
const CLEAR = { above: 12, below: 54 };

/**
 * In the library's lower left corner, beside the background sound's button: opens the card that tells what was read.
 * Half a year of days, each the deeper the more was read on it and in a colour of the painting the ground is made of;
 * under them about how much it all comes to, the book that is as long, and how many documents and questions it was.
 * The card can be saved as a picture, in which nothing that was read is named.
 *
 * Whether it is open is kept by whoever holds it, since the library's sheet gives way to the card. It is put away by
 * Escape, by a press anywhere else, and by its button.
 */
export function YourReading({ open, onOpen, picture = pictureOf }: { open: boolean; onOpen: (open: boolean) => void; picture?: (shown: Shown) => Promise<Uint8Array> }) {
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLElement>(null);
  /** What was read, or why that cannot be told; nothing until one of them is known. */
  const [told, setTold] = useState<{ summary: ReadingSummary } | { trouble: string } | null>(null);
  const [saving, setSaving] = useState(false);
  /** The name of the file the picture was saved as. */
  const [saved, setSaved] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  /** Which opening this is: what was asked for in an earlier one is not said in this one. */
  const round = useRef(0);

  // Asked anew each time it is opened: more may have been read since.
  useEffect(() => {
    if (!open) return;
    const now = ++round.current;
    window.app.reading.summary().then(
      (summary) => now === round.current && setTold({ summary }),
      (e: unknown) => now === round.current && setTold({ trouble: message(e) }),
    );
    // Put away, it forgets what it told: opened again, it comes only once it has been told anew, and is not for a
    // moment what it was the time before.
    return () => {
      round.current++;
      setTold(null);
      setSaving(false);
      setSaved(null);
      setTrouble(null);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      if (e.target instanceof Node && !card.current?.contains(e.target) && !button.current?.contains(e.target)) onOpen(false);
    };
    // A file or an address dragged over the window is for the library, whose sheet is not there while the card is.
    const drag = (e: DragEvent) => {
      if ([...(e.dataTransfer?.types ?? [])].some((type) => type === "Files" || type === "text/uri-list")) onOpen(false);
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("dragenter", drag, true);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("dragenter", drag, true);
    };
  }, [open, onOpen]);

  // It holds the keyboard once it is there, so that Escape puts it away.
  const there = open && told !== null;
  useEffect(() => {
    if (there) card.current?.focus();
  }, [there]);
  // It lies in the middle of the window as it comes, and its top then stays where it is: what is said under it later,
  // that the picture was saved, makes it longer downwards and does not move the days. Only in a window too low for
  // that does it move up, as far as keeps it clear of the corner's buttons.
  const cameHigh = useRef(0);
  useLayoutEffect(() => {
    const el = card.current;
    if (!there || !el) {
      cameHigh.current = 0;
      return;
    }
    // As high as it is laid out, and not as it is drawn while it comes, which is a little smaller.
    cameHigh.current ||= el.offsetHeight;
    el.style.top = `max(${CLEAR.above}px, min(calc(48% - ${cameHigh.current / 2}px), calc(100% - ${el.offsetHeight + CLEAR.below}px)))`;
    el.style.translate = "none";
  }, [there, saved, trouble]);

  // The days are in the colours of the painting the ground is made of; looked into only while the card is open.
  const painting = useSyncExternalStore(groundPicture.subscribe, groundPicture.get);
  const pool = useMemo(() => {
    const pixels = open && painting ? pixelsOf(painting) : null;
    return pixels ? poolOf(pixels) : null;
  }, [open, painting]);

  const summary = told && "summary" in told ? told.summary : null;
  const grid = useMemo(() => (summary ? gridOf(summary) : null), [summary]);
  const days = useMemo(() => new Map(summary?.days.map((day) => [day.day, day])), [summary]);
  /** Whether any page has been counted; days with a question or a note alone are shown, and nothing is said of them. */
  const read = summary !== null && summary.words + summary.chars > 0;
  const shown: Shown | null =
    summary && grid
      ? {
          title: t("Your reading"),
          months: grid.months.map(({ week, month }) => ({ week, name: monthName(month - 1) })),
          squares: grid.squares.map((square) => colourOf(pool, square.day, square.level)),
          lines: read ? readSaid(summary) : [],
          spaced: spaced(),
          sum: sumSaid(summary.documents, summary.questions),
        }
      : null;

  const save = async () => {
    if (!shown) return;
    const now = round.current;
    setSaving(true);
    setSaved(null);
    setTrouble(null);
    try {
      const name = await window.app.reading.savePicture(await picture(shown));
      if (now === round.current && name !== null) setSaved(name);
    } catch (e) {
      if (now === round.current) setTrouble(message(e));
    } finally {
      if (now === round.current) setSaving(false);
    }
  };

  return (
    <>
      <button ref={button} className="reading-button" aria-label={t("Your reading")} title={t("Your reading")} aria-haspopup="dialog" aria-expanded={open} onClick={() => onOpen(!open)}>
        <Days />
      </button>
      {open && told && (
        <section
          ref={card}
          className="your-reading"
          role="dialog"
          aria-labelledby="your-reading-name"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            onOpen(false);
            button.current?.focus();
          }}
        >
          <header>
            <h2 id="your-reading-name">{t("Your reading")}</h2>
            {read && (
              <button className="btn" disabled={saving} onClick={() => void save()}>
                {t("Save as a picture")}
              </button>
            )}
          </header>
          {"trouble" in told && (
            <p className="alert" role="alert">
              {said(told.trouble)}
            </p>
          )}
          {shown && grid && (
            <>
              <div className="months" aria-hidden="true">
                {shown.months.map((month) => (
                  <span key={month.week} style={{ left: `calc(${month.week} * var(--c))` }}>
                    {month.name}
                  </span>
                ))}
              </div>
              <div className="days" role="img" aria-label={t("The days you read on")}>
                {grid.squares.map((square, n) => (
                  <i key={square.day} data-day={square.day} data-level={square.level || undefined} title={square.level ? dayTold(days.get(square.day)!) : undefined} style={shown.squares[n] ? { backgroundColor: shown.squares[n] } : undefined} />
                ))}
              </div>
              <p className="as">{read ? shown.lines.flatMap((line, n) => [n > 0 && shown.spaced ? " " : null, <span key={line}>{line}</span>]) : <span>{t("Pages you read are counted here from now on.")}</span>}</p>
              {shown.sum !== null && <p className="sum">{shown.sum}</p>}
              {saved !== null && (
                <div className="saved">
                  <p role="status">{t("Saved as “{0}”.", saved)}</p>
                  <button className="btn" onClick={() => window.app.outside.showSaved().catch((e: unknown) => setTrouble(message(e)))}>
                    {t("Show the file")}
                  </button>
                </div>
              )}
              {trouble !== null && (
                <p className="alert" role="alert">
                  {said(trouble)}
                </p>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
