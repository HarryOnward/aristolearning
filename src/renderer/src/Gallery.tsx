import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../../shared/i18n";
import { PAINTINGS, paintingOf } from "../../shared/paintings";
import type { OwnPicture } from "../../shared/types";
import { Chevron, Close, Plus } from "./icons";
import "./gallery.css";

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const byline = (p: { artist: string; date: string }) => [p.artist, p.date].filter(Boolean).join(", ");

/**
 * A press that is not the second of a double press. A picture is opened by one press on it; who presses twice, as
 * on a file, must not thereby press what then lies under the pointer.
 */
const single = (what: () => void) => (e: MouseEvent) => {
  if (e.detail < 2) what();
};

/**
 * One picture among all of them. Its small picture is asked for when it comes near what is seen of the list, so
 * that opening the gallery does not read every picture there is; where that cannot be told, it is asked for at once.
 */
function Tile({ id, name, using, picture, onOpen }: { id: string; name: string; using: boolean; picture: (id: string) => Promise<string>; onOpen: (id: string) => void }) {
  const el = useRef<HTMLButtonElement>(null);
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let gone = false;
    // One that cannot be had leaves its place empty. Why is said when it is opened.
    const bring = () =>
      void picture(id).then(
        (had) => !gone && setSrc(had),
        () => {},
      );
    if (typeof IntersectionObserver === "undefined") {
      bring();
      return () => void (gone = true);
    }
    const near = new IntersectionObserver(
      (seen) => {
        if (!seen.some((entry) => entry.isIntersecting)) return;
        near.disconnect();
        bring();
      },
      { root: el.current!.closest(".gallery-all"), rootMargin: "240px 0px" },
    );
    near.observe(el.current!);
    return () => {
      gone = true;
      near.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- for each picture, once
  }, [id]);
  return (
    <button ref={el} className="tile" data-picture={id} aria-label={name} title={name} aria-current={using ? "true" : undefined} onClick={() => onOpen(id)}>
      {src && <img src={src} alt="" draggable={false} />}
    </button>
  );
}

/**
 * All the pictures there are for the library's ground, to choose from: the reader's own, where there are any, then
 * the paintings the app comes with. It is a card of frosted glass on the ground, as the cards for the language and the AI are. A
 * press on a picture opens it large on the same card, where one button puts it on the ground; a picture that was
 * chosen stays there whatever the day, until "A new painting every day" is turned on again.
 */
export function Gallery({
  own,
  using,
  daily,
  adding,
  smallOf,
  tileOf,
  onDaily,
  onUse,
  onAdd,
  onRemove,
  onError,
  onClose,
}: {
  own: OwnPicture[];
  /** The picture on the ground now: a painting's key, or what one of the reader's own is kept as. */
  using: string;
  /** Whether each day has its own painting, and not one picture that stays. */
  daily: boolean;
  adding: boolean;
  /** A painting's small picture. */
  smallOf: (key: string) => Promise<string>;
  /** One of the reader's own, made small. */
  tileOf: (id: string) => Promise<string>;
  onDaily: (on: boolean) => void;
  onUse: (name: string) => void;
  onAdd: () => void;
  onRemove: (picture: OwnPicture) => Promise<void>;
  onError: (message: string | null) => void;
  onClose: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** Whether the press that is going on began beside the card and not on it. */
  const beside = useRef(false);

  // While it is open the rest of the window is out of reach, and the library's sheet out of sight: the ground is
  // what lies under the card.
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    root?.toggleAttribute("inert", true);
    document.documentElement.classList.add("gallery-open");
    return () => {
      root?.toggleAttribute("inert", false);
      document.documentElement.classList.remove("gallery-open");
    };
  }, []);
  // It opens where the picture on the ground is, and holds the keyboard.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "center" });
    card.current?.focus({ preventScroll: true });
  }, []);

  // The picture that is opened large, if one is: only for as long as it is one of those there are.
  const [opened, setOpened] = useState<string | null>(null);
  const painting = paintingOf(opened);
  const mine = painting ? undefined : own.find((o) => o.id === opened);
  const looking = painting || mine ? opened : null;
  // Its picture: the small one at once, and the large one in its place when that has come.
  const [large, setLarge] = useState<{ of: string; picture: string }>();
  useEffect(() => {
    if (looking === null) return;
    let [gone, whole] = [false, false];
    void (painting ? smallOf(looking) : tileOf(looking)).then(
      (picture) => !gone && !whole && setLarge({ of: looking, picture }),
      () => {},
    );
    (painting ? window.app.paintings.large(looking) : window.app.pictures.get(looking)).then(
      (picture) => {
        if (gone) return;
        whole = true;
        setLarge({ of: looking, picture });
      },
      (e: unknown) => !gone && onError(said(e)),
    );
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- for each picture that is opened, once
  }, [looking]);
  // The keyboard goes with what is shown: to what is done with the picture, and back to the picture it was opened from.
  const use = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const from = useRef<string | null>(null);
  useEffect(() => {
    if (looking !== null) {
      from.current = looking;
      (use.current?.disabled ? back.current : use.current)?.focus({ preventScroll: true });
    } else if (from.current !== null) {
      const tile = [...(list.current?.querySelectorAll<HTMLElement>("[data-picture]") ?? [])].find((el) => el.dataset["picture"] === from.current);
      (tile ?? card.current)?.focus({ preventScroll: true });
      from.current = null;
    }
  }, [looking]);

  const name = painting ? painting.title : (mine?.name ?? "");
  /** The place more of the reader's own are added from: always the first, so that it is where it was once one has come. */
  const add = (
    <button key="add" className="tile add" disabled={adding} aria-label={t("Add your own pictures")} title={t("Add your own pictures")} onClick={onAdd}>
      <Plus />
    </button>
  );
  return createPortal(
    <div className="gallery-ground" onPointerDown={(e) => void (beside.current = e.target === e.currentTarget)} onClick={(e) => beside.current && e.target === e.currentTarget && onClose()}>
      <div
        className="gallery"
        role="dialog"
        aria-modal="true"
        aria-label={t("All pictures")}
        tabIndex={-1}
        ref={card}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          if (looking !== null) setOpened(null);
          else onClose();
        }}
      >
        <header>
          {looking !== null ? (
            <button className="btn back" ref={back} onClick={single(() => setOpened(null))}>
              <Chevron back />
              {t("All pictures")}
            </button>
          ) : (
            <>
              <h1>{t("All pictures")}</h1>
              <button className="daily" role="switch" aria-checked={daily} onClick={() => onDaily(!daily)}>
                {t("A new painting every day")}
                <span className="track" aria-hidden="true" />
              </button>
            </>
          )}
          <button className="btn icon close" aria-label={t("Close")} title={t("Close")} onClick={onClose}>
            <Close />
          </button>
        </header>
        <div className="gallery-body">
          <div className="gallery-all" ref={list} inert={looking !== null}>
            {own.length > 0 && (
              <section aria-labelledby="gallery-yours">
                <h2 id="gallery-yours">{t("Your pictures")}</h2>
                <div className="tiles">
                  {add}
                  {own.map((o) => (
                    <Tile key={o.id} id={o.id} name={o.name} using={o.id === using} picture={tileOf} onOpen={setOpened} />
                  ))}
                </div>
              </section>
            )}
            {/* While the reader has none of their own, the paintings are all there is: no name stands over them, and more are added from the first place. */}
            <section aria-labelledby={own.length > 0 ? "gallery-paintings" : undefined}>
              {own.length > 0 && <h2 id="gallery-paintings">{t("Paintings")}</h2>}
              <div className="tiles">
                {own.length === 0 && add}
                {PAINTINGS.map((p) => (
                  <Tile key={p.key} id={p.key} name={p.artist ? `${p.title}, ${p.artist}` : p.title} using={p.key === using} picture={smallOf} onOpen={setOpened} />
                ))}
              </div>
            </section>
          </div>
          {looking !== null && (
            <div className="gallery-one">
              <div className="stage">{large?.of === looking && <img src={large.picture} alt={name} draggable={false} />}</div>
              <footer>
                <p className="what">
                  {painting ? (
                    <a
                      href={painting.page}
                      onClick={(e) => {
                        // The window never goes anywhere itself: the page opens in the reader's own browser.
                        e.preventDefault();
                        void window.app.outside.open(painting.page);
                      }}
                    >
                      {name}
                    </a>
                  ) : (
                    <span className="own">{name}</span>
                  )}
                  {painting && <span className="by">{byline(painting)}</span>}
                </p>
                {mine && (
                  <button className="btn" title={t("Your own file stays where it is.")} onClick={single(() => void onRemove(mine))}>
                    {t("Remove")}
                  </button>
                )}
                <button
                  className="btn primary"
                  ref={use}
                  disabled={looking === using}
                  onClick={single(() => {
                    onUse(looking);
                    onClose();
                  })}
                >
                  {looking === using ? t("In use") : t("Use as background")}
                </button>
              </footer>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
