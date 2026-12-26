import { describe, expect, it } from "vitest";
import { COLLECTION_SYSTEM_PROMPT, SETTING, SYSTEM_PROMPT, TRANSLATING_SYSTEM_PROMPT, buildPrompt, systemPrompt } from "../../src/core/prompt";
import type { AskRequest } from "../../src/core/providers/types";
import { parseTranslation } from "../../src/shared/translation";

const base: AskRequest = { cwd: "/lib/doc", textFile: "/lib/doc/text.txt", anchor: null, pageText: null, thread: [], question: "Why is this scaled?" };

describe("buildPrompt", () => {
  it("asks for the short form of a question only where it is too long for the map", () => {
    const placing = (question: string) => buildPrompt({ ...base, question: "", placing: { title: "T", wanted: ["2"], questions: [{ id: "1", question: "w ".repeat(80), answer: "A" }, { id: "2", question, answer: "A" }] } });
    expect(placing("Why is it cold?")).not.toContain('"short"');
    expect(placing("Why is it cold?")).toContain('"name"');
    expect(placing("So if I have it right ".repeat(6))).toMatch(/Too long to stand on the map as asked: 2\.[^]*"short": "\.\.\."/);
  });

  it("ends with the question", () => {
    expect(buildPrompt(base).trimEnd().endsWith("Why is this scaled?")).toBe(true);
  });

  it("gives the selected passage with its page", () => {
    const p = buildPrompt({ ...base, anchor: { page: 4, quote: "scaled dot-product attention" } });
    expect(p).toContain("page 4");
    expect(p).toContain("scaled dot-product attention");
  });

  it("gives the text of the page when there is one", () => {
    const p = buildPrompt({ ...base, anchor: { page: 4, quote: "scaled" }, pageText: "THE WHOLE OF PAGE FOUR" });
    expect(p).toContain("THE WHOLE OF PAGE FOUR");
  });

  it("says where the document's text is and how its pages are marked", () => {
    const p = buildPrompt(base);
    expect(p).toContain("/lib/doc/text.txt");
    expect(p).toContain("=== Page N ===");
  });

  it("says so when no text could be extracted, and names no file", () => {
    const p = buildPrompt({ ...base, textFile: null });
    expect(p).toMatch(/no text could be extracted/i);
    expect(p).not.toContain("text.txt");
  });

  it("gives the earlier turns in order, before the question", () => {
    const p = buildPrompt({
      ...base,
      thread: [
        { question: "FIRST QUESTION", answer: "FIRST ANSWER" },
        { question: "SECOND QUESTION", answer: "SECOND ANSWER" },
      ],
    });
    const at = (s: string) => p.indexOf(s);
    expect(at("FIRST QUESTION")).toBeGreaterThan(-1);
    expect([at("FIRST QUESTION"), at("FIRST ANSWER"), at("SECOND QUESTION"), at("SECOND ANSWER"), at("Why is this scaled?")]).toEqual(
      [at("FIRST QUESTION"), at("FIRST ANSWER"), at("SECOND QUESTION"), at("SECOND ANSWER"), at("Why is this scaled?")].slice().sort((a, b) => a - b),
    );
  });

  it("marks an earlier turn that got no answer, instead of leaving a gap", () => {
    expect(buildPrompt({ ...base, thread: [{ question: "FIRST QUESTION", answer: "" }] })).toMatch(/FIRST QUESTION[\s\S]*no answer/i);
    // What an earlier answer had before it is not what this one has: asked about it, the AI has to know.
    const of = (count: number) => buildPrompt({ ...base, thread: [{ question: "FIRST", answer: "ONE", drawn: { pages: "1 to 34", count, of: 210 } }] });
    expect(of(34)).toContain("You (with only 34 of the 210 pages before you: 1 to 34): ONE");
    expect(of(210)).toContain("You (with all 210 pages before you): ONE");
  });
});

describe("an answer handed on to be placed or compared", () => {
  it("is given in its words alone, so that nothing made of it carries the marks of what it stresses", () => {
    const answer = "It is the **guide RNA** that leads it, *never* the cell.";
    const placed = buildPrompt({ ...base, question: "", placing: { title: "T", wanted: ["1"], questions: [{ id: "1", question: "What leads it?", answer }] } });
    expect(placed).toContain("Answer: It is the guide RNA that leads it, never the cell.");
    const compared = buildPrompt({ ...base, question: "", comparing: { question: "What leads it?", answer, rests: [], since: [{ question: "Sure?", answer: "Yes, the **guide**." }], said: "The guide does." } });
    expect(compared).toContain("It is the guide RNA that leads it, never the cell.");
    expect(compared).toContain("Yes, the guide.");
    expect(placed + compared).not.toContain("*");
  });
});

describe("SYSTEM_PROMPT", () => {
  it("is about reading a document, not about any one field or note-taking tool", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/obsidian|biolog|callout|wikilink/i);
    expect(SYSTEM_PROMPT.length).toBeGreaterThan(200);
  });
  it("asks for an answer a reader finds their place in: short paragraphs, the words each turns on in bold, and steps as a list, for a document and for a collection alike", () => {
    for (const prompt of [SYSTEM_PROMPT, COLLECTION_SYSTEM_PROMPT]) {
      expect(prompt).toContain(SETTING);
      expect(prompt).not.toMatch(/plain text|asterisks, bold/);
    }
    expect(SETTING).toMatch(/no paragraph longer than three sentences/);
    expect(SETTING).toMatch(/between two asterisks on each side/);
    expect(SETTING).toMatch(/a step with its number and a full stop, anything else with a hyphen and a space/);
    // What the panel cannot show is still ruled out, and so is stressing what the app reads.
    expect(SETTING).toMatch(/no headings, tables or LaTeX/);
    expect(SETTING).toMatch(/never within quotation marks/);
  });
});

describe("a question put to a collection", () => {
  const col: AskRequest = {
    cwd: "/lib/collections/c",
    textFile: null,
    anchor: null,
    pageText: null,
    thread: [],
    question: "How do they differ?",
    sources: [
      { n: 1, title: "First paper", pages: 15, textFile: "/lib/a/text.txt", dir: "/lib/a" },
      { n: 3, title: "A scan", pages: 4, textFile: null, dir: "/lib/s" },
      { n: 4, title: "Fourth paper", pages: 1, textFile: "/lib/d/text.txt", dir: "/lib/d" },
    ],
  };

  it("lists each document under its number, with its name, its length and where its text is", () => {
    const p = buildPrompt(col);
    expect(p).toContain('Document 1: "First paper" (15 pages). Its text is in the file /lib/a/text.txt');
    expect(p).toContain('Document 4: "Fourth paper" (1 page). Its text is in the file /lib/d/text.txt');
    expect(p).toContain("=== Page N ===");
    expect(p.trimEnd().endsWith("Question: How do they differ?")).toBe(true);
  });

  it("says which document cannot be read, and names no file for it", () => {
    const p = buildPrompt(col);
    expect(p).toMatch(/Document 3: "A scan" \(4 pages\)\. No text could be extracted/);
    expect(p).not.toContain("/lib/s");
  });

  it("does not speak of one document's text file or of a scan the reader cannot see", () => {
    const p = buildPrompt(col);
    expect(p).not.toContain("null");
    expect(p).not.toContain("you cannot see the document");
  });

  it("carries the earlier turns of a follow-up", () => {
    expect(buildPrompt({ ...col, thread: [{ question: "FIRST QUESTION", answer: "FIRST ANSWER" }] })).toMatch(/FIRST QUESTION[\s\S]*FIRST ANSWER[\s\S]*How do they differ\?/);
  });

  it("asks for questions to start on that take the documents together", () => {
    const req = { ...col, question: "", starters: true };
    const p = buildPrompt(req);
    expect(p).toContain("/lib/a/text.txt");
    expect(p).toContain("/lib/d/text.txt");
    expect(p).toContain("one question on each line");
    expect(p).toContain("more than one of the documents");
    expect(p).not.toContain("Question:");
    expect(p).not.toContain("null");
    expect(systemPrompt(req)).not.toBe(COLLECTION_SYSTEM_PROMPT);
  });

  it("goes with standing instructions that ask for every statement's document and page, in the form the app reads", () => {
    expect(systemPrompt(col)).toBe(COLLECTION_SYSTEM_PROMPT);
    expect(systemPrompt(base)).toBe(SYSTEM_PROMPT);
    expect(COLLECTION_SYSTEM_PROMPT).toContain("[2, p. 5]");
    expect(COLLECTION_SYSTEM_PROMPT).toContain("250 words");
    expect(COLLECTION_SYSTEM_PROMPT).not.toMatch(/obsidian|biolog|callout|wikilink/i);
  });
});

describe("a page to be translated", () => {
  const page = { title: "Attention Is\nAll You Need", page: 3, text: "\nThe model uses scaled\ndot-product attention.\n", before: "", after: "" };
  const req: AskRequest = { ...base, question: "", language: "Simplified Chinese", translating: page };

  it("is sent with the language, the document's name and the page's number, and nothing of a page before or after where there is none", () => {
    expect(buildPrompt(req)).toBe(['Translate this page into Simplified Chinese.', 'The document is called "Attention Is All You Need". This is its page 3.', 'The page:\n"""\nThe model uses scaled\ndot-product attention.\n"""'].join("\n\n"));
  });

  it("has the end of the page before and the beginning of the page after with it, for a sentence that runs over", () => {
    const text = buildPrompt({ ...req, translating: { ...page, before: "which is why the", after: "and so on." } });
    expect(text).toContain('page 3.\n\nThe end of the page before:\n"""\nwhich is why the\n"""\n\nThe page:\n"""');
    expect(text.endsWith('attention.\n"""\n\nThe beginning of the page after:\n"""\nand so on.\n"""')).toBe(true);
  });

  it("is given the instructions for translating, whatever else the request holds", () => {
    expect(systemPrompt(req)).toBe(TRANSLATING_SYSTEM_PROMPT);
    expect(systemPrompt({ ...req, starters: true, sources: [], placing: { title: "T", wanted: [], questions: [] } })).toBe(TRANSLATING_SYSTEM_PROMPT);
    expect(TRANSLATING_SYSTEM_PROMPT).toContain("@@ <kind> | <first words> | <last words>");
    expect(TRANSLATING_SYSTEM_PROMPT).toContain('reply with the single line "@@ same" and nothing else');
  });

  it("names the kinds of block by the letters the app reads them by", () => {
    const named = [...TRANSLATING_SYSTEM_PROMPT.matchAll(/\b([a-z]) for (?:the|a) /g)].map((m) => m[1]!);
    expect(named).toEqual(["t", "h", "p", "c", "n"]);
    expect(named.map((k) => parseTranslation(`@@ ${k} | Some words\nText`, true).blocks[0]!.kind)).toEqual(["title", "heading", "text", "caption", "note"]);
  });
});
