import { readFile } from "node:fs/promises";
import { buildPrompt } from "../prompt";
import { pagesFor, pagesOf, roomFor, saidPages, weigh } from "./pages-for";
import type { AskRequest } from "./types";

/** As many whole pages of a document as there is room for: those the question seems to turn on. */
function chosen(text: string, question: string, page: number | null, room: number): string {
  if (weigh(text) <= room) return text;
  const pages = pagesOf(text);
  const fitting = pagesFor(pages, question, page, room);
  // A page that is itself too long is sent all the same: better too much than nothing to answer from.
  const at = fitting.length > 0 ? fitting : [Math.min(pages.length, Math.max(1, page ?? 1)) - 1];
  return `(Only pages ${saidPages(at)} of its ${pages.length} are given here: the whole is too long. If the question turns on the rest, say that you were not given those pages.)\n${at.map((i) => pages[i]).join("")}`;
}

/** The room each text is given: what it needs, and where there is not enough for all, an even share of what the shorter ones leave. */
function shares(needs: number[], room: number): number[] {
  const out = needs.map(() => 0);
  let left = room;
  const order = needs.map((need, i) => ({ need, i })).sort((a, b) => a.need - b.need);
  order.forEach(({ need, i }, done) => {
    out[i] = Math.min(need, Math.floor(left / (order.length - done)));
    left -= out[i]!;
  });
  return out;
}

/** What the pages are chosen by: the question and what it follows on from. */
const asked = (req: AskRequest): string => [req.question, req.anchor?.quote, req.about, req.thread.at(-1)?.question, req.checking?.question].filter(Boolean).join("\n");

const filesOf = (req: AskRequest): { path: string; name: string }[] =>
  req.sources ? req.sources.flatMap((s) => (s.textFile ? [{ path: s.textFile, name: `document-${s.n}.txt` }] : [])) : req.textFile ? [{ path: req.textFile, name: "document.txt" }] : [];

/** Whether every document a request is about can be sent with it whole, in `room` tokens. No, when one cannot be read. */
export async function allFits(req: AskRequest, { room, read = (file: string) => readFile(file, "utf8") }: { room: number; read?: (file: string) => Promise<string> }): Promise<boolean> {
  const texts = await Promise.all(filesOf(req).map((f) => read(f.path))).catch(() => null);
  return texts !== null && texts.reduce((sum, t) => sum + weigh(t), 0) <= room;
}

/**
 * The message for an AI that is given no tools: the text of every document it is asked about goes in the message, under a
 * name that takes the place of the file's. An agent that can open files can open any the reader can, and only Claude Code
 * can be held to one folder with certainty; one that can open none needs no such trust. `room` is in tokens.
 */
export async function wholeMessage(req: AskRequest, { room, read = (file: string) => readFile(file, "utf8") }: { room: number; read?: (file: string) => Promise<string> }): Promise<string> {
  let prompt = buildPrompt(req);
  if (req.placing || req.listening || req.translating) return prompt;
  const files = filesOf(req);
  if (files.length === 0) return prompt;
  const texts = await Promise.all(files.map((f) => read(f.path)));
  const rooms = shares(texts.map(weigh), room);
  const given = files.map((f, i) => `<file name="${f.name}">\n${chosen(texts[i]!, asked(req), req.anchor?.page ?? 1, rooms[i]!).trimEnd()}\n</file>`);
  for (const f of files) prompt = prompt.replaceAll(f.path, f.name);
  return [req.looks?.pages.length ? "Each document you are told of is given below, under its file's name: there is no need to open it." : "You have no tools here and cannot open files. Wherever you are told to read a file, its text is given below, under the file's name.", ...given, prompt].join("\n\n");
}

/**
 * The message for an AI that opens files for itself, about documents too long to be sent whole. The pages the question seems
 * to turn on go with it, so that it need open none for most questions: opening one costs a turn, and it reads a book from the front.
 */
export async function openedMessage(req: AskRequest, { room, read = (file: string) => readFile(file, "utf8"), onGiven }: { room: number; read?: (file: string) => Promise<string>; /** Hears which pages of a file go along, counted from 0. */ onGiven?: (file: string, pages: number[]) => void }): Promise<string> {
  const prompt = buildPrompt(req);
  if (req.starters || req.checking) return prompt;
  const files = filesOf(req);
  const texts = await Promise.all(files.map((f) => read(f.path))).catch(() => null);
  if (!texts || files.length === 0) return prompt;
  const rooms = shares(texts.map(weigh), room);
  let whole = true;
  const given = files.flatMap((f, i) => {
    const pages = pagesOf(texts[i]!);
    // Whether a book says a thing anywhere cannot be told from a part of it.
    const at = pagesFor(pages, asked(req), req.sources ? null : (req.anchor?.page ?? null), req.sources ? rooms[i]! : roomFor(pages, req.question, rooms[i]!));
    whole &&= at.length === pages.length;
    onGiven?.(f.path, at);
    return at.length === 0 ? [] : [`<pages file="${f.path}" given="${saidPages(at)}" of="${pages.length}">\n${at.map((n) => pages[n]).join("").trimEnd()}\n</pages>`];
  });
  if (given.length === 0) return prompt;
  if (whole) return ["The whole text is given here: there is nothing to open.", ...given, prompt].join("\n\n");
  return ["Some of the pages are given here, the ones the question seems to turn on. When they are enough to answer it, answer at once and open nothing. Open a file only for what they do not have. When the question is about more than you have read, such as a whole chapter, every chapter or the document as a whole, say in the first paragraph that you have read only part of it and speak of no more than that part. Do not list the pages you read: the app shows them under your answer.", ...given, prompt].join("\n\n");
}
