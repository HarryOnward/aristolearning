import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Importer } from "../../src/core/convert/importer";
import type { Cleaned, Press } from "../../src/core/convert/press";
import { Library } from "../../src/core/library";
import { loadRecord } from "../../src/core/record";
import { PNG } from "./helpers/documents";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const now = new Date(2026, 11, 19, 10, 0, 0);
const cleaned = (over: Partial<Cleaned> = {}): Cleaned => ({ html: "<p>Text.</p>", pictures: [], title: null, byline: null, site: null, lang: null, heading: null, chars: 500, opening: "Text.", ...over });

let tmp: string;
let lib: Library;
let printed: string[];
let press: Press;
let importer: Importer;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "import-"));
  await mkdir(join(tmp, "lib"));
  lib = new Library(join(tmp, "lib"));
  printed = [];
  press = {
    clean: vi.fn(async (htmls: string[]) => htmls.map((html) => cleaned({ html }))),
    visit: vi.fn<Press["visit"]>(),
    print: async (html) => {
      printed.push(html);
      return readFile(fx("two-pages.pdf"));
    },
  };
  importer = new Importer(lib, press);
});
afterEach(() => rm(tmp, { recursive: true, force: true }));

describe("adding a file", () => {
  it("keeps a PDF as it is, without setting it anew", async () => {
    expect(await importer.file(fx("two-pages.pdf"), now)).toMatchObject({ title: "two-pages", file: "two-pages.pdf" });
    expect(printed).toEqual([]);
  });
  it("sets any other in pages, and keeps the file itself beside them", async () => {
    await writeFile(join(tmp, "notes.md"), "# Notes on *Salt*\n\nText.");
    vi.mocked(press.clean).mockResolvedValue([cleaned({ heading: "Notes on Salt", html: "<h1>Notes on Salt</h1><p>Text.</p>" })]);
    const doc = await importer.file(join(tmp, "notes.md"), now);
    expect(doc).toMatchObject({ title: "Notes on Salt", file: "notes.md", pages: 2 });
    const dir = lib.dir(doc.id);
    expect((await readdir(dir)).sort()).toEqual(["original.md", "pages.json", "record.json", "record.md", "source.pdf", "text.txt"]);
    expect(await readFile(join(dir, "original.md"), "utf8")).toBe("# Notes on *Salt*\n\nText.");
    expect(await loadRecord(dir)).toMatchObject({ titleSource: "pdf", file: "notes.md" });
    expect(printed[0]!.match(/<h1>/g)).toHaveLength(1);
  });
  it("sets quotation marks and apostrophes as a printer does, but none in code or in another tongue's text", async () => {
    await writeFile(join(tmp, "marks.md"), "x");
    const html = `<h1>The Map's Task</h1><p>It isn't &quot;<em>so</em>&quot;, <a href="a'b">Ann's</a> &#39;own&#39;.</p><pre><code>say("it's")</code></pre><p>"Next"</p>`;
    vi.mocked(press.clean).mockResolvedValue([cleaned({ heading: "The Map's Task", html })]);
    expect((await importer.file(join(tmp, "marks.md"), now)).title).toBe("The Map’s Task");
    expect(printed[0]).toContain(`<h1>The Map’s Task</h1><p>It isn’t “<em>so</em>”, <a href="a'b">Ann’s</a> ‘own’.</p><pre><code>say("it's")</code></pre><p>“Next”</p>`);
    vi.mocked(press.clean).mockResolvedValue([cleaned({ heading: "Wort", lang: "de", html: `<p>Das "Wort"</p>` })]);
    await importer.file(join(tmp, "marks.md"), now);
    expect(printed[1]).toContain(`<p>Das "Wort"</p>`);
  });
  it("names it after its file when it has no name of its own", async () => {
    await writeFile(join(tmp, "shopping.txt"), "Text.");
    const doc = await importer.file(join(tmp, "shopping.txt"), now);
    expect(doc.title).toBe("shopping");
    expect((await loadRecord(lib.dir(doc.id))).titleSource).toBe("file");
  });
  it("puts the pictures it finds in the page, and their descriptions in place of the others", async () => {
    await writeFile(join(tmp, "dot.png"), PNG);
    await writeFile(join(tmp, "a.md"), "x");
    vi.mocked(press.clean).mockResolvedValue([cleaned({ html: '<img src="picture:0" alt="Dot" width="3"><img src="picture:1" alt="Gone &lt;b&gt;"><img src="picture:2" alt=""><p>src="picture:0"</p>', pictures: ["dot.png", "gone.png", "https://tracker.example/x.png"] })]);
    await importer.file(join(tmp, "a.md"), now);
    expect(printed[0]).toContain(`<img src="data:image/png;base64,${Buffer.from(PNG).toString("base64")}" alt="Dot" width="3"><span class="missing">[Gone &lt;b&gt;]</span><p>src=“picture:0”</p>`);
  });
  it("refuses a kind it cannot read, and an empty one, and leaves nothing behind", async () => {
    await expect(importer.file("/x/a.zip", now)).rejects.toThrow('"a.zip" is not a kind of file that can be read here.');
    await expect(importer.file("/x/a.doc", now)).rejects.toThrow('"a.doc" is in the old Word format. Save it as .docx first.');
    await writeFile(join(tmp, "a.txt"), "");
    vi.mocked(press.clean).mockResolvedValue([cleaned({ html: "", chars: 0 })]);
    await expect(importer.file(join(tmp, "a.txt"), now)).rejects.toThrow('"a.txt" has nothing in it to read.');
    expect(await readdir(lib.root)).toEqual([]);
  });
  it("lets nothing in the page load or run", async () => {
    await writeFile(join(tmp, "a.txt"), "x");
    await importer.file(join(tmp, "a.txt"), now);
    expect(printed[0]).toContain(`content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"`);
  });
});

describe("adding a link", () => {
  const page = (over: Partial<Cleaned> = {}) => ({ kind: "page" as const, url: "https://example.org/a", article: cleaned({ title: "On <Margins>", byline: "A. Writer", site: "The Site", lang: "zh\"", ...over }), picture: async () => ({ type: "image/png", bytes: PNG }) });

  it("keeps the article, its address, and a copy of it as it was", async () => {
    vi.mocked(press.visit).mockResolvedValue(page({ html: '<p><img src="picture:0" alt=""></p>', pictures: ["https://example.org/p.png"] }));
    const doc = await importer.link("example.org/a", now);
    expect(press.visit).toHaveBeenCalledExactlyOnceWith("https://example.org/a");
    expect(doc).toMatchObject({ title: "On <Margins>", url: "https://example.org/a" });
    expect(doc.file).toBeUndefined();
    const dir = lib.dir(doc.id);
    expect(await loadRecord(dir)).toMatchObject({ url: "https://example.org/a", titleSource: "pdf" });
    expect(await readFile(join(dir, "record.md"), "utf8")).toContain("<https://example.org/a>");
    expect(await readFile(join(dir, "original.html"), "utf8")).toBe(printed[0]);
    expect(printed[0]).toContain("<h1>On &lt;Margins&gt;</h1>");
    expect(printed[0]).toContain("A. Writer, The Site, example.org");
    expect(printed[0]).toContain("data:image/png;base64,");
    expect((await lib.list())[0]).toEqual(doc);
  });
  it("to a file adds the file", async () => {
    vi.mocked(press.visit).mockResolvedValue({ kind: "file", url: "https://example.org/pdf/2401.1", name: "2401.1.pdf", type: "pdf", bytes: await readFile(fx("two-pages.pdf")) });
    expect(await importer.link("https://example.org/pdf/2401.1", now)).toMatchObject({ title: "2401.1", url: "https://example.org/pdf/2401.1", file: "2401.1.pdf" });
    expect(printed).toEqual([]);
  });
  it("is refused when it is not a web address, and when the page has no article to read", async () => {
    for (const bad of ["", "file:///etc/passwd", "javascript:alert(1)", "two words", "hello", "https://"]) await expect(importer.link(bad, now), bad).rejects.toThrow("is not a web address");
    vi.mocked(press.visit).mockResolvedValue(page({ chars: 40 }));
    await expect(importer.link("https://example.org/a", now)).rejects.toThrow("No article could be found at example.org. The page may ask you to sign in, or may not be something to read.");
  });
});
