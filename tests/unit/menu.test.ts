import { expect, it } from "vitest";
import { menuOf } from "../../src/main/menu";
import { LANGUAGES, speak } from "../../src/shared/i18n";

it("has nothing of Electron's own in the menu of the finished app, and leads to the keys", () => {
  let shown = 0;
  for (const mac of [true, false]) {
    const menu = menuOf({ mac, developing: false, onKeys: () => shown++ });
    expect(JSON.stringify(menu)).not.toMatch(/reload|toggleDevTools|viewMenu/);
    const help = menu.find((m) => m.role === "help")!.submenu as { label: string; click: () => void }[];
    expect(help.map((i) => i.label)).toEqual(["Keyboard Shortcuts"]);
    help[0]!.click();
  }
  expect(shown).toBe(2);
});

it("names every entry in the language of the interface, as Electron would name its own in English", () => {
  type Entry = { role?: string; label?: string; type?: string; submenu?: unknown };
  const entries = (items: unknown): Entry[] => (items as Entry[]).flatMap((i) => [i, ...(i.submenu ? entries(i.submenu) : [])]);
  for (const { value } of LANGUAGES.filter((l) => l.value !== "en")) {
    speak(value);
    for (const mac of [true, false]) expect(entries(menuOf({ mac, developing: false, onKeys: () => {} })).filter((i) => i.type !== "separator" && !i.label)).toEqual([]);
  }
  speak("en");
});
