import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pieces } from "../../shared/answer";
import type { Place, Question } from "../../shared/types";
import { findFor } from "./PdfView";

/**
 * Where in the document the answer to a question was found: at the first page it names, which is what it rests on most. Where on
 * that page the passage cannot be found, it is where the reader was if they asked it there (`at`), and else half-way down: a
 * page more often begins in the section before than in its own.
 */
async function restOf(doc: PDFDocumentProxy, answer: string, at: Place | undefined): Promise<Place | null> {
  const first = pieces(answer).find((p) => "page" in p && p.page <= doc.numPages);
  if (!first || !("page" in first)) return searched(doc, answer);
  const box = (await findFor(doc, first).catch(() => []))[0];
  if (box) return { page: box.page, y: box.y };
  return at?.page === first.page ? { page: at.page, y: at.y } : { page: first.page, y: 0.5 };
}

/** How many of its sentences are looked for, on how many pages, where an answer names no page. */
const SENTENCES = 4;
const PAGES = 60;
/** Where the first of its sentences that can be told in the document stands. */
async function searched(doc: PDFDocumentProxy, answer: string): Promise<Place | null> {
  const said = answer.split(/(?<=[.!?])\s+|(?<=[。！？])|\n+/).filter((s) => s.trim().length > 20).slice(0, SENTENCES);
  for (const claim of said) {
    for (let page = 1; page <= Math.min(doc.numPages, PAGES); page++) {
      const box = (await findFor(doc, { page, claim }).catch(() => []))[0];
      if (box) return { page: box.page, y: box.y };
    }
  }
  return null;
}

/** For each question about no passage, where its answer was found; looked for once, while the map wants it. */
export function useRests(doc: PDFDocumentProxy | null, questions: readonly Question[], running: number | null, wanted: boolean): Readonly<Record<number, Place>> {
  const [rests, setRests] = useState<Record<number, Place>>({});
  const looked = useRef(new Map<number, string>());
  useEffect(() => {
    looked.current.clear();
    setRests({});
  }, [doc]);
  const open = questions.filter((q) => !q.anchor && q.n !== running && q.turns[0]?.answer.trim());
  useEffect(() => {
    if (!doc || !wanted) return;
    let live = true;
    for (const q of open) {
      const answer = q.turns[0]!.answer;
      if (looked.current.get(q.n) === answer) continue;
      looked.current.set(q.n, answer);
      void restOf(doc, answer, q.at).then((at) => {
        if (live) at && setRests((r) => ({ ...r, [q.n]: at }));
        else looked.current.delete(q.n);
      });
    }
    return () => {
      live = false;
    };
  }, [doc, wanted, open.map((q) => `${q.n} ${q.turns[0]!.answer.length}`).join()]);
  return rests;
}
