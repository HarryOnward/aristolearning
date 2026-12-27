import { describe, expect, it } from "vitest";
import { buildPrompt } from "../../src/core/prompt";
import type { AskRequest } from "../../src/core/providers/types";
import { weigh } from "../../src/core/providers/pages-for";
import { openedMessage, wholeMessage } from "../../src/core/providers/whole-message";

const base: AskRequest = { cwd: "/lib/d", textFile: "/lib/d/text.txt", anchor: null, pageText: null, thread: [], question: "What is it?" };
const page = (n: number, text: string) => `=== Page ${n} ===\n${text}\n`;
const files = (all: Record<string, string>) => async (file: string) => {
  if (!(file in all)) throw new Error(`no ${file}`);
  return all[file]!;
};

describe("a message that carries the documents it is about", () => {
  it("gives the document's text under a name, and never says where it is on the computer", async () => {
    const text = await wholeMessage(base, { room: 1000, read: files({ "/lib/d/text.txt": page(1, "Alpha.") }) });
    expect(text).toContain('<file name="document.txt">\n=== Page 1 ===\nAlpha.\n</file>');
    expect(text).toContain("is in the file document.txt");
    expect(text).not.toContain("/lib/");
    expect(text.indexOf("Alpha.")).toBeLessThan(text.indexOf("Question: What is it?"));
  });

  it("gives each document of a collection under its number", async () => {
    const sources = [1, 2].map((n) => ({ n, title: `T${n}`, pages: 1, textFile: `/lib/${n}/text.txt`, dir: `/lib/${n}` }));
    const text = await wholeMessage({ ...base, textFile: null, sources }, { room: 1000, read: files({ "/lib/1/text.txt": page(1, "One."), "/lib/2/text.txt": page(1, "Two.") }) });
    expect(text).toContain('<file name="document-1.txt">\n=== Page 1 ===\nOne.');
    expect(text).toContain("Its text is in the file document-2.txt");
    expect(text).not.toContain("/lib/");
  });

  it("carries nothing with a request that needs only its own words", async () => {
    const read = async () => Promise.reject(new Error("read"));
    const text = await wholeMessage({ ...base, listening: { title: "T", question: "Q?", said: [] } }, { room: 1000, read });
    expect(text).not.toContain("<file");
    expect(text).toContain("Q?");
  });

  it("carries no document with a page to be translated: the page is in the message", async () => {
    const req: AskRequest = { ...base, question: "", language: "French", translating: { title: "T", page: 1, text: "Alpha.", before: "", after: "" } };
    const text = await wholeMessage(req, { room: 1000, read: files({ "/lib/d/text.txt": page(1, "Alpha.") }) });
    expect(text).toBe(buildPrompt(req));
    expect(text).not.toContain("<file");
  });

  it("keeps the pages round the passage when the document is too long, and says which they are", async () => {
    const long = Array.from({ length: 50 }, (_, i) => page(i + 1, `body${i + 1}. ` + "x".repeat(400))).join("");
    const text = await wholeMessage({ ...base, anchor: { page: 25, quote: "q" } }, { room: 1000, read: files({ "/lib/d/text.txt": long }) });
    expect(text).toContain("body25.");
    expect(text).not.toContain("body1.");
    expect(text).not.toContain("body50.");
    const [, from, to] = /Only pages (\d+) to (\d+) of its 50/.exec(text)!;
    expect(Number(from)).toBeLessThan(25);
    expect(Number(to)).toBeGreaterThan(25);
    expect(weigh(text)).toBeLessThan(1500);
  });

  it("sends the page at hand even when that alone is too long", async () => {
    const long = page(1, "x".repeat(8000)) + page(2, "x".repeat(8000));
    expect(await wholeMessage({ ...base, anchor: { page: 2, quote: "q" } }, { room: 1000, read: files({ "/lib/d/text.txt": long }) })).toContain("Only pages 2 of its 2");
  });

  it("gives what a short document leaves over to a long one", async () => {
    const long = Array.from({ length: 20 }, (_, i) => page(i + 1, "y".repeat(180))).join("");
    const sources = [{ n: 1, title: "L", pages: 20, textFile: "/l", dir: "/" }, { n: 2, title: "S", pages: 1, textFile: "/s", dir: "/" }];
    const text = await wholeMessage({ ...base, textFile: null, sources }, { room: 1200, read: files({ "/l": long, "/s": page(1, "short") }) });
    expect(text).not.toContain("Only pages");
  });

  it("counts writing without spaces, such as Chinese, for what it takes", () => {
    expect(weigh("abcdefgh")).toBe(2);
    expect(weigh("读一篇文章")).toBe(5);
  });
});

describe("a message for an AI that can open the document itself", () => {
  const long = Array.from({ length: 50 }, (_, i) => page(i + 1, `${i === 30 ? "The magistrate pays for the drains. " : ""}body${i + 1}. ` + "x".repeat(400))).join("");

  it("has the pages the question turns on with it, and says where the rest is", async () => {
    const text = await openedMessage({ ...base, question: "Who pays for the drains?" }, { room: 1000, read: files({ "/lib/d/text.txt": long }) });
    expect(text).toContain("The magistrate pays");
    expect(text).not.toContain("body1. ");
    expect(text).toMatch(/<pages file="\/lib\/d\/text\.txt" given="[^"]*31[^"]*|<pages file="\/lib\/d\/text\.txt" given="\d+ to \d+" of="50">/);
    expect(text).toContain("say in the first paragraph that you have read only part of it");
    // The app shows no list of the pages, so the AI is not told that it does.
    expect(text).toContain("Do not list the pages you read.");
    expect(text).not.toContain("the app shows");
    expect(text.indexOf("The magistrate pays")).toBeLessThan(text.indexOf("Question: Who pays"));
  });

  it("has the whole text where the question is about all of it, and says so", async () => {
    const text = await openedMessage({ ...base, question: "Does the book say anywhere who pays?" }, { room: 1000, read: files({ "/lib/d/text.txt": long }) });
    expect(text).toContain('given="1 to 50" of="50"');
    expect(text).toContain("The whole text is given here");
    expect(text).not.toContain("read only part of it");
  });

  it("is the plain message when the document cannot be read, or is to be gone through as a whole", async () => {
    expect(await openedMessage(base, { room: 1000, read: async () => Promise.reject(new Error("gone")) })).not.toContain("<pages");
    expect(await openedMessage({ ...base, starters: true } as unknown as AskRequest, { room: 1000, read: files({ "/lib/d/text.txt": long }) })).not.toContain("<pages");
  });
});
