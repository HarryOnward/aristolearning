import { RATE, bed, note, recorded, room } from "./synth.js";
import type { Asked, Answered } from "./maker";

/** Makes sounds away from the page, so that nothing on it waits for them. */
const page = self as unknown as { onmessage: (e: MessageEvent<Asked>) => void; postMessage(m: Answered, give?: Transferable[]): void };

page.onmessage = ({ data: { id, want } }) => {
  try {
    const made = want.kind !== "bed" ? { rate: RATE, ch: want.kind === "room" ? room() : [note(want.name, want.midi, want.tone)] } : want.from ? recorded(want.name, want.from, want.tone) : bed(want.name, want.tone);
    page.postMessage({ id, made }, made.ch.map((x) => x.buffer));
  } catch (e) {
    page.postMessage({ id, wrong: String(e) });
  }
};
