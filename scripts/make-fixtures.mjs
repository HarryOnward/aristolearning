// Generates the PDFs the tests read. They are built, not committed.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const dir = join(import.meta.dirname, "..", "tests", "fixtures");
await mkdir(dir, { recursive: true });

const twoPages = await PDFDocument.create();
const font = await twoPages.embedFont(StandardFonts.Helvetica);
for (const line of ["Alpha page one", "Beta page two"]) {
  twoPages.addPage([400, 300]).drawText(line, { x: 40, y: 220, size: 24, font });
}
await writeFile(join(dir, "two-pages.pdf"), await twoPages.save());

const noText = await PDFDocument.create();
noText.addPage([400, 300]).drawRectangle({ x: 40, y: 120, width: 200, height: 100, color: rgb(0.6, 0.6, 0.6) });
await writeFile(join(dir, "no-text.pdf"), await noText.save());

// One that asks for a password. pdf-lib cannot make it, so it is written out: the places of its parts are counted here.
const id = "01".repeat(16);
const parts = [
  "<</Type/Catalog/Pages 2 0 R>>",
  "<</Type/Pages/Kids[3 0 R]/Count 1>>",
  "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>",
  "<</Filter/Standard/V 1/R 2/O<92fe0f4454ad4c9644693f33c07cb54f587dce1e2682fe9ecea6107a1ef630dd>/U<e6b79ce43f1077984190d6d8728414e1813abdaf1b4de795de1d8119e530f573>/P -4>>",
];
let locked = "%PDF-1.4\n";
const at = parts.map((part, i) => {
  const from = locked.length;
  locked += `${i + 1} 0 obj\n${part}\nendobj\n`;
  return `${String(from).padStart(10, "0")} 00000 n \n`;
});
const table = locked.length;
locked += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.join("")}trailer\n<</Size ${parts.length + 1}/Root 1 0 R/Encrypt 4 0 R/ID[<${id}><${id}>]>>\nstartxref\n${table}\n%%EOF`;
await writeFile(join(dir, "locked.pdf"), locked);
