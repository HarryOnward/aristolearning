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
import { FEWEST_TO_SORT, suitable, topicsShown } from "../../src/shared/topics";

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
      await topics.move([first!], { name: "Mine" }, true);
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
    await expect(topics.move([first!], { name: "Mine" }, true)).rejects.toThrow(/topics\.json/);
    expect(await readFile(join(tmp, "topics.json"), "utf8")).toBe("{ half");
  });

  it("refuses one whose documents are kept as a list: what was put in a folder after that would not be written", async () => {
    const [first] = await fill();
    const text = JSON.stringify({ version: 1, next: 1, topics: [], docs: [] });
    await writeFile(join(tmp, "topics.json"), text);
    await expect(topics.view()).rejects.toThrow(/topics\.json/);
    await expect(topics.move([first!], { name: "Mine" }, true)).rejects.toThrow(/topics\.json/);
    expect(await readFile(join(tmp, "topics.json"), "utf8")).toBe(text);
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
    await topics.rename(await id("About Money"), "  Money   and inflation ", true);
    expect(await names()).toEqual({ "About Cities": 5, "About Whales": 5, "Money and inflation": 5 });
    await expect(topics.rename(await id("About Cities"), "money and INFLATION", true)).rejects.toThrow('There is already a folder called "Money and inflation". Merge the two instead.');
    await expect(topics.rename(await id("About Cities"), "  ", true)).rejects.toThrow("A folder needs a name.");
    await topics.rename(await id("About Cities"), "about cities", true);
    expect(Object.keys(await names())).toContain("about cities");
  });

  it("moves a document to another topic, or to a new one", async () => {
    await topics.move([ids[0]!], { id: await id("About Whales") }, true);
    await topics.move([ids[1]!], { name: "Town planning" }, true);
    await topics.move([ids[2]!], { name: "town planning" }, true);
    expect(await names()).toEqual({ "About Cities": 4, "About Money": 4, "About Whales": 5, "Town planning": 2 });
    await expect(topics.move([ids[0]!], { id: "t99" }, true)).rejects.toThrow("There is no such folder.");
    await expect(topics.move(["nothing"], { name: "X" }, true)).rejects.toThrow("There is no such document.");
  });

  it("merges a topic into another, and does not use its number again", async () => {
    const gone = await id("About Whales");
    await topics.merge(gone, await id("About Cities"), true);
    expect(await names()).toEqual({ "About Cities": 10, "About Money": 5 });
    await topics.move([ids[0]!], { name: "New" }, true);
    expect(await id("New")).not.toBe(gone);
    await expect(topics.merge(await id("New"), await id("New"), true)).rejects.toThrow("Choose another folder to merge it with.");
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
    await expect(topics.split(await id("About Money"), "fake")).rejects.toThrow("The AI found no good way to split this folder: its documents belong together.");
    expect((await names())["About Money"]).toBe(5);
  });

  it("gives each topic a colour of its own, which stays when others come and go, until the reader chooses one", async () => {
    const covers = async () => Object.fromEntries((await topics.view()).topics.map((t) => [t.name, t.cover]));
    const first = await covers();
    expect(new Set(Object.values(first)).size).toBe(3);
    await topics.move([ids[0]!], { name: "New" }, true);
    await topics.merge(await id("About Cities"), await id("About Whales"), true);
    expect(await covers()).toMatchObject({ "About Money": first["About Money"], "About Whales": first["About Whales"] });
    await topics.setCover(await id("New"), 3);
    expect(await covers()).toMatchObject({ New: 3, "About Money": first["About Money"] });
    await expect(topics.setCover("t99", 3)).rejects.toThrow("There is no such folder.");
  });

  it("never gives a topic white by itself: a row of white books looks empty", async () => {
    for (let i = 0; i < 14; i++) await topics.move([ids[i]!], { name: `Topic ${i}` }, true);
    const covers = (await topics.view()).topics.map((t) => t.cover);
    expect(covers.length).toBeGreaterThanOrEqual(14);
    expect(covers).not.toContain(COVERS.indexOf("White"));
  });

  it("is kept in a file a person can read", async () => {
    expect(await kept()).toMatchObject({ version: 1, topics: [{ id: "t1", name: expect.any(String) }, {}, {}], docs: { [ids[0]!]: expect.stringMatching(/^t\d$/) } });
  });
});

describe("folders the reader makes", () => {
  /** A library small enough to take in at a glance. */
  const small = async () => [await add("Alpha"), await add("Beta"), await add("Gamma")];
  const id = async (name: string) => (await topics.view()).topics.find((t) => t.name === name)!.id;
  const everything = (req: AskRequest, name: string) => JSON.stringify({ topics: [{ name, documents: req.sorting!.documents.map((d) => d.n) }] });

  it("are the reader's own, made with no AI, in a library of any size", async () => {
    const [a, b] = await small();
    await topics.move([a!, b!], { name: "  Friday   reading " }, false);
    expect((await topics.view()).topics).toEqual([{ id: "t1", name: "Friday reading", cover: expect.any(Number), hand: true, docs: expect.arrayContaining([a, b]) }]);
    expect((await topics.view()).left).toBe(0);
    expect(asked).toEqual([]);
    expect((await kept()).topics[0]).toMatchObject({ hand: true });
    expect(await kept()).not.toHaveProperty("out");
  });

  it("are made by their name alone, with nothing in them, and stay when the last document is taken out", async () => {
    const [a] = await small();
    await topics.create("  Friday   reading ", false);
    expect((await topics.view()).topics).toEqual([{ id: "t1", name: "Friday reading", cover: expect.any(Number), hand: true, docs: [] }]);
    expect(asked).toEqual([]);
    await topics.move([a!], { id: "t1" }, false);
    await topics.move([a!], null, false);
    expect(await names()).toEqual({ "Friday reading": 0 });
    // One that stands empty has its colour like any other: the next is given another.
    await topics.create("Monday", false);
    const [friday, monday] = (await topics.view()).topics;
    expect(monday!.cover).not.toBe(friday!.cover);
    // It is there until the reader removes it.
    await topics.remove("t1");
    expect(await names()).toEqual({ Monday: 0 });
    await expect(topics.create("   ", false)).rejects.toThrow("A folder needs a name.");
  });

  it("are not made under a name that a folder in sight has", async () => {
    await fill();
    await topics.create("Mine", false);
    await expect(topics.create("mine", false)).rejects.toThrow('There is already a folder called "Mine".');
    await topics.sort("fake");
    await expect(topics.create("About Money", true)).rejects.toThrow('There is already a folder called "About Money".');
    expect(await names()).toEqual({ "About Cities": 5, "About Money": 5, "About Whales": 5, Mine: 0 });
  });

  it("are made empty also under the name of a folder of the AI's that is put away, which is then no more", async () => {
    await fill();
    await topics.sort("fake");
    const money = await id("About Money");
    await topics.create("about money", false);
    const now = (await topics.view()).topics;
    expect(now.find((t) => t.name === "about money")).toMatchObject({ hand: true, docs: [] });
    // No second folder of that name is kept, to come back beside the new one: what the AI had put there is in no folder, where the reader saw it already.
    expect(now.some((t) => t.id === money)).toBe(false);
    expect(await names()).toEqual({ "About Cities": 5, "About Whales": 5, "about money": 0 });
    expect(await kept()).not.toHaveProperty("out");
  });

  it("lets documents be taken out again", async () => {
    const [a, b, c] = await small();
    await topics.move([a!, b!], { name: "X" }, false);
    await topics.move([a!], null, false);
    expect(await names()).toEqual({ X: 1 });
    expect((await kept()).out).toEqual([a]);
    expect((await kept()).docs).toEqual({ [b!]: "t1" });
    // Said of one that was in none, it holds as well: the reader wants it in no folder.
    await topics.move([c!, a!], null, false);
    expect((await kept()).out).toEqual([a, c]);
    await expect(topics.move([a!, "nothing"], null, false)).rejects.toThrow("There is no such document.");
  });

  it("has the AI leave alone what the reader took out of every folder, until they put it in one", async () => {
    const ids = await fill();
    await topics.sort("fake");
    await topics.move([ids[0]!], null, true);
    expect(await names()).toEqual({ "About Cities": 5, "About Money": 4, "About Whales": 5 });
    expect((await topics.view()).left).toBe(0);
    await topics.sort("fake", true);
    expect(asked).toHaveLength(1);
    await topics.move([ids[0]!], { id: await id("About Whales") }, true);
    expect(await kept()).not.toHaveProperty("out");
  });

  it("are not told to the AI, and nothing is added to them by it", async () => {
    const ids = await fill();
    await topics.move([ids[2]!, ids[5]!], { name: "Mine" }, false);
    await topics.sort("fake");
    expect(asked[0]!.sorting!.topics).toEqual([]);
    expect(asked[0]!.sorting!.documents).toHaveLength(13);
    expect(await names()).toEqual({ "About Cities": 5, "About Money": 5, "About Whales": 3, Mine: 2 });
    // Named by its number all the same, it gets nothing, and what was meant for it is not asked about again.
    const late = [await add("Whales late"), await add("Whales later")];
    const mine = await id("Mine");
    reply = () => JSON.stringify({ topics: [{ id: mine, documents: [1, 2] }] });
    await topics.sort("fake");
    expect(asked[1]!.sorting!.topics.map((t) => t.name)).toEqual(["About Cities", "About Money", "About Whales"]);
    expect((await names())["Mine"]).toBe(2);
    expect((await kept()).out).toEqual(expect.arrayContaining(late));
    await topics.sort("fake", true);
    expect(asked).toHaveLength(2);
  });

  it("keep what the AI would put under their name out of it", async () => {
    const ids = await fill();
    await topics.move([ids[1]!], { name: "About Cities" }, false);
    await topics.sort("fake");
    expect(await names()).toEqual({ "About Cities": 1, "About Money": 5, "About Whales": 5 });
    expect((await kept()).out).toHaveLength(4);
    expect((await topics.view()).left).toBe(0);
    await topics.sort("fake", true);
    expect(asked).toHaveLength(1);
  });

  it("do not make a small library one that is sorted", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push(await add(`Money number ${i}`));
    await topics.move([ids[0]!, ids[1]!], { name: "Mine" }, true);
    expect((await topics.view()).left).toBe(0);
    await topics.sort("fake");
    expect(asked).toEqual([]);
    // With a folder that the AI made, what comes after is sorted, as it was before folders could be made by hand.
    await writeFile(join(tmp, "topics.json"), JSON.stringify({ version: 1, next: 2, topics: [{ id: "t1", name: "Old", cover: 1 }], docs: { [ids[0]!]: "t1", [ids[1]!]: "t1" } }));
    expect((await topics.view()).left).toBe(8);
  });

  it("gives one colour to a folder kept while its books could each have their own: the one that the fewest folders have, the same at every reading", async () => {
    const [a, b] = await small();
    // What an earlier version kept when the reader chose "Mixed" for a folder.
    await writeFile(join(tmp, "topics.json"), JSON.stringify({ version: 1, next: 3, topics: [{ id: "t1", name: "Old", cover: 1, hand: true }, { id: "t2", name: "Mixed once", cover: "mixed", hand: true }], docs: { [a!]: "t1", [b!]: "t2" } }));
    const cover = async () => (await topics.view()).topics.find((t) => t.id === "t2")!.cover;
    const given = await cover();
    expect(COVERS[given as number]).toBeDefined();
    expect(given).not.toBe(1);
    expect(await cover()).toBe(given);
    // Written with the folder's next change, it is the folder's colour from then on.
    await topics.rename("t2", "Mixed no more", false);
    expect((await kept()).topics[1]).toMatchObject({ name: "Mixed no more", cover: given });
  });

  it("can be removed: their documents stay, in no folder, and are not sorted again", async () => {
    const [a, b] = await small();
    await topics.move([a!, b!], { name: "X" }, false);
    await topics.remove("t1");
    expect(await names()).toEqual({});
    expect(await lib.list()).toHaveLength(3);
    expect((await kept()).out.toSorted()).toEqual([a, b].toSorted());
    expect((await kept()).topics).toEqual([]);
    expect((await kept()).docs).toEqual({});
    await expect(topics.remove("t99")).rejects.toThrow("There is no such folder.");
  });

  it("are not split by the AI, nor split into", async () => {
    const ids = await fill();
    await topics.sort("fake");
    await topics.move([ids[2]!], { name: "Mine" }, true);
    await expect(topics.split(await id("Mine"), "fake")).rejects.toThrow("The AI does not split a folder you made yourself.");
    expect(asked).toHaveLength(1);
    reply = () => '{"topics": [{"name": "Mine", "documents": [1, 2]}, {"name": "Banks", "documents": [3, 4]}, {"name": "Prices", "documents": [5]}]}';
    await topics.split(await id("About Money"), "fake");
    expect(asked[1]!.sorting!.topics.map((t) => t.name)).toEqual(["About Cities", "About Whales"]);
    expect(await names()).toEqual({ "About Cities": 5, "About Money": 2, "About Whales": 4, Banks: 2, Mine: 1, Prices: 1 });
    expect(await kept()).not.toHaveProperty("out");
  });

  it("keep their name when they have emptied: the AI puts nothing under it, by its name or by its number", async () => {
    const ids = await fill();
    await topics.move([ids[0]!], { name: "Mine" }, false);
    await topics.move([ids[0]!], null, false);
    expect(await names()).toEqual({ Mine: 0 });
    reply = (req) => everything(req, "Mine");
    await topics.sort("fake");
    expect(await names()).toEqual({ Mine: 0 });
    expect((await kept()).topics).toMatchObject([{ id: "t1", name: "Mine", hand: true }]);
    // What the AI meant for it is left out of sorting, as with a folder of theirs that has documents.
    expect((await kept()).out).toHaveLength(15);
    const late = await add("Late");
    reply = () => '{"topics": [{"id": "t1", "documents": [1]}]}';
    await topics.sort("fake");
    expect(await names()).toEqual({ Mine: 0 });
    expect((await kept()).out).toContain(late);
  });

  it("take over a folder of the AI's that has emptied when the reader uses its name, as they write it", async () => {
    const ids = await fill();
    await topics.sort("fake");
    const [cities, whales] = [await id("About Cities"), await id("About Whales")];
    await topics.move((await topics.view()).topics.find((t) => t.id === cities)!.docs, { id: whales }, true);
    await topics.move([ids[0]!], { name: "about cities" }, true);
    expect((await topics.view()).topics.find((t) => t.id === cities)).toMatchObject({ name: "about cities", hand: true, docs: [ids[0]] });
  });

  it("take over a folder of the AI's that is out of sight when the reader uses its name", async () => {
    const ids = await fill();
    await topics.sort("fake");
    const money = await id("About Money");
    await topics.move([ids[1]!], { name: "About Money" }, false);
    expect(await names()).toEqual({ "About Cities": 4, "About Money": 6, "About Whales": 5 });
    expect((await topics.view()).topics.find((t) => t.id === money)).toMatchObject({ name: "About Money", hand: true });
    // In sight, one of that name is in the way, as it always was.
    await expect(topics.rename(money, "About Whales", true)).rejects.toThrow('There is already a folder called "About Whales". Merge the two instead.');
    await topics.rename(money, "About Whales", false);
    expect(await names()).toEqual({ "About Cities": 4, "About Whales": 11 });
    expect((await kept()).topics.map((t: { id: string }) => t.id)).toHaveLength(2);
    expect((await topics.view()).topics.find((t) => t.id === money)).toMatchObject({ name: "About Whales", hand: true });
  });

  it("stay whose they were when two are merged", async () => {
    const ids = await fill();
    await topics.sort("fake");
    await topics.move([ids[2]!], { name: "Mine" }, true);
    await topics.merge(await id("Mine"), await id("About Cities"), true);
    expect((await topics.view()).topics.find((t) => t.name === "About Cities")).not.toHaveProperty("hand");
    await topics.move([ids[0]!], { name: "Second" }, true);
    await topics.merge(await id("About Money"), await id("Second"), true);
    const second = (await topics.view()).topics.find((t) => t.name === "Second")!;
    expect(second.hand).toBe(true);
    expect(second.docs).toHaveLength(5);
  });

  it("are not merged into a folder of the AI's that is out of sight, and no document is moved into one", async () => {
    const ids = await fill();
    await topics.sort("fake");
    const money = await id("About Money");
    await topics.move([ids[1]!], { name: "Mine" }, true);
    const mine = await id("Mine");
    // The AI's sorting is stopped: its folders are put away, and are not there for the reader.
    await expect(topics.merge(mine, money, false)).rejects.toThrow("There is no such folder.");
    await expect(topics.merge(money, mine, false)).rejects.toThrow("There is no such folder.");
    await expect(topics.move([ids[2]!], { id: money }, false)).rejects.toThrow("There is no such folder.");
    expect(await names()).toEqual({ "About Cities": 4, "About Money": 5, "About Whales": 5, Mine: 1 });
    // Their own they can mean whatever is in sight.
    await topics.move([ids[2]!], { id: mine }, false);
    expect((await names())["Mine"]).toBe(2);
    // In sight, the AI's are folders like any other.
    await topics.move([ids[2]!], { id: money }, true);
    await topics.merge(mine, money, true);
    expect(await names()).toEqual({ "About Cities": 4, "About Money": 7, "About Whales": 4 });
  });

  it("keep their name from a renaming too once their documents have been deleted, and what was deleted is back in them", async () => {
    const [a, b] = await small();
    await topics.move([a!], { name: "Friday" }, false);
    await topics.move([b!], { name: "Other" }, false);
    const record = await readFile(join(tmp, a!, "record.json"), "utf8");
    await rm(join(tmp, a!), { recursive: true });
    // The folder stands empty, and is in sight like any other of the reader's.
    expect(await names()).toEqual({ Friday: 0, Other: 1 });
    await expect(topics.rename(await id("Other"), "Friday", false)).rejects.toThrow('There is already a folder called "Friday". Merge the two instead.');
    await mkdir(join(tmp, a!));
    await writeFile(join(tmp, a!, "record.json"), record);
    expect(await names()).toEqual({ Friday: 1, Other: 1 });
  });

  it("are one with an emptied folder whose name they are given, so that the AI's group under that name has one place to go", async () => {
    await fill();
    await topics.sort("fake");
    const [cities, money, whales] = [await id("About Cities"), await id("About Money"), await id("About Whales")];
    await topics.move((await topics.view()).topics.find((t) => t.id === cities)!.docs, { id: whales }, true);
    await topics.rename(money, "About Cities", true);
    expect((await kept()).topics.map((t: { id: string }) => t.id).toSorted()).toEqual([money, whales].toSorted());
    await add("Cities late");
    reply = () => '{"topics": [{"name": "About Cities", "documents": [1]}]}';
    await topics.sort("fake");
    expect((await topics.view()).topics.map((t) => [t.name, t.docs.length])).toEqual([["About Cities", 6], ["About Whales", 10]]);
  });

  it("have the AI's group under a name go to the folder of that name that has documents, not to an emptied one kept before it", async () => {
    const ids = await fill();
    // As an earlier version could leave it: two of one name, the first with nothing in it.
    await writeFile(join(tmp, "topics.json"), JSON.stringify({ version: 1, next: 3, topics: [{ id: "t1", name: "About Cities", cover: 1 }, { id: "t2", name: "About Cities", cover: 2 }], docs: Object.fromEntries(ids.slice(0, 14).map((d) => [d, "t2"])) }));
    reply = () => '{"topics": [{"name": "About Cities", "documents": [1]}]}';
    await topics.sort("fake");
    expect((await topics.view()).topics.map((t) => [t.id, t.docs.length])).toEqual([["t2", 15]]);
  });

  it("are not split by a reply that comes after the reader made the folder their own", async () => {
    const ids = await fill();
    await topics.sort("fake");
    const money = await id("About Money");
    reply = async () => {
      // Meanwhile the AI's sorting is stopped and the reader uses the folder's name: it is theirs.
      await topics.move([ids[1]!], { name: "About Money" }, false);
      return '{"topics": [{"name": "Prices", "documents": [1, 2]}, {"name": "Banks", "documents": [3, 4]}]}';
    };
    await expect(topics.split(money, "fake")).rejects.toThrow("The AI does not split a folder you made yourself.");
    expect(await names()).toEqual({ "About Cities": 4, "About Money": 6, "About Whales": 5 });
  });

  it("read a file from before there were folders by hand, and leave the rest of it as it was", async () => {
    const [a, b, c] = await small();
    await writeFile(join(tmp, "topics.json"), JSON.stringify({ version: 1, next: 3, topics: [{ id: "t1", name: "Old", cover: 1 }, { id: "t2", name: "Older", cover: 2 }], docs: { [a!]: "t1", [b!]: "t2" } }));
    expect((await topics.view()).topics).toEqual([{ id: "t1", name: "Old", cover: 1, docs: [a] }, { id: "t2", name: "Older", cover: 2, docs: [b] }]);
    await topics.move([c!], { name: "New" }, true);
    const now = await kept();
    expect(now.topics).toEqual([{ id: "t1", name: "Old", cover: 1 }, { id: "t2", name: "Older", cover: 2 }, { id: "t3", name: "New", cover: expect.any(Number), hand: true }]);
    expect(now).not.toHaveProperty("out");
    // What is kept of who is left out can be read whatever was written there.
    await writeFile(join(tmp, "topics.json"), JSON.stringify({ ...now, out: "nobody" }));
    expect((await topics.view()).topics).toHaveLength(3);
  });
});

describe("the folders that are in sight", () => {
  const mine = { id: "t1", name: "Mine", docs: ["a"], cover: 1, hand: true } as const;
  const made = { id: "t2", name: "Made", docs: ["b"], cover: 2 } as const;
  const both = [{ ...mine, docs: [...mine.docs] }, { ...made, docs: [...made.docs] }];

  it("are the reader's own always, and the AI's only while it may sort", () => {
    expect(topicsShown(null)).toEqual([]);
    expect(topicsShown({ on: null, topics: both }).map((t) => t.name)).toEqual(["Mine"]);
    expect(topicsShown({ on: false, topics: both }).map((t) => t.name)).toEqual(["Mine"]);
    expect(topicsShown({ on: true, topics: both }).map((t) => t.name)).toEqual(["Mine", "Made"]);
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
