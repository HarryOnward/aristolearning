import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { lettersOf, unquoted } from "../../shared/language";
import { buildPrompt, systemPrompt } from "../prompt";
import { CLI_ENV, runClaude, type SpawnFn } from "./claude-process";
import type { StreamEvent } from "./claude-stream";
import type { Models } from "../../shared/api";
import { NO_MODELS, type Tell } from "./cli-provider";
import { signInWith } from "./sign-in";
import type { AskRequest, Provider } from "./types";
import { pagesOf, picturesFor, saidPages } from "./pages-for";
import { allFits, openedMessage, wholeMessage } from "./whole-message";

/** Where it puts itself in the reader's home. An older one is only an alias in the shell, which names no program. */
export const CLAUDE_PLACES = [".local/bin/claude", ".claude/local/claude"];
const HOME = "https://claude.com/claude-code";
const NOT_FOUND = `Claude Code was not found. Install it from ${HOME}, then restart the app.`;
const TOO_OLD = "This version of Claude Code is too old for this app. Update it (run “claude update” in a terminal), then ask again.";
const SIGNED_OUT = "Claude is not signed in.";

const NOT_SIGNED_IN = /not logged in|run \/login|OAuth session expired/i;

/** Words that say a question is about something drawn. "Figure" alone is a verb as often, so it has its article or its number. */
const OF_A_PICTURE = /\b(fig\.?|figs\.?|figures?)\s*S?\d|\b(the|this|that|a|each|every|which|what|these|those|both)\s+(\w+\s+)?figures?\b|\b(graph|plot|chart|curve|diagram|axis|axes|scatter|(dashed|dotted|solid|fitted) lines?|error bars?)s?\b|图|曲线|坐标|虚线|实线/i;
/** Whether a question is about a picture, or goes on from one that was. */
const ofPicture = (req: AskRequest): boolean => [req.question, req.thread.at(-1)?.question ?? ""].some((q) => OF_A_PICTURE.test(q));

/**
 * The best there is, or where an account has not got it, the one it has. Tried with a model that does not exist, CLI 2.1.282,
 * 2026-12-23: it went over to the usual one within the same run and said nothing of it in the answer.
 */
const BEST = ["--model", "opus", "--fallback-model", "default"];

/** What needs nothing but the message, and is wanted soon. */
const small = (req: AskRequest): boolean => Boolean(req.placing || req.listening || req.sorting || req.tidying);
/** What is not thought about first. */
const unthought = (req: AskRequest): boolean => small(req) || Boolean(req.translating);
/** What is run with its message alone: nothing is opened or looked at for it, and a question that is being written is not put off for it. */
const alone = (req: AskRequest): boolean => unthought(req) || Boolean(req.wrapping);

/**
 * In tokens: documents that come to no more than this go with the question, and longer ones it opens for itself, a part at a
 * time. Opening a file costs a turn: on a three-page paper, 2026-12-22, the answer began after 1.7 to 2 s with the text sent
 * along and after 3.3 to 17 s without. Most papers and articles fit; a book does not, and would weigh on every question.
 */
const ROOM = 40_000;
/** Of a longer one, this much goes with the question all the same: the pages it seems to turn on. */
const GIVEN = 16_000;

/** Longer than this, what was written before it opened a file is an answer under way, and not a word about what it will do. */
const ASIDE = 240;
/** How long a program started for a question that is being written waits for it. */
const WAITS = 3 * 60_000;

/** How a sentence begins that may be about what it will do: until more of it is there, it is not known. */
const MAY_ANNOUNCE = /^\s*(I\b|Let\b|First|Looking|To\b|我|来|让|先|为|$)/i;
/** How it begins when it says what it is about to do. */
const ANNOUNCES = /^\s*(I['’]ll|I will|I need|I should|I['’]m going|Let me|Let['’]s|First,? (I|let)|Looking|To answer|我先|我来|让我|先看|为了回答)/i;

/** What closes or joins, and so is not how an answer begins. */
const STRAY = /^[\s:：,，、。；）】\]」』》]+/;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const WORD = /\p{Script=Latin}{3,}/gu;
/** An English word or a figure in a list, or at the end of a sentence, that is not in English. */
const SET_IN = /[\p{Script=Latin}\d\])”"]\s?[、。]/u;
/** So many of the question's own letters, and it is an answer. */
const PLAIN = 8;
/** So long without them, and with so many words in it, it is none. A sum may be as long, and has hardly a word. */
const LONG = 60;
const WORDS = 7;
/** Asks for the answer in English. */
const IN_ENGLISH = /[用以成为為写寫]\s*英[文语語]|英[文语語](怎么|怎麼|如何|翻译|翻譯|版|で)|영어로|in English/i;

/**
 * What an answer to a question in Chinese, Japanese or Korean begins with where the model has not thought first: the answer, the
 * model's notes to itself, or too little to tell. Opus 5.5 at times writes down what it should only have thought: notes in English
 * ("Answer in Chinese, everyday words, ~100 words. Key point: …"), or a scrap such as "<reasoning_effort>5</reasoning_effort>".
 * 8 of 24 answers in Chinese began so on 2026-12-23 and 1 of 12 on 2026-12-28, and none of 25 in English. Of the 27 such beginnings
 * that were kept, 22 are stopped or lost by this, and the others are answers with an odd first word ("Model: 能。…"); of 48 proper
 * ones it takes none for notes. Japanese and Korean are taken to be like Chinese, untried.
 */
function beginning(text: string, ended: boolean, opens: boolean): "answer" | "notes" | null {
  // Letter by letter, so that it does not turn on how the text was cut into pieces.
  for (let n = 1; n <= text.length; n++) {
    const is = judged(text.slice(0, n), false, opens);
    if (is) return is;
  }
  return ended ? judged(text, true, opens) : null;
}

function judged(text: string, ended: boolean, opens: boolean): "answer" | "notes" | null {
  const said = unquoted(text.replace(STRAY, ""));
  const own = ended ? said : said.replace(/["“「『].*$/s, ""); // a quotation that is not over yet
  const [theirs, words] = [CJK, WORD].map((what) => own.match(what)?.length ?? 0) as [number, number];
  if (SET_IN.test(text) || (ended ? theirs >= words && /[\p{L}\d]/u.test(own) : theirs >= PLAIN && theirs > words)) return "answer";
  return ended || (own.length > (opens && ANNOUNCES.test(own) ? ASIDE : LONG) && words >= WORDS) ? "notes" : null;
}

/** Windows takes no command longer than 32,767 characters: this is what the folders may be of it. */
const LONGEST = 16_000;

/** The folders of a collection's documents, and no other part of the library; the library's own where there are too many to name. */
function foldersOf({ sources = [] }: AskRequest): string[] {
  const all = sources.map((s) => s.dir);
  return all.join(" --add-dir ").length < LONGEST ? all : [...new Set(all.map((dir) => dir.replace(/[\\/][^\\/]+[\\/]?$/, "")))];
}

/**
 * Read is the only tool. `--restricted` confines it to the folders added here and ignores settings files,
 * so nothing in the reader's own Claude setup is loaded (checked with real runs, CLI 2.1.282, 2026-12-18:
 * a read outside the folder was refused; 2026-12-19: with two folders added, both were read and a third refused). The answer is reported piece by piece, and the CLI keeps no transcript.
 */
function buildArgs(req: AskRequest, reads: boolean, looks: boolean, model: string | null): string[] {
  // A reader who chose a model has it for everything: they may have chosen it for what it uses of their allowance.
  const best = model ? ["--model", model] : BEST;
  // Placing a question needs nothing but the message. Compared on three sets of real questions, CLI 2.1.282, 2026-12-20: all
  // three models found much the same lines, but Opus alone told "how it works" from "why it must be so", and Sonnet and Haiku
  // often offered a next question that the answer had already dealt with. Without `--effort low` Opus 5.5 thinks first, whatever
  // it is told of that: 9 to 11 s and $0.02 for one question, and 3 to 3.5 s and $0.008 with it, for the same places (2026-12-23).
  // A page is translated by the model that answers this reader's questions: the one they chose, or else the account's usual one.
  // So are their questions written up, but thought about first: how the answers hang together has to be worked out before the first word. Tried on
  // made-up questions, CLI 2.1.282, 2026-12-28, the usual one being Opus 5.5. With no thinking twelve short answers came back one sentence to each, in a
  // better order and no more; with this they were one text, after 7 s for $0.03, and thirteen to fifteen long ones after 11 to 24 s
  // for $0.05 to $0.09. None of the six in Chinese had its notes to itself in it, which that model has written into answers there (below).
  const work = req.translating || req.wrapping ? [...(model ? ["--model", model] : []), "--effort", req.wrapping ? "medium" : "low", "--tools", ""] : small(req) ? [...best, "--effort", "low", "--tools", ""] : [
        // With the pictures it needs already sent there is nothing to open.
        "--tools", reads || (looks && req.looks!.pages.some((p) => !req.looks!.given?.includes(p))) ? "Read" : "",
        // Six questions, three of them hard, 2026-12-23: with little thinking an answer began after 1.5 to 5.8 s, with a middling
        // amount after 1.7 to 9.7 s, and both had the same figures and pages right. What compares the reader's words with the text is given more.
        // In Chinese the best one is given more too, or it writes its own notes into the answer (below): 8 times in 24 with little, and once in 24 with this. Japanese and Korean are taken to be like it, untried.
        "--effort", req.comparing || (looks && ofPicture(req) && lettersOf(req.question) !== "latin") ? "medium" : "low",
        // "Molecules need less energy to break away", said of boiling at low pressure, 2026-12-23: Opus 5, which the program took
        // when none was named, let it pass 15 times in 15, and Opus 5.5 found it false 6 times in 6 and faulted none of ten that were true.
        // So with what is asked of a figure: where a line in one crossed zero, the first read wrongly 4 times in 4, and the other rightly
        // 10 times in 10, though it began after 10 to 14 s and the first after 4 to 8.
        // An explanation the reader gave that was "validated by the model", which the paper had only fitted: 0 times in 4 and 4 in 4.
        // Every other question is left to the usual one. For a day Opus 5.5 had them where the plan allowed it, 2026-12-23: on six hard ones,
        // three times each, it began after 6.3 s and not 4.8; twenty readers thought the answers no deeper than before and the app slower; and in
        // Chinese 8 of 24 answers began with its notes to itself ("Key point: … Keep ~100 words"), and none of the first's. Against that stands one
        // question on error bars that the first had wrong 2 times in 4, and it never. By 2026-12-28 it was the usual one itself, and 1 answer in 12 in
        // Chinese began so: what is done about it is in `ask`. With more thought for all of these it would be 1 in 24, and every answer 2.2 s later (2026-12-23).
        ...(model || req.comparing || req.checking || (looks && ofPicture(req)) ? best : []),
      ];
  return [
    "-p",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--restricted",
    "--no-session-persistence",
    ...work,
    "--strict-mcp-config",
    "--setting-sources", "project",
    "--disable-slash-commands",
    "--system-prompt", systemPrompt(req),
    "--add-dir", req.cwd,
    ...(looks ? ["--add-dir", req.looks!.dir] : []),
    ...(reads ? foldersOf(req) : []).flatMap((dir) => ["--add-dir", dir]),
  ];
}

/** Begins a session that asks nothing, of which Claude Code first says what this account may use. Nothing of the reader's own is loaded, and it costs nothing (checked, CLI 2.1.282, 2026-12-22: 1.4 s). */
const ASK_MODELS = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--restricted", "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "project", "--disable-slash-commands"];
const BEGIN = `${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`;

function readModels(printed: string): Models {
  type Named = { value: string; resolvedModel?: string; displayName?: string };
  for (const line of printed.split("\n")) {
    try {
      const all = (JSON.parse(line) as { response?: { response?: { models?: Named[] } } }).response?.response?.models;
      if (!all) continue;
      const list = all.filter((m) => m.value !== "default");
      // The usual one is named as it would be with a longer memory: "claude-opus-5-5[1m]".
      const usual = all.find((m) => m.value === "default")?.resolvedModel?.replace(/\[.*\]$/, "");
      return { usual: list.find((m) => usual && m.resolvedModel === usual)?.displayName ?? null, list: list.map((m) => ({ id: m.value, name: m.displayName || m.value })) };
    } catch {
      // not everything it prints is meant for this
    }
  }
  return NO_MODELS;
}

/** Claude Code, run as `claude -p` once per question. */
export function createClaudeCode(deps: { spawn: SpawnFn; findCli: () => Promise<string | null>; tell?: Tell; /** A folder with nothing in it, to run in: Windows will not move the folder a program runs in, and a document's may be moved to the Recycle Bin. */ emptyDir: () => Promise<string>; /** Reads a document's text. */ read?: (file: string) => Promise<string>; /** Reads a picture of a page. */ look?: (file: string) => Promise<Uint8Array> }): Provider {
  let found: string | null = null;
  let model: string | null = null;
  const cli = async (): Promise<string | null> => {
    try {
      found ??= await deps.findCli();
    } catch {
      found = null;
    }
    return found;
  };

  const read = deps.read ?? ((file: string) => readFile(file, "utf8"));
  /** How a request is run: whether it must open the text for itself, whether it may look at the pages, and so with what options. */
  const how = { room: ROOM, ...(deps.read ? { read: deps.read } : {}) };
  /**
   * The pictures that go with a question about a figure. Opening one is a turn of its own: over two questions, three times each,
   * the answer began after 6.7 to 8.6 s when it had to, and after 2 to 4 s with the picture sent along (2026-12-23), as right both ways.
   */
  const sent = async (req: AskRequest): Promise<{ given: number[]; pictures: Uint8Array[] }> => {
    const none = { given: [], pictures: [] };
    if (!req.looks || !req.textFile || !ofPicture(req)) return none;
    try {
      const pages = pagesOf(await read(req.textFile));
      const given = picturesFor(pages, [req.question, req.thread.at(-1)?.question ?? ""].find((q) => OF_A_PICTURE.test(q)) ?? "", req.anchor?.page ?? null, req.looks.pages);
      return { given, pictures: await Promise.all(given.map((p) => (deps.look ?? readFile)(join(req.looks!.dir, `page-${p}.jpg`)))) };
    } catch {
      return none; // It can still open them for itself.
    }
  };
  const plan = async (asked: AskRequest) => {
    let req = asked;
    const looks = !alone(req) && !req.comparing && !req.checking && !req.starters && Boolean(req.looks?.pages.length);
    const reads = !alone(req) && !(await allFits(req, how));
    const { given, pictures } = looks ? await sent(req) : { given: [], pictures: [] };
    if (given.length > 0) req = { ...req, looks: { ...req.looks!, given } };
    return { looks, reads, pictures, req, args: buildArgs(req, reads, looks, model) };
  };

  /** A program started for a question that is still being written. Starting takes it 0.3 to 0.5 s, which the reader then need not wait for. */
  interface Ready {
    key: string;
    run: ReturnType<typeof runClaude>;
    hear: (e: StreamEvent) => void;
    over: boolean;
    timer: ReturnType<typeof setTimeout>;
  }
  let ready: Ready | null = null;
  /** Raised with everything begun, so that one overtaken while it was being set up is given up. */
  let turn = 0;
  const drop = () => {
    if (!ready) return;
    clearTimeout(ready.timer);
    ready.run.stop();
    ready = null;
  };

  return {
    id: "claude-code",
    name: "Claude",
    images: true,
    home: HOME,
    available: async () => ((await cli()) ? { ok: true } : { ok: false, reason: NOT_FOUND }),
    async check() {
      const path = await cli();
      if (!path) return { state: "missing", home: HOME };
      const said = await deps.tell?.(path, ["auth", "status"]);
      return said && /"loggedIn":\s*false/.test(said.out) ? { state: "signed-out", command: "claude auth login", how: "browser" } : { state: "ready" };
    },
    signIn: () =>
      signInWith("Claude", async () => {
        const path = await cli();
        if (!path) throw new Error(NOT_FOUND);
        return deps.spawn(path, ["auth", "login"], { cwd: await deps.emptyDir(), env: CLI_ENV });
      }),
    async models() {
      const path = await cli();
      const said = path && (await deps.tell?.(path, ASK_MODELS, BEGIN));
      return said ? readModels(said.out) : NO_MODELS;
    },
    use: (chosen) => void (model = chosen),
    prepare(req) {
      const mine = ++turn;
      void (async () => {
        const [cliPath, { args }, cwd] = [await cli(), await plan(req), await deps.emptyDir()];
        const key = JSON.stringify(args);
        if (!cliPath || mine !== turn || (ready && !ready.over && ready.key === key)) return;
        drop();
        const next: Ready = { key, over: false, hear: () => {}, run: runClaude({ cliPath, cwd, args, input: null }, deps.spawn, (e) => next.hear(e)), timer: setTimeout(() => ready === next && drop(), WAITS) };
        next.timer.unref?.();
        void next.run.done.then(() => (next.over = true));
        ready = next;
      })().catch(() => {});
    },
    unprepare() {
      turn++;
      drop();
    },
    ask(req, onEvent) {
      if (!alone(req)) turn++;
      let stopped = false;
      let running: ReturnType<typeof runClaude> | null = null;
      const done = (async () => {
        const cliPath = await cli();
        if (stopped) return;
        if (!cliPath) return onEvent({ type: "failed", message: NOT_FOUND });

        let shown = false; // some text has been passed on
        let gap = false; // the next text starts a new block, so a blank line goes before it
        let streamed = 0; // characters passed on piece by piece since the last whole block
        const out = (text: string) => {
          if (!text) return;
          onEvent({ type: "text", delta: gap ? `\n\n${text}` : text });
          gap = false;
          shown = true;
        };
        // What it says before it opens a file is held back until it is known to be part of the answer.
        let held: string[] | null = [];
        const release = () => {
          const pieces = held ?? [];
          held = null;
          pieces.forEach(out);
        };
        const pass = (text: string) => {
          if (!held) return out(text);
          held.push(text);
          if (watched && !sure) weigh(false);
          const said = held.join("");
          if (!sure) return;
          if (!(reads || looks) || said.length > ASIDE || !MAY_ANNOUNCE.test(said) || (said.length > 16 && !ANNOUNCES.test(said))) release();
        };
        // Pictures of its pages, which it opens only when it needs to see one.
        const { looks, reads, args, pictures, req: full } = await plan(req);
        /** The pages of a long document it has had before it, counted from 0. */
        const had = new Set<number>();
        const input = alone(req) ? buildPrompt(req) : reads ? await openedMessage(full, { ...how, room: GIVEN, onGiven: (file, pages) => file === req.textFile && pages.forEach((p) => had.add(p)) }) : await wholeMessage(looks ? full : { ...req, looks: undefined }, how);
        const cwd = await deps.emptyDir();
        if (stopped) return;
        // Reading a book through takes the better part of a minute: how far it has come is said meanwhile.
        const book = reads && req.textFile ? await read(req.textFile).catch(() => "") : "";
        const lines = book.trimEnd().split("\n").length;
        const marks = book.split("\n").flatMap((l, i) => (/^=== Page \d+ ===$/.test(l) ? [i + 1] : []));
        if (stopped) return;
        const opens = args[args.indexOf("--tools") + 1] !== "";
        // Where the question is in Chinese, Japanese or Korean, an answer can be told from the model's notes by its letters (see `beginning`), whichever
        // model wrote it. None of the notes is shown: the same model is asked once more, with a middling amount of thought.
        const watched = lettersOf(req.question) !== "latin" && ![...req.thread, req].some((t) => IN_ENGLISH.test(t.question));
        // Elsewhere it cannot be told so. The best model, which has what is asked of a figure, thinks before it answers. One that writes first has, every
        // time it was seen (2026-12-23), written its own notes: none of that is shown, and the usual one is asked. A word before it opens a file is no such thing.
        const prose = !watched && !model && args.includes("--model") && !small(req) && !req.comparing && !req.checking;
        let sure = !watched && !prose;
        let astray = false;
        let early = 0;
        const doubt = (length: number) => {
          early += length;
          if (sure || early <= (opens ? ASIDE : 0)) return;
          astray = true;
          running?.stop();
        };
        let twice = false; // it has been asked once more: what comes now is shown, whatever it is
        const weigh = (ended: boolean) => {
          const said = (held ?? []).join("");
          const is = beginning(said, ended, opens);
          if (is === "notes" && !twice) {
            astray = true;
            running?.leave();
          } else if (is) {
            sure = true;
            held = [is === "answer" ? said.replace(STRAY, "") : said];
          }
        };
        const hear = (e: StreamEvent) => {
          if (astray) return;
          // What it wrote before it thought, or was stopped at, is no part of the answer: that is written whole afterwards.
          if (watched && !sure && (e.type === "thinks" || e.type === "refused")) held = [];
          if (e.type === "thinks" || e.type === "toolStart") sure = true;
          if (prose && !sure && (e.type === "delta" || e.type === "text")) {
            doubt(e.text.length);
            if (astray) return;
          }
          if (stopped) return;
          if (e.type === "read" && e.line && e.file === req.textFile && !shown) {
            const page = marks.filter((at) => at <= e.line!).length;
            if (page > 0) return onEvent({ type: "waiting", why: `Reading page ${page} of ${marks.length}…` });
          }
          if (e.type === "took" && e.file === req.textFile) marks.forEach((at, i) => at >= e.from && (marks[i + 1] ?? lines + 1) <= e.from + e.lines && had.add(i));
          // Once may be a hiccup. It goes on trying for about three minutes.
          if (e.type === "retry" && e.attempt > 1) onEvent({ type: "waiting", why: "Claude cannot be reached. Trying again…" });
          else if (e.type === "toolStart") {
            held = held ? [] : held;
            if (!shown) onEvent({ type: "waiting", why: reads ? "Reading the text…" : "Looking at the page…" });
          }
          else if (e.type === "textStart") {
            if (held?.length && (sure || prose)) release();
            gap = shown;
          } else if (e.type === "delta") {
            pass(e.text);
            streamed += e.text.length;
          } else if (e.type === "text") {
            // The whole block, which follows its pieces. Shown only when no pieces came (an older CLI).
            if (streamed === 0) {
              gap = shown;
              if (watched && !sure) {
                pass(e.text);
                if (sure) release();
              } else out(e.text);
            }
            streamed = 0;
          }
        };
        const begun = ready && !ready.over && ready.key === JSON.stringify(args) ? ready : null;
        if (begun) {
          clearTimeout(begun.timer);
          ready = null;
          begun.hear = hear;
          begun.run.send(input, pictures);
        }
        const start = (as = args) => runClaude({ cliPath, cwd, args: as, input, pictures, ...(unthought(req) ? { env: { MAX_THINKING_TOKENS: "0" } } : {}) }, deps.spawn, hear);
        const run = begun?.run ?? start();
        running = run;
        let outcome = await run.done;
        // Whether it is signed in is asked before the reader is told to do something about it.
        if (!outcome.ok && !stopped && !shown && NOT_SIGNED_IN.test(outcome.error) && /"loggedIn":\s*true/.test((await deps.tell?.(cliPath, ["auth", "status"]).catch(() => null))?.out ?? "") && !stopped) {
          const again = start();
          running = again;
          outcome = await again.done;
        }
        if (watched && !sure && outcome.ok) weigh(true);
        if (!stopped && (astray || (!sure && outcome.ok))) {
          [held, shown, gap, streamed, sure, astray, twice] = [[], false, false, 0, !watched, false, true];
          const next = start(watched ? args.with(args.indexOf("--effort") + 1, "medium") : args.toSpliced(args.indexOf("--model"), BEST.length));
          running = next;
          outcome = await next.done;
        }
        if (stopped) return;
        release();
        const drawn = had.size > 0 ? { drawn: { pages: saidPages([...had].sort((a, b) => a - b)), count: had.size, of: marks.length } } : {};
        if (outcome.ok) return onEvent({ type: "done", ...drawn });
        // An older Claude Code refuses the options above by name; its own words would not tell a reader what to do.
        onEvent({ type: "failed", message: /unknown option/i.test(outcome.error) ? TOO_OLD : NOT_SIGNED_IN.test(outcome.error) ? SIGNED_OUT : outcome.error });
      })().catch((e: unknown) => {
        if (!stopped) onEvent({ type: "failed", message: e instanceof Error ? e.message : String(e) });
      });
      return {
        stop: () => {
          stopped = true;
          running?.stop();
        },
        done,
      };
    },
  };
}
