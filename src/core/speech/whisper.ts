/**
 * The parts of driving Whisper that need no model to check. The recognition library this app uses neither
 * detects the spoken language (it assumes English) nor takes a prompt, so the app does both itself.
 */

/** The language token ("<|zh|>") the model scores highest, given its scores for the first token after the start. */
export function pickLanguage(scores: ArrayLike<number>, languages: Record<string, number>): string {
  let best = "";
  let top = -Infinity;
  for (const [token, id] of Object.entries(languages)) {
    const score = Number(scores[id]);
    if (score > top) {
      top = score;
      best = token;
    }
  }
  return best;
}

/**
 * A sentence given to the model as "what was said just before", per language token. Whisper writes Chinese in
 * either script unless shown one, so it is shown the one the reader's system asks for (simplified when it
 * does not say). `preferred` is the system's languages, most wanted first.
 */
export function scriptPrompts(preferred: readonly string[]): Record<string, string> {
  const chinese = preferred.find((l) => l.toLowerCase().startsWith("zh")) ?? "";
  const traditional = /-(hant|tw|hk|mo)\b/i.test(chinese);
  return { "<|zh|>": traditional ? "以下是國語的句子。" : "以下是普通话的句子。" };
}

/**
 * What the model is told was said just before, in the language that was spoken: which script to write, and the words
 * the reader is likely to say. Whisper writes a rare word far more often as it is spelled when it has just seen it.
 */
export function promptFor(language: string, scripts: Record<string, string>, words: readonly string[]): string | null {
  const script = scripts[language] ?? null;
  if (words.length === 0) return script;
  if (language === "<|zh|>") return `${(script ?? "以下是普通话的句子。").replace("。", "")}，${script?.includes("國") ? "可能會說到" : "可能会说到"}${words.join("、")}。`;
  return language === "<|en|>" ? `The words ${words.join(", ")} may be said.` : `${words.join(", ")}.`;
}

/** Something with a letter in it, said six times or more without a break. */
const OVER_AND_OVER = /((?=.{0,59}?\p{L}).{1,60}?)\1{5,}/gu;
const spelled = (s: string) => /\p{L}/u.test(s);

/** Whether the model has got stuck and says one thing over and over, as Whisper now and then does. */
export const isStuck = (text: string): boolean => [...text.matchAll(OVER_AND_OVER)].some((m) => spelled(m[1]!));

/** The text with what was said over and over said once. */
export const unstick = (text: string): string => text.replace(OVER_AND_OVER, (all, unit: string) => (spelled(unit) ? unit : all)).trim();

/** Said over and over and nothing else: what the model makes of a noise, not of a person. */
const nothingElse = (text: string) => unstick(text).replace(/[^\p{L}]/gu, "").length <= 2;
const saysSomething = (text: string) => /[\p{L}\p{N}]/u.test(text) && !(isStuck(text) && nothingElse(text));
/** Whether a text is made up of the words the model was told, and of nothing the reader could have put round them. */
function onlyTold(text: string, words: readonly string[]): boolean {
  let left = text.toLowerCase();
  for (const w of [...words].sort((a, b) => b.length - a.length)) left = left.replaceAll(w.toLowerCase(), " ");
  return !/[\p{L}\p{N}]/u.test(left);
}

/**
 * What was said, or "" for nothing. The model is told the document's words; `hear` runs it with the ones it is given.
 * Told words, it is likelier to get stuck, and may write one of them down for a cough; then it is asked again without.
 */
export async function recogniseWith(hear: (words: readonly string[]) => Promise<string>, words: readonly string[]): Promise<string> {
  const first = await hear(words);
  const doubtful = words.length > 0 && (isStuck(first) || onlyTold(first, words));
  if (!doubtful) return saysSomething(first) ? unstick(first) : "";
  const plain = await hear([]);
  if (!saysSomething(plain)) return "";
  return isStuck(first) ? unstick(plain) : first;
}

/** The most the model may write for a recording: nobody says more than this in its time, and a stuck model stops there. */
export const mostTokens = (samples: number): number => Math.min(224, Math.ceil(Math.min(30, samples / 16_000) * 10) + 20);

export interface StartTokens {
  start: number;
  /** Marks the tokens before `start` as earlier text. */
  previous: number;
  transcribe: number;
  noTimestamps: number;
}

/** The tokens recognition starts from: an optional prompt, then the language and the task. */
export function decoderStart(t: StartTokens, language: number, prompt: readonly number[]): number[] {
  return [...(prompt.length ? [t.previous, ...prompt] : []), t.start, language, t.transcribe, t.noTimestamps];
}

/** The library hands the prompt back as part of the text, once per piece of a long recording. */
export function stripPrompt(text: string, prompt: string | null): string {
  return (prompt ? text.split(prompt).join("") : text).replace(/\s+/g, " ").trim();
}
