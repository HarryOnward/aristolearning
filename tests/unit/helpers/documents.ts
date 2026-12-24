import { strToU8, zipSync } from "fflate";

/** A picture of one dot. */
export const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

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
