import { language, t } from "../../../shared/i18n";
import aria from "./pieces/bach-aria.m4a?url";
import prelude1 from "./pieces/bach-prelude-1.m4a?url";
import prelude12 from "./pieces/bach-prelude-12.m4a?url";
import prelude22 from "./pieces/bach-prelude-22.m4a?url";
import prelude4 from "./pieces/bach-prelude-4.m4a?url";
import prelude8 from "./pieces/bach-prelude-8.m4a?url";
import variation13 from "./pieces/bach-variation-13.m4a?url";

export type BedId = "rain" | "stream" | "sea" | "wind" | "fire" | "birds" | "night" | "hush";
export type InstrumentId = "guitar" | "piano" | "cello";
export type SoundId = BedId | InstrumentId | "classical";
export type MoodId = "daylight" | "night" | "mist" | "dusk" | "still" | "snow" | "embers" | "harbour";

export interface SoundKind {
  id: SoundId;
  name: string;
  colour: string;
  /** What it is like, from one end of its slider to the other. */
  words: readonly [string, string, string];
  /** Where on that slider it is to begin with. */
  start: number;
}

export const NATURE: readonly SoundKind[] = [
  { id: "rain", name: t("Rain"), colour: "#5b7fa6", words: [t("Drizzle"), t("Shower"), t("Downpour")], start: 0.5 },
  { id: "stream", name: t("Stream"), colour: "#4d9596", words: [t("Trickle"), t("Brook"), t("Rapids")], start: 0.5 },
  { id: "sea", name: t("Sea"), colour: "#3f6c98", words: [t("Calm"), t("Swell"), t("Surf")], start: 0.5 },
  { id: "wind", name: t("Wind"), colour: "#8088a6", words: [t("Breeze"), t("Gusts"), t("Gale")], start: 0.5 },
  { id: "fire", name: t("Fire"), colour: "#c4764a", words: [t("Embers"), t("Hearth"), t("Crackling")], start: 0.5 },
  { id: "birds", name: t("Birds"), colour: "#87914a", words: [t("One"), t("A few"), t("Dawn")], start: 0.5 },
  { id: "night", name: t("Crickets"), colour: "#5d8f69", words: [t("One"), t("A few"), t("Many")], start: 0.5 },
  { id: "hush", name: t("Soft noise"), colour: "#7f858e", words: [t("Deep"), t("Soft"), t("Bright")], start: 0.5 },
];
export const MUSIC: readonly SoundKind[] = [
  { id: "guitar", name: t("Guitar"), colour: "#b5892f", words: [t("Nylon"), t("Steel"), t("Electric")], start: 0 },
  { id: "piano", name: t("Piano"), colour: "#75688c", words: [t("Felt"), t("Grand"), t("Electric")], start: 0 },
  { id: "cello", name: t("Cello"), colour: "#9a5446", words: [t("Muted"), t("Open"), t("Section")], start: 0.5 },
  { id: "classical", name: t("Classical"), colour: "#4c5a73", words: [t("Far away"), t("Next room"), t("As it is")], start: 1 },
];
export const SOUNDS = [...NATURE, ...MUSIC];
export const INSTRUMENTS: readonly InstrumentId[] = ["guitar", "piano", "cello"];
export const isInstrument = (id: SoundId): id is InstrumentId => (INSTRUMENTS as readonly string[]).includes(id);

/** The keys the instruments play in, in the order that Shift goes through them. */
export const MOODS: readonly { id: MoodId; name: string }[] = [
  { id: "daylight", name: t("Daylight in D major") },
  { id: "night", name: t("Night in A minor") },
  { id: "mist", name: t("Mist in D minor") },
  { id: "dusk", name: t("Dusk in E minor") },
  { id: "still", name: t("Still in F major") },
  { id: "snow", name: t("Snow in B minor") },
  { id: "embers", name: t("Embers in C minor") },
  { id: "harbour", name: t("Harbour in G minor") },
];

/**
 * The recordings, in the order that Shift goes through them. One belongs here only if its player is named and has
 * publicly given up every right in it (CC0), which is more than a page somewhere saying "public domain". These are
 * from the Open Goldberg Variations (opengoldbergvariations.org) and the Open Well-Tempered Clavier
 * (welltemperedclavier.org), brought to one loudness.
 */
export const PIECES: readonly { id: string; name: string; composer: string; player: string; url: string }[] = [
  { id: "bach-aria", name: t("Bach, Goldberg aria"), url: aria },
  { id: "bach-prelude-1", name: t("Bach, Prelude in C major"), url: prelude1 },
  { id: "bach-prelude-8", name: t("Bach, Prelude in E-flat minor"), url: prelude8 },
  { id: "bach-variation-13", name: t("Bach, Goldberg variation 13"), url: variation13 },
  { id: "bach-prelude-4", name: t("Bach, Prelude in C-sharp minor"), url: prelude4 },
  { id: "bach-prelude-12", name: t("Bach, Prelude in F minor"), url: prelude12 },
  { id: "bach-prelude-22", name: t("Bach, Prelude in B-flat minor"), url: prelude22 },
].map((p) => ({ ...p, composer: "Bach", player: "Kimiko Ishizaka, piano" }));

export type Levels = Record<SoundId, number>;

/** How loud each sound is, and, where that is not as it was to begin with, what it is like, in which key, and which recording. */
export interface Mix {
  name: string;
  levels: Partial<Levels>;
  tones?: Partial<Levels>;
  mood?: MoodId;
  piece?: string;
}

export const MIXES: readonly Mix[] = [
  { name: t("Rainy window"), levels: { rain: 0.6, piano: 0.55 } },
  { name: t("By the sea"), levels: { sea: 0.65, guitar: 0.5 } },
  { name: t("Fireside"), levels: { fire: 0.65, cello: 0.5 } },
  { name: t("Summer night"), levels: { night: 0.5, stream: 0.36, rain: 0.46 }, tones: { rain: 0.15 } },
  { name: t("Trio"), levels: { guitar: 0.5, piano: 0.5, cello: 0.45 } },
  { name: t("After dark"), levels: { rain: 0.35, guitar: 0.5, piano: 0.4 }, tones: { rain: 0.1, guitar: 1, piano: 1 }, mood: "night" },
];

export interface Settings {
  levels: Levels;
  tones: Levels;
  mood: MoodId;
  piece: string;
  /** The reader's own mixes. */
  mixes: Mix[];
  /** The names of the app's own mixes that the reader has removed. */
  gone: string[];
}

const each = (value: (s: SoundKind) => number) => Object.fromEntries(SOUNDS.map((s) => [s.id, value(s)])) as Levels;
export const SILENT = each(() => 0);
export const START = each((s) => s.start);

export const plays = (levels: Partial<Levels>) => INSTRUMENTS.some((id) => levels[id]);
export const isSilent = (levels: Partial<Levels>) => !SOUNDS.some(({ id }) => levels[id]);

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** Whether every sound is off, and as it was to begin with. */
export const isReset = ({ levels, tones, mood, piece }: Settings) => isSilent(levels) && SOUNDS.every(({ id, start }) => near(tones[id], start)) && mood === MOODS[0]!.id && piece === PIECES[0]!.id;

/** Whether what is set is this mix. */
export function isOn(mix: Mix, now: Settings): boolean {
  return (
    SOUNDS.every(({ id, start }) => near(mix.levels[id] ?? 0, now.levels[id]) && (!mix.levels[id] || near(mix.tones?.[id] ?? start, now.tones[id]))) &&
    (!plays(mix.levels) || (mix.mood ?? MOODS[0]!.id) === now.mood) &&
    (!mix.levels.classical || (mix.piece ?? PIECES[0]!.id) === now.piece)
  );
}

export const wordFor = ({ words }: SoundKind, tone: number) => words[tone < 0.34 ? 0 : tone < 0.67 ? 1 : 2];

/** As it stands within a name. In German a noun keeps its capital there. */
const within = (name: string): string => (language() === "de" ? name : name.toLowerCase());

/** What a sound is called in a mix's name: by what it is like, where that has been changed. */
function called(s: SoundKind, { tones, piece }: Settings): string {
  if (s.id === "classical") return PIECES.find((p) => p.id === piece)!.composer;
  const word = wordFor(s, tones[s.id]);
  if (word === wordFor(s, s.start)) return s.name;
  // Only in English does what it is like come first.
  const like = language() === "en" ? word : within(word);
  if (s.id === "night") return word === t("One") ? t("One cricket") : t("{0} crickets", like);
  if (s.id === "birds") return word === t("One") ? t("One bird") : t("Birds at dawn");
  if (s.id === "hush") return t("{0} noise", like);
  return isInstrument(s.id) ? t("{0} {1}", like, language() === "en" ? within(s.name) : s.name) : word;
}

/** A name for what is set now, after its three loudest sounds, that no mix has yet. */
export function nameFor(now: Settings): string {
  const loudest = SOUNDS.filter(({ id }) => now.levels[id]).sort((a, b) => now.levels[b.id] - now.levels[a.id]).slice(0, 3);
  const names = loudest.map((s, i) => (i && s.id !== "classical" ? within(called(s, now)) : called(s, now)));
  const name = names.length < 2 ? (names[0] ?? t("Silence")) : t("{0} and {1}", names.slice(0, -1).join(t(", ")), names.at(-1)!);
  const taken = new Set([...MIXES, ...now.mixes].map((m) => m.name));
  let k = 1;
  while (taken.has(k > 1 ? `${name} ${k}` : name)) k++;
  return k > 1 ? `${name} ${k}` : name;
}

/* What is kept from one time to the next. It may have been written by another version of the app, so nothing in it is taken on trust. */

const KEY = "sound";
type Loose = Record<string, unknown>;
const loose = (x: unknown): Loose => (x && typeof x === "object" ? (x as Loose) : {});
const part = (x: unknown) => (typeof x === "number" && x >= 0 && x <= 1 ? x : null);

function levelsIn(x: unknown): Partial<Levels> {
  const from = loose(x);
  return Object.fromEntries(SOUNDS.flatMap(({ id }) => (part(from[id]) === null ? [] : [[id, part(from[id])!]])));
}
const moodIn = (x: unknown) => MOODS.find((m) => m.id === x)?.id;
const pieceIn = (x: unknown) => PIECES.find((p) => p.id === x)?.id;

function mixIn(x: unknown): Mix[] {
  const { name, levels, tones, mood, piece } = loose(x);
  const loud = levelsIn(levels);
  if (typeof name !== "string" || isSilent(loud)) return [];
  const [m, p] = [moodIn(mood), pieceIn(piece)];
  return [{ name, levels: loud, ...(tones ? { tones: levelsIn(tones) } : {}), ...(m ? { mood: m } : {}), ...(p ? { piece: p } : {}) }];
}

export function readSettings(): Settings {
  let kept: Loose = {};
  try {
    kept = loose(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
  } catch {
    // Not something this app wrote: begun afresh.
  }
  return {
    levels: { ...SILENT, ...levelsIn(kept.levels) },
    tones: { ...START, ...levelsIn(kept.tones) },
    mood: moodIn(kept.mood) ?? MOODS[0]!.id,
    piece: pieceIn(kept.piece) ?? PIECES[0]!.id,
    mixes: Array.isArray(kept.mixes) ? kept.mixes.flatMap(mixIn) : [],
    gone: Array.isArray(kept.gone) ? MIXES.map((m) => m.name).filter((name) => (kept.gone as unknown[]).includes(name)) : [],
  };
}

export function keepSettings({ levels, tones, mood, piece, mixes, gone }: Settings): void {
  localStorage.setItem(KEY, JSON.stringify({ levels, tones, mood, piece, mixes, gone }));
}
