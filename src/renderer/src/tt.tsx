import { Fragment, type ReactNode } from "react";
import { t } from "../../shared/i18n";

/** What `t` says, where what is filled in may be more than words. */
export const tt = (text: string, ...args: readonly ReactNode[]): ReactNode =>
  t(text, ...args.map((_, i) => `{${i}}`))
    .split(/(\{\d\})/)
    .map((part, i) => <Fragment key={i}>{/^\{\d\}$/.test(part) ? args[Number(part[1])] : part}</Fragment>);
