/**
 * Radicals with a code of their own that look just like an ordinary character, and have no standard mapping to
 * it (the Kangxi radicals, U+2F00 to U+2FD5, do). Found by printing all 15,482 characters of GB2312 and Big5 and
 * reading them back.
 */
const RADICALS = new Map(
  "⺃乚 ⺎兀 ⺐尢 ⺒巳 ⺓幺 ⺕彐 ⺙攵 ⺛旡 ⺠民 ⺦丬 ⺨犭 ⺺肀 ⺾艹 ⻁虎 ⻄西 ⻅见 ⻆角 ⻉贝 ⻋车 ⻌辶 ⻑長 ⻓长 ⻔门 ⻖阝 ⻘青 ⻙韦 ⻚页 ⻛风 ⻜飞 ⻝食 ⻢马 ⻣骨 ⻤鬼 ⻥鱼 ⻦鸟 ⻧卤 ⻨麦 ⻩黄 ⻪黾 ⻬齐 ⻮齿 ⻰龙 ⻱龜".split(" ").map((pair) => [...pair] as [string, string]),
);

/**
 * Text read from a PDF, as it would be typed. In a PDF printed by a browser a Chinese character may be given as
 * the radical drawn by the same shape (⻅ for 见): it looks the same, and no search or quotation would match it.
 * Nothing else is changed, and every character stays in its place.
 */
export const plain = (text: string): string => text.replace(/[\u2e80-\u2fd5]/g, (c) => RADICALS.get(c) ?? c.normalize("NFKC"));
