import { describe, expect, it } from "vitest";
import { exportHtml, exportMarkdown, exportName } from "../../src/core/export";
import type { DocRecord, Turn, WrapUp } from "../../src/shared/types";

const turn = (question: string, answer: string, minute: number, more: Partial<Turn> = {}): Turn => ({ question, answer, status: "done", provider: "fake", asked: `2026-12-18T09:0${minute}:00.000Z`, ...more });
const at = (level: 0 | 1 | 2 | 3, under: string | null = null): Pick<Turn, "stands"> => ({ stands: { level, under, by: "ai" } });
const LONG = "So if I have understood it, heat goes from what is hot to what is cold and never back by itself, and that is why a fridge needs a motor. Is that right?";
const REC: DocRecord = {
  version: 1,
  id: "d",
  title: "How cold is made",
  url: "https://example.org/cold",
  added: "2026-12-18T09:00:00.000Z",
  pages: 9,
  hasText: true,
  questions: [
    { n: 1, anchor: { page: 7, quote: "the condenser\nis warm" }, turns: [turn("Why is the back warm?", "Because it gives off the heat.\n\nThat heat was inside.", 0, { ...at(0), core: { gist: "The heat leaves there.", rests: [] } }), turn("Simpler?", "It lets the heat out.", 1, { stands: { same: true, by: "ai" } })] },
    { n: 2, anchor: null, at: { page: 2, y: 0.3 }, turns: [turn("What boils?", "The refrigerant boils at a low temperature. It is <isobutane> & nothing else.", 2, at(0))] },
    { n: 3, anchor: null, turns: [turn(LONG, "Yes.", 3, { ...at(1, "1"), said: "Heat only goes downhill.", remark: { is: "missing", text: "You gave no reason." }, core: { gist: "Heat needs work to go back.", rests: [], short: "Does a fridge need a motor to move heat?" } })] },
    { n: 4, anchor: null, turns: [turn("Never answered?", "", 4, { status: "failed", error: "gone" })] },
  ],
  notes: [
    { id: 1, anchor: { page: 5, quote: "the compressor" }, boxes: [], text: "Loud one.", color: "teal", made: "2026-12-18T09:05:00.000Z" },
    { id: 2, anchor: { page: 3, quote: "a thin pipe" }, boxes: [], text: "", made: "2026-12-18T09:06:00.000Z" },
    { id: 3, anchor: null, boxes: [], text: "Read for the cycle.", made: "2026-12-18T09:07:00.000Z" },
  ],
};

describe("exporting what a reader made of a document", () => {
  it("writes everything: the note, the questions along their lines from where they began, the reader's words, and the highlights", () => {
    expect(exportMarkdown(REC, "notes")).toBe(`# How cold is made

<https://example.org/cold>

Read for the cycle.

## Highlights

> p. 3: "a thin pipe" (rust)

> p. 5: "the compressor" (teal)

**Note:** Loud one.

## Questions and answers

*The answers were written by an AI. Check them against the text before you rely on them.*

### What boils?

*What the text says*

The refrigerant boils at a low temperature. It is \\<isobutane> & nothing else.

### Why is the back warm?

*What the text says*

> p. 7: "the condenser is warm"

Because it gives off the heat.

That heat was inside.

**Simpler?**

It lets the heat out.

### Does a fridge need a motor to move heat?

*How it works, asked about "Why is the back warm?"*

**You asked:** ${LONG}

Yes.

**In your own words:** Heat only goes downhill.

**Beside the answer:** You gave no reason.
`);
  });

  it("writes a summary: each question with its answer in a sentence, one under the other as they were asked, and the passages written on", () => {
    expect(exportMarkdown(REC, "summary")).toBe(`# How cold is made

<https://example.org/cold>

Read for the cycle.

## Questions, in short

*The answers were written by an AI, except those in your own words. Check them against the text before you rely on them.*

- **What boils?** The refrigerant boils at a low temperature.
- **Why is the back warm?** The heat leaves there.
    - **Does a fridge need a motor to move heat?** Heat needs work to go back.

## Your notes

> p. 5: "the compressor" (teal)

**Note:** Loud one.
`);
  });

  it("writes the highlights and notes alone, and names the file a document came from when it has no address", () => {
    const { url: _none, ...rest } = REC;
    expect(exportMarkdown({ ...rest, file: "cold.pdf", notes: [REC.notes![1]!, REC.notes![2]!] }, "highlights")).toBe(`# How cold is made

*cold.pdf*

Read for the cycle.

## Highlights

> p. 3: "a thin pipe"
`);
  });

  it("keeps the lines of a note", () => {
    const lines = { ...REC, notes: [{ ...REC.notes![0]!, text: "One.\nTwo." }] };
    expect(exportMarkdown(lines, "highlights")).toContain("**Note:** One.\nTwo.\n");
    expect(exportHtml(lines, "highlights")).toContain("<b>Note:</b> <mark>One.<br>Two.</mark>");
  });

  it("keeps a follow-up that has no place with the question it follows, and gives one that lost its question a place of its own", () => {
    const rec = { ...REC, notes: [], questions: [{ n: 1, anchor: null, turns: [turn("First?", "One.", 0), turn("And then?", "Two.", 1)] }, { n: 2, anchor: null, turns: [turn("Lost?", "", 2, { status: "stopped" }), turn("Still here?", "Three.", 3)] }] } satisfies DocRecord;
    const md = exportMarkdown(rec, "notes");
    expect(md).toContain("### First?\n\nOne.\n\n**And then?**\n\nTwo.\n\n### Still here?\n\nThree.\n");
    expect(md).not.toContain("Lost?");
    expect(md).not.toContain("## Highlights");
  });

  it("says where an answer was broken off, and shortens one that was never put in short", () => {
    const rec = { ...REC, notes: [], questions: [{ n: 1, anchor: null, turns: [turn("Why?", `${"word ".repeat(80)}`, 0, { status: "stopped" })] }] } satisfies DocRecord;
    expect(exportMarkdown(rec, "notes")).toContain("*Stopped before the answer was complete.*");
    const line = exportMarkdown(rec, "summary").split("\n").find((l) => l.startsWith("- "))!;
    expect(line.length).toBeLessThan(230);
    expect(line.endsWith("…")).toBe(true);
  });

  it("leaves out how much of a long document the AI had before it when it answered", () => {
    // That is how the app works, and no part of what the reader made of the document.
    const rec = { ...REC, notes: [], questions: [{ n: 1, anchor: null, turns: [turn("Is it anywhere?", "Nowhere.", 0, { drawn: { pages: "1 to 24", count: 24, of: 210 } })] }] } satisfies DocRecord;
    for (const kind of ["notes", "summary"] as const) {
      expect(exportMarkdown(rec, kind)).toContain("Nowhere.");
      expect(exportMarkdown(rec, kind)).not.toContain("210");
      expect(exportMarkdown(rec, kind)).not.toMatch(/\bpages\b/);
    }
  });

  it("writes the same as a page to print, on which nothing can run and nothing is taken for markup", () => {
    const html = exportHtml(REC, "notes");
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("&lt;isobutane&gt; &amp; nothing else.");
    expect(html).toContain("<p>Because it gives off the heat.</p><p>That heat was inside.</p>");
    expect(html).toContain('data-color="teal"');
    const order = ["Read for the cycle.", "a thin pipe", "the compressor", "What boils?", "Why is the back warm?", "Does a fridge need a motor"].map((s) => html.indexOf(s));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    expect(exportHtml(REC, "summary")).toContain("The heat leaves there.");
    // The reader's own words, once nothing is known to be missing from them.
    const added = { ...REC, questions: REC.questions.map((q) => (q.n === 3 ? { ...q, turns: q.turns.map((t) => ({ ...t, remark: { is: "fits" as const, yours: "The last step is yours." } })) } : q)) };
    expect(exportMarkdown(added, "notes")).toContain("The last step is yours.");
    const agreed = { ...REC, questions: REC.questions.map((q) => (q.n === 3 ? { ...q, turns: q.turns.map((t) => ({ ...t, remark: { is: "fits" as const } })) } : q)) };
    expect(exportMarkdown(agreed, "summary")).toContain("*In your own words:* Heat only goes downhill.");
    expect(exportHtml(agreed, "summary")).toContain("In your own words: <mark>Heat only goes downhill.</mark>");
  });

  it("has the reader's own signs stand as they were written, and nothing in an answer vanish as a tag", () => {
    const rec: Parameters<typeof exportMarkdown>[0] = { title: "T", questions: [{ n: 1, anchor: null, turns: [{ question: "Is a*b*c < d?", answer: "A Vec<String> is, and 2 < 3. **Yes.**", status: "done", provider: "fake", asked: "" }] }], notes: [{ id: 1, anchor: null, boxes: [], text: "Vec<String> beats a*b*c\n# not a heading\n1. nor a list\n- nor this one", made: "" }] };
    const md = exportMarkdown(rec, "notes");
    expect(md).toContain("Vec\\<String> beats a\\*b\\*c\n\\# not a heading\n1\\. nor a list\n\\- nor this one");
    expect(md).toContain("### Is a\\*b\\*c \\< d?");
    expect(md).toContain("A Vec\\<String> is, and 2 < 3. **Yes.**");
    expect(exportHtml(rec, "notes")).toContain("Vec&lt;String&gt; beats a*b*c");
  });

  it("prints what an answer stresses as stressed, and puts no asterisk in what an answer comes to", () => {
    const rec: Parameters<typeof exportMarkdown>[0] = { title: "T", questions: [{ n: 1, anchor: null, turns: [{ question: "What cuts?", answer: "The **Cas9 <enzyme>** cuts where its guide pairs.\n\nIt is *never* led by the cell.", status: "done", provider: "fake", asked: "" }] }] };
    const html = exportHtml(rec, "notes");
    expect(html).toContain("<p>The <b>Cas9 &lt;enzyme&gt;</b> cuts where its guide pairs.</p><p>It is <i>never</i> led by the cell.</p>");
    expect(exportMarkdown(rec, "notes")).toContain("The **Cas9 \\<enzyme>** cuts where its guide pairs.");
    // In short it is its first sentence, in words alone.
    expect(exportMarkdown(rec, "summary")).toContain("The Cas9 \\<enzyme> cuts where its guide pairs.");
    expect(exportHtml(rec, "summary")).toContain("The Cas9 &lt;enzyme&gt; cuts where its guide pairs.");
  });

  it("names the file after the document, in a way any system takes", () => {
    expect(exportName(REC.title, "notes", "pdf")).toBe("How cold is made, notes.pdf");
    expect(exportName('A/B: "what?" <now>\n|*', "summary", "markdown")).toBe("A B what now, summary.md");
    expect(exportName("热".repeat(300), "notes", "pdf")).toBe(`${"热".repeat(60)}, notes.pdf`);
    expect(exportName("???", "notes", "pdf")).toBe("Document, notes.pdf");
  });
});

describe("what is known to be wrong", () => {
  const rec: DocRecord = {
    ...REC,
    notes: [],
    questions: [
      { n: 1, anchor: null, turns: [turn("Does it cross?", "At 10%.", 0, { ...at(0), core: { gist: "It crosses at 10%.", rests: [] } }), turn("Are you sure?", "No, at 27%.", 1, { ...at(0, "1"), core: { gist: "It crosses at 27%.", rests: [], corrects: "1" }, said: "At 30%.", remark: { is: "differs", text: "It is 27%." } })] },
    ],
  };
  it("is marked as corrected wherever the answer is written, and the reader's mistake is not given as the answer", () => {
    expect(exportMarkdown(rec, "notes")).toContain('At 10%.\n\n*Corrected in the answer to "Are you sure?"*');
    const short = exportMarkdown(rec, "summary");
    expect(short).toContain('It crosses at 10%. *(Corrected in the answer to "Are you sure?")*');
    expect(short).toContain("It crosses at 27%.");
    expect(short).not.toContain("At 30%.");
  });
});

describe("an export of a document whose sections are known", () => {
  const SECTIONS = [{ title: "The start", page: 1, y: 0.1 }, { title: "The cycle", page: 2, y: 0.1 }, { title: "The *back*", page: 6, y: 0.1 }];
  const mine: DocRecord = { ...REC, questions: REC.questions.map((q) => (q.n === 2 ? { ...q, turns: q.turns.map((t) => ({ ...t, mine: { question: "Which part boils?", gist: "The refrigerant does.", note: "At what pressure?" } })) } : q)), notes: [...REC.notes!, { id: 4, anchor: null, boxes: [], at: { page: 2, y: 0.1 }, text: "It goes round.", made: "2026-12-18T09:08:00.000Z" }] };

  it("is laid out as the notebook is: under each section what the reader wrote of it, their highlights and their questions, as they come", () => {
    const made = exportMarkdown(mine, "notes", SECTIONS);
    const order = ["Read for the cycle.", "*The answers were written by an AI", "## The cycle\n\nIt goes round.", "### Which part boils?", "**You asked:** What boils?", "**Note:** At what pressure?", '> p. 3: "a thin pipe"', '> p. 5: "the compressor"', "## The \\*back\\*", "### Why is the back warm?", "### Does a fridge need a motor"];
    expect(order.map((w) => made.indexOf(w)).map((at, i, all) => at >= 0 && (i === 0 || at > all[i - 1]!))).toEqual(order.map(() => true));
    for (const gone of ["The start", "## Highlights", "## Questions and answers"]) expect(made).not.toContain(gone);
  });

  it("keeps both when the reader said it in their own words and changed the answer in short too, in a follow-up with no place of its own as well", () => {
    const turns = [{ ...mine.questions[0]!.turns[0]!, said: "It boils", remark: undefined, mine: { gist: "The refrigerant boils." } }, { ...mine.questions[0]!.turns[0]!, question: "Sure?", stands: undefined, core: undefined, mine: { gist: "Quite sure." } }];
    const both = exportMarkdown({ ...mine, questions: [{ ...mine.questions[0]!, turns }] } as typeof mine, "summary", SECTIONS);
    expect(both).toContain("*In your own words:* It boils. The refrigerant boils.");
    expect(both).toContain("**Note:** Quite sure.");
  });

  it("gives the notebook as it stands, for copying: each question in short, the reader's wording as theirs, and every highlight", () => {
    expect(exportMarkdown(mine, "notebook", SECTIONS)).toBe(`# How cold is made

<https://example.org/cold>

Read for the cycle.

*The answers were written by an AI, except those in your own words. Check them against the text before you rely on them.*

## The cycle

It goes round.

- **Which part boils?** *In your own words:* The refrigerant does.
    **Note:** At what pressure?

> p. 3: "a thin pipe" (rust)

> p. 5: "the compressor" (teal)

**Note:** Loud one.

## The \\*back\\*

- **Why is the back warm?** The heat leaves there.
    - **Does a fridge need a motor to move heat?** Heat needs work to go back.
`);
    // A summary leaves out what was only marked.
    expect(exportMarkdown(mine, "summary", SECTIONS)).not.toContain("a thin pipe");
    expect(exportMarkdown(mine, "highlights", SECTIONS)).not.toContain("boils");
  });

  it("loses nothing the reader wrote where the sections are not known", () => {
    for (const what of ["notes", "summary", "notebook"] as const) for (const words of ["It goes round.", "At what pressure?"]) expect(exportMarkdown(mine, what)).toContain(words);
    expect(exportHtml(mine, "summary", SECTIONS)).toContain("<b>Note:</b> <mark>At what pressure?</mark>");
  });
});

describe("the questions written up, in what is exported", () => {
  const WRITTEN: WrapUp = {
    text: [
      [
        { says: "The refrigerant boils at a low temperature,", on: ["2"] },
        { says: "and the heat it takes up leaves at the back.", on: ["1"] },
      ],
      [{ says: "It <takes> work to move heat the other way.", on: ["3"] }],
    ],
    from: ["1", "2", "3"],
    provider: "fake",
    made: "2026-12-18T09:09:00.000Z",
  };
  const rec: DocRecord = { ...REC, wrapUp: WRITTEN };
  const SECTIONS = [{ title: "The start", page: 1, y: 0.1 }, { title: "The cycle", page: 2, y: 0.1 }, { title: "The back", page: 6, y: 0.1 }];
  const inOrder = (made: string, order: string[]) => expect(order.map((w) => made.indexOf(w)).map((at, i, all) => at >= 0 && (i === 0 || at > all[i - 1]!))).toEqual(order.map(() => true));

  it("stand first among its parts when everything is written: as one text, with who wrote it and without the numbers, which an export has none of", () => {
    expect(exportMarkdown(rec, "notes")).toContain(`Read for the cycle.

## Wrap-up

*Written by an AI from your questions and their answers.*

The refrigerant boils at a low temperature, and the heat it takes up leaves at the back.

It \\<takes> work to move heat the other way.

## Highlights
`);
  });

  it("stand first among the parts of the notebook as it is copied", () => {
    inOrder(exportMarkdown(rec, "notebook"), ["Read for the cycle.", "## Wrap-up", "*Written by an AI from your questions and their answers.*", "The refrigerant boils", "## Questions, in short"]);
  });

  it("stand before the first of the document's sections, after what lies in none of them", () => {
    const nowhere: DocRecord = { ...rec, questions: [...rec.questions, { n: 5, anchor: null, turns: [turn("What is it all about?", "About cold.", 5, at(0))] }] };
    for (const what of ["notes", "notebook"] as const) inOrder(exportMarkdown(nowhere, what, SECTIONS), ["Read for the cycle.", "What is it all about?", "## Wrap-up", "The refrigerant boils", "## The cycle", "## The back"]);
  });

  it("are no part of a summary or of the highlights, which are as they were", () => {
    for (const what of ["summary", "highlights"] as const) {
      expect(exportMarkdown(rec, what)).toBe(exportMarkdown(REC, what));
      expect(exportMarkdown(rec, what, SECTIONS)).toBe(exportMarkdown(REC, what, SECTIONS));
    }
  });

  it("are printed as they are written", () => {
    expect(exportHtml(rec, "notes")).toContain('<h2>Wrap-up</h2><p class="aside">Written by an AI from your questions and their answers.</p><p>The refrigerant boils at a low temperature, and the heat it takes up leaves at the back.</p><p>It &lt;takes&gt; work to move heat the other way.</p><h2>Highlights</h2>');
  });

  it("run on with no space between where the language is written with none", () => {
    const chinese: DocRecord = { ...REC, wrapUp: { ...WRITTEN, text: [[{ says: "制冷剂在低温下沸腾，", on: ["2"] }, { says: "吸走的热量从背面散出。", on: ["1"] }, { says: "So it is warm there.", on: ["1"] }, { says: "It takes work.", on: ["3"] }]] } };
    expect(exportMarkdown(chinese, "notes")).toContain("制冷剂在低温下沸腾，吸走的热量从背面散出。So it is warm there. It takes work.");
    // Nor after what is quoted in it.
    const quoted: DocRecord = { ...REC, wrapUp: { ...WRITTEN, text: [[{ says: '这叫"制冷。"', on: ["2"] }, { says: "热量从背面散出。", on: ["1"] }, { says: 'It is "warm."', on: ["1"] }, { says: "It takes work.", on: ["3"] }]] } };
    expect(exportMarkdown(quoted, "notes")).toContain('这叫"制冷。"热量从背面散出。It is "warm." It takes work.');
  });
});
