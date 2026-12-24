import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { decodeText, kindOf, kindOfType, openFile } from "../../src/core/convert/open-file";
import { docx, epub, PNG } from "./helpers/documents";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "open-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));
const write = async (name: string, data: string | Uint8Array) => {
  await writeFile(join(dir, name), data);
  return join(dir, name);
};

describe("the kind of a file", () => {
  it("is told from its name, or from what a site says it is", () => {
    expect(["a.PDF", "b.epub", "c.docx", "d.md", "e.markdown", "f.txt", "g.htm", "h.xhtml"].map(kindOf)).toEqual(["pdf", "epub", "docx", "markdown", "markdown", "text", "html", "html"]);
    expect(kindOf("a.zip")).toBeNull();
    expect(kindOfType("application/pdf; qs=0.1")).toBe("pdf");
    expect(kindOfType("text/html; charset=utf-8")).toBe("html");
    expect(kindOfType("image/png")).toBeNull();
  });
});

describe("text in an unknown encoding", () => {
  it("is read as UTF-8, UTF-16 by its mark, or the Chinese encoding", () => {
    expect(decodeText(new TextEncoder().encode("\uFEFF图书馆"))).toBe("图书馆");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toBe("A");
    expect(decodeText(new Uint8Array([0xcd, 0xbc, 0xca, 0xe9]))).toBe("图书");
  });
});

describe("opening a file", () => {
  it("sets plain text in paragraphs, joins lines that were only broken to fit, and keeps the others", async () => {
    const long = "This line was broken by hand at about seventy characters because\nthat is how plain text used to be written, and it reads as one\nparagraph.";
    const { parts } = await openFile(await write("a.txt", `A Title <of> Sorts\n\n${long}\n\none\ntwo`), "text");
    expect(parts[0]!.html).toBe(`<p>A Title &lt;of&gt; Sorts</p><p>${long.replace(/\n/g, " ")}</p><p>one<br>two</p>`);
  });
  it("takes Markdown's title from its front matter, which is not part of the text", async () => {
    const { title, parts } = await openFile(await write("a.md", '---\ntitle: "On Reading"\ntags: [x]\n---\n# Other\n\nSome **bold** text.'), "markdown");
    expect(title).toBe("On Reading");
    expect(parts[0]!.html).toContain("<strong>bold</strong>");
    expect(parts[0]!.html).not.toContain("tags");
  });
  it("finds the pictures beside a Markdown file, and nothing outside its folder", async () => {
    await mkdir(join(dir, "in", "img"), { recursive: true });
    await writeFile(join(dir, "in", "img", "a b.png"), PNG);
    await writeFile(join(dir, "secret.png"), PNG);
    const { parts } = await openFile(await write("in/a.md", "![x](img/a%20b.png)"), "markdown");
    expect(await parts[0]!.picture("img/a%20b.png")).toEqual({ type: "image/png", bytes: PNG });
    for (const src of ["../secret.png", join(dir, "secret.png"), "file:///etc/hosts", "https://example.org/a.png", "a.md", "%E0%A4%A"]) expect(await parts[0]!.picture(src), src).toBeNull();
  });
  it("reads a Word file's text, and its title", async () => {
    const { title, parts } = await openFile(await write("a.docx", docx("A Study of Margins", ["First paragraph.", "Second."])), "docx");
    expect(title).toBe("A Study of Margins");
    expect(parts[0]!.html).toBe("<p>First paragraph.</p><p>Second.</p>");
  });
  it("reads a book's chapters in their order, with the pictures each one names", async () => {
    const { title, lang, parts } = await openFile(await write("a.epub", epub()), "epub");
    expect({ title, lang }).toEqual({ title: "Salt & Iron", lang: "en" });
    expect(parts.map((p) => /<p>(.*?)<\/p>/.exec(p.html)?.[1])).toEqual(["Chapter one.", "Chapter two."]);
    expect(await parts[0]!.picture("../img/a%20b.png")).toEqual({ type: "image/png", bytes: PNG });
    expect(await parts[0]!.picture("../img/none.png")).toBeNull();
  });
  it("says that a book is protected rather than showing scrambled text", async () => {
    await expect(openFile(await write("a.epub", epub({ locked: true })), "epub")).rejects.toThrow(/protected/);
  });
  it("refuses a file that is not what its name says", async () => {
    await expect(openFile(await write("a.epub", "no"), "epub")).rejects.toThrow('"a.epub" could not be read as an EPUB book.');
    await expect(openFile(await write("b.epub", zipSync({ "a.txt": strToU8("x") })), "epub")).rejects.toThrow('"b.epub" could not be read as an EPUB book.');
    await expect(openFile(await write("a.docx", "no"), "docx")).rejects.toThrow('"a.docx" could not be read as a Word document.');
  });
});
