import { t } from "../../shared/i18n";
import { binName } from "../../shared/bin";

/** Where what is deleted goes on this computer. */
export const BIN = t(binName(navigator.userAgent.includes("Windows")));

export function questionCount(n: number): string {
  if (n === 0) return t("No questions yet");
  return n === 1 ? t("1 question") : t("{0} questions", n);
}

export function documentCount(n: number): string {
  if (n === 0) return t("No documents");
  return n === 1 ? t("1 document") : t("{0} documents", n);
}

export function pageCount(n: number): string {
  return n === 1 ? t("1 page") : t("{0} pages", n);
}

/** A folder as the reader knows it: their own is "~". */
export const shortPath = (path: string): string => path.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, "~");
