import type { MenuItemConstructorOptions } from "electron";
import { language, t } from "../shared/i18n";

const line = { type: "separator" } as const;
/** Electron names its own menus in English whatever the app is in, so in any other language every entry is named here. */
const theirs = (mac: boolean): Partial<Record<"appMenu" | "fileMenu" | "editMenu" | "windowMenu", MenuItemConstructorOptions>> =>
  language() === "en"
    ? {}
    : {
        appMenu: { label: "Aristolearning", submenu: [{ role: "about", label: t("About Aristolearning") }, line, { role: "services", label: t("Services") }, line, { role: "hide", label: t("Hide Aristolearning") }, { role: "hideOthers", label: t("Hide Others") }, { role: "unhide", label: t("Show All") }, line, { role: "quit", label: t("Quit Aristolearning") }] },
        fileMenu: { label: t("File"), submenu: [{ role: "close", label: t("Close Window") }] },
        editMenu: { label: t("Edit"), submenu: [{ role: "undo", label: t("Undo") }, { role: "redo", label: t("Redo") }, line, { role: "cut", label: t("Cut") }, { role: "copy", label: t("Copy") }, { role: "paste", label: t("Paste") }, { role: "selectAll", label: t("Select All") }] },
        windowMenu: { label: t("Window"), submenu: [{ role: "minimize", label: t("Minimize") }, { role: "zoom", label: t("Zoom") }, ...(mac ? [line, { role: "front" as const, label: t("Bring All to Front") }] : [{ role: "close" as const, label: t("Close") }])] },
      };

/**
 * The app's own menu in place of the one Electron gives, whose Help leads to Electron's pages and whose View reloads
 * the window. What is done with the keyboard is done by the window itself; the menu only leads to the list of it.
 */
export function menuOf({ mac, developing, onKeys }: { mac: boolean; developing: boolean; onKeys: () => void }): MenuItemConstructorOptions[] {
  const { appMenu, fileMenu, editMenu, windowMenu } = theirs(mac);
  const named = (label: string) => (language() === "en" ? {} : { label });
  return [
    ...(mac ? [appMenu ?? { role: "appMenu" as const }] : []),
    ...(mac ? [fileMenu ?? { role: "fileMenu" as const }] : [{ label: t("File"), submenu: [{ role: "quit" as const, ...named(t("Quit")) }] }]),
    editMenu ?? { role: "editMenu" },
    { label: t("View"), submenu: [...(developing ? [{ role: "reload" as const }, { role: "toggleDevTools" as const }, { type: "separator" as const }] : []), { role: "togglefullscreen", ...named(t("Toggle Full Screen")) }] },
    windowMenu ?? { role: "windowMenu" },
    { role: "help", ...named(t("Help")), submenu: [{ label: t("Keyboard Shortcuts"), accelerator: "CmdOrCtrl+/", click: onKeys }] },
  ];
}
