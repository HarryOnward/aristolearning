import { describe, expect, it } from "vitest";
import { objectIn } from "../../src/core/json";

describe("reading the object an AI wrote", () => {
  it("takes the first whole one, whatever is written around it", () => {
    expect(objectIn('Here:\n```json\n{"a": [1, "b"]}\n```')).toEqual({ a: [1, "b"] });
    for (const text of ["", "none", "{", '{"a": }']) expect(objectIn(text)).toBeNull();
  });

  it("reads one whose words hold quotation marks or line breaks that were not marked as such, as is common in Chinese", () => {
    expect(objectIn('{"places": [{"id": "2", "gist": "作者说"夜里更暖"只在无风时成立", "rests": ["所谓"热岛"，是夜里的事", "风"]}]}')).toEqual({
      places: [{ id: "2", gist: '作者说"夜里更暖"只在无风时成立', rests: ['所谓"热岛"，是夜里的事', "风"] }],
    });
    expect(objectIn('{"say": "You wrote "always", but it is "often".", "is": "differs"}')).toEqual({ say: 'You wrote "always", but it is "often".', is: "differs" });
    expect(objectIn('{"say": "One line\nand another", "is": "fits"}')).toEqual({ say: "One line\nand another", is: "fits" });
    expect(objectIn('{"say": "Already \\"marked\\"", "a": "so "b" c"}')).toEqual({ say: 'Already "marked"', a: 'so "b" c' });
  });
});
