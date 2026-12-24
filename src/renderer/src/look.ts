/** What the pages are shown on, and the letters answers are set in: the reader's choice, for every document. */
export interface Look {
  paper: "white" | "warm";
  answers: "sans" | "serif";
}

export const LOOK = "reading-app.look";

export function keptLook(): Look {
  let kept: Partial<Look> | null = null;
  try {
    kept = JSON.parse(localStorage.getItem(LOOK) ?? "null") as Partial<Look> | null;
  } catch {
    // What cannot be read is as if nothing had been chosen.
  }
  return { paper: kept?.paper === "warm" ? "warm" : "white", answers: kept?.answers === "serif" ? "serif" : "sans" };
}

/** Puts it on the whole window: the style sheets go by it. */
export function wear({ paper, answers }: Look): void {
  const { dataset } = document.documentElement;
  if (paper === "warm") dataset["paper"] = "warm";
  else delete dataset["paper"];
  if (answers === "serif") dataset["answers"] = "serif";
  else delete dataset["answers"];
}
