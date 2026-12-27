import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Explained, Finding, Go, Said } from "../shared/types";
import { objectIn } from "./json";
import type { Library } from "./library";
import { splitPages } from "./pdf-text";
import type { AskRequest, Provider } from "./providers/types";
import { loadRecord, locked, saveRecord } from "./record";

/** The listener asks this many times at most about one question: past that, the reader is being examined, not listened to. */
const MOST_ASKED = 3;
const LONGEST = 300;

const oneLine = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** What the listener asks, in what an AI wrote back; null when it has nothing to ask, or wrote something else. */
export function parseListener(text: string): string | null {
  const ask = oneLine((objectIn(text) as { ask?: unknown } | null)?.ask);
  return ask && ask.length <= LONGEST ? ask : null;
}

/** Letters and digits only: a quotation is the same one whatever became of its spaces, hyphens, quotes and capitals. */
const bare = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Whether `text` holds the quotation, all its parts in order when some of it is left out ("one … two"). */
function holds(text: string, quote: string): boolean {
  const parts = quote.split(/…|\.{3}/).map(bare).filter(Boolean);
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  return parts.length > 0;
}

/**
 * What a check found, from what an AI wrote back. The reader is told that their words differ from the document only
 * when both are really there: the words among what they said, and the passage on a page of the document. Throws when
 * nothing that can be used is left, so that a check gone wrong is not taken for a good explanation.
 */
export function parseFindings(text: string, said: Said[], pages: string[]): Finding[] {
  const value = objectIn(text) as { clear?: unknown; look_again?: unknown } | null;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const words = said.filter((s) => s.by === "reader").map((s) => bare(s.text)).join("");
  const printed = pages.map(bare);
  const out: Finding[] = list(value?.clear).map(oneLine).filter(Boolean).map((title) => ({ is: "clear", title }));
  for (const entry of list(value?.look_again)) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const [title, quoted, passage] = [oneLine(e["title"]), oneLine(e["said"]), oneLine(e["text"])];
    if (!title) continue;
    const own = quoted && holds(words, quoted) ? { said: quoted } : null;
    // The page it names is tried first: the same words may stand on several.
    const named = Number(e["page"]);
    const page = passage ? [named, ...printed.map((_p, i) => i + 1)].find((n) => printed[n - 1] !== undefined && holds(printed[n - 1]!, passage)) : undefined;
    const there = page ? { text: passage, page } : null;
    if (e["kind"] === "differs") {
      const why = oneLine(e["why"]);
      if (own && there) out.push({ is: "differs", title, ...own, ...(why ? { why } : {}), ...there });
      continue;
    }
    const missing = oneLine(e["missing"]);
    const ask = oneLine(e["ask"]);
    if (missing) out.push({ is: "gap", title, ...own, missing, ...(ask && ask.length <= LONGEST ? { ask } : {}), ...there });
  }
  for (const entry of list((value as { own_view?: unknown } | null)?.own_view)) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const [title, quoted, open] = [oneLine(e["title"]), oneLine(e["said"]), oneLine(e["open"])];
    if (title) out.push({ is: "parts", title, ...(quoted && holds(words, quoted) ? { said: quoted } : {}), ...(open ? { open } : {}) });
  }
  if (out.length === 0) throw new Error("The check could not be matched to the document. Try again.");
  return out;
}

interface Run {
  stopped: boolean;
  stop: () => void;
}

/**
 * The reader explains a document in their own words, a question at a time. Their words are kept as they come. A provider
 * listens, not having read the document, and asks when a reason is missing; another time it checks the words against the document.
 */
export class ExplainService {
  /** What the listener is thinking over, by document: the reader going on puts an end to it. */
  private readonly listening = new Map<string, Run>();
  private readonly checks = new Map<string, { docId: string; question: string; run: Run; done: Promise<Finding[]> }>();

  constructor(
    private readonly lib: Library,
    private readonly providers: Record<string, Provider>,
    private readonly now: () => Date,
  ) {}

  /** Keeps what the reader said, and gives the question with all that was said about it. After a check, or while one is on, it begins a new go. */
  async tell(docId: string, question: string, text: string): Promise<Explained> {
    const words = text.trim();
    if (!words) throw new Error("There are no words in that.");
    this.hush(docId);
    return this.change(docId, question, (goes) => {
      const last = goes.at(-1);
      const said: Said = { by: "reader", text: words };
      if (!last || last.findings || this.checks.has(keyOf(docId, question))) return [...goes, { begun: this.now().toISOString(), said: [said] }];
      return [...goes.slice(0, -1), { ...last, said: [...last.said, said] }];
    });
  }

  /** What the listener asks about what has been said so far; null when it has nothing to ask, or the reader went on. */
  async listen(docId: string, question: string, providerId: string): Promise<string | null> {
    const provider = this.provider(providerId);
    this.hush(docId);
    const run: Run = { stopped: false, stop: () => {} };
    this.listening.set(docId, run);
    try {
      const dir = this.lib.dir(docId);
      const rec = await loadRecord(dir);
      const go = rec.explained?.find((e) => e.question === question)?.goes.at(-1);
      if (run.stopped || !go || go.findings || go.said.at(-1)?.by !== "reader" || go.said.filter((s) => s.by === "listener").length >= MOST_ASKED) return null;
      const written = await this.ask(provider, { ...NOTHING, cwd: dir, listening: { title: rec.title, question, said: go.said } }, run).catch((e: unknown) => {
        if (run.stopped) return "";
        throw e;
      });
      const asked = parseListener(written);
      if (!asked || run.stopped) return null;
      await this.change(docId, question, (goes) => (run.stopped ? goes : [...goes.slice(0, -1), { ...goes.at(-1)!, said: [...goes.at(-1)!.said, { by: "listener", text: asked }] }]));
      return run.stopped ? null : asked;
    } finally {
      if (this.listening.get(docId) === run) this.listening.delete(docId);
    }
  }

  /** The reader goes on speaking: whatever the listener was about to ask is dropped. */
  hush(docId: string): void {
    const run = this.listening.get(docId);
    if (!run) return;
    run.stopped = true;
    run.stop();
    this.listening.delete(docId);
  }

  /** Compares the last go at a question with the document, and keeps what came of it. One already compared is not compared again. */
  check(docId: string, question: string, providerId: string): Promise<Finding[]> {
    const key = keyOf(docId, question);
    const on = this.checks.get(key);
    if (on) return on.done;
    const run: Run = { stopped: false, stop: () => {} };
    const done = this.compare(docId, question, providerId, run).finally(() => this.checks.delete(key));
    this.checks.set(key, { docId, question, run, done });
    return done;
  }

  /** The questions of a document that are being checked now. A check goes on when the document is left: whoever opens it again waits for it with `check`. */
  checking(docId: string): string[] {
    return [...this.checks.values()].filter((c) => c.docId === docId).map((c) => c.question);
  }

  private async compare(docId: string, question: string, providerId: string, run: Run): Promise<Finding[]> {
    const dir = this.lib.dir(docId);
    const { explained, hasText } = await loadRecord(dir);
    const goes = explained?.find((e) => e.question === question)?.goes ?? [];
    const [go, at] = [goes.at(-1), goes.length - 1];
    if (!go) throw new Error("Nothing has been explained yet.");
    if (go.findings) return go.findings;
    if (!hasText) throw new Error("No text could be read from this PDF, so there is nothing to check your words against.");
    const provider = this.provider(providerId);
    const textFile = join(dir, "text.txt");
    const pages = splitPages(await readFile(textFile, "utf8"));
    const written = await this.ask(provider, { ...NOTHING, cwd: dir, textFile, checking: { question, said: go.said } }, run);
    const findings = parseFindings(written, go.said, pages);
    await this.change(docId, question, (now) => now.map((g, i) => (i === at ? { ...g, findings, provider: provider.id } : g)));
    return findings;
  }

  private async ask(provider: Provider, request: AskRequest, run: Run): Promise<string> {
    const availability = await provider.available();
    if (!availability.ok) throw new Error(availability.reason ?? `${provider.name} is not available.`);
    if (run.stopped) throw new Error("Stopped.");
    return new Promise((resolve, reject) => {
      let text = "";
      const asked = provider.ask(request, (e) => {
        if (e.type === "text") text += e.delta;
        else if (e.type === "done") resolve(text);
        else if (e.type === "failed") reject(new Error(e.message));
      });
      run.stop = () => {
        asked.stop();
        reject(new Error("Stopped."));
      };
    });
  }

  private async change(docId: string, question: string, change: (goes: Go[]) => Go[]): Promise<Explained> {
    const dir = this.lib.dir(docId);
    return locked(dir, async () => {
      const rec = await loadRecord(dir);
      const all = rec.explained ?? [];
      const old = all.find((e) => e.question === question);
      const next: Explained = { question, goes: change(old?.goes ?? []) };
      await saveRecord(dir, { ...rec, explained: old ? all.map((e) => (e === old ? next : e)) : [...all, next] });
      return next;
    });
  }

  private provider(id: string): Provider {
    const provider = Object.hasOwn(this.providers, id) ? this.providers[id] : undefined;
    if (!provider) throw new Error(`There is no AI provider called "${id}".`);
    return provider;
  }

  /** Stops the listener and every check; nothing more is kept of them. The reader's words stay. */
  async stopAll(): Promise<void> {
    for (const docId of [...this.listening.keys()]) this.hush(docId);
    const running = [...this.checks.values()];
    for (const { run } of running) {
      run.stopped = true;
      run.stop();
    }
    await Promise.all(running.map((r) => r.done.catch(() => {})));
  }
}

const NOTHING = { textFile: null, anchor: null, pageText: null, thread: [], question: "" };
const keyOf = (docId: string, question: string) => `${docId}\n${question}`;
