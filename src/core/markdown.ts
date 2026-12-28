import { said, t } from "../shared/i18n";
import { hasPlace, idOf, levelNames, numbersOf } from "../shared/map";
import { inReadingOrder } from "../shared/notes";
import type { CollectionRecord, DocRecord, Explained, Finding, Stated, Turn } from "../shared/types";

/** Words that are not Markdown, written so that no program takes their signs for it. */
export const asWritten = (text: string): string => text.replace(/[\\<*`]/g, "\\$&").replace(/^(\s*)([#>+-])/gm, "$1\\$2").replace(/^(\s*\d+)([.)])(?=\s)/gm, "$1\\$2");
/** An answer may have Markdown in it. Only what looks like a tag, and would not be shown, is written out. */
export const noTags = (text: string): string => text.replace(/<(?=[a-z/!])/gi, "\\<");

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Where a question stands on the map, in words. */
const standing = ({ stands: s }: Turn, collection: boolean): string[] => (hasPlace(s) ? [`*${levelNames(collection)[s.level]}${s.under ? t(", asked about the answer to {0}", s.under) : ""}.*`] : []);

function turnBlocks(turn: Turn, collection: boolean): string[] {
  const out: string[] = standing(turn, collection);
  const answer = turn.answer.trim();
  if (answer) out.push(answer);
  if (turn.status === "failed") out.push(t("Failed: {0}", said(turn.error ?? "unknown error")));
  else if (turn.status === "stopped") out.push(answer ? t("Stopped before the answer was complete.") : t("Stopped before an answer arrived."));
  if (turn.said) out.push(`**${t("In your own words:")}** ${oneLine(turn.said)}`);
  const beside = turn.said && turn.remark ? (turn.remark.is === "fits" ? turn.remark.yours : turn.remark.text) : undefined;
  if (beside) out.push(`**${t("Beside the answer:")}** ${oneLine(beside)}`);
  if (turn.mine?.gist) out.push(`**${t("In your own words:")}** ${asWritten(oneLine(turn.mine.gist))}`);
  if (turn.mine?.note) out.push(`**${t("Note:")}** ${asWritten(turn.mine.note)}`);
  return out;
}

/** The copy of a record that any editor can open. Written by the app, never read back. */
export function renderMarkdown(rec: DocRecord | CollectionRecord): string {
  const blocks: string[] = [`# ${oneLine(rec.title)}`];
  if ("url" in rec && rec.url) blocks.push(`<${rec.url}>`);
  // A collection's answers point at its documents by number, as in "[2, p. 5]": this is the key to those numbers.
  if ("sources" in rec) blocks.push(t("Documents:"), rec.sources.map((s) => `${s.n}. ${oneLine(s.title)}${s.removed ? t(" (no longer in this collection)") : ""}`).join("\n"));
  const numbers = numbersOf(rec.questions);
  // What the questions come to, each statement with the numbers of those it rests on that are still here.
  if (!("sources" in rec) && rec.wrapUp) {
    const numbered = ({ says, on }: Stated) => [noTags(says), ...[on.flatMap((id) => numbers.get(id) ?? [])].filter((all) => all.length > 0).map((all) => `[${all.join(", ")}]`)].join(" ");
    blocks.push(`## ${t("Wrap-up")}`, ...rec.wrapUp.text.map((p) => p.map(numbered).join(" ")));
  }
  for (const q of rec.questions) {
    const [first, ...followUps] = q.turns;
    blocks.push(`## ${numbers.get(idOf(q.n, 0))}. ${oneLine(first?.question ?? "")}`);
    if (q.suggested) blocks.push(`*${t("Suggested by the app.")}*`);
    if (q.anchor) blocks.push(`> ${t("p. {0}", q.anchor.page)}: "${oneLine(q.anchor.quote)}"`);
    if (first) blocks.push(...turnBlocks(first, "sources" in rec));
    followUps.forEach((turn, i) => {
      const num = numbers.get(idOf(q.n, i + 1));
      blocks.push(`**${t("Follow-up")}${num ? ` ${num}` : ""}:** ${oneLine(turn.question)}`, ...turnBlocks(turn, "sources" in rec));
    });
  }
  if (!("sources" in rec) && rec.explained?.length) blocks.push(`## ${t("In your own words")}`, ...rec.explained.flatMap(explainedBlocks));
  const notes = "sources" in rec ? [] : noteBlocks(rec);
  if (notes.length > 0) blocks.push(`## ${t("Notes")}`, ...notes);
  return blocks.join("\n\n") + "\n";
}

/** What the reader explained: their words, what the listener asked, and what the check found, a go after the other. */
function explainedBlocks({ question, goes }: Explained): string[] {
  const found = (f: Finding) => `- ${f.is === "clear" ? t("Explained: {0}", f.title) : f.is === "differs" ? t('Differs from the text: {0}. You said "{1}"{2}; p. {3}: "{4}"', f.title, f.said, "", f.page, f.text) : f.is === "parts" ? `${t("Own view: {0}", f.title)}${f.open ? t(". Still to show: {0}", f.open) : ""}` : t("Missing: {0}. {1}", f.title, f.missing)}`;
  return [
    `### ${oneLine(question)}`,
    ...goes.flatMap((go, i) => [...(i > 0 ? [`**${t("Explained again")}**`] : []), ...go.said.map((s) => (s.by === "reader" ? s.text.trim() : `**${t("Asked:")}** ${oneLine(s.text)}`)), ...(go.findings ? [go.findings.map(found).join("\n")] : [])]),
  ];
}

/** The reader's notes in a notebook's order: each passage marked, then their words on it. */
function noteBlocks(rec: DocRecord): string[] {
  return inReadingOrder(rec.notes ?? []).flatMap((n) => [...(n.anchor ? [`> ${t("p. {0}", n.anchor.page)}: "${asWritten(oneLine(n.anchor.quote))}"${n.sentence ? t(', in "{0}"', asWritten(n.sentence)) : ""}`] : []), ...(n.text.trim() ? [`${n.at ? `**${t("p. {0}", n.at.page)}** ` : ""}${asWritten(n.text.trim())}`] : [])]);
}
