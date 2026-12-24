import { describe, expect, it } from "vitest";
import { plain } from "../../src/shared/plain";

describe("the text of a page, as it would be typed", () => {
  it("has the ordinary character where a PDF gives the radical that looks like it", () => {
    expect(plain("⼀个⼈⻅到⻔⼝的⻢")).toBe("一个人见到门口的马");
    expect(plain("⻓⻚⻄⻛")).toBe("长页西风");
  });
  it("is otherwise left as it is, full-width punctuation and all", () => {
    const text = "他说：“好，x² ½ … ﬁne！”";
    expect(plain(text)).toBe(text);
  });
  it("keeps its length, so a place in it stays the same place", () => {
    const text = "⻅⼀⻔";
    expect(plain(text)).toHaveLength(text.length);
  });
});
