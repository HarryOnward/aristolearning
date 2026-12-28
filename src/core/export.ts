import { t } from "../shared/i18n";
import { closed, marks } from "../shared/answer";
import { askings, briefly, correctedBy, isLong, levelNames, ownAnswer, type Asking } from "../shared/map";
import { asWritten, noTags } from "./markdown";
import { entriesOf, inBrief, LONGEST, notebookOf, type Entry } from "../shared/notebook";
import { HIGHLIGHT_COLORS, inReadingOrder } from "../shared/notes";
import type { Section } from "../shared/sections";
import { proseOf } from "../shared/wrap-up";
import type { DocRecord, ExportAs, ExportWhat, Finding, Note, PointId, Question } from "../shared/types";
import { isHan } from "./convert/paper";
import { escapeHtml } from "./convert/open-file";

/** What a document's record and a collection's both have to give; a collection also has the documents that its answers name by number. */
export type Exported = Pick<DocRecord, "title" | "questions"> & Partial<Pick<DocRecord, "url" | "file" | "notes" | "explained" | "wrapUp">> & { sources?: { n: number; title: string }[] };

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** A question with the answer in short, and those that were asked about it. */
interface Short {
  question: string;
  answer: string;
  /** The answer is the reader's own words for it. */
  own: boolean;
  /** The question whose answer put this one right. */
  fixed: string | null;
  /** What they wrote about it. */
  note: string;
  under: Short[];
}

/** What an export is made of, before it is Markdown or a page to print. */
type Block =
  | { is: "heading"; level: 2 | 3; text: string }
  /** Where a question stands, or what became of its answer. */
  | { is: "aside"; text: string }
  | { is: "passage"; page: number; text: string; color: string | null }
  | { is: "text"; text: string; label?: string; own?: true }
  | { is: "follow-up"; text: string }
  | { is: "points"; items: string[] }
  | { is: "tree"; items: Short[] };

/** For each question whose answer was put right, how the one that did is called. */
type Fixes = (id: PointId) => string | null;
function fixesOf(questions: Question[]): Fixes {
  const all = askings(questions);
  const by = correctedBy(all);
  return (id) => {
    const its = all.find((a) => a.id === by.get(id));
    return its ? oneLine(briefly(its.turn)) : null;
  };
}
const correction = (by: string) => t('Corrected in the answer to "{0}"', by);

function whole(entries: Entry[], questions: Question[], fixes: Fixes, over: Entry | null = null): Block[] {
  return entries.flatMap((e): Block[] => {
    const { turn, n, i } = e.asking;
    const anchor = i === 0 ? questions.find((q) => q.n === n)!.anchor : null;
    const short = briefly(turn);
    return [
      { is: "heading", level: 3, text: oneLine(short) },
      ...(e.point ? [{ is: "aside" as const, text: `${levelNames()[e.point.level]}${over ? t(', asked about "{0}"', oneLine(briefly(over.asking.turn))) : ""}` }] : []),
      ...(short === turn.question ? [] : [{ is: "text" as const, label: t("You asked:"), text: turn.question }]),
      ...(anchor ? [{ is: "passage" as const, page: anchor.page, text: anchor.quote, color: null }] : []),
      ...answered(e.asking, fixes),
      ...e.with.flatMap((a): Block[] => [{ is: "follow-up", text: oneLine(a.turn.question) }, ...answered(a, fixes)]),
      ...whole(e.under, questions, fixes, e),
    ];
  });
}

function answered({ id, turn }: Asking, fixes: Fixes): Block[] {
  const by = fixes(id);
  return [
    { is: "text", text: turn.answer.trim() },
    ...(turn.status === "done" ? [] : [{ is: "aside" as const, text: t("Stopped before the answer was complete.") }]),
    ...(by ? [{ is: "aside" as const, text: correction(by) }] : []),
    ...(turn.said ? [{ is: "text" as const, label: t("In your own words:"), text: turn.said, own: true as const }] : []),
    ...(turn.said && turn.remark && (turn.remark.is !== "fits" || turn.remark.yours) ? [{ is: "text" as const, label: t("Beside the answer:"), text: turn.remark.is === "fits" ? turn.remark.yours! : turn.remark.text }] : []),
    ...(turn.mine?.gist ? [{ is: "text" as const, label: t("In your own words:"), text: turn.mine.gist, own: true as const }] : []),
    ...(turn.mine?.note ? [{ is: "text" as const, label: t("Note:"), text: turn.mine.note, own: true as const }] : []),
  ];
}


const inShort = (entries: Entry[], fixes: Fixes): Short[] =>
  entries.map(({ asking: { id, turn }, with: again, under }) => {
    const said = ownAnswer(turn);
    const own = said && turn.mine?.gist ? `${closed(said)} ${turn.mine.gist}` : (said ?? turn.mine?.gist);
    const question = oneLine(briefly(turn));
    return { question: isLong(question) && question.length > LONGEST ? `${question.slice(0, LONGEST).trimEnd()}…` : question, answer: oneLine(own || inBrief(turn)), own: Boolean(own), fixed: fixes(id), note: [turn.mine?.note, ...again.flatMap(({ turn: { mine } }) => [mine?.gist, mine?.note])].filter(Boolean).join("\n"), under: inShort(under, fixes) };
  });

const found = (f: Finding): string => (f.is === "clear" ? t("Explained: {0}", f.title) : f.is === "differs" ? t('Differs from the text: {0}. You said "{1}"{2}; p. {3}: "{4}"', f.title, f.said, f.why ? `${t(". ")}${f.why.replace(/[.。]$/u, "")}` : "", f.page, f.text) : f.is === "parts" ? `${t("Own view: {0}", f.title)}${f.open ? t(". Still to show: {0}", f.open) : ""}` : t("Missing: {0}. {1}", f.title, f.missing));

/** What the reader explained unaided, a go after the other. */
const explained = (rec: Exported): Block[] =>
  (rec.explained ?? []).flatMap(({ question, goes }): Block[] => [
    { is: "heading", level: 3, text: oneLine(question) },
    ...goes.flatMap((go, i): Block[] => [
      ...(i > 0 ? [{ is: "aside" as const, text: t("Explained again") }] : []),
      ...go.said.map((s): Block => (s.by === "reader" ? { is: "text", text: s.text.trim(), own: true } : { is: "text", label: t("Asked:"), text: s.text })),
      ...(go.findings?.length ? [{ is: "points" as const, items: go.findings.map(found) }] : []),
    ]),
  ]);

/** A part with its heading, or nothing where there is nothing in it. */
const part = (text: string, blocks: Block[]): Block[] => (blocks.length > 0 ? [{ is: "heading", level: 2, text }, ...blocks] : []);

/** "notebook" is the notebook as it stands on the screen, for copying: the summary, with every highlight. */
type What = ExportWhat | "notebook";

const passage = (n: Note): Block[] => (n.anchor ? [{ is: "passage", page: n.anchor!.page, text: n.anchor!.quote, color: n.color ?? HIGHLIGHT_COLORS[0] }, ...(n.sentence ? [{ is: "aside" as const, text: t('In "{0}"', n.sentence) }] : []), ...(n.text.trim() ? [{ is: "text" as const, label: t("Note:"), text: n.text.trim(), own: true as const }] : [])] : [{ is: "text", text: n.text.trim(), own: true }]);

/**
 * What the questions come to, written up: the first part of everything and of the notebook as it is copied, after what
 * the reader wrote of the whole document. It is given as its words alone: an export has no numbers to name its questions by.
 */
const wrappedUp = (rec: Exported, what: What): Block[] => (rec.wrapUp && (what === "notes" || what === "notebook") ? part(t("Wrap-up"), [{ is: "aside", text: t("Written by an AI from your questions and their answers.") }, ...rec.wrapUp.text.map((p): Block => ({ is: "text", text: proseOf(p) }))]) : []);

const SHORT = () => `${t("The answers were written by an AI, except those in your own words.")} ${check()}`;
const WHOLE = () => `${t("The answers were written by an AI.")} ${check()}`;

/** Under each section, what there is of it, as the notebook has it. */
function bySection(rec: Exported, what: What, sections: readonly Section[]): Block[] {
  const fixes = fixesOf(rec.questions);
  const answered = what === "highlights" ? [] : rec.questions;
  const { whole: of, parts } = notebookOf(answered, rec.notes ?? [], sections);
  const has = (e: Entry): boolean => e.asking.turn.answer.trim() !== "";
  const blocks = parts.map((p) => ({
    title: p.section?.title ?? null,
    blocks: [
      ...p.items.flatMap((item): Block[] => ("note" in item ? (what !== "summary" || item.note.text.trim() ? passage(item.note) : []) : !has(item.entry) ? [] : what === "notes" ? whole([item.entry], rec.questions, fixes) : [{ is: "tree", items: inShort([item.entry], fixes) }])),
    ],
  }));
  return [
    ...of.filter((n) => n.text.trim()).flatMap(passage),
    ...(entriesOf(answered).length > 0 ? [{ is: "aside" as const, text: what === "notes" ? WHOLE() : SHORT() }] : []),
    // What lies in no section has no heading: it stays with what is about the whole document, before the first part.
    ...blocks.flatMap((p) => (p.title === null ? p.blocks : [])),
    ...wrappedUp(rec, what),
    ...blocks.flatMap((p) => (p.title === null ? [] : part(p.title, p.blocks))),
    ...(what === "notes" ? part(t("Explained in your own words"), explained(rec)) : []),
  ];
}

function blocksOf(rec: Exported, what: What, sections: readonly Section[]): Block[] {
  if (sections.length > 0) return bySection(rec, what, sections);
  const notes = inReadingOrder(rec.notes ?? []);
  const highlights = notes.filter((n) => (n.anchor || n.at) && (what !== "summary" || n.text.trim())).flatMap(passage);
  const entries = entriesOf(rec.questions);
  return [
    ...(rec.sources?.length ? [{ is: "points" as const, items: rec.sources.map((s) => `[${s.n}] ${s.title}`) }] : []),
    ...notes.filter((n) => !n.anchor && !n.at && n.text.trim()).map((n): Block => ({ is: "text", text: n.text.trim(), own: true })),
    ...wrappedUp(rec, what),
    ...(what === "highlights"
      ? part(t("Highlights"), highlights)
      : what !== "notes"
      ? [...part(t("Questions, in short"), entries.length > 0 ? [{ is: "aside", text: SHORT() }, { is: "tree", items: inShort(entries, fixesOf(rec.questions)) }] : []), ...part(what === "summary" ? t("Your notes") : t("Highlights"), highlights)]
      : [...part(t("Highlights"), highlights), ...part(t("Questions and answers"), entries.length > 0 ? [{ is: "aside", text: WHOLE() }, ...whole(entries, rec.questions, fixesOf(rec.questions))] : []), ...part(t("Explained in your own words"), explained(rec))]),
  ];
}

/** An export goes where nothing else tells a reader who wrote what. */
const check = () => t("Check them against the text before you rely on them.");

/** What a reader made of a document, as Markdown that any editor can open. */
export function exportMarkdown(rec: Exported, what: What, sections: readonly Section[] = []): string {
  // A colour means something to a reader who used more than one.
  const colours = new Set((rec.notes ?? []).filter((n) => n.anchor).map((n) => n.color ?? HIGHLIGHT_COLORS[0]));
  const tree = (items: Short[], deep = 0): string[] => items.flatMap((s) => [`${"    ".repeat(deep)}- **${asWritten(s.question)}** ${s.own ? `*${t("In your own words:")}* ${asWritten(s.answer)}` : noTags(s.answer)}${s.fixed ? ` *(${correction(s.fixed)})*` : ""}${s.note ? `\n${"    ".repeat(deep + 1)}**${t("Note:")}** ${asWritten(s.note).replace(/\n+/g, `\n${"    ".repeat(deep + 1)}`)}` : ""}`, ...tree(s.under, deep + 1)]);
  const block = (b: Block): string => {
    switch (b.is) {
      case "heading":
        return `${"#".repeat(b.level)} ${asWritten(b.text)}`;
      case "aside":
        return `*${asWritten(b.text)}*`;
      case "passage":
        return `> ${t("p. {0}", b.page)}: "${asWritten(oneLine(b.text))}"${b.color && colours.size > 1 ? ` (${t(b.color)})` : ""}`;
      case "text":
        return b.label ? `**${b.label}** ${asWritten(b.own ? b.text.trim() : oneLine(b.text))}` : b.own ? asWritten(b.text) : noTags(b.text);
      case "follow-up":
        return `**${asWritten(b.text)}**`;
      case "points":
        return b.items.map((i) => `- ${noTags(oneLine(i))}`).join("\n");
      case "tree":
        return tree(b.items).join("\n");
    }
  };
  return [`# ${asWritten(oneLine(rec.title))}`, ...(rec.url ? [`<${rec.url}>`] : rec.file ? [`*${oneLine(rec.file)}*`] : []), ...blocksOf(rec, what, sections).map(block)].join("\n\n") + "\n";
}

/** As on the app's own pages: one sans serif, a passage on its highlight's colour, and yellow behind the reader's own words. */
const STYLE = `
@page { size: A4; margin: 20mm 22mm 22mm; @bottom-center { content: counter(page); color: #55585f; font: 9pt system-ui, sans-serif; } }
body { margin: 0; color: #1b1c20; font: 10.5pt/1.55 system-ui, "PingFang SC", "PingFang TC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif; overflow-wrap: anywhere; -webkit-print-color-adjust: exact; }
body.han { line-height: 1.75; }
h1, h2, h3 { font-weight: 600; line-height: 1.3; break-after: avoid; text-wrap: balance; }
h1 { margin: 0 0 6pt; font-size: 21pt; letter-spacing: -0.01em; }
h2 { margin: 26pt 0 10pt; font-size: 15pt; }
h3 { margin: 18pt 0 3pt; font-size: 11.5pt; } h2 + h3 { margin-top: 0; }
p { margin: 0 0 6pt; orphans: 2; widows: 2; }
.from, .aside { color: #55585f; font-size: 9.5pt; } .from { margin-bottom: 14pt; } .aside { break-after: avoid; } .answer + .aside { break-after: auto; }
.passage { margin: 8pt 0 6pt; break-inside: avoid; } .passage .page { margin-right: 6pt; color: #55585f; font-size: 9.5pt; }
mark { padding: 1.5pt 2pt; background: #fff3c4; color: inherit; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
mark[data-color="rust"] { background: #e9cdc4; } mark[data-color="yellow"] { background: #fbe89c; } mark[data-color="teal"] { background: #b8e6e9; }
mark[data-color="green"] { background: #c4e5cd; } mark[data-color="blue"] { background: #c6dff9; } mark[data-color="purple"] { background: #e2d3f5; }
.follow-up { margin-top: 10pt; font-weight: 600; break-after: avoid; }
b { font-weight: 600; }
ul { margin: 0 0 8pt; padding-left: 14pt; } li { margin: 0 0 4pt; }
ul.tree { padding: 0; list-style: none; } ul.tree ul.tree { margin: 7pt 0 0; padding-left: 16pt; } ul.tree li { margin: 0 0 7pt; }
ul.tree p { margin: 0; break-inside: avoid; } ul.tree b { display: block; } ul.tree .note { margin-top: 3pt; } ul.tree .note b { display: inline; }
`;

/** The same as a page to print. Nothing in it can run, and nothing is loaded from outside it. */
export function exportHtml(rec: Exported, what: ExportWhat, sections: readonly Section[] = []): string {
  const lines = (text: string) => escapeHtml(text).replace(/\n/g, "<br>");
  /** An answer's lines, with what it stresses printed as stressed. The reader's own asterisks stand as they wrote them. */
  const set = (text: string) => marks(lines(text), (words, strong) => (strong ? `<b>${words}</b>` : `<i>${words}</i>`));
  const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim());
  const mine = (text: string, own?: boolean) => (own ? `<mark>${text}</mark>` : text);
  const tree = (items: Short[]): string => `<ul class="tree">${items.map((s) => `<li><p><b>${escapeHtml(s.question)}</b>${s.own ? `${t("In your own words:")} ` : ""}${mine(escapeHtml(s.answer), s.own)}${s.fixed ? ` <i>(${escapeHtml(correction(s.fixed))})</i>` : ""}</p>${s.note ? `<p class="note"><b>${t("Note:")}</b> ${mine(lines(s.note), true)}</p>` : ""}${s.under.length > 0 ? tree(s.under) : ""}</li>`).join("")}</ul>`;
  const block = (b: Block): string => {
    switch (b.is) {
      case "heading":
        return `<h${b.level}>${escapeHtml(b.text)}</h${b.level}>`;
      case "aside":
        return `<p class="aside">${escapeHtml(b.text)}</p>`;
      case "passage":
        return `<p class="passage"><span class="page">${escapeHtml(t("p. {0}", b.page))}</span><mark${b.color ? ` data-color="${escapeHtml(b.color)}"` : ""}>${escapeHtml(oneLine(b.text))}</mark></p>`;
      case "text":
        return b.label ? `<p><b>${escapeHtml(b.label)}</b> ${mine(b.own ? lines(b.text.trim()) : escapeHtml(oneLine(b.text)), b.own)}</p>` : paragraphs(b.text).map((p) => `<p>${(b.own ? lines : set)(p.trim())}</p>`).join("");
      case "follow-up":
        return `<p class="follow-up">${escapeHtml(b.text)}</p>`;
      case "points":
        return `<ul>${b.items.map((i) => `<li>${escapeHtml(oneLine(i))}</li>`).join("")}</ul>`;
      case "tree":
        return tree(b.items);
    }
  };
  const body = blocksOf(rec, what, sections).map(block).join("");
  const title = escapeHtml(oneLine(rec.title));
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${title}</title><style>${STYLE}</style></head><body${isHan(body.replace(/<[^>]+>/g, " ")) ? ' class="han"' : ""}><h1>${title}</h1>${rec.url || rec.file ? `<p class="from">${escapeHtml((rec.url ?? rec.file)!)}</p>` : ""}${body}</body></html>`;
}

/** What the file is called unless the reader says otherwise: nothing in it that a system refuses in a name. */
export function exportName(title: string, what: ExportWhat, as: ExportAs): string {
  const plain = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").replace(/^[\s.]+|[\s.]+$/g, "");
  return `${[...plain].slice(0, 60).join("").trimEnd() || "Document"}, ${what}.${as === "pdf" ? "pdf" : "md"}`;
}
