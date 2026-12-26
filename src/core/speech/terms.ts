/**
 * The words a document keeps coming back to: its names and terms. The speech model is told them, because they are
 * what a reader says and what the model, not knowing what is being read, writes down as something else.
 */

/** As many as help. A longer list makes the model slower, and likelier to write a word that was not said. */
const MOST = 24;
/** So many of them may be names, when there are other terms to tell as well: the two are told for different reasons, and neither is to crowd the other out. */
const MOST_NAMES = 14;
/** The latest words of what was asked and answered that are told. */
const MOST_SAID = 12;

/** How strange a word is to the speech model: from 0, for one it knows as well as any, to 1, for one it has never met whole. */
export type Strange = (word: string) => number;
/** A plain word the model knows better than this, it needs no telling. */
const STRANGE = 0.4;

/**
 * Read off the model's own vocabulary: the pieces of words it knows, each with its place. They were learned commonest first,
 * so a word that is one late piece is an uncommon word, and a word that is no piece at all it puts together from several.
 * A piece that begins a word is written with "Ġ" before it.
 */
export function strangeness(vocabulary: Record<string, number>): Strange {
  const size = Object.keys(vocabulary).length;
  return (word) => {
    const at = vocabulary[`Ġ${word}`] ?? vocabulary[`Ġ${word.toLowerCase()}`];
    return at === undefined ? 1 : Math.min(1, at / size);
  };
}

/** Written as a name is: with a figure in it, or a capital after its first letter. The model does not spell these by itself: "Cas9" it writes "CAS9", or "class nine". */
const NAMED = /.\p{Lu}|\d/u;
/** The letters of a DNA or RNA sequence, which nobody says. */
const SEQUENCE = /^[ACGTUN]{8,}$/;
/** So much of a long document is looked at, taken evenly from all of it. */
const MOST_CHARACTERS = 400_000;
const LONGEST = 4;

const EVERYDAY = new Set(
  (
    "a able about above according across actually add after again against ago all allow almost alone along already also although always am among an and another any anything appear apply approach are area around as ask at available away " +
    "b back base based be became because become been before began begin behind being believe below best better between beyond big both bring but by c call called came can cannot case cause certain change chapter clear close come common compare compared consider contain could course d data day days describe did different difference difficult do does doing done down due during " +
    "e each early easy effect e.g either else end enough equal et al etc even ever every everything example except explain f fact fall far few fig figure final find first five follow following follows for form found four from full further g gave general get give given gives go goes going good got great group h had half hand happen hard has have having he head hence her here high higher him his hold how however i i.e idea if important in include including increase indeed instead into introduction is issue it its itself " +
    "j just k keep kind know known l large last late later lead learn least leave left less let level like likely line list little long longer look lot low lower m made main make makes making man many matter may maybe me mean means method methods might mind more most mostly much must my myself n name near necessary need needs neither never new next no non none nor not note nothing now number o obtain of off often old on once one only onto open or order other others otherwise our out over own " +
    "p page pages paper part particular past people per perform perhaps place point possible present previous probably problem process produce propose proposed provide put q question quite r rather reach read real reason recent related remain require result results return right run s said same saw say says second section see seem seen self set several shall she should show showed shown shows similar simple simply since single six size small so some something sometimes soon standard start state step still such suggest sure system t table take taken takes tell ten term test text than that the their them themselves then there therefore these they thing things think third this those though three through throughout thus time times to today together too took total toward true try turn two type u under understand until up upon us use used useful uses using usual usually " +
    "v value values various very via view w want was way ways we well went were what whatever when where whether which while who whole whom whose why will with within without word words work works world would write x y year years yes yet you your z http https www com org doi arxiv vol pp isbn copyright reserved license university department email"
  ).split(" "),
);
const EVERYDAY_CHINESE = new Set(
  "的 了 在 是 我 有 和 就 不 人 都 一 一个 一种 一些 一样 一定 一般 上 也 很 到 说 要 去 你 会 着 没有 看 好 自己 这 那 这个 那个 这些 那些 这样 这种 这里 那里 其 其中 其他 它 它们 他 他们 她 我们 你们 与 及 以及 或 或者 而 而且 但 但是 因为 所以 因此 如果 虽然 然而 由于 通过 对 对于 关于 从 向 以 为 为了 被 把 将 让 使 使得 给 能 能够 可以 可能 应该 需要 必须 已经 正在 还 还是 又 再 再次 更 最 非常 比较 不同 相同 主要 进行 使用 用 利用 采用 包括 具有 作为 表示 表明 认为 发现 得到 提出 问题 方法 结果 研究 情况 时候 时间 之间 之后 之前 以后 以前 里 里面 中 中间 下 后 前 内 外 来 出 出来 起来 做 就是 不是 什么 怎么 怎样 如何 为什么 哪 哪些 多 多少 少 大 小 高 低 新 每 每个 各 各种 第一 第二 第三 两 两个 三 几 个 种 次 年 月 日 等 例如 比如 即 并 并且 则 却 只 只有 只是 甚至 同时 首先 其次 最后 图 表 章 节 本文 文章 我国 不仅 不能 不会 没 吗 呢 吧 啊 地 得 之 所 者 于 此 该 某 另 另外 不过 然后 开始 成为 部分 方面 作用 过程 工作 发展 影响 关系 存在 产生 提供 根据 相关 重要 基本 一次 一点 有些 有的 许多 很多 功".split(" "),
);

const HAN = /\p{Script=Han}/u;
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });

interface Token {
  /** As it is counted. */
  key: string;
  /** As it was written. */
  said: string;
  /** Whether a term may begin or end with it. */
  ends: boolean;
  begins: boolean;
}

/** The words of a stretch with no punctuation in it, in order. */
function tokens(stretch: string): Token[] {
  const out: Token[] = [];
  for (const part of stretch.match(/\p{Script=Han}+|[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[-'’.][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu) ?? []) {
    if (!HAN.test(part)) {
      const key = part.toLowerCase();
      const fit = key.length > 1 && /\p{L}/u.test(key) && !EVERYDAY.has(key) && !/['’]/.test(key) && !SEQUENCE.test(part);
      out.push({ key, said: part, ends: fit, begins: fit });
    } else
      for (const { segment } of segmenter.segment(part)) {
        const fit = !EVERYDAY_CHINESE.has(segment) && !/^[零一二三四五六七八九十百千万亿]+$/.test(segment);
        out.push({ key: segment, said: segment, ends: fit, begins: fit });
      }
  }
  return out;
}

/** Some of the pages, taken evenly from the whole document, when there are too many characters to look at. */
function sample(pages: readonly string[]): readonly string[] {
  const all = pages.reduce((sum, p) => sum + p.length, 0);
  if (all <= MOST_CHARACTERS) return pages;
  const keep = MOST_CHARACTERS / all;
  return pages.length > 20 ? pages.filter((_, i) => Math.floor((i + 1) * keep) > Math.floor(i * keep)) : pages.map((p) => p.slice(0, Math.floor(p.length * keep)));
}

/**
 * A document's terms, the most telling first. `titles` are its name, or the names of several documents. With `strange`, which
 * says how well the speech model knows a word, the plain words it knows well are left out: telling it "cells" helps nobody.
 */
export function termsIn(titles: readonly string[], pages: readonly string[], strange?: Strange): string[] {
  const found = new Map<string, { count: number; words: number; forms: Map<string, number>; titled: boolean }>();
  const seen = (key: string, said: string, words: number, titled: boolean) => {
    const entry = found.get(key) ?? { count: 0, words, forms: new Map<string, number>(), titled: false };
    entry.count++;
    entry.titled ||= titled;
    entry.forms.set(said, (entry.forms.get(said) ?? 0) + 1);
    found.set(key, entry);
  };
  const look = (text: string, titled: boolean) => {
    // A word broken over the end of a line is put together again.
    for (const stretch of text.replace(/(\p{Ll})-\n(\p{Ll})/gu, "$1$2").split(/[^\p{L}\p{N}\p{M}\s\-'’.]+|\.(?=\s|$)|\n\s*\n/u)) {
      const line = tokens(stretch);
      for (let i = 0; i < line.length; i++) {
        // A name is counted where it is part of a longer word too: "Cas9" in "Cas9-expressing".
        if (line[i]!.said.includes("-")) for (const part of line[i]!.said.split("-")) if (part.length > 1 && NAMED.test(part) && !SEQUENCE.test(part)) seen(part.toLowerCase(), part, 1, titled);
        if (!line[i]!.begins) continue;
        for (let n = 1; n <= LONGEST && i + n <= line.length; n++) {
          const last = line[i + n - 1]!;
          if (n > 1 && HAN.test(last.key) !== HAN.test(line[i]!.key)) break;
          if (!last.ends) break;
          const some = line.slice(i, i + n);
          const han = HAN.test(last.key);
          const key = some.map((t) => t.key).join(han ? "" : " ");
          if (han ? key.length < 2 || key.length > 8 : key.length < 3 && !/^\p{Lu}+$/u.test(last.said)) continue;
          seen(key, some.map((t) => t.said).join(han ? "" : " "), n, titled);
        }
      }
    }
  };
  for (const t of titles) look(t, true);
  for (const p of sample(pages)) look(p, false);
  // Several of a thing are the thing: "sgRNAs" is told as "sgRNA".
  for (const [key, several] of found) {
    const one = key.endsWith("s") && key.length > 2 ? found.get(key.slice(0, -1)) : undefined;
    if (!one || one.words !== several.words) continue;
    one.count += several.count;
    one.titled ||= several.titled;
    found.delete(key);
  }

  /** The form with fewest capitals that is not rare: "Entropy" at a sentence's start is "entropy", and "BLEU" stays. */
  const written = (forms: Map<string, number>) => {
    const total = [...forms.values()].reduce((a, b) => a + b, 0);
    const capitals = (s: string) => s.replace(/[^\p{Lu}]/gu, "").length;
    return [...forms].filter(([, n]) => n >= total * 0.2).sort((a, b) => capitals(a[0]) - capitals(b[0]) || b[1] - a[1])[0]![0];
  };

  const ranked = [...found]
    .filter(([, e]) => e.count >= 2 || (e.titled && e.words === 1))
    .map(([key, e]) => {
      const said = written(e.forms);
      const named = e.words === 1 && NAMED.test(said);
      // What has capitals or a hyphen inside it, or is several words, is a term; one plain short word may be any word, and a name is one however short.
      const telling = (NAMED.test(said) ? 1.6 : /^\p{Lu}/u.test(said) ? 1.3 : 1) * (e.words > 1 ? 1.5 : HAN.test(key) || named ? 1 : Math.min(1.2, 0.5 + key.length / 12)) * (e.titled ? 1.5 : 1);
      // A plain word by itself is worth telling as far as the model does not know it: not at all, when it knows it well.
      const how = !strange || named || e.words > 1 || HAN.test(key) ? null : Math.max(...said.split("-").map(strange));
      const unknown = how === null ? 1 : how < STRANGE ? 0 : 0.6 + how;
      return { key, said, named, count: e.count, words: e.words, score: Math.log2(1 + e.count) * telling * unknown };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1));

  const count = new Map(ranked.map((r) => [r.key, r.count]));
  const inside = (small: string, big: string) => (HAN.test(big) ? big.includes(small) : ` ${big} `.includes(` ${small} `));
  const out: typeof ranked = [];
  for (const r of ranked) {
    if (out.length === 4 * MOST) break;
    // A term is listed once: not also as a part of itself, unless the part stands alone as often as not; nor with words that only happen to follow it.
    if (out.some((o) => (inside(r.key, o.key) && o.count >= r.count * 0.5) || (inside(o.key, r.key) && r.count < o.count * 0.5))) continue;
    const parts = out.findIndex((o) => inside(o.key, r.key) && count.get(r.key)! >= o.count * 0.5);
    if (parts >= 0) {
      const kept = out.filter((o) => !(inside(o.key, r.key) && r.count >= o.count * 0.5));
      kept.splice(Math.min(parts, kept.length), 0, r);
      out.splice(0, out.length, ...kept);
    } else out.push(r);
  }
  // Names and other terms each have their share of the list, and what one leaves the other may have.
  const names = out.filter((r) => r.named);
  const others = out.filter((r) => !r.named);
  const some = Math.max(MOST_NAMES, MOST - others.length);
  const chosen = new Set([...names.slice(0, some), ...others.slice(0, MOST - Math.min(names.length, some))]);
  return out.filter((r) => chosen.has(r)).map((r) => r.said);
}

/**
 * The names and the uncommon words in what was just asked and answered, the latest first: they are what a reader is likeliest
 * to say next. Without `strange` only the names can be told from the rest.
 */
/**
 * A way of making out documents' terms that keeps the last ones it made: they are asked for again with every stretch the reader speaks,
 * and making them out of a long document takes a moment in which nothing else is done. They are made out anew whenever a name, a word of
 * a page or what the model knows is not as it was.
 */
export function remembered(make: typeof termsIn = termsIn): typeof termsIn {
  let last: { titles: readonly string[]; pages: readonly string[]; strange: Strange | undefined; terms: string[] } | undefined;
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((s, i) => s === b[i]);
  return (titles, pages, strange) => {
    if (!last || last.strange !== strange || !same(last.titles, titles) || !same(last.pages, pages)) last = { titles, pages, strange, terms: make(titles, pages, strange) };
    return last.terms;
  };
}

export function wordsIn(said: string, strange?: Strange): string[] {
  const out = new Map<string, string>();
  const all = tokens(said.replace(/[^\p{L}\p{N}\p{M}\s\-'’.]+|\.(?=\s|$)/gu, " ")).filter((t) => t.begins && !HAN.test(t.key));
  for (const t of all.reverse()) {
    if (out.size === MOST_SAID) break;
    if (!out.has(t.key) && (NAMED.test(t.said) || (strange !== undefined && strange(t.said) >= STRANGE))) out.set(t.key, t.said);
  }
  return [...out.values()];
}

/** What the model is told: the words of what was just said, then the document's own, each once. Of a list too long for it, the model is given the beginning. */
export function told(said: readonly string[], terms: readonly string[]): string[] {
  const out = new Map<string, string>();
  for (const word of [...said, ...terms]) if (!out.has(word.toLowerCase())) out.set(word.toLowerCase(), word);
  return [...out.values()];
}
