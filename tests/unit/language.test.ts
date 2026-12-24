import { describe, expect, it } from "vitest";
import { languageIn, lettersOf, readerAsksIn } from "../../src/shared/language";

it("tells what a question is written in, whatever it quotes", () => {
  expect(lettersOf("为什么夜里更暖？")).toBe("zh");
  expect(lettersOf("“saturates near fifty per cent of the cover”是什么意思？")).toBe("zh");
  expect(lettersOf("What does “夜里更暖” mean here?")).toBe("latin");
  expect(lettersOf("Why at night?")).toBe("latin");
  expect(lettersOf("Pourquoi la nuit ?")).toBe("latin");
  // Japanese is written with Chinese characters too.
  expect(lettersOf("夜の方が暖かいのはなぜですか？")).toBe("ja");
  expect(lettersOf("「saturates near fifty per cent」とはどういう意味ですか？")).toBe("ja");
  expect(lettersOf("왜 밤에 더 따뜻한가요?")).toBe("ko");
});

it("takes Latin letters for the interface's language where that is written in them, and otherwise for English", () => {
  expect([languageIn("latin", "en"), languageIn("latin", "fr"), languageIn("latin", "ja"), languageIn("zh", "fr"), languageIn("zh", "ja")]).toEqual(["en", "fr", "en", "zh", "ja"]);
});

describe("the language something is asked in for the reader", () => {
  it("is that of their last question, wherever it was asked, and of the last one here or the interface when that is not known", () => {
    expect([readerAsksIn("zh", "Why at night?", "en"), readerAsksIn("latin", "为什么？", "en"), readerAsksIn(null, "为什么？", "en"), readerAsksIn(null, "Why?", "en"), readerAsksIn(null, undefined, "en")]).toEqual(["zh", "en", "zh", "en", "en"]);
    expect([readerAsksIn(null, undefined, "ja"), readerAsksIn("latin", undefined, "de"), readerAsksIn("latin", undefined, "ko"), readerAsksIn("ko", undefined, "de")]).toEqual(["ja", "de", "en", "ko"]);
  });
});
