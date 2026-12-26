import { describe, expect, it } from "vitest";
import { createFake } from "../../src/core/providers/fake";
import type { AskRequest } from "../../src/core/providers/types";
import type { AskEvent } from "../../src/shared/types";
import { bare, linkBlocks, parseTranslation } from "../../src/shared/translation";

const req: AskRequest = { cwd: "/d", textFile: null, anchor: null, pageText: null, thread: [], question: "What is this?" };

describe("the fake provider", () => {
  it("answers on a later tick, then finishes", async () => {
    const events: AskEvent[] = [];
    const run = createFake().ask(req, (e) => events.push(e));
    expect(events).toEqual([]);
    await run.done;
    expect(events).toEqual([{ type: "text", delta: "Fake answer to: What is this?" }, { type: "done" }]);
  });

  it("points at each document of a collection it is asked about, the way an AI is told to", async () => {
    const events: AskEvent[] = [];
    const sources = [
      { n: 1, title: "A", pages: 2, textFile: "/a/text.txt", dir: "/a" },
      { n: 3, title: "C", pages: 2, textFile: "/c/text.txt", dir: "/c" },
    ];
    await createFake().ask({ ...req, sources }, (e) => events.push(e)).done;
    expect(events[0]).toEqual({ type: "text", delta: "Fake answer to: What is this? [1, p. 1] [3, p. 2]" });
  });

  it("plays a script", async () => {
    const events: AskEvent[] = [];
    await createFake([{ type: "text", delta: "Half" }, { type: "failed", message: "gone" }]).ask(req, (e) => events.push(e)).done;
    expect(events).toEqual([{ type: "text", delta: "Half" }, { type: "failed", message: "gone" }]);
  });

  it("emits nothing after stop", async () => {
    const events: AskEvent[] = [];
    const run = createFake().ask(req, (e) => events.push(e));
    run.stop();
    await run.done;
    expect(events).toEqual([]);
  });

  it("is available", async () => {
    expect(await createFake().available()).toEqual({ ok: true });
  });
});

describe("the fake provider, asked to translate a page", () => {
  const text = "Attention Is All You Need\nThe model uses scaled dot-product attention over all the positions of its input, as said.\n3\n\nThe second paragraph is short.";
  const page = (language: string, of = text): AskRequest => ({ ...req, question: "", language, translating: { title: "T", page: 1, text: of, before: "", after: "" } });
  const answer = async (r: AskRequest, script?: AskEvent[]) => {
    const events: AskEvent[] = [];
    await createFake(script).ask(r, (e) => events.push(e)).done;
    return events;
  };
  const said = (events: AskEvent[]) => events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("");

  it("says that a page without Chinese, Japanese or Korean in it is in English already", async () => {
    expect(await answer(page("English"))).toEqual([{ type: "text", delta: "@@ same" }, { type: "done" }]);
  });

  it("gives each line of the page as a block of its own, in the form an AI is told to answer in", async () => {
    const events = await answer(page("Simplified Chinese"));
    // The line that is a page number has no two letters, and is left out.
    expect(events.map((e) => e.type)).toEqual(["text", "text", "text", "done"]);
    const { blocks, same } = parseTranslation(said(events), true);
    expect(same).toBe(false);
    expect(blocks.map((b) => b.text)).toEqual(text.split("\n").filter((l) => l.length > 1).map((l) => `[Simplified Chinese] ${l}`));
    expect(blocks[0]).toMatchObject({ kind: "text", opens: "Attention Is All You Need", closes: "" });
    expect(blocks[1]).toMatchObject({ opens: "The model uses scaled dot-product attention over all", closes: "all the positions of its input, as said." });
    expect(linkBlocks(bare(text), blocks).spans.every((s) => s !== null)).toBe(true);
  });

  it("translates into English a page that has Chinese in it", async () => {
    expect(parseTranslation(said(await answer(page("English", "注意力就是你所需要的一切"))), true).blocks.map((b) => b.text)).toEqual(["[English] 注意力就是你所需要的一切"]);
  });

  it("does so whatever script it was given, as it does with the other requests it knows", async () => {
    expect(await answer(page("English"), [{ type: "failed", message: "gone" }])).toEqual([{ type: "text", delta: "@@ same" }, { type: "done" }]);
  });
});
