import { expect, it } from "vitest";
import { binName } from "../../src/shared/bin";

it("is named as the system names it", () => {
  expect([binName(true), binName(false)]).toEqual(["Recycle Bin", "Trash"]);
});
