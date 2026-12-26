import { describe, expect, it } from "vitest";
import { closed, curly, headed, kept, lines, pieces, paragraphs, soFar, unmarked } from "../../src/shared/answer";

describe("an answer as it is shown", () => {
  it("sets off the name each part of it begins with, where it has parts", () => {
    expect(headed(["No. It is one street's error.", "Uncertainty. No intervals are given.", "The fits: never named, and so not to be checked."])).toEqual(["No. It is one street's error.", "**Uncertainty.** No intervals are given.", "**The fits:** never named, and so not to be checked."]);
    expect(headed(["The error. It is one street's.", "Replication. Ten groups.", "Confounding. None was ruled out."])[0]).toBe("**The error.** It is one street's.");
    // One alone is a sentence like any other, and so is a longer one.
    // Figures are named by themselves.
    expect(headed(["2.6 °C. Stated otherwise.", "0.6 °C. The same.", "Factor 2.4. The same.", "So one differs."])).toEqual(["**2.6 °C.** Stated otherwise.", "**0.6 °C.** The same.", "**Factor 2.4.** The same.", "So one differs."]);
    expect(headed(["It holds.", "True. But the paper does not say so.", "Nothing in the paper tells us that. So it is open."])).toEqual(["It holds.", "True. But the paper does not say so.", "Nothing in the paper tells us that. So it is open."]);
    expect(headed(["Table 1 shows it.", "Fig. 2 gives the fits.", "Fig. 3 gives the hours."])).toEqual(["Table 1 shows it.", "Fig. 2 gives the fits.", "Fig. 3 gives the hours."]);
  });

  it("keeps a figure with its unit, and the two ends of a range together, at the end of a line", () => {
    expect(kept("Under 0.2 °C per ten points, 40-55% cover, 286 W m⁻² and 3 of them")).toBe("Under 0.2\u00a0°C per ten points, 40\u2060-\u206055% cover, 286\u00a0W\u00a0m⁻² and 3 of them");
  });

  it("does not part what stands in brackets in a formula", () => {
    expect(kept("ψL + (1 − ψ)εσT⁴ and (a − b) (as in a street)")).toBe("ψL + (1\u00a0−\u00a0ψ)εσT⁴ and (a\u00a0−\u00a0b) (as in a street)");
  });

  it("has its quotation marks set as in print", () => {
    expect(curly(`He said "it's 'fine'", at Marlowe's.`)).toBe("He said “it’s ‘fine’”, at Marlowe’s.");
    expect(curly('("so")')).toBe("(“so”)");
    // Chinese puts no space before a quotation that would tell where it opens.
    expect(curly('树冠挡住了地面"看天"的视野，"遮阴"也是。')).toBe("树冠挡住了地面“看天”的视野，“遮阴”也是。");
    expect(curly('他说："对"。"5"是数。')).toBe("他说：“对”。“5”是数。");
    expect(curly('要说明的是,"闷"主要是湿度,不是风;in all, 1,000.')).toBe("要说明的是，“闷”主要是湿度，不是风;in all, 1,000.");
    expect(curly("The '90s, and the 1990's")).toBe("The ’90s, and the 1990’s");
  });
  it("has what is stressed set apart, and no asterisks", () => {
    expect(pieces("The heat is *accumulated*, **never** lost.")).toEqual([{ text: "The heat is " }, { text: "accumulated", stress: true }, { text: ", " }, { text: "never", strong: true }, { text: " lost." }]);
    expect(pieces("5 * 3 * 2 and a*b*c")).toEqual([{ text: "5 * 3 * 2 and a*b*c" }]);
  });
  it("has its powers raised, and leaves a caret that is no power", () => {
    expect(pieces("εσT^4 and 24 W m^-2, x^{10}")).toEqual([{ text: "εσT⁴ and 24\u00a0W\u00a0m⁻², x¹⁰" }]);
    expect(pieces("ρ^k, x^(n+1), e^{-t} and L_q, T_s, x_{ij}, a_1")).toEqual([{ text: "ρᵏ, xⁿ⁺¹, e⁻ᵗ and L_q, Tₛ, xᵢⱼ, a₁" }]); // there is no small low q
    expect(pieces("press ^4, a^bc, file_name, my_a")).toEqual([{ text: "press ^4, a^bc, file_name, my_a" }]);
  });
  it("leads to the words it quotes when their meaning in the reader's language comes before the page", () => {
    const quote = "radiates like a body at roughly −10 °C";
    for (const said of [`天空“${quote}”（辐射得像一个约 −10 °C 的物体）[p. 1]。`, `Le ciel "${quote}" (comme un corps à −10 °C) [p. 1].`])
      expect(pieces(said).find((p) => "page" in p)).toMatchObject({ page: 1, quote });
  });

  it("leads to the pages it names, and to the words it quotes there", () => {
    expect(pieces('It says "the canopy blocks the sky" [p. 3], and more [pp. 4-5].')).toEqual([{ text: "It says “the canopy blocks the sky” " }, { page: 3, text: "p. 3", quote: "the canopy blocks the sky" }, { text: ", and more " }, { page: 4, text: "p. 4", claim: 'It says "the canopy blocks the sky" , and more' }, { text: "." }]);
    // An AI that explains its mark in the bracket is read for the page alone.
    expect(pieces("So [p. 3 — not visible; the line is on page 1].")).toEqual([{ text: "So " }, { page: 3, text: "p. 3", claim: "So" }, { text: "." }]);
    expect(pieces("Both [p. 3; p. 5]")).toEqual([{ text: "Both " }, { page: 3, text: "p. 3", claim: "Both" }, { page: 5, text: "p. 5", claim: "Both" }]);
    expect(pieces("Both [p. 1–2, 3].")).toEqual([{ text: "Both " }, { page: 1, text: "p. 1", claim: "Both" }, { page: 3, text: "p. 3", claim: "Both" }, { text: "." }]);
    expect(pieces("Not [this] one")).toEqual([{ text: "Not [this] one" }]);
  });
  it("keeps the marks of a collection", () => {
    expect(pieces("So *it* is [2, p. 5].", true)).toEqual([{ text: "So " }, { text: "it", stress: true }, { text: " is " }, { source: 2, page: 5, text: "[2, p. 5]", claim: "So it is" }, { text: "." }]);
    expect(pieces("It says \"heat goes one way only\" [2, p. 5].", true)[1]).toEqual({ source: 2, page: 5, text: "[2, p. 5]", quote: "heat goes one way only" });
  });
  it("has no marks of a heading or a list", () => {
    expect(paragraphs("## Why\n\n- one\n- two\n\n\n")).toEqual(["Why", "– one\n– two"]);
  });
  it("is read without the marks of what is stressed where only its words are wanted", () => {
    expect(unmarked("The **guide RNA** pairs, *never* cuts, and __that__ is all: 5 * 3 * 2 and a*b*c.")).toBe("The guide RNA pairs, never cuts, and that is all: 5 * 3 * 2 and a*b*c.");
  });
  it("leads to the words it quotes, and to the sentence a page follows, as they stand on the page: without the marks of what is stressed", () => {
    expect(pieces('It says "the **guide** strand pairs with it" [p. 1].').find((p) => "page" in p)).toMatchObject({ page: 1, quote: "the guide strand pairs with it" });
    expect(pieces("The **guide strand** pairs with its target [p. 2].").find((p) => "page" in p)).toMatchObject({ page: 2, claim: "The guide strand pairs with its target" });
  });
  it("has each item of a list, and each step, with its mark apart from its words, and the lines between them as they are", () => {
    expect(lines("The stages:\n1. **Prepared cells.** K562 cells.\n2) One guide.\n– a dash\nand a plain line")).toEqual([{ text: "The stages:" }, { mark: "1.", text: "**Prepared cells.** K562 cells." }, { mark: "2)", text: "One guide." }, { mark: "–", text: "a dash" }, { text: "and a plain line" }]);
    // A step whose number was set off as a name is a step still.
    expect(lines("**1.** First this.")).toEqual([{ mark: "1.", text: "First this." }]);
    // What is set in under an item is more of it.
    expect(lines("1. One\n   more of it\n2. Two")).toEqual([{ mark: "1.", text: "One more of it" }, { mark: "2.", text: "Two" }]);
    // A figure or a year that begins a sentence is no step, and neither is a dash within one.
    expect(lines("2.6 °C is the difference.\n1990. A year.\nNo – not so.")).toEqual([{ text: "2.6 °C is the difference." }, { text: "1990. A year." }, { text: "No – not so." }]);
  });
  it("shows what is being stressed as stressed while the rest is on its way, and no half of a mark or of a way to a page", () => {
    expect(soFar("It is the **guide R")).toBe("It is the **guide R**");
    expect(soFar("It is the **guide ")).toBe("It is the **guide**");
    expect(soFar("It is the **")).toBe("It is the ");
    expect(soFar("It is the *")).toBe("It is the ");
    expect(soFar("It is the **guide*")).toBe("It is the **guide**");
    expect(soFar("It is **done**, see [p. ")).toBe("It is **done**, see");
    expect(soFar("One **two** three")).toBe("One **two** three");
    // Only what is being written can be half done: a mark left open earlier is the AI's own.
    expect(soFar("An **open one\n\nand the next **is")).toBe("An **open one\n\nand the next **is**");
    expect(soFar("1. **Prepared cells.** K562\n2. **One gui")).toBe("1. **Prepared cells.** K562\n2. **One gui**");
  });
  it("keeps what was stressed and is finished as the answer goes on arriving, whatever it ends with and in whatever script", () => {
    expect(soFar("1. **Guide design.**")).toBe("1. **Guide design.**");
    expect(soFar("It is the **guide RNA:**")).toBe("It is the **guide RNA:**");
    expect(soFar("这是**关键词**")).toBe("这是**关键词**");
    expect(soFar("这是**关键词** [p. 3")).toBe("这是**关键词**");
    // A mark that has only begun is not shown there either.
    expect(soFar("这是**")).toBe("这是");
    expect(soFar("这是**关键词**，然后是**")).toBe("这是**关键词**，然后是");
    // An asterisk after a word is a sign of its own, not half a mark.
    expect(soFar("So p*")).toBe("So p*");
  });
  it("takes a step's number out of what is stressed together with it: what follows stays stressed", () => {
    expect(lines("**1. Data collection**: cells are grown.")).toEqual([{ mark: "1.", text: "**Data collection**: cells are grown." }]);
    expect(lines("**2) Preparation**")).toEqual([{ mark: "2)", text: "**Preparation**" }]);
  });
  it("stresses the words on either side of a way to a page that was stressed with them, and shows no mark", () => {
    const shown = (text: string) => pieces(text).map((p) => ("page" in p ? `[${p.page}]` : "strong" in p ? `<${p.text}>` : p.text)).join("");
    expect(shown("It is the **guide RNA [p. 3]** that leads.")).toBe("It is the <guide RNA> [3] that leads.");
    expect(shown("Then **the guide [p. 3] leads Cas9** there.")).toBe("Then <the guide> [3] <leads Cas9> there.");
    expect(shown("Both **[p. 3]** and **this** stay.")).toBe("Both [3] and <this> stay.");
    expect(pieces("It is the **guide RNA [p. 3]** that leads.").find((p) => "page" in p)).toMatchObject({ page: 3, claim: "It is the guide RNA" });
  });
});

describe("a short answer", () => {
  it("ends as a sentence does", () => {
    expect(["It grows, and so does the loss", "It grows.", "Is it so?", "It is “so”", "It is (nearly) flat", "It is “so.”", "树冠挡住天空", "树冠挡住天空。", "Q rises to σT⁴", ""].map(closed)).toEqual(["It grows, and so does the loss.", "It grows.", "Is it so?", "It is “so”.", "It is (nearly) flat.", "It is “so.”", "树冠挡住天空。", "树冠挡住天空。", "Q rises to σT⁴.", ""]);
  });
});
