import { t } from "../../shared/i18n";
import { Fragment, type ReactNode } from "react";
import type { DocSummary, Topic } from "../../shared/types";
import { TopicRow } from "./Topics";

/**
 * What is listed while documents are ticked, to be asked together or moved: the folders, each a row with a box that ticks all
 * that can be read in it, and under them the documents, each with its own box. Pressing a folder's row opens it out where it
 * stands, to tick only some of it. `folders` is empty where the list is flat: in a folder, and among all documents.
 * `row` is the library's own row for a document, with its box; `inside` says that it stands under its folder.
 * `first` is the row in which a new folder is being named, when one is: it stands before the folders.
 */
export function Selecting({ folders, docs, picked, open, first, row, look, onTick, onOpenOut }: { folders: { topic: Topic; docs: DocSummary[] }[]; docs: DocSummary[]; picked: Set<string>; open: string[]; first?: ReactNode; row: (d: DocSummary, inside: boolean) => ReactNode; look: (d: DocSummary) => string; onTick: (ids: string[], on: boolean) => void; onOpenOut: (id: string) => void }) {
  const foldered = folders.length > 0 || Boolean(first);
  return (
    <>
      {foldered && (
        <>
          <h2>{t("Folders")}</h2>
          <ul className="docs topics" aria-label={t("Folders")}>
            {first}
            {folders.map(({ topic, docs: its }) => {
              const can = its.filter((d) => !d.broken).map((d) => d.id);
              const ticked = can.filter((id) => picked.has(id)).length;
              const out = open.includes(topic.id);
              return (
                <Fragment key={topic.id}>
                  <li className="row group">
                    <label className="pick-all">
                      <input
                        type="checkbox"
                        aria-label={topic.name}
                        disabled={can.length === 0}
                        checked={ticked > 0 && ticked === can.length}
                        ref={(box) => {
                          // Some of it, and not all: neither ticked nor empty.
                          if (box) box.indeterminate = ticked > 0 && ticked < can.length;
                        }}
                        onChange={() => onTick(can, ticked < can.length)}
                      />
                    </label>
                    <TopicRow name={topic.name} docs={its} cover={topic.cover} look={look} expanded={out} onOpen={() => onOpenOut(topic.id)} />
                  </li>
                  {out && its.map((d) => row(d, true))}
                </Fragment>
              );
            })}
          </ul>
        </>
      )}
      {docs.length > 0 && (
        <>
          {foldered && <h2>{t("Documents")}</h2>}
          <ul className="docs" aria-label={t("Documents")}>
            {docs.map((d) => row(d, false))}
          </ul>
        </>
      )}
    </>
  );
}
