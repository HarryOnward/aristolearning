import { t } from "../../shared/i18n";
import { Chevron } from "./icons";
import { useEffect, useRef, useState } from "react";
import type { Section } from "../../shared/sections";
import type { Place } from "../../shared/types";
import "./whereabouts.css";

/** The section a place is in: the last one that begins there or before. */
const sectionAt = (sections: readonly Section[], at: Place): number => sections.findLastIndex((s) => s.page < at.page || (s.page === at.page && s.y <= at.y));

/**
 * Which page of how many the reader is at. Behind it are the ways to another: by its number, or by the document's
 * sections, which are looked for when they are first wanted (`sections` is null until they are known).
 */
export function Whereabouts({ page, at, pages, sections, onWanted, onGo }: { page: number; /** Where on it the reader is, looked for when it is wanted. */ at: () => Place; pages: number; sections: Section[] | null; onWanted: () => void; onGo: (to: Place) => void }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const root = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!open) return;
    onWanted();
    const press = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.stopPropagation();
      setOpen(false);
      opener.current?.focus();
    };
    const away = (e: Event) => !(e.target instanceof Node && root.current?.contains(e.target)) && setOpen(false);
    document.addEventListener("keydown", press, true);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", press, true);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);
  useEffect(() => {
    if (open) list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "center" });
  }, [open, sections]);

  const go = (to: Place) => {
    setOpen(false);
    setTyped("");
    onGo(to);
  };
  const wanted = Number(typed);
  const there = Number.isInteger(wanted) && wanted >= 1 && wanted <= pages;
  const now = sections ? sectionAt(sections, at()) : -1;
  return (
    <span className="whereabouts" ref={root}>
      <button className="quiet" ref={opener} aria-expanded={open} aria-label={t("Page {0} of {1}: contents", page, pages)} title={t("Contents")} onClick={() => setOpen((on) => !on)}>
        {page} / {pages}
        <Chevron />
      </button>
      {open && (
        <div className="contents" role="group" aria-label={t("Contents")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (there) go({ page: wanted, y: 0 });
            }}
          >
            <label>
              {t("Go to page")}
              <input autoFocus inputMode="numeric" value={typed} placeholder={String(page)} aria-invalid={(typed !== "" && !there) || undefined} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} />
            </label>
            <span role="status">{typed !== "" && !there ? t("Pages 1 to {0}", pages) : ""}</span>
          </form>
          {sections === null ? (
            <p role="status">{t("Finding the sections…")}</p>
          ) : (
            sections.length > 0 && (
              <ol ref={list}>
                {sections.map((s, i) => (
                  <li key={`${s.page} ${s.y} ${s.title}`}>
                    <button aria-current={i === now || undefined} onClick={() => go({ page: s.page, y: s.y })}>
                      <span>{s.title}</span>
                      <span className="page">{s.page}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )
          )}
        </div>
      )}
    </span>
  );
}
