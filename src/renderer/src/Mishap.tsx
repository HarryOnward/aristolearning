import { t } from "../../shared/i18n";
import { Component, type ReactNode } from "react";

/** Without it a mistake in drawing one screen would leave the whole window blank, with no way back. */
export class Mishap extends Component<{ children: ReactNode; onBack: () => void }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError = (error: Error) => ({ error });
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="mishap" role="alert">
        <h1>{t("This could not be shown")}</h1>
        <p>{t("Nothing was lost: what you have kept is in your library folder. ({0})", error.message)}</p>
        <button className="btn primary" onClick={this.props.onBack}>
          {t("Back to the library")}
        </button>
      </div>
    );
  }
}
