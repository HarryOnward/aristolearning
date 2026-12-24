import { language, t } from "./i18n";
import type { Drawn } from "./types";

/** A longer list of pages says less than how many they are. Which they were is what one who must rely on the answer asks next. */
const LONGEST = 160;

/** Pages are kept as they are said in English: "3, 81 to 85 and 140". */
const theirs = (pages: string): string => (language() === "en" ? pages : pages.replace(/ to /g, "–").replace(/, | and /g, t(", ")));

/** How much of a long document an answer was drawn from, in a sentence: what it says is nowhere may be on a page the AI has not read. */
export const drawnFrom = ({ pages, count, of }: Drawn): string => (count === of ? t("Answered from all {0} pages.", of) : pages.length <= LONGEST ? t("Answered from {0} of the {1} pages: {2}.", count, of, theirs(pages)) : t("Answered from {0} of the {1} pages.", count, of));

/** The same, to stand after a short answer. */
export const drawnBriefly = ({ count, of }: Drawn): string => (count === of ? t("from all {0} pages", of) : t("from {0} of the {1} pages", count, of));
