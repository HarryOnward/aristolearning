import { t } from "../../shared/i18n";
import { useEffect, useState } from "react";
import type { Update } from "../../shared/api";

/** That there is a newer version, once there is one: a line in the library's corner, which waits until the reader has time for it. */
export function NewVersion() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void window.app.updates.state().then((u) => live && u && setUpdate(u), () => {});
    const off = window.app.updates.onChange(setUpdate);
    return () => {
      live = false;
      off();
    };
  }, []);
  if (!update) return null;
  return (
    <p className="painting-name new-version" role="status">
      {failed ? t("That did not work. Quit the app and open it again.") : update.how === "restart" ? t("Version {0} is ready.", update.version) : t("Version {0} is out.", update.version)}
      {!failed && <button onClick={() => window.app.updates.get().catch(() => setFailed(true))}>{update.how === "restart" ? t("Restart") : t("Download")}</button>}
    </p>
  );
}
