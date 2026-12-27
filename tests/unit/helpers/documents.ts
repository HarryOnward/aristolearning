import { crc32, deflateSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";

/** A picture of one dot. */
export const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

/** A square picture of one grey, this many dots on a side: large enough, and of a grey dark enough, to be found again on a page. */
export function plate(side: number, grey: number): Uint8Array {
  const part = (kind: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(kind, "latin1"), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head.set([8, 0, 0, 0, 0], 8); // eight bits to a dot, and greys only
  // Every row begins with the byte that says it is written as it stands.
  const rows = Buffer.alloc(side * (side + 1), grey);
  for (let y = 0; y < side; y++) rows[y * (side + 1)] = 0;
  return Uint8Array.from(Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), part("IHDR", head), part("IDAT", deflateSync(rows)), part("IEND", Buffer.alloc(0))]));
}

/** A Word file with a title in its properties and the given paragraphs. */
export function docx(title: string, paragraphs: string[]): Uint8Array {
  const body = paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("");
  return zipSync({
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    "_rels/.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    "docProps/core.xml": strToU8(`<?xml version="1.0"?><cp:coreProperties xmlns:cp="x" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></cp:coreProperties>`),
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`),
  });
}

/** A book of two chapters, named in the other order from the one they are read in. `locked` says its chapters are encrypted. */
export function epub({ locked = false } = {}): Uint8Array {
  const chapter = (text: string) => strToU8(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>${text}</p><img src="../img/a%20b.png" alt="A dot"/></body></html>`);
  return zipSync({
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8('<container><rootfiles><rootfile media-type="application/oebps-package+xml" full-path="OPS/book.opf"/></rootfiles></container>'),
    ...(locked ? { "META-INF/encryption.xml": strToU8('<encryption><enc:CipherReference URI="OPS/text/one.xhtml"/></encryption>') } : {}),
    "OPS/book.opf": strToU8(`<opf:package xmlns:opf="x"><metadata><dc:title id="t">Salt &amp; Iron</dc:title><dc:language>en</dc:language></metadata><manifest>
      <opf:item id="two" href="text/two.xhtml" media-type="application/xhtml+xml"/>
      <opf:item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>
      <opf:item href='text/one.xhtml' id='one' media-type="application/xhtml+xml"/>
      <opf:item id="pic" href="img/a%20b.png" media-type="image/png"/></manifest>
      <spine><opf:itemref idref="nav"/><opf:itemref idref="one"/><opf:itemref idref="two"/></spine></opf:package>`),
    "OPS/nav.xhtml": chapter("Contents"),
    "OPS/text/one.xhtml": chapter("Chapter one."),
    "OPS/text/two.xhtml": chapter("Chapter two."),
    "OPS/img/a b.png": PNG,
  });
}

/**
 * A PDF of one page, as wide and as tall as the pages the app sets (425 by 601 points), with a line of words and
 * these links on it: where each lies, in points from the page's lower left as a PDF counts, and where it leads
 * ("#…" for a place in the document itself).
 */
export function pdfWithLinks(links: readonly { rect: readonly [number, number, number, number]; to: string }[]): Uint8Array {
  const words = "BT /F1 12 Tf 48 500 Td (Read the source here.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 425 601] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> /Annots [${links.map((_link, i) => `${6 + i} 0 R`).join(" ")}] >>`,
    `<< /Length ${words.length} >>\nstream\n${words}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...links.map(({ rect, to }) => `<< /Type /Annot /Subtype /Link /Rect [${rect.join(" ")}] /Border [0 0 0] ${to.startsWith("#") ? "/Dest [3 0 R /XYZ 0 601 0]" : `/A << /S /URI /URI (${to.replace(/[\\()]/g, "\\$&")}) >>`} >>`),
  ];
  let file = "%PDF-1.4\n";
  const at = objects.map((object, i) => {
    const begins = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return begins;
  });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return strToU8(file);
}
