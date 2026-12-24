import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { COVERS, isCover } from "../../src/shared/covers";

it("has a rule in the styles for every colour a book may have", () => {
  const css = readFileSync("src/renderer/src/tokens.css", "utf8");
  COVERS.forEach((_, n) => {
    expect(css).toContain(`--cover-${n}: `);
    expect(css).toContain(`.cover-${n} {`);
  });
  expect(isCover(COVERS.length)).toBe(false);
});
