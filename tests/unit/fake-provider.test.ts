import { describe, expect, it } from "vitest";
import { createFake } from "../../src/core/providers/fake";
import type { AskRequest } from "../../src/core/providers/types";
import type { AskEvent } from "../../src/shared/types";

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
