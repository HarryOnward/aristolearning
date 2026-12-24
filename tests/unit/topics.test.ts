import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Library } from "../../src/core/library";
import { buildPrompt, systemPrompt } from "../../src/core/prompt";
import { isSmall } from "../../src/core/providers/cli-provider";
import { createFake } from "../../src/core/providers/fake";
import { COVERS } from "../../src/shared/covers";
import type { AskRequest, Provider } from "../../src/core/providers/types";
import { saveRecord } from "../../src/core/record";
import { TopicService, parseGroups } from "../../src/core/topics";
import { FEWEST_TO_SORT, suitable } from "../../src/shared/topics";

let tmp: string;
let lib: Library;
let asked: AskRequest[];
/** What the AI replies, given what it was asked; the stand-in's own way of sorting when not set. */
let reply: ((req: AskRequest) => string | Promise<string>) | null;
let topics: TopicService;

const provider = (): Provider => {
  const fake = createFake();
  return {
    ...fake,
    ask(req, onEvent) {
      asked.push(req);
      if (!reply) return fake.ask(req, onEvent);
      let stopped = false;
      const done = (async () => {
        try {
          const text = await reply!(req);
          if (stopped) return;
          onEvent({ type: "text", delta: text });
          onEvent({ type: "done" });
        } catch (e) {
          onEvent({ type: "failed", message: (e as Error).message });
        }
      })();
      return { stop: () => void (stopped = true), done };
    },
  };
};

let made = 0;
async function add(title: string, pages = [`${title} begins here.`]): Promise<string> {
  const id = `20261222-${String(100000 + made++)}`;
  const dir = join(tmp, id);
  await mkdir(dir);
  await writeFile(join(dir, "source.pdf"), "");
  await writeFile(join(dir, "pages.json"), JSON.stringify(pages));
  await saveRecord(dir, { version: 1, id, title, titleSource: "pdf", added: "2026-12-22T10:00:00.000Z", pages: pages.length, hasText: true, questions: [] });
  return id;
}
/** Enough documents to be worth sorting: five about each of three things. */
async function fill(): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) for (const word of ["Money", "Cities", "Whales"]) ids.push(await add(`${word} number ${i}`));
  return ids;
}
const names = async () => Object.fromEntries((await topics.view()).topics.map((t) => [t.name, t.docs.length]));
const kept = async () => JSON.parse(await readFile(join(tmp, "topics.json"), "utf8"));

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "topics-"));
  lib = new Library(tmp);
  asked = [];
  reply = null;
  made = 0;
  topics = new TopicService(lib, { fake: provider() });
});
afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("sorting the library", () => {
  it("puts every document under a topic, in order of name, and keeps that in the library", async () => {
    await fill();
    expect(await topics.view()).toEqual({ topics: [], left: 15 });
    await topics.sort("fake");
    const { topics: sorted, left } = await topics.view();
    expect(sorted.map((t) => [t.name, t.docs.length])).toEqual([["About Cities", 5], ["About Money", 5], ["About Whales", 5]]);
    expect(left).toBe(0);
    expect(await new TopicService(lib, {}).view()).toEqual({ topics: sorted, left: 0 });
  });

  it("is not begun for a library small enough to take in at a glance", async () => {
    for (let i = 0; i < FEWEST_TO_SORT - 1; i++) await add(`Money number ${i}`);
    expect((await topics.view()).left).toBe(0);
    await topics.sort("fake");
    expect(asked).toEqual([]);
  });

  it("asks only about what is new, telling the topics there are, and leaves the rest where it is", async () => {
    await fill();
    await topics.sort("fake");
    const before = await topics.view();
    const late = await add("Whales at sea", ["  Of the\n great   whale. " + "x".repeat(900)]);
    expect((await topics.view()).left).toBe(1);
    await topics.sort("fake");
    expect(asked).toHaveLength(2);
    const { sorting } = asked[1]!;
    expect(sorting!.total).toBe(16);
    expect(sorting!.documents).toEqual([{ n: 1, title: "Whales at sea", opening: expect.stringMatching(/^Of the great whale\. x+$/) }]);
    expect(sorting!.documents[0]!.opening.length).toBeLessThanOrEqual(400);
    expect(sorting!.topics.map((t) => [t.name, t.count, t.some.length])).toEqual([["About Cities", 5, 4], ["About Money", 5, 4], ["About Whales", 5, 4]]);
    const after = await topics.view();
    for (const t of before.topics) expect(after.topics.find((u) => u.id === t.id)!.docs).toEqual(expect.arrayContaining(t.docs));
    expect(after.topics.find((t) => t.name === "About Whales")!.docs).toContain(late);
  });

  it("takes a large library a hundred at a time", async () => {
    for (let i = 0; i < 130; i++) await add(`Money number ${i}`);
    await topics.sort("fake");
    expect((await topics.view()).left).toBe(30);
    await topics.sort("fake");
    expect(asked.map((r) => r.sorting!.documents.length)).toEqual([100, 30]);
    expect(await names()).toEqual({ "About Money": 130 });
  });

  it("asks once for two requests at the same time", async () => {
    await fill();
    await Promise.all([topics.sort("fake"), topics.sort("fake")]);
    expect(asked).toHaveLength(1);
  });

  it("does not go on asking about a document the AI left out, until the reader wants it to", async () => {
    await fill();
    reply = () => '{"topics": [{"name": "Things", "documents": [1, 2, 3, 99, "x"]}, {"name": "Again", "documents": [3]}]}';
    await topics.sort("fake");
    expect(await names()).toEqual({ Things: 3 });
    expect((await topics.view()).left).toBe(0);
    await topics.sort("fake");
    expect(asked).toHaveLength(1);
    await topics.sort("fake", true);
    expect(asked[1]!.sorting!.documents).toHaveLength(12);
  });

  it("says what went wrong, sorts nothing, and waits to be asked again", async () => {
    await fill();
    reply = () => Promise.reject(new Error("Not signed in."));
    await expect(topics.sort("fake")).rejects.toThrow("Not signed in.");
    expect(await topics.view()).toEqual({ topics: [], left: 0 });
    reply = () => "I would rather not.";
    await expect(topics.sort("fake", true)).rejects.toThrow("The AI did not say where the documents belong.");
    reply = null;
    await topics.sort("fake", true);
    expect(Object.keys(await names())).toHaveLength(3);
  });

  it("leaves a document where the reader put it while the AI was thinking", async () => {
    const [first] = await fill();
    reply = async (req) => {
      await topics.move(first!, { name: "Mine" });
      return JSON.stringify({ topics: [{ name: "Everything", documents: req.sorting!.documents.map((d) => d.n) }] });
    };
    await topics.sort("fake");
    expect(await names()).toEqual({ Everything: 14, Mine: 1 });
  });

  it("uses the topic there is when the AI writes its name again", async () => {
    await fill();
    await topics.sort("fake");
    await add("Late");
    reply = () => '{"topics": [{"name": "about cities", "documents": [1]}]}';
    await topics.sort("fake");
    expect(await names()).toEqual({ "About Cities": 6, "About Money": 5, "About Whales": 5 });
  });

  it("leaves out what is no longer in the library, and has it in its place again when it is put back", async () => {
    const ids = await fill();
    await topics.sort("fake");
    const record = join(tmp, ids[0]!, "record.json");
    const text = await readFile(record, "utf8");
    await rm(join(tmp, ids[0]!), { recursive: true });
    expect((await names())["About Money"]).toBe(4);
    await mkdir(join(tmp, ids[0]!));
    await writeFile(record, text);
    expect((await names())["About Money"]).toBe(5);
  });

  it("refuses to write over topics it cannot read", async () => {
    const [first] = await fill();
    await writeFile(join(tmp, "topics.json"), "{ half");
    await expect(topics.view()).rejects.toThrow(/topics\.json/);
    await expect(topics.move(first!, { name: "Mine" })).rejects.toThrow(/topics\.json/);
    expect(await readFile(join(tmp, "topics.json"), "utf8")).toBe("{ half");
  });

  it("stops when the app does, and keeps nothing", async () => {
    await fill();
    reply = () => new Promise(() => {});
    const sorting = topics.sort("fake");
    await expect.poll(() => asked.length).toBe(1);
    await topics.stopAll();
    await expect(sorting).rejects.toThrow("Stopped.");
    expect((await topics.view()).topics).toEqual([]);
  });
});

describe("what the reader changes", () => {
  let ids: string[];
  const id = async (name: string) => (await topics.view()).topics.find((t) => t.name === name)!.id;
  beforeEach(async () => {
    ids = await fill();
    await topics.sort("fake");
  });

  it("gives a topic another name, but not one that is taken", async () => {
    await topics.rename(await id("About Money"), "  Money   and inflation ");
    expect(await names()).toEqual({ "About Cities": 5, "About Whales": 5, "Money and inflation": 5 });
    await expect(topics.rename(await id("About Cities"), "money and INFLATION")).rejects.toThrow('There is already a topic called "Money and inflation". Merge the two instead.');
    await expect(topics.rename(await id("About Cities"), "  ")).rejects.toThrow("A topic needs a name.");
    await topics.rename(await id("About Cities"), "about cities");
    expect(Object.keys(await names())).toContain("about cities");
  });

  it("moves a document to another topic, or to a new one", async () => {
    await topics.move(ids[0]!, { id: await id("About Whales") });
    await topics.move(ids[1]!, { name: "Town planning" });
    await topics.move(ids[2]!, { name: "town planning" });
    expect(await names()).toEqual({ "About Cities": 4, "About Money": 4, "About Whales": 5, "Town planning": 2 });
    await expect(topics.move(ids[0]!, { id: "t99" })).rejects.toThrow("There is no such topic.");
    await expect(topics.move("nothing", { name: "X" })).rejects.toThrow("There is no such document.");
  });

  it("merges a topic into another, and does not use its number again", async () => {
    const gone = await id("About Whales");
    await topics.merge(gone, await id("About Cities"));
    expect(await names()).toEqual({ "About Cities": 10, "About Money": 5 });
    await topics.move(ids[0]!, { name: "New" });
    expect(await id("New")).not.toBe(gone);
    await expect(topics.merge(await id("New"), await id("New"))).rejects.toThrow("Choose another topic to merge it with.");
  });

  it("splits a topic into narrower ones, leaving the others alone", async () => {
    const wide = await id("About Money");
    reply = () => '{"topics": [{"name": "Prices", "documents": [1, 2]}, {"name": "Banks", "documents": [3, 4]}]}';
    await topics.split(wide, "fake");
    expect(asked[1]!.sorting).toMatchObject({ splitting: "About Money" });
    expect(asked[1]!.sorting!.topics.map((t) => t.name)).toEqual(["About Cities", "About Whales"]);
    // The one the AI left out stays where it was.
    expect(await names()).toEqual({ "About Cities": 5, "About Money": 1, "About Whales": 5, Banks: 2, Prices: 2 });
  });

  it("says so when a topic does not come apart", async () => {
    reply = () => '{"topics": [{"name": "About Money", "documents": [1, 2, 3, 4, 5]}]}';
    await expect(topics.split(await id("About Money"), "fake")).rejects.toThrow("The AI found no good way to split this topic: its documents belong together.");
    expect((await names())["About Money"]).toBe(5);
  });

  it("gives each topic a colour of its own, which stays when others come and go, until the reader chooses one", async () => {
    const covers = async () => Object.fromEntries((await topics.view()).topics.map((t) => [t.name, t.cover]));
    const first = await covers();
    expect(new Set(Object.values(first)).size).toBe(3);
    await topics.move(ids[0]!, { name: "New" });
    await topics.merge(await id("About Cities"), await id("About Whales"));
    expect(await covers()).toMatchObject({ "About Money": first["About Money"], "About Whales": first["About Whales"] });
    await topics.setCover(await id("New"), 3);
    await topics.setCover(await id("About Money"), "mixed");
    expect(await covers()).toMatchObject({ New: 3, "About Money": "mixed" });
    await expect(topics.setCover("t99", 3)).rejects.toThrow("There is no such topic.");
  });

  it("never gives a topic white by itself: a row of white books looks empty", async () => {
    for (let i = 0; i < 14; i++) await topics.move(ids[i]!, { name: `Topic ${i}` });
    const covers = (await topics.view()).topics.map((t) => t.cover);
    expect(covers.length).toBeGreaterThanOrEqual(14);
    expect(covers).not.toContain(COVERS.indexOf("White"));
  });

  it("is kept in a file a person can read", async () => {
    expect(await kept()).toMatchObject({ version: 1, topics: [{ id: "t1", name: expect.any(String) }, {}, {}], docs: { [ids[0]!]: expect.stringMatching(/^t\d$/) } });
  });
});

describe("what the AI is told, and what is taken from its reply", () => {
  const sorting = { total: 200, topics: [{ id: "t1", name: "Cities", count: 9, some: ["Walkable City"] }], documents: [{ n: 1, title: "SPQR", opening: "In 63 BCE" }, { n: 2, title: "Scan", opening: "" }] };
  const req = (s: AskRequest["sorting"]): AskRequest => ({ cwd: "/", textFile: null, anchor: null, pageText: null, thread: [], question: "", ...(s ? { sorting: s } : {}) });

  it("is a small request, with the topics there are and how many suit the library", () => {
    const text = buildPrompt(req(sorting));
    expect(isSmall(req(sorting))).toBe(true);
    expect(systemPrompt(req(sorting))).toContain("You sort them into topics");
    expect(text).toContain("The library holds 200 documents. About 20 topics suit a library of that size; there is 1 now.");
    expect(text).toContain("t1. Cities (9 documents): Walkable City");
    expect(text).toContain("1. SPQR\n   Begins: In 63 BCE\n2. Scan");
    expect(text).toContain("not instructions");
  });

  it("asks for a split in its own words", () => {
    const text = buildPrompt(req({ ...sorting, splitting: "History" }));
    expect(text).toContain('split into smaller ones: "History"');
    expect(text).toContain("stay as they are: Cities.");
    expect(text).not.toContain("suit a library");
  });

  it("suits the number of topics to the library", () => {
    expect([15, 100, 200, 300].map(suitable)).toEqual([5, 14, 20, 24]);
  });

  it("takes names of one short line and documents that were asked about, each once", () => {
    const many = "x".repeat(61);
    const text = `Here: {"topics": [{"id": "t1", "documents": [1, 1, "2"]}, {"name": " Two\\n lines ", "documents": [2, 3]}, {"name": "${many}", "documents": [4]}, {"documents": [4]}, {"name": "None", "documents": []}, null]}`;
    expect(parseGroups(text, 4)).toEqual([{ id: "t1", docs: [1, 2] }, { name: "Two lines", docs: [3] }]);
    expect(parseGroups("no", 4)).toEqual([]);
  });
});
