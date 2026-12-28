import type { Language } from "./i18n";

/** The language a question is written in, as far as its letters tell it. The languages written in Latin letters are not told apart. */
export const LETTERS = ["zh", "ja", "ko", "latin"] as const;
export type Letters = (typeof LETTERS)[number];

const many = (text: string, what: RegExp): number => text.match(what)?.length ?? 0;

/** The text without what it quotes. */
export const unquoted = (text: string): string => text.replace(/“[^”]*”|"[^"]*"|「[^」]*」|『[^』]*』|«[^»]*»|„[^“”]*[“”]/g, " ");

/** What a question quotes from the text is in the text's language, not the reader's. */
export function lettersOf(question: string): Letters {
  const own = unquoted(question);
  const kana = many(own, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const hangul = many(own, /\p{Script=Hangul}/gu);
  if (kana + hangul + many(own, /\p{Script=Han}/gu) <= many(own, /\p{Script=Latin}+/gu)) return "latin";
  return hangul > kana ? "ko" : kana > 0 ? "ja" : "zh";
}

/** The language that letters stand for with a reader whose interface is in `shown`: Latin ones for that, if it is written in them, and otherwise for English. */
export const languageIn = (letters: Letters, shown: Language): Language => {
  if (letters === "latin") return shown === "zh" || shown === "ja" || shown === "ko" ? "en" : shown;
  // A short question in Japanese may have none of its own letters.
  return letters === "zh" && shown === "ja" ? "ja" : letters;
};

/** The language something is to be asked in for the reader: as their last question was, wherever they asked it (`last`), and where that is not known, as the interface is (`shown`) or the last one here. */
export const readerAsksIn = (last: Letters | null, here: string | undefined, shown: Language): Language => (last ? languageIn(last, shown) : shown === "en" && here !== undefined ? languageIn(lettersOf(here), shown) : shown);
