/**
 * The language of the interface. English is the language the interface is written in, and what is written is the key to
 * its other languages, in `words/`; `tests/unit/i18n.test.ts` fails for whatever has none there. What is not said in the
 * interface has no part in this: an answer is in the language of its question.
 */
import { DE } from "./words/de";
import { ES } from "./words/es";
import { FR } from "./words/fr";
import { JA } from "./words/ja";
import { KO } from "./words/ko";
import { PT } from "./words/pt";
import { ZH } from "./words/zh";

/** One language: what the interface says, and what can go wrong, which is said in English where it happens: `said` finds it again in what comes from there. */
export interface Words {
  interface: Readonly<Record<string, string>>;
  messages: Readonly<Record<string, string>>;
}
export const WORDS = { zh: ZH, es: ES, fr: FR, de: DE, pt: PT, ja: JA, ko: KO } satisfies Record<string, Words>;

export type Language = "en" | keyof typeof WORDS;
/** Each by its own name, which its readers know whatever the interface is in, and by its tag. */
export const LANGUAGES: readonly { value: Language; label: string; tag: string }[] = [
  { value: "en", label: "English", tag: "en" },
  { value: "zh", label: "中文", tag: "zh-Hans" },
  { value: "es", label: "Español", tag: "es" },
  { value: "fr", label: "Français", tag: "fr" },
  { value: "de", label: "Deutsch", tag: "de" },
  { value: "pt", label: "Português", tag: "pt-BR" },
  { value: "ja", label: "日本語", tag: "ja" },
  { value: "ko", label: "한국어", tag: "ko" },
];
export const isLanguage = (v: unknown): v is Language => LANGUAGES.some((l) => l.value === v);
export const tagOf = (of: Language): string => LANGUAGES.find((l) => l.value === of)!.tag;
/** The one to begin in, for a computer set to `system`. */
export const languageFor = (system: string | undefined): Language => {
  const its = system?.toLowerCase().split(/[-_]/)[0];
  return isLanguage(its) ? its : "en";
};

let now: Language = "en";
export const language = (): Language => now;
/** Said once, before anything is shown: what has been shown already does not change. */
export const speak = (to: Language): void => void (now = to);

const fill = (text: string, args: readonly unknown[]): string => text.replace(/\{(\d)\}/g, (_, n: string) => String(args[Number(n)] ?? ""));

/** What is said in one language, whichever the interface is in. */
export const tIn = (of: Language, text: string, ...args: readonly (string | number)[]): string => {
  const words: Words | null = of === "en" ? null : WORDS[of];
  return fill(words?.interface[text] ?? words?.messages[text] ?? text, args);
};
/** What the interface says, with its `{0}`, `{1}`… filled in. */
export const t = (text: string, ...args: readonly (string | number)[]): string => tIn(now, text, ...args);

const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The messages with something filled in, those that say most first: `{0} could not be read.` holds for much that has words of its own. */
const shapes = Object.keys(ZH.messages)
  .filter((k) => /\{\d\}/.test(k))
  .sort((a, b) => b.replace(/\{\d\}/g, "").length - a.replace(/\{\d\}/g, "").length)
  .map((k) => ({ k, order: [...k.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1])), re: new RegExp(`^${k.split(/\{\d\}/).map(plain).join("([\\s\\S]*?)")}$`) }));

/** A message that was made in English, and may be kept so in the reader's files, as it is shown. One that is not known is shown as it is. */
export function said(message: string): string {
  if (now === "en") return message;
  const words: Words = WORDS[now];
  const known = words.messages[message] ?? words.interface[message];
  if (known !== undefined) return known;
  for (const { k, order, re } of shapes) {
    const m = re.exec(message);
    if (!m) continue;
    const args: string[] = [];
    order.forEach((n, i) => (args[n] = said(m[i + 1]!)));
    return t(k, ...args);
  }
  return message;
}
