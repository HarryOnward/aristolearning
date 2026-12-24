import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const file = (name: string) => readFileSync(new URL(`../../build/${name}`, import.meta.url));

/** The width written in a PNG's first block. */
const width = (png: Buffer) => {
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  return png.readUInt32BE(16);
};

test("the Windows icon holds every size that Windows asks for, each as wide as it says", () => {
  const ico = file("icon.ico");
  expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const at = 6 + i * 16;
    const start = ico.readUInt32LE(at + 12);
    const said = ico[at] || 256;
    expect(width(ico.subarray(start, start + ico.readUInt32LE(at + 8)))).toBe(said);
    return said;
  });
  expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
});

test("the Mac icon holds every size from 16 to 1024", () => {
  const icns = file("icon.icns");
  expect(icns.subarray(0, 4).toString()).toBe("icns");
  expect(icns.readUInt32BE(4)).toBe(icns.length);
  const kinds: string[] = [];
  for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) kinds.push(icns.subarray(at, at + 4).toString());
  // 128, 256, 512 and 1024, and the doubled 16, 32, 128 and 256.
  expect(kinds).toEqual(expect.arrayContaining(["ic07", "ic08", "ic09", "ic10", "ic11", "ic12", "ic13", "ic14"]));
});

test("the picture shown in the Dock is 1024 wide", () => {
  expect(width(file("icon.png"))).toBe(1024);
});
