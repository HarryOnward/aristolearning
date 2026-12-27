// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { clean, take } from "../../src/extract/index";

const html = (body: string) => clean(body, false).html;

describe("cleaning HTML for the page", () => {
  it("keeps what a text is made of, and lets nothing run, load or dress itself", () => {
    expect(html('<h2 class="x" onclick="steal()">A <span style="color:red">head</span></h2><p>One<script>bad()</script> <em>two</em></p><iframe src="file:///etc/passwd"></iframe><style>p{}</style><object data="x">no</object>')).toBe("<h2>A head</h2><p>One <em>two</em></p>");
    expect(html('<a href="javascript:bad()">here</a> <a href="https://example.org/a?b=1&amp;c=2" onclick="x()">there</a>')).toBe('here <a href="https://example.org/a?b=1&amp;c=2">there</a>');
    expect(html('<table><tbody><tr><td colspan="2" style="x">1</td></tr></tbody></table>')).toBe('<table><tbody><tr><td colspan="2">1</td></tr></tbody></table>');
  });
  it("leaves out what is hidden, and opens what is folded", () => {
    expect(html('<p hidden>a</p><p style="display: none">b</p><details><summary>S</summary><p>c</p></details>')).toBe('<details open=""><summary>S</summary><p>c</p></details>');
  });
  it("gives pictures numbers, to be found by what it says they are, and drops the ones nobody is meant to see", () => {
    const out = clean('<p><img src="a.png" alt="A &quot;b&quot;" width="300" onerror="bad()"><img src="dot.gif" width="1" height="1"><img src="data:image/gif;base64,R0" data-src="real.jpg"></p>', false);
    expect(out.html).toBe('<p><img src="picture:0" alt="A &quot;b&quot;" width="300"><img src="picture:1" alt=""></p>');
    expect(out.pictures).toEqual(["a.png", "real.jpg"]);
  });
  it("takes a drawing as a picture, and a book's cover for the picture inside it", () => {
    const drawing = clean('<svg viewBox="0 0 300 200"><script>bad()</script><path d="M0 0"/></svg><svg viewBox="0 0 16 16"><path/></svg><svg viewBox="0 0 600 800"><image xlink:href="cover.jpg"/></svg>', false);
    expect(drawing.pictures).toHaveLength(2);
    expect(decodeURIComponent(drawing.pictures[0]!)).toMatch(/^data:image\/svg\+xml,<svg.*<path/);
    expect(drawing.pictures[1]).toBe("cover.jpg");
  });
  it("keeps formulas", () => {
    expect(html('<p><math display="block" onclick="x()"><mi href="javascript:x">x</mi><annotation>x</annotation></math></p>')).toMatch(/<math[^>]*display="block"[^>]*><mi>x<\/mi><\/math>/);
  });
  it("keeps a formula that the page hides and draws again by a script, once", () => {
    const x = "<math><mi>x</mi></math>", y = "<math><mi>y</mi></math>";
    // As Wikipedia has them, drawn or not yet drawn; two in one sentence.
    const wiki = (m: string, drawn: string) => `<span class="mwe-math-mathml-a11y" style="display: none;">${m}</span><mjx-container>${drawn}</mjx-container>`;
    expect(html(`<p>If ${wiki(x, '<mjx-lazy></mjx-lazy>')} and ${wiki(y, '<svg viewBox="0 0 900 20"><path/></svg>')}.</p>`)).toBe(`<p>If ${x} and ${y}.</p>`);
    expect(html(`<p>If <span class="mwe-math-element"><span class="mwe-math-mathml-inline" style="display: none">${x}</span><img src="x.svg" aria-hidden="true" width="90"></span>.</p>`)).toBe(`<p>If ${x}.</p>`);
    // MathJax and KaTeX, with the formula inside what they draw.
    expect(html(`<p>If <mjx-container><mjx-math></mjx-math><mjx-assistive-mml>${x}</mjx-assistive-mml></mjx-container> and <mjx-container><mjx-assistive-mml>${y}</mjx-assistive-mml></mjx-container>.</p>`)).toBe(`<p>If ${x} and ${y}.</p>`);
    expect(html(`<p>If <span class="katex"><span class="katex-mathml">${x}</span><span class="katex-html" aria-hidden="true">x</span></span>.</p>`)).toBe(`<p>If ${x}.</p>`);
  });
  it("says so where a formula cannot be had", () => {
    expect(html("<p>There are <mjx-container><mjx-lazy></mjx-lazy></mjx-container> pairs.</p>")).toBe("<p>There are [formula not shown] pairs.</p>");
  });
  it("still leaves out what is hidden and only has a formula in it somewhere", () => {
    expect(html('<p>a</p><div style="display:none">Menu <math><mi>x</mi></math></div>')).toBe("<p>a</p>");
  });
  it("says what the first heading is, for a name", () => {
    expect(clean("<p>a</p><h1> The  <em>Title</em> </h1>", false)).toMatchObject({ heading: "The Title", chars: expect.any(Number) });
    expect(clean("<h2>a</h2>", false).heading).toBeNull();
  });
});

const ARTICLE = Array.from({ length: 8 }, (_, i) => `<p>Paragraph ${i}. The reader works through a long text, and the questions asked on the way, one after another, are worth as much as the answers.</p>`).join("");

describe("taking the article out of a page", () => {
  it("leaves the menus and the adverts, and says who wrote it and what it is called", () => {
    const page = `<html lang="en"><head><title>On Margins - The Site</title><meta name="author" content="A. Writer"><meta property="og:site_name" content="The Site"></head><body><nav><a href="/">Home</a><a href="/b">Menu thing</a></nav><article><h1>On Margins</h1>${ARTICLE}</article><footer>Cookie settings</footer></body></html>`;
    const out = clean(page, true);
    expect(out).toMatchObject({ title: "On Margins", byline: "A. Writer", site: "The Site", lang: "en" });
    expect(out.html).toContain("Paragraph 7.");
    expect(out.html).not.toContain("On Margins"); // it is printed over the text already
    expect(out.html).not.toMatch(/Menu thing|Cookie settings/);
  });
  it("leaves out the word \"edit\" beside a wiki's headings", () => {
    expect(clean(`<html><body><article><h2>Salt<span class="mw-editsection">[edit]</span></h2>${ARTICLE}</article></body></html>`, true).html).not.toContain("[edit]");
    // Nor what an encyclopedia puts round its article.
    const wiki = clean(`<html><body><article><div id="siteSub">From Wikipedia, the free encyclopedia</div><div class="hatnote">For the seasoning, see Salt (food).</div><h2>Salt</h2>${ARTICLE}</article></body></html>`, true).html;
    expect(wiki).not.toMatch(/free encyclopedia|seasoning/);
  });
  it("keeps the hidden formulas of an article", () => {
    const hidden = '<p>There are <span class="mwe-math-mathml-a11y" style="display: none;"><math><mn>253</mn></math></span><mjx-container><mjx-lazy></mjx-lazy></mjx-container> pairs.</p>';
    expect(clean(`<html><body><article><h1>Pairs</h1>${ARTICLE}${hidden}</article></body></html>`, true).html).toContain("There are <math><mn>253</mn></math> pairs.");
  });
  it("takes it from the page that is open, with whole addresses for its pictures", () => {
    document.head.innerHTML = "<title>Live</title>";
    document.body.innerHTML = `<main>${ARTICLE}<p><img src="/pic.png" alt="P">After the picture, some more words.</p></main>`;
    const out = take();
    expect(out.pictures).toEqual([new URL("/pic.png", document.baseURI).href]);
    expect(document.querySelectorAll("p")).toHaveLength(9); // the page itself is left alone
  });
  it("keeps a link that leads out of the page, with its whole address, and makes one to a place in the page itself only its words", () => {
    const here = document.baseURI.split("#")[0]!;
    document.head.innerHTML = "<title>Live</title>";
    document.body.innerHTML = `<main>${ARTICLE}<p>See <a href="/other#part">the other page</a>, the note<a href="#note-1">[1]</a>, <a href="${here}#top">the top</a> and <a href="${here}">this page</a>.</p></main>`;
    expect(take().html).toContain(`<p>See <a href="${new URL("/other#part", here).href}">the other page</a>, the note[1], the top and this page.</p>`);
  });
});
