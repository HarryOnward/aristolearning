import { describe, expect, it } from "vitest";
import { withPagesRight } from "../../src/core/cite-check";

const PAGES = ["Abstract. At 02:00 the sign reversed: the same streets were 0.6 °C warmer.", "From then until shortly after sunrise the tree-lined streets were warmer, by 0.6 °C on average and by up to 1.1 °C on the calmest nights. A sentence that goes on", "over the page. Table 1."];
const fix = (answer: string, pages: string[] | null = PAGES) => withPagesRight(answer, async () => pages);

describe("the page a quotation is said to stand on", () => {
  it("is put right when the words stand on another", async () => {
    const said = 'Section 3.1: "From then until shortly after sunrise the tree-lined streets were warmer, by 0.6 °C on average" [p. 1] So it is. “At 02:00 the sign reversed” [p. 1].';
    expect(await fix(said)).toBe(said.replace('average" [p. 1]', 'average" [p. 2]'));
    expect(await fix("“the tree-lined streets … by up to 1.1 °C on the calmest nights” (Section 3.1) [p. 3]")).toContain("[p. 2]");
  });

  it("is left alone when it is right, when the words are nowhere, or when they are too few to tell", async () => {
    for (const said of ['"a sentence that goes on over the page" [p. 3]', '"nothing of the kind was ever written" [p. 1]', '"on the calmest" [p. 1]', "No quotation [p. 1].", '"the same streets were" is what it says of the night, and of the day it says more [p. 3].']) expect(await fix(said)).toBe(said);
    expect(await fix('"From then until shortly after sunrise" [p. 1]', null)).toContain("[p. 1]");
  });

  it("is looked for in the document that is named, in a collection", async () => {
    const texts: Record<number, string[]> = { 1: PAGES, 2: ["Nothing here."] };
    const said = '"From then until shortly after sunrise" [1, p. 3], "From then until shortly after sunrise" [2, p. 1]';
    expect(await withPagesRight(said, async (n) => texts[n!] ?? null)).toBe(said.replace("[1, p. 3]", "[1, p. 2]"));
  });
});
