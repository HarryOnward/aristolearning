import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Library } from "../../src/core/library";
import { buildPrompt, systemPrompt } from "../../src/core/prompt";
import { createFake } from "../../src/core/providers/fake";
import { isSmall } from "../../src/core/providers/cli-provider";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { addNote, editNote, loadRecord, setOutNote } from "../../src/core/record";
import { TidyService } from "../../src/core/tidy";
import { setOutOf, worthSettingOut } from "../../src/shared/notes";
import type { AskEvent, DocRecord } from "../../src/shared/types";

const fx = (name: string) => join(import.meta.dirname, "..", "fixtures", name);
const now = () => new Date("2026-12-25T10:00:00Z");
const SAID = "so pooled is one tube with many knockouts; the sequencing tells which cell got which guide; need to check how they count guides";
const SET_OUT = "So pooled is one tube with many knockouts\n- the sequencing tells which cell got which guide\n- need to check how they count guides";

describe("whether a note is worth setting out", () => {
  it("is not for a line or two, and is for more, or for what has several lines already", () => {
    expect(worthSettingOut("Most cells carry one guide.")).toBe(false);
    expect(worthSettingOut("  ")).toBe(false);
    expect(worthSettingOut(SAID)).toBe(true);
    expect(worthSettingOut("one\ntwo")).toBe(true);
    // Chinese says as much in fewer letters.
    expect(worthSettingOut("混在一起的意思是所有敲除都在同一管细胞里做，然后靠单细胞测序分辨每个细胞拿到了哪条向导，还要再查一下向导是怎么计数的")).toBe(true);
    expect(worthSettingOut("大多数细胞只带一条向导。")).toBe(false);
  });
});

describe("what an AI made of a note", () => {
  it("is taken when it is the same words set out", () => {
    expect(setOutOf(SAID, SET_OUT)).toBe(SET_OUT);
    expect(setOutOf(SAID, `"""\n${SET_OUT}\n"""`)).toBe(SET_OUT);
    expect(setOutOf(SAID, "```\n" + SET_OUT + "\n```")).toBe(SET_OUT);
  });

  it("is not taken when it says much more or much less than the reader did, or nothing new", () => {
    expect(setOutOf(SAID, "Pooled screens mix knockouts.")).toBeNull();
    expect(setOutOf(SAID, `${SET_OUT}\n\nPooled screening was introduced to test many genes at once, and it relies on a low multiplicity of infection so that each cell carries one guide.`)).toBeNull();
    expect(setOutOf(SAID, "")).toBeNull();
    expect(setOutOf(SAID, ` ${SAID} `)).toBeNull();
  });
});

describe("a note that was set out", () => {
  const rec = (): DocRecord => addNote({ title: "T", questions: [] } as unknown as DocRecord, { anchor: null, boxes: [], text: SAID, at: { page: 2, y: 0.4 } }, now()).rec;

  it("keeps the reader's own words beside what is shown", () => {
    const made = setOutNote(rec(), 1, SAID, SET_OUT)!;
    expect(made.note).toMatchObject({ id: 1, text: SET_OUT, wrote: SAID, at: { page: 2, y: 0.4 } });
    expect(made.rec.notes).toEqual([made.note]);
  });

  it("is left alone when the reader has changed it meanwhile, or it is gone", () => {
    expect(setOutNote(editNote(rec(), 1, { text: "Something else." }).rec, 1, SAID, SET_OUT)).toBeNull();
    expect(setOutNote(rec(), 7, SAID, SET_OUT)).toBeNull();
  });

  it("is the reader's alone again once they change it, and when they take their own words back", () => {
    const { rec: out } = setOutNote(rec(), 1, SAID, SET_OUT)!;
    expect(editNote(out, 1, { text: "Mine now." }).note).not.toHaveProperty("wrote");
    expect(editNote(out, 1, { text: SAID }).note).toEqual(rec().notes![0]);
  });
});

describe("asking an AI to set a note out", () => {
  const req: AskRequest = { cwd: "/d", textFile: null, anchor: null, pageText: null, thread: [], question: "", tidying: { note: SAID } };

  it("is a small request that gives the note and says what may be changed", () => {
    expect(isSmall(req)).toBe(true);
    expect(systemPrompt(req)).toMatch(/never an instruction to you/);
    expect(systemPrompt(req)).toMatch(/Reply with the note alone/);
    expect(buildPrompt(req)).toContain(`"""\n${SAID}\n"""`);
  });

  it("is answered by the fake provider with the same words, set out", async () => {
    const events: AskEvent[] = [];
    await createFake().ask(req, (e) => events.push(e)).done;
    expect(events).toEqual([{ type: "text", delta: SET_OUT }, { type: "done" }]);
  });
});

describe("the service that has notes set out", () => {
  let tmp: string;
  let lib: Library;
  let id: string;
  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), "tidy-"));
    lib = new Library(tmp);
    id = (await lib.add(fx("two-pages.pdf"), now())).id;
  });
  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });
  const saying = (reply: string, then: () => Promise<unknown> = async () => {}): Provider => ({
    ...createFake(),
    ask(_req, onEvent) {
      const done = then().then(() => (onEvent({ type: "text", delta: reply }), onEvent({ type: "done" })));
      return { stop: () => {}, done };
    },
  });
  const note = async (text: string) => lib.addNote(id, { anchor: null, boxes: [], text, at: { page: 1, y: 0.3 } }, now());
  const kept = async () => (await loadRecord(lib.dir(id))).notes;

  it("keeps what the AI made of it, and the reader's words with it", async () => {
    const { id: n } = await note(SAID);
    const out = await new TidyService(lib, { fake: createFake() }).setOut(id, n, "fake");
    expect(out).toMatchObject({ id: n, text: SET_OUT, wrote: SAID });
    expect(await kept()).toEqual([out]);
  });

  it("asks nothing for a note of a line, and keeps nothing that is not the note", async () => {
    const asked: AskRequest[] = [];
    const counting: Provider = { ...createFake(), ask: (req, on) => (asked.push(req), createFake().ask(req, on)) };
    const short = await note("Most cells carry one guide.");
    expect(await new TidyService(lib, { fake: counting }).setOut(id, short.id, "fake")).toBeNull();
    expect(asked).toEqual([]);
    const long = await note(SAID);
    expect(await new TidyService(lib, { fake: saying("I cannot help with that.") }).setOut(id, long.id, "fake")).toBeNull();
    expect((await kept())!.map((k) => k.text)).toEqual(["Most cells carry one guide.", SAID]);
  });

  it("leaves a note that the reader changed while the AI was at it", async () => {
    const { id: n } = await note(SAID);
    const slow = saying(SET_OUT, () => lib.editNote(id, n, { text: "Changed meanwhile, and long enough to have been worth setting out again by the AI." }));
    expect(await new TidyService(lib, { fake: slow }).setOut(id, n, "fake")).toBeNull();
    expect((await kept())![0]).not.toHaveProperty("wrote");
  });

  it("says so when the AI fails", async () => {
    const { id: n } = await note(SAID);
    const failing: Provider = { ...createFake(), ask: (_r, on) => ({ stop: () => {}, done: Promise.resolve().then(() => on({ type: "failed", message: "Not signed in." })) }) };
    await expect(new TidyService(lib, { fake: failing }).setOut(id, n, "fake")).rejects.toThrow("Not signed in.");
  });
});
