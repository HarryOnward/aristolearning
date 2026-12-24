import { language, t, tagOf, type Language } from "../../../shared/i18n";
import { BOOKS, likened, roughly, type Amount, type Books, type DayRead, type Likeness } from "../../../shared/readings";
import { documentCount, questionCount } from "../words";

/**
 * The mark of ten thousand in the languages that count in ten thousands, and what it is written against: in Chinese
 * a space stands between a figure and a character and none between two characters, so the mark goes with the word
 * that follows it; in Korean it goes with the figure.
 */
const MYRIAD: Partial<Record<Language, { mark: string; joins: "unit" | "figure" }>> = {
  zh: { mark: "万", joins: "unit" },
  ja: { mark: "万", joins: "figure" },
  ko: { mark: "만", joins: "figure" },
};

/** The languages that are written without a space between one word and the next, and so with none between two sentences. */
const UNSPACED: ReadonlySet<Language> = new Set<Language>(["zh", "ja"]);

/** Whether a space parts one sentence from the next in the language spoken; where none does, the mark that ends the first is all there is. */
export const spaced = (): boolean => !UNSPACED.has(language());

/** About so many words or characters, as it is written: the figure, and what is counted. */
function counted(n: number, kind: "words" | "chars"): [figure: string, unit: string] {
  const about = roughly(n);
  const unit = kind === "words" ? (about === 1 ? t("word") : t("words")) : about === 1 ? t("character") : t("characters");
  const tag = tagOf(language());
  const myriad = MYRIAD[language()];
  if (!myriad || about < 10_000) return [new Intl.NumberFormat(tag).format(about), unit];
  const figure = new Intl.NumberFormat(tag, { maximumFractionDigits: 1 }).format(about / 10_000);
  return myriad.joins === "unit" ? [figure, myriad.mark + unit] : [figure + myriad.mark, unit];
}

/** A book so many times over, as one would say it. */
function timesSaid({ book, times }: Likeness): string {
  const title = t(book);
  switch (times) {
    case 0.5:
      return t("half of “{0}”", title);
    case 0.75:
      return t("most of “{0}”", title);
    case 1:
      return t("all of “{0}”", title);
    case 1.5:
      return t("“{0}” one and a half times over", title);
    case 2:
      return t("“{0}” twice over", title);
    case 2.5:
      return t("“{0}” two and a half times over", title);
    case 3:
      return t("“{0}” three times over", title);
    default:
      return t("“{0}” {1} times over", title, times);
  }
}

/**
 * What the card says of all that was read, sentence by sentence: about how much it is, and, where one comes near, the book
 * that is as long.
 */
export function readSaid(amount: Amount, books: Books = BOOKS): string[] {
  const { kind, count, like } = likened(amount, books);
  const [figure, unit] = counted(count, kind);
  if (!like) return [t("You have read about {0} {1}.", figure, unit)];
  return [t("You have read about {0} {1},", figure, unit), t("as many as in {0}.", timesSaid(like))];
}

/** How many documents were read and questions asked; nothing of what there is none of. */
export function sumSaid(documents: number, questions: number): string | null {
  if (documents > 0 && questions > 0) return t("{0} read, {1} asked.", documentCount(documents), questionCount(questions));
  if (documents > 0) return t("{0} read.", documentCount(documents));
  return questions > 0 ? t("{0} asked.", questionCount(questions)) : null;
}

const dateOf = (day: string): Date => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));

/** A day, as it is told to one who points at it: its date, and about how much was read on it. */
export function dayTold({ day, words, chars }: DayRead): string {
  const date = new Intl.DateTimeFormat(tagOf(language()), { dateStyle: "medium" }).format(dateOf(day));
  if (words + chars === 0) return date;
  // By the same rule as the whole: characters for a day on which more of them were read than of words.
  const kind = chars > words ? "chars" : "words";
  return t("{0}: about {1} {2}", date, ...counted(kind === "chars" ? chars : words, kind));
}

/** A month by its short name; January is 0. */
export const monthName = (month: number): string => new Intl.DateTimeFormat(tagOf(language()), { month: "short" }).format(new Date(2026, month, 1));
