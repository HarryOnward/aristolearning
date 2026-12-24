import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { sectionsOf } from "../../src/renderer/src/outline";

/** A PDF of two pages, 200 by 400, with what is written on each and, when given, an outline of its own. */
function pdf(pages: [string, string], outline = false): Uint8Array {
  const stream = (s: string) => `<< /Length ${s.length} >>\nstream\n${s}\nendstream`;
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${outline ? "/Outlines 8 0 R" : ""} >>`,
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    ...[5, 6].map((n) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 400] /Contents ${n} 0 R /Resources << /Font << /F1 7 0 R >> >> >>`),
    ...pages.map(stream),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    // One entry for the whole, with the sections under it, as many files have it.
    "<< /Type /Outlines /First 9 0 R /Last 9 0 R /Count 1 >>",
    "<< /Title (The whole) /Parent 8 0 R /First 10 0 R /Last 11 0 R /Count 2 >>",
    "<< /Title (One  part) /Parent 9 0 R /Next 11 0 R /Dest [3 0 R /XYZ 100 300 0] >>",
    "<< /Title (Another) /Parent 9 0 R /Prev 10 0 R /Dest [4 0 R /Fit] >>",
  ];
  const head = "%PDF-1.4\n";
  let body = head;
  const at = objects.map((o, i) => {
    const from = body.length;
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return from;
  });
  const table = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  return new TextEncoder().encode(`${body}${table}trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF`);
}
const line = (size: number, y: number, text: string) => `BT /F1 ${size} Tf 20 ${y} Td (${text}) Tj ET\n`;
const text = Array.from({ length: 6 }, (_, i) => line(8, 250 - i * 12, "A line of the text that runs on")).join("");
const PAGES: [string, string] = [line(14, 300, "First heading") + text, line(14, 300, "Second heading") + text];
const read = async (bytes: Uint8Array) => sectionsOf((await getDocument({ data: bytes, verbosity: 0 }).promise) as never);

describe("the sections of a PDF", () => {
  it("are those the file lists, where it says they begin", async () => {
    expect(await read(pdf(PAGES, true))).toEqual([{ title: "One part", page: 1, y: 0.25, x: 0.5 }, { title: "Another", page: 2, y: 0, x: 0 }]);
  });

  it("are found from its headings when it lists none", async () => {
    const found = await read(pdf(PAGES));
    expect(found.map((s) => [s.title, s.page])).toEqual([["First heading", 1], ["Second heading", 2]]);
    // From the top of its letters, which stand at 300 of 400 from the foot.
    expect(found[0]!.y).toBeCloseTo((100 - 14 * 0.85) / 400, 2);
  });
});
