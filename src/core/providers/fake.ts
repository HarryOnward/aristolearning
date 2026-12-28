import type { AskEvent } from "../../shared/types";
import { GROUND, hasPlace } from "../../shared/map";
import { bare } from "../../shared/translation";
import type { Level, PointId, Said, Standing } from "../../shared/types";
import type { AskRequest, PlacingRequest, Provider, WrappingRequest } from "./types";

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Places questions by their first word: "Why" goes one level down from the question before it, "Again" is the same one, anything else starts a line. */
function placesOf({ questions, wanted }: PlacingRequest): string {
  const known = new Map<PointId, Standing>(questions.flatMap((q) => (q.stands ? [[q.id, q.stands]] : [])));
  const places = questions.flatMap((q, i) => {
    if (!wanted.includes(q.id)) return [];
    if (/^again/i.test(q.question)) return [{ id: q.id, kind: "same" }];
    const over = q.about ?? questions.slice(0, i).reverse().find((b) => hasPlace(known.get(b.id)))?.id;
    const above = over === undefined ? undefined : known.get(over);
    const deeper = hasPlace(above) && (q.about !== undefined || /^why/i.test(q.question));
    const level = (deeper ? Math.min(above.level + 1, GROUND) : 0) as Level;
    const under = deeper ? over! : null;
    known.set(q.id, { level, under, by: "ai" });
    // Those that name the same thing in quotation marks share an idea.
    const idea = /"[^"]+"/.exec(q.question)?.[0];
    const alike = idea ? questions.slice(0, i).filter((b) => b.question.includes(idea)).map((b) => b.id) : [];
    return [{ id: q.id, kind: "new", level, under, next: `Why does answer ${q.id} hold?`, gist: `In short, answer ${q.id}.`, rests: [`The first thing answer ${q.id} rests on`, "The second"], alike }];
  });
  return JSON.stringify({ places });
}

const spoken = (said: Said[]) => said.filter((s) => s.by === "reader").map((s) => s.text);
/** Asks why unless the last thing said gave a reason; what it finds depends on a few words the tests use. */
const heard = ({ said }: NonNullable<AskRequest["listening"]>) => JSON.stringify({ ask: /because/i.test(spoken(said).at(-1) ?? "") ? null : "Why is that so?" });
function checked({ question, said }: NonNullable<AskRequest["checking"]>): string {
  const words = spoken(said).join(" ");
  const wrong = /[^.]*\bGamma\b/.exec(words)?.[0].trim();
  return JSON.stringify({
    clear: /because/i.test(words) ? [question.replace(/\?$/, "")] : [],
    look_again: [
      ...(wrong ? [{ kind: "differs", title: "What the second page is called", said: wrong, text: "Beta page two", page: 2 }] : []),
      ...(/because/i.test(words) ? [] : [{ kind: "gap", title: "You said what, not why", said: words, missing: "The reason for it.", ask: `Why is it so: ${question}`, text: "Alpha page one", page: 1 }]),
    ],
  });
}

/** The same words: a capital to begin with, and what follows a semicolon on a line of its own. */
const tidied = ({ note }: NonNullable<AskRequest["tidying"]>) => {
  const [first = "", ...rest] = note.trim().split(/;\s*/);
  return [first.slice(0, 1).toUpperCase() + first.slice(1), ...rest.map((r) => `- ${r}`)].join("\n");
};

const compared = ({ said }: NonNullable<AskRequest["comparing"]>) =>
  JSON.stringify(/because/i.test(said) ? { is: "fits", say: "" } : /opposite/i.test(said) ? { is: "differs", say: "You have it the other way round from the answer." } : { is: "missing", say: "Your words leave out the reason for it." });

/** Sorts documents by the first word of their titles, and splits a topic by the last. */
function sorted({ topics, documents, splitting }: NonNullable<AskRequest["sorting"]>): string {
  const groups = new Map<string, number[]>();
  for (const d of documents) {
    const words = d.title.split(" ");
    const name = splitting === undefined ? `About ${words[0]}` : `${splitting}, ${words.at(-1)}`;
    groups.set(name, [...(groups.get(name) ?? []), d.n]);
  }
  return JSON.stringify({ topics: [...groups].map(([name, docs]) => ({ ...(topics.find((t) => t.name === name && splitting === undefined) ? { id: topics.find((t) => t.name === name)!.id } : { name }), documents: docs })) });
}

/** The questions "written up": what each answer begins with, a paragraph to each question that was asked about no other, and after it those asked about its answer. */
function wrapped({ questions }: WrappingRequest): string {
  const said = (q: WrappingRequest["questions"][number]) => `${q.answer.replace(/\s+/g, " ").trim().split(/(?<=[.!?。！？])\s*/u)[0]} [${q.num}]`;
  const after = (num: number): string[] => questions.filter((q) => q.under === num).flatMap((q) => [said(q), ...after(q.num)]);
  return questions.filter((q) => q.under === undefined).map((q) => [said(q), ...after(q.num)].join(" ")).join("\n\n");
}

const EAST_ASIAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/**
 * A page "translated", in the form an AI is told to answer in: each line of it that has two letters is a block, with the
 * language before its words. A page with no Chinese, Japanese or Korean in it is taken to be in English.
 */
function translated({ text }: NonNullable<AskRequest["translating"]>, language: string): string[] {
  if (language === "English" && !EAST_ASIAN.test(text)) return ["@@ same"];
  return text.split("\n").flatMap((line) => {
    const words = line.trim().split(/\s+/);
    return bare(line).length < 2 ? [] : [`@@ p | ${words.slice(0, 8).join(" ")}${words.length > 8 ? ` | ${words.slice(-8).join(" ")}` : ""}\n[${language}] ${line.trim()}\n`];
  });
}

/** A provider that needs no AI: it plays `script`, or echoes the question. For tests and for trying the interface. */
export function createFake(script?: AskEvent[]): Provider {
  return {
    id: "fake",
    name: "Fake",
    images: false,
    home: "https://example.org/",
    available: async () => ({ ok: true }),
    check: async () => ({ state: "ready" }),
    signIn: () => ({ done: Promise.resolve(), stop: () => {} }),
    models: async () => ({ usual: "Quick", list: [{ id: "quick", name: "Quick" }, { id: "careful", name: "Careful" }] }),
    use: () => {},
    ask(req, onEvent) {
      let stopped = false;
      // Numbered, as an AI may write them whatever it was told.
      const starters = "1. What is this document about?\n2. What is its main claim?\n3. What does the claim rest on?";
      // A collection's documents are each pointed at, the first on its page 1, the next on its page 2, and so on.
      const marks = (req.sources ?? []).map((s, i) => ` [${s.n}, p. ${i + 1}]`).join("");
      const given = req.tidying ? tidied(req.tidying) : req.wrapping ? wrapped(req.wrapping) : req.sorting ? sorted(req.sorting) : req.listening ? heard(req.listening) : req.checking ? checked(req.checking) : req.comparing ? compared(req.comparing) : null;
      const page = req.translating ? translated(req.translating, req.language ?? "") : null;
      const events = (page ? [...page.map((delta) => ({ type: "text" as const, delta })), { type: "done" as const }] : null) ?? (given ? [{ type: "text" as const, delta: given }, { type: "done" as const }] : null) ?? (req.placing ? [{ type: "text" as const, delta: placesOf(req.placing) }, { type: "done" as const }] : null) ?? script ?? (req.starters ? [{ type: "text", delta: starters }, { type: "done" }] : null) ?? [{ type: "text", delta: `Fake answer to: ${req.question}${marks}` }, { type: "done" }];
      const done = (async () => {
        for (const e of events) {
          await nextTick();
          if (stopped) return;
          onEvent(e);
        }
      })();
      return { stop: () => void (stopped = true), done };
    },
  };
}
