import { said, t } from "../../shared/i18n";
import { useState } from "react";
import type { ExportAs, ExportWhat } from "../../shared/types";
import { Views } from "./Views";
import "./exporter.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const WHAT = [
  { value: "notes", label: t("Everything") },
  { value: "summary", label: t("Summary") },
  { value: "highlights", label: t("Highlights") },
] as const;
const AS = [
  { value: "pdf", label: "PDF" },
  { value: "markdown", label: t("Markdown") },
] as const;

/** What goes in, what kind of file, and the one press that saves it. `holds` says what each choice has in it. */
export function Exporter({ holds, onExport }: { /** What each choice there is has in it. */ holds: Partial<Record<ExportWhat, string>>; /** Gives the file's name, or null when the reader cancels. */ onExport: (what: ExportWhat, as: ExportAs) => Promise<string | null> }) {
  const [what, setWhat] = useState<ExportWhat>("notes");
  const [as, setAs] = useState<ExportAs>("pdf");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setSaved(null);
    setError(null);
    try {
      setSaved(await onExport(what, as));
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="export">
      <div className="choices">
        <Views label={t("What to export")} value={what} options={WHAT.filter((w) => holds[w.value])} onChange={(to) => (setWhat(to), setSaved(null))} />
        <Views label={t("Kind of file")} value={as} options={AS} onChange={(to) => (setAs(to), setSaved(null))} />
      </div>
      <p>{holds[what]}</p>
      <button className="btn primary" disabled={saving} onClick={() => void save()}>
        {as === "pdf" ? t("Save as PDF") : t("Save as Markdown")}
      </button>
      {error && (
        <p className="alert" role="alert">
          {said(error)}
        </p>
      )}
      {saved && (
        <div className="saved">
          <p role="status">{t("Saved as “{0}”.", saved)}</p>
          <button className="btn" onClick={() => window.app.outside.showSaved().catch((e: unknown) => setError(message(e)))}>
            {t("Show the file")}
          </button>
        </div>
      )}
    </div>
  );
}
