import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../../src/core/markdown";
import type { DocRecord, Turn } from "../../src/shared/types";

const turn = (t: Partial<Turn>): Turn => ({ question: "Q?", answer: "", status: "done", provider: "fake", asked: "2026-12-18T09:30:00.000Z", ...t });
const doc = (questions: DocRecord["questions"]): DocRecord => ({ version: 1, id: "d", title: "Attention Is All You Need", added: "2026-12-18T09:30:00.000Z", pages: 15, hasText: true, questions });

describe("renderMarkdown", () => {
  it("writes the record as plain Markdown", () => {
    const rec = doc([
      {
        n: 1,
        anchor: { page: 4, quote: "scaled by the square root" },
        turns: [
          turn({ question: "Why divide by the square root?", answer: "Because large dot products flatten the gradient." }),
          turn({ question: "Can you give an example?", answer: "With d = 64 the scores are about 8." }),
        ],
      },
      { n: 2, anchor: null, turns: [turn({ question: "What is a head?", status: "stopped" })] },
    ]);
    expect(renderMarkdown(rec)).toBe(
      `# Attention Is All You Need

## 1. Why divide by the square root?

> p. 4: "scaled by the square root"

Because large dot products flatten the gradient.

**Follow-up 2:** Can you give an example?

With d = 64 the scores are about 8.

## 3. What is a head?

Stopped before an answer arrived.
`,
    );
  });

  it("writes what the questions come to before them, each statement with the numbers of the questions it rests on, as they are numbered here", () => {
    const rec = doc([
      { n: 1, anchor: null, turns: [turn({ question: "Why divide?", answer: "To keep the gradient." }), turn({ question: "An example?", answer: "With d = 64." })] },
      { n: 2, anchor: null, turns: [turn({ question: "What is a head?", answer: "One reader.", asked: "2026-12-18T09:31:00.000Z" })] },
    ]);
    const wrapUp = { text: [[{ says: "A head is one reader,", on: ["2"] }, { says: "and its scores are divided to keep the gradient.", on: ["1", "1.1", "9"] }], [{ says: "That is <all>.", on: [] }]], from: ["1", "1.1", "2"], provider: "fake", made: "2026-12-18T09:40:00.000Z" };
    expect(renderMarkdown({ ...rec, wrapUp })).toContain(`# Attention Is All You Need

## Wrap-up

A head is one reader, [3] and its scores are divided to keep the gradient. [1, 2]

That is \\<all>.

## 1. Why divide?`);
  });

  it("writes the reader's own notes after the questions: the passage marked, then their words", () => {
    const md = renderMarkdown({
      version: 1,
      id: "d",
      title: "Doc",
      added: "2026-12-18T09:30:00.000Z",
      pages: 2,
      hasText: true,
      questions: [],
      notes: [
        { id: 1, anchor: { page: 3, quote: "scaled\ndot-product" }, boxes: [], text: "", made: "2026-12-18T09:31:00.000Z" },
        { id: 2, anchor: { page: 4, quote: "multi-head" }, boxes: [], text: "Why eight heads?\nCheck the appendix.", made: "2026-12-18T09:32:00.000Z" },
        { id: 3, anchor: null, boxes: [], text: "Read section 3 again.", made: "2026-12-18T09:33:00.000Z" },
      ],
    });
    // The note on the whole document comes first, then the passages in the order they lie in the document.
    expect(md).toBe('# Doc\n\n## Notes\n\nRead section 3 again.\n\n> p. 3: "scaled dot-product"\n\n> p. 4: "multi-head"\n\nWhy eight heads?\nCheck the appendix.\n');
  });

  it("writes only the title for a document with no questions", () => {
    expect(renderMarkdown(doc([]))).toBe("# Attention Is All You Need\n");
  });

  it("says why a turn failed, after whatever text arrived", () => {
    const rec = doc([
      { n: 1, anchor: null, turns: [turn({ question: "A?", status: "failed", error: "Credit balance is too low" })] },
      { n: 2, anchor: null, turns: [turn({ question: "B?", answer: "Half an answer", status: "failed", error: "gone" })] },
    ]);
    expect(renderMarkdown(rec)).toBe(
      `# Attention Is All You Need

## 1. A?

Failed: Credit balance is too low

## 2. B?

Half an answer

Failed: gone
`,
    );
  });

  it("marks a partial answer that was stopped", () => {
    const rec = doc([{ n: 1, anchor: null, turns: [turn({ question: "A?", answer: "Half an answer", status: "stopped" })] }]);
    expect(renderMarkdown(rec)).toBe("# Attention Is All You Need\n\n## 1. A?\n\nHalf an answer\n\nStopped before the answer was complete.\n");
  });

  it("leaves out how much of a long document the AI had before it when it answered", () => {
    const rec = doc([{ n: 1, anchor: null, turns: [turn({ question: "Is it anywhere?", answer: "Nowhere.", drawn: { pages: "1 to 24", count: 24, of: 210 } })] }]);
    expect(renderMarkdown(rec)).toBe("# Attention Is All You Need\n\n## 1. Is it anywhere?\n\nNowhere.\n");
  });

  it("keeps a question that spans lines on one heading line", () => {
    const rec = doc([{ n: 1, anchor: null, turns: [turn({ question: "Why this,\n  and not that?", answer: "Because." })] }]);
    expect(renderMarkdown(rec)).toContain("\n## 1. Why this, and not that?\n\nBecause.\n");
  });
});

describe("a question the app suggested", () => {
  it("is marked as such under its heading", () => {
    const rec: DocRecord = { version: 1, id: "d", title: "Doc", added: "2026-12-18T09:30:00.000Z", pages: 1, hasText: true, questions: [{ n: 1, anchor: null, suggested: true, turns: [{ question: "What is this about?", answer: "A test.", status: "done", provider: "fake", asked: "2026-12-18T09:30:00.000Z" }] }] };
    expect(renderMarkdown(rec)).toBe("# Doc\n\n## 1. What is this about?\n\n*Suggested by the app.*\n\nA test.\n");
  });
});
