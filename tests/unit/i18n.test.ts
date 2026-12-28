import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseSync } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { COVERS } from "../../src/shared/covers";
import { LANGUAGES, languageFor, said, speak, t, WORDS, type Words } from "../../src/shared/i18n";
import { LEVEL_MEANS, LEVELS, levelNames } from "../../src/shared/map";
import { HIGHLIGHT_COLORS } from "../../src/shared/notes";
import { BOOKS } from "../../src/shared/readings";
import { binName } from "../../src/shared/bin";

type Node = { type: string; [k: string]: unknown };
const filesIn = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? filesIn(join(dir, n)) : /(?<!\.d)\.tsx?$/.test(n) ? [join(dir, n)] : []));
function visit(node: unknown, see: (n: Node, up: Node | null) => void, up: Node | null = null): void {
  if (Array.isArray(node)) return node.forEach((n) => visit(n, see, up));
  if (!node || typeof node !== "object") return;
  const n = node as Node;
  if (typeof n.type === "string") see(n, up);
  for (const k in n) if (k !== "type") visit(n[k], see, typeof n.type === "string" ? n : up);
}
/** What a literal says, with what is filled in as `{0}`, `{1}`…; null for anything else. */
const textOf = (n: unknown): string | null => {
  const v = n as Node & { value?: unknown; quasis?: { value: { cooked: string } }[] };
  if (v?.type === "Literal" && typeof v.value === "string") return v.value;
  return v?.type === "TemplateLiteral" ? v.quasis!.map((q, i) => (i ? `{${i - 1}}` : "") + q.value.cooked).join("") : null;
};
const parsed = filesIn("src").map((file) => ({ file: file.replaceAll("\\", "/"), program: parseSync(file, readFileSync(file, "utf8")).program }));
const { interface: ZH, messages: MESSAGES } = WORDS.zh as Words;
const known = (text: string) => text in ZH || text in MESSAGES;
/** The numbers of what is filled in, in order. */
const holes = (text: string) => [...text.matchAll(/\{(\d)\}/g)].map((m) => m[1]).sort();

afterEach(() => speak("en"));

describe("the interface in Chinese", () => {
  it("has words for whatever the interface says", () => {
    const missing = new Set<string>();
    for (const { program } of parsed)
      visit(program, (n) => {
        const callee = n["callee"] as (Node & { name?: string }) | undefined;
        if (n.type !== "CallExpression" || !(callee?.name === "t" || callee?.name === "tt" || callee?.name === "tIn")) return;
        const text = textOf((n["arguments"] as unknown[])[callee.name === "tIn" ? 1 : 0]);
        if (text !== null && !known(text)) missing.add(text);
      });
    for (const text of [...COVERS, ...HIGHLIGHT_COLORS, "yellow", ...LEVELS, ...LEVEL_MEANS, binName(true), binName(false), ...[...BOOKS.words, ...BOOKS.chars].map((book) => book.title)]) if (!known(text)) missing.add(text);
    expect([...missing]).toEqual([]);
  });

  it("has words for whatever can go wrong, which is said in English where it happens", () => {
    const missing = new Set<string>();
    // What is written for an AI or for a program is not for the reader.
    const others = /prompt\.ts|fake\.ts|whole-message|terms\.ts|words\/|i18n\.ts|transcriber|convert\/paper|convert\/painting|paintings\.|markdown\.ts/;
    // Never shown as they are: each is the cause of something that is said in other words.
    const within = /^(\{0\} could not be read: |The recording is shorter than its loop|It is too large|It has no|missing$|corrupt$|late$|No answer$|Nothing came in time|The words \{0\} may|The app's speech recognition has|The museum did not give|What the museum gave|The picture (is too large|could not be made ready)|That is not a picture|\{0\} cannot be installed from here|\{0\} has no site called|What \{0\} starts could not|There is no such painting)/;
    for (const { file, program } of parsed)
      if (!others.test(file))
        visit(program, (n, up) => {
          const text = textOf(n);
          const thrown = up?.type === "NewExpression" && /Error$/.test(String((up["callee"] as { name?: string }).name));
          if (text === null || known(text) || within.test(text) || !/[a-z]{2}/i.test(text.replace(/\{\d\}/g, ""))) return;
          if (thrown || (/^[A-Z“"{][^<>\n]* [^<>\n]*\.$/.test(text) && !file.includes("renderer"))) missing.add(text);
        });
    expect([...missing]).toEqual([]);
  });

  it("leaves nothing on the page unmarked", () => {
    const plain: string[] = [];
    // Names, keys on the keyboard, and what is only read out as English.
    const fine = /^(Ask|a question|AI|Claude|ChatGPT|Gemini|Language|Esc|Markdown|PDF)$/;
    for (const { file, program } of parsed)
      if (file.includes("renderer"))
        visit(program, (n, up) => {
          const text = n.type === "JSXText" ? String(n["value"]) : n.type === "Literal" && up?.type === "JSXAttribute" && /^(aria-label|title|placeholder|alt|label)$/.test(String((up["name"] as { name?: string }).name)) ? textOf(n) : up?.type === "Property" && (up["key"] as { name?: string }).name === "label" ? textOf(n) : n.type === "TemplateLiteral" && up?.type !== "CallExpression" && /\bp\. /.test(textOf(n)!) ? textOf(n) : null;
          if (text && /[A-Za-z]{2}|\bp\./.test(text) && !fine.test(text.trim())) plain.push(`${file}: ${text.trim()}`);
        });
    expect(plain).toEqual([]);
  });

  it("has no words for what is never said", () => {
    const all = parsed.filter((p) => !p.file.includes("words/")).map((p) => readFileSync(p.file, "utf8")).join("\n");
    const unused = Object.keys({ ...ZH, ...MESSAGES }).filter((k) => !all.includes((k.split(/\{\d\}/).sort((a, b) => b.length - a.length)[0] ?? k).replace(/^" /, "")));
    expect(unused).toEqual([]);
  });
});

describe.each(LANGUAGES.filter((l) => l.value !== "en").map((l) => l.value as keyof typeof WORDS))("the interface in %s", (of) => {
  const words: Words = WORDS[of];
  it("says all that the Chinese says", () => {
    expect(Object.keys(words.interface)).toEqual(Object.keys(ZH));
    expect(Object.keys(words.messages)).toEqual(Object.keys(MESSAGES));
  });

  it("fills in all that the English does, and still says so where something goes on", () => {
    for (const [en, its] of Object.entries({ ...words.interface, ...words.messages })) {
      expect([en, holes(its)]).toEqual([en, holes(en)]);
      expect([en, its.trim() !== "", its.endsWith("…")]).toEqual([en, true, en.endsWith("…")]);
    }
  });

  it("is written in its own letters", () => {
    const all = Object.values({ ...words.interface, ...words.messages }).join("");
    const has = (what: RegExp) => what.test(all);
    expect([has(/\p{Script=Han}/u), has(/[\p{Script=Hiragana}\p{Script=Katakana}]/u), has(/\p{Script=Hangul}/u)]).toEqual([of === "zh" || of === "ja", of === "ja", of === "ko"]);
  });
});

it("begins in the system's language, and is English where there is none of that", () => {
  expect(["zh-Hans-CN", "zh", "en-AU", "fr-FR", "pt-PT", "ja", "it-IT", undefined].map(languageFor)).toEqual(["zh", "zh", "en", "fr", "pt", "ja", "en", "en"]);
});

describe("a message made in English", () => {
  it("is shown in the reader's language, with what it names", () => {
    expect(said("Claude is not signed in.")).toBe("Claude is not signed in.");
    speak("zh");
    expect(said("Claude is not signed in.")).toBe("还没有登录 Claude。");
    expect(said('"a.epub" could not be read as an EPUB book.')).toBe("无法把“a.epub”作为 EPUB 电子书读取。");
    expect(said("The document could not be moved to the Trash: EBUSY")).toBe("无法把文档移到废纸篓：EBUSY");
    // A folder is named as Windows writes it.
    expect(said("D:\\Aristolearning\\My library is in the folder of the app itself, which is emptied with every new version. Choose another folder.")).toBe("D:\\Aristolearning\\My library 在软件自身的安装文件夹里，每次更新都会清空那里。请选择另一个文件夹。");
    expect(said("Something nobody foresaw")).toBe("Something nobody foresaw");
  });
});

it("says how many questions there are, and where a question stands, in the reader's language", () => {
  speak("zh");
  expect(t("{0} questions", 3)).toBe("3 个问题");
  expect(levelNames()).toEqual(["文中说了什么", "它如何运作", "为什么必然如此", "基本事实"]);
});
