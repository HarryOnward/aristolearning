import { copyFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { readWhole, writeWhole } from "./files";
import { isLanguage, type Language } from "../shared/i18n";
import { LETTERS, type Letters } from "../shared/language";
import { locked } from "./record";

export interface Settings {
  libraryRoot: string | null;
  /** Whether each question is placed on the map once it is answered, which is a small request of its own to the AI. */
  placeQuestions: boolean;
  /** Whether new documents are sorted into topics by the AI, which is sent their titles and first words; null until the reader has said. */
  sortTopics: boolean | null;
  /** The AI that answers, by its id; null until the reader has chosen. */
  provider: string | null;
  /** The model chosen for each AI, by the AI's id; one that is not here answers with its own choice. */
  models: Record<string, string>;
  /** What the reader's last question, whatever it was about, was written in; null until they have asked one. */
  asks: Letters | null;
  /** The language of the interface; null until the reader has chosen. */
  language: Language | null;
  /** The language translations are made into; null until the reader has chosen one: it is the interface's until then. */
  translateTo: Language | null;
}

/** Whether it can be the name of a model. It is put on a program's command line, where nothing that begins with a dash may pass for one. */
export const isModel = (v: unknown): v is string => typeof v === "string" && /^[\w][\w.:/@[\]-]{0,99}$/.test(v);

/** An unreadable file means that nothing has been chosen yet, not an error. */
export const loadSettings = (file: string): Promise<Settings> => readWhole(file).then(settingsIn, () => settingsIn(""));

function settingsIn(text: string): Settings {
  try {
    const v: unknown = JSON.parse(text);
    const kept = (v && typeof v === "object" ? v : {}) as { libraryRoot?: unknown; placeQuestions?: unknown; provider?: unknown; sortTopics?: unknown; asks?: unknown; language?: unknown; models?: unknown; translateTo?: unknown };
    const models = Object.entries(kept.models && typeof kept.models === "object" ? kept.models : {}).filter((m): m is [string, string] => typeof m[1] === "string" && isModel(m[1]));
    return { libraryRoot: typeof kept.libraryRoot === "string" && kept.libraryRoot ? kept.libraryRoot : null, placeQuestions: kept.placeQuestions !== false, sortTopics: typeof kept.sortTopics === "boolean" ? kept.sortTopics : null, provider: typeof kept.provider === "string" ? kept.provider : null, asks: LETTERS.find((l) => l === kept.asks) ?? null, language: isLanguage(kept.language) ? kept.language : null, models: Object.fromEntries(models), translateTo: isLanguage(kept.translateTo) ? kept.translateTo : null };
  } catch {
    return { libraryRoot: null, placeQuestions: true, sortTopics: null, provider: null, asks: null, language: null, models: {}, translateTo: null };
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Changes some settings and keeps the others. */
export async function saveSettings(file: string, change: Partial<Settings>): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await locked(file, async () => {
    // Only where there is none has nothing been chosen: one that is there and cannot be read is not written over.
    const text = await readWhole(file).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return null;
      throw e;
    });
    if (text !== null && !isJson(text)) await copyFile(file, `${file}.damaged`);
    await writeWhole(file, JSON.stringify({ ...settingsIn(text ?? ""), ...change }, null, 2) + "\n");
  });
}
