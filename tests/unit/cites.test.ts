import { describe, expect, it } from "vitest";
import { splitCites } from "../../src/shared/cites";

describe("splitCites", () => {
  it("leaves text with no marker as it is", () => {
    expect(splitCites("Nothing to see [here].")).toEqual([{ text: "Nothing to see [here]." }]);
  });

  it("finds a marker and what is around it", () => {
    expect(splitCites("It scales [2, p. 5] badly.")).toEqual([{ text: "It scales " }, { source: 2, page: 5, text: "[2, p. 5]" }, { text: " badly." }]);
  });

  it("finds markers side by side and at the ends", () => {
    expect(splitCites("[1, p. 3][3, p. 12]")).toEqual([
      { source: 1, page: 3, text: "[1, p. 3]" },
      { source: 3, page: 12, text: "[3, p. 12]" },
    ]);
  });

  it("gives a place that is named twice running once", () => {
    expect(splitCites("Both hold [1, p. 3] [1, p. 3].")).toEqual([{ text: "Both hold " }, { source: 1, page: 3, text: "[1, p. 3]" }, { text: "." }]);
    expect(splitCites("One [1, p. 3], two [1, p. 3].")).toHaveLength(5);
  });
  it("takes a range of pages as its first page, and several places in one bracket as several markers", () => {
    expect(splitCites("a [2, pp. 5-7] b")).toEqual([{ text: "a " }, { source: 2, page: 5, text: "[2, pp. 5-7]" }, { text: " b" }]);
    expect(splitCites("[1, p. 2; 3, p. 4]")).toEqual([
      { source: 1, page: 2, text: "[1, p. 2]" },
      { source: 3, page: 4, text: "[3, p. 4]" },
    ]);
  });

  it("is not fooled by other things in square brackets", () => {
    for (const text of ["x[i, j]", "[12]", "[2, 5]", "[see p. 5]", "[2, p. x]", "[0, p. 0]"]) expect(splitCites(text)).toEqual([{ text }]);
  });
});
