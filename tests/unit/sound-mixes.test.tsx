// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { MIXES, MOODS, PIECES, SOUNDS, START, isOn, keepSettings, nameFor, readSettings, type Settings } from "../../src/renderer/src/sound/mixes";

const settings = (change: Partial<Settings> = {}): Settings => ({ ...readSettings(), ...change });
const levels = (l: Record<string, number>) => ({ ...readSettings().levels, ...l });

beforeEach(() => localStorage.clear());

describe("a mix", () => {
  it("is on when every sound is as it has it, and not when one is a little louder, or of another kind", () => {
    const [rainy] = MIXES as [(typeof MIXES)[number]];
    const s = settings({ levels: levels(rainy.levels) });
    expect(isOn(rainy, s)).toBe(true);
    expect(isOn(rainy, { ...s, levels: { ...s.levels, rain: 0.7 } })).toBe(false);
    expect(isOn(rainy, { ...s, tones: { ...s.tones, piano: 1 } })).toBe(false);
    expect(isOn(rainy, { ...s, mood: "dusk" })).toBe(false);
  });

  it("is named after its loudest sounds, and by what they are like where that was changed", () => {
    expect(nameFor(settings({ levels: levels({ wind: 0.3, rain: 0.6 }) }))).toBe("Rain and wind");
    expect(nameFor(settings({ levels: levels({ guitar: 0.6 }), tones: { ...START, guitar: 0.5 } }))).toBe("Steel guitar");
    expect(nameFor(settings({ levels: levels({ rain: 0.6, classical: 0.5 }) }))).toBe("Rain and Bach");
    expect(nameFor(settings({ levels: levels({ stream: 0.6, birds: 0.5 }) }))).toBe("Stream and birds");
    expect(nameFor(settings({ levels: levels({ birds: 0.5 }), tones: { ...START, birds: 1 } }))).toBe("Birds at dawn");
  });

  it("gets a number when the name is taken", () => {
    const s = settings({ levels: levels({ rain: 0.6 }) });
    expect(nameFor({ ...s, mixes: [{ name: "Rain", levels: { rain: 0.2 } }] })).toBe("Rain 2");
  });
});

describe("what is kept", () => {
  it("comes back as it was", () => {
    const s = settings({ levels: levels({ rain: 0.6 }), mood: "snow", piece: PIECES[2]!.id, mixes: [{ name: "Mine", levels: { fire: 0.4 }, tones: { fire: 0.1 } }] });
    keepSettings(s);
    expect(readSettings()).toEqual(s);
  });

  it.each(["not json", "null", "[]", '{"levels":{"rain":"loud","thunder":1,"sea":9},"mood":"sway","piece":"gone","gone":["Trio","Nothing",3],"mixes":[{"name":3},null,{"name":"Old","levels":{"thunder":1}}]}'])("is made good, or begun afresh, when it is %s", (text) => {
    localStorage.setItem("sound", text);
    const s = readSettings();
    expect(Object.keys(s.levels)).toEqual(SOUNDS.map((x) => x.id));
    expect(Object.values(s.levels).every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(s).toMatchObject({ mood: MOODS[0]!.id, piece: PIECES[0]!.id, mixes: [], gone: text.includes("Trio") ? ["Trio"] : [] });
  });
});

describe("the recordings", () => {
  it("each name their player, and are files of the app", () => {
    for (const p of PIECES) {
      expect(p.player).toBeTruthy();
      expect(p.url).toContain(p.id);
    }
  });
});
