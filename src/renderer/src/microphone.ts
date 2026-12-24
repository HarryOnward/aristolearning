import { t } from "../../shared/i18n";
export const micRefused = (windows: boolean): string =>
  t("The microphone is not allowed for this app. Allow it in {0}", windows ? t("Settings, under Privacy & security, Microphone, with “Let desktop apps access your microphone” on.") : t("System Settings, under Privacy & Security, Microphone."));
export const MIC_REFUSED = micRefused(navigator.userAgent.includes("Windows"));

/** What to tell the reader when the microphone could not be used. */
export function microphoneProblem(e: unknown): Error {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return new Error(MIC_REFUSED);
  if (name === "NotFoundError" || name === "OverconstrainedError") return new Error(t("No microphone was found."));
  return new Error(t("The microphone could not be used: {0}", e instanceof Error ? e.message : String(e)));
}
