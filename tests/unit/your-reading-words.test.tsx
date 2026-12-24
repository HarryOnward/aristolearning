// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { speak } from "../../src/shared/i18n";
import type { Books } from "../../src/shared/readings";
import { dayTold, monthName, readSaid, spaced, sumSaid } from "../../src/renderer/src/your-reading/words";

/** A shelf of its own, so that what is said here does not change with the lengths the books are given. */
const SHELF: Books = {
  words: [
    { title: "The Little Prince", length: 17_000 },
    { title: "Pride and Prejudice", length: 122_000 },
  ],
  chars: [{ title: "The Analects", length: 16_000 }],
};
const said = (words: number, chars = 0) => readSaid({ words, chars }, SHELF);

afterEach(() => speak("en"));

describe("what the card says of the reading", () => {
  it("tells about how much was read, and the book that comes to as much", () => {
    expect(said(124_300)).toEqual(["You have read about 124,000 words,", "as many as in all of “Pride and Prejudice”."]);
    expect(said(8_640)).toEqual(["You have read about 8,600 words,", "as many as in half of “The Little Prince”."]);
  });

  it("says every multiple of a book as one would say it", () => {
    expect([0.75, 1.5, 2, 2.5, 3, 7].map((times) => said(122_000 * times)[1])).toEqual([
      "as many as in most of “Pride and Prejudice”.",
      "as many as in “Pride and Prejudice” one and a half times over.",
      "as many as in “Pride and Prejudice” twice over.",
      "as many as in “Pride and Prejudice” two and a half times over.",
      "as many as in “Pride and Prejudice” three times over.",
      "as many as in “Pride and Prejudice” 7 times over.",
    ]);
  });

  it("names no book where none comes near, and one word as one", () => {
    expect(said(40)).toEqual(["You have read about 40 words."]);
    expect(said(1)).toEqual(["You have read about 1 word."]);
  });

  it("counts characters for one who read more of them than of words", () => {
    expect(said(300, 16_400)).toEqual(["You have read about 16,000 characters,", "as many as in all of “The Analects”."]);
  });

  it("counts in ten thousands where the language does, and writes the book as that language writes one", () => {
    speak("zh");
    expect(said(124_300)).toEqual(["读过的文字约 12.4 万词，", "相当于读了一遍《傲慢与偏见》。"]);
    expect(said(8_640)).toEqual(["读过的文字约 8,600 词，", "相当于读了半遍《小王子》。"]);
    expect(said(300, 16_400)).toEqual(["读过的文字约 1.6 万字，", "相当于读了一遍《论语》。"]);
    expect([0.75, 1.5, 2, 2.5, 3, 7].map((times) => said(122_000 * times)[1])).toEqual(["相当于读了大半遍《傲慢与偏见》。", "相当于读了一遍半《傲慢与偏见》。", "相当于读了两遍《傲慢与偏见》。", "相当于读了两遍半《傲慢与偏见》。", "相当于读了三遍《傲慢与偏见》。", "相当于读了 7 遍《傲慢与偏见》。"]);
  });

  it("writes ten thousands against the figure in Japanese and in Korean, and the unit as each of them does", () => {
    speak("ja");
    expect(said(124_300)).toEqual(["読んだ量は約12.4万語、", "『高慢と偏見』1回分にあたります。"]);
    expect(said(300, 16_400)[0]).toBe("読んだ量は約1.6万字、");
    expect(said(40)).toEqual(["読んだ量は約40語です。"]);
    speak("ko");
    expect(said(124_300)).toEqual(["읽은 분량은 약 12.4만 단어로,", "《오만과 편견》 전체에 해당합니다."]);
    expect(said(8_640)[0]).toBe("읽은 분량은 약 8,600 단어로,");
  });

  it("is said in every language without a word that would have to agree with the count or the book", () => {
    const told = (to: Parameters<typeof speak>[0]) => {
      speak(to);
      return [said(1).join(" "), said(8_640).join(" "), said(122_000 * 2).join(" "), sumSaid(1, 1), sumSaid(0, 3)];
    };
    expect(told("es")).toEqual(["Has leído cerca de 1 palabra.", "Has leído cerca de 8600 palabras, el equivalente a la mitad de “El principito”.", "Has leído cerca de 244.000 palabras, el equivalente a “Orgullo y prejuicio” dos veces.", "En 1 documento, con 1 pregunta.", "Has hecho 3 preguntas."]);
    expect(told("fr")).toEqual(["Vous avez lu environ 1 mot.", "Vous avez lu environ 8\u202f600 mots, soit la moitié de « Le Petit Prince ».", "Vous avez lu environ 244\u202f000 mots, soit deux fois « Orgueil et Préjugés ».", "Dans 1 document, avec 1 question.", "Vous avez posé 3 questions."]);
    expect(told("de")).toEqual(["Du hast etwa 1 Wort gelesen.", "Du hast etwa 8.600 Wörter gelesen, das ist so viel wie die Hälfte von „Der kleine Prinz“.", "Du hast etwa 244.000 Wörter gelesen, das ist so viel wie zweimal „Stolz und Vorurteil“.", "1 Dokument gelesen, 1 Frage gestellt.", "3 Fragen gestellt."]);
    expect(told("pt")).toEqual(["Você leu cerca de 1 palavra.", "Você leu cerca de 8.600 palavras, o equivalente a metade de “O Pequeno Príncipe”.", "Você leu cerca de 244.000 palavras, o equivalente a “Orgulho e Preconceito” duas vezes.", "Em 1 documento, com 1 pergunta.", "Você fez 3 perguntas."]);
  });

  it("parts one sentence from the next with a space where the language writes spaces, and with nothing where it writes none", () => {
    expect(spaced()).toBe(true);
    for (const to of ["es", "fr", "de", "pt", "ko"] as const) {
      speak(to);
      expect(spaced()).toBe(true);
    }
    for (const to of ["zh", "ja"] as const) {
      speak(to);
      expect(spaced()).toBe(false);
    }
  });

  it("tells how many documents were read and questions asked, and nothing of what there is none of", () => {
    expect([sumSaid(18, 143), sumSaid(1, 0), sumSaid(0, 3), sumSaid(0, 0)]).toEqual(["18 documents read, 143 questions asked.", "1 document read.", "3 questions asked.", null]);
    speak("zh");
    expect([sumSaid(18, 143), sumSaid(1, 0), sumSaid(0, 3)]).toEqual(["读了 18 篇文档，问了 143 个问题。", "读了 1 篇文档。", "问了 3 个问题。"]);
  });

  it("tells a day by its date and by what was read on it, and a month by its short name", () => {
    expect(dayTold({ day: "2026-12-24", words: 1_240, chars: 0 })).toBe("Dec 24, 2026: about 1,200 words");
    expect(dayTold({ day: "2026-12-20", words: 0, chars: 0 })).toBe("Dec 20, 2026");
    expect([monthName(6), monthName(11)]).toEqual(["Jul", "Dec"]);
    speak("zh");
    expect(dayTold({ day: "2026-12-24", words: 20, chars: 12_300 })).toBe("2026年12月24日：约 1.2 万字");
    expect(monthName(6)).toBe("7月");
  });
});
