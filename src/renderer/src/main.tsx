import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { speak, tagOf } from "../../shared/i18n";
import { keptLook, wear } from "./look";
import { startWhole } from "./whole";
import "./tokens.css";

// On a Mac the bar runs to the top of the window, under the window's own buttons (see `titleBarStyle` in the main process).
if (navigator.userAgent.includes("Macintosh")) document.documentElement.dataset["mac"] = "";

wear(keptLook());
startWhole();

// Whatever is written is written once, as its file is loaded: so the language is known before any of them is.
const { now } = await window.app.language.get();
speak(now);
document.documentElement.lang = tagOf(now);
const { App } = await import("./App");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
