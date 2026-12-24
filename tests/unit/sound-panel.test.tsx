// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Desk } from "../../src/renderer/src/sound/desk";
import { MOODS, PIECES, SILENT, START } from "../../src/renderer/src/sound/mixes";
import type { Maker } from "../../src/renderer/src/sound/maker";
import { SoundButton } from "../../src/renderer/src/sound/SoundButton";
import { FakeContext, FakeRecording } from "./helpers/fake-audio";

let desk: Desk;
const make = () => {
  const sound = async () => ({ rate: 44100, ch: [new Float32Array(8)] });
  const maker: Maker = { bed: sound, note: sound, room: sound };
  return new Desk({ context: () => new FakeContext() as unknown as AudioContext, maker: () => maker, recording: () => new FakeRecording() as unknown as HTMLAudioElement });
};
const button = () => screen.getByRole("button", { name: /^Background sound/ });
const panel = () => screen.getByRole("dialog", { name: "Background sound" });
const strip = (name: string) => within(panel()).getByRole<HTMLInputElement>("slider", { name });
const press = (name: string | RegExp) => userEvent.click(within(panel()).getByRole("button", { name }));

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  desk = make();
});
afterEach(() => {
  cleanup();
  desk.close();
  vi.restoreAllMocks();
});

describe("the background sound panel", () => {
  it("opens from its button, and closes with Escape, with a press outside, and with the button, giving the focus back", async () => {
    render(<><SoundButton desk={desk} /><p>The page</p></>);
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(button());
    expect(panel().contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button());
    await userEvent.click(button());
    await userEvent.click(screen.getByText("The page"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(button());
    await userEvent.click(button());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps an Escape that closes it from whatever else listens for one", async () => {
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    await userEvent.keyboard("{Escape}");
    window.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
  });

  it("turns a sound up, says so on the button, and goes on when the panel is closed", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    fireEvent.change(strip("Rain"), { target: { value: "0.5" } });
    expect(desk.state.levels.rain).toBe(0.5);
    await userEvent.keyboard("{Escape}");
    expect(desk.state.playing).toBe(true);
    expect(button().getAttribute("aria-label")).toBe("Background sound, playing");
  });

  it("moves a strip by a square or so with an arrow key", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    fireEvent.keyDown(strip("Rain"), { key: "ArrowRight" });
    fireEvent.keyDown(strip("Rain"), { key: "ArrowRight" });
    expect(desk.state.levels.rain).toBeCloseTo(0.1);
    fireEvent.keyDown(strip("Rain"), { key: "ArrowLeft" });
    fireEvent.keyDown(strip("Rain"), { key: "ArrowLeft" });
    expect(desk.state.levels.rain).toBe(0);
  });

  it("offers what a sound is like only while it is on", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    const like = { name: "Guitar, from nylon to electric" };
    expect(within(panel()).queryByRole("slider", like)).toBeNull();
    fireEvent.change(strip("Guitar"), { target: { value: "0.5" } });
    const tone = within(panel()).getByRole("slider", like);
    fireEvent.change(tone, { target: { value: "1" } });
    expect(tone.getAttribute("aria-valuetext")).toBe("Electric");
    expect(desk.state.tones.guitar).toBe(1);
  });

  it("puts on a mix, keeps the reader's own, and lets go of it", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    const save = () => within(panel()).getByRole<HTMLButtonElement>("button", { name: "Save mix" });
    expect(save().disabled).toBe(true);
    await press("Rainy window");
    expect(within(panel()).getByRole("button", { name: "Rainy window" }).getAttribute("aria-pressed")).toBe("true");
    expect(save().disabled).toBe(true);
    fireEvent.change(strip("Wind"), { target: { value: "0.2" } });
    await press("Save mix");
    expect(save().disabled).toBe(true);
    await press("Rain, piano and wind");
    await press("Remove Rain, piano and wind");
    expect(within(panel()).queryByRole("button", { name: "Rain, piano and wind" })).toBeNull();
  });

  it("offers to remove a mix only once it is pressed, and no more when anything else in the panel is", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    const crosses = () => within(panel()).queryAllByRole("button", { name: /^Remove/ }).map((b) => b.getAttribute("aria-label"));
    expect(crosses()).toEqual([]);
    await press("Trio");
    expect(crosses()).toEqual(["Remove Trio"]);
    await press("Fireside");
    expect(crosses()).toEqual(["Remove Fireside"]);
    for (const other of [() => userEvent.click(within(panel()).getByText("Music")), () => userEvent.click(strip("Wind")), () => press("Shift"), () => press("Trio")]) {
      await press("Trio");
      expect(crosses()).toEqual(["Remove Trio"]);
      await other();
      expect(crosses()).toEqual([]);
    }
    // Nor is it there for a mix that is on when the panel is opened.
    await press("Trio");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(button());
    expect(within(panel()).getByRole("button", { name: "Trio" }).getAttribute("aria-pressed")).toBe("true");
    expect(crosses()).toEqual([]);
  });

  it("lets go of the app's own mixes too, for good", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    await press("Trio");
    await press("Remove Trio");
    expect(within(panel()).queryByRole("button", { name: "Trio" })).toBeNull();
    // What is playing goes on: only its name has gone, so it can be saved again.
    expect(desk.state.levels.cello).toBeGreaterThan(0);
    expect(within(panel()).getByRole<HTMLButtonElement>("button", { name: "Save mix" }).disabled).toBe(false);
    // Escape still closes the panel, though what was pressed is no longer there.
    expect(panel().contains(document.activeElement)).toBe(true);
    expect(make().state.gone).toEqual(["Trio"]);
  });

  it("is reset at a press: silent, with every sound as it was to begin with, and the mixes left alone", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    const reset = () => within(panel()).getByRole<HTMLButtonElement>("button", { name: "Reset" });
    expect(reset().disabled).toBe(true);
    await press("After dark");
    fireEvent.change(strip("Wind"), { target: { value: "0.4" } });
    await press("Save mix");
    await press("Reset");
    expect(desk.state).toMatchObject({ levels: SILENT, tones: START, mood: MOODS[0]!.id, piece: PIECES[0]!.id, playing: false });
    expect(desk.state.mixes).toHaveLength(1);
    expect(reset().disabled).toBe(true);
    // A sound that is off but not as it was to begin with is something to reset too.
    fireEvent.change(strip("Rain"), { target: { value: "0.4" } });
    fireEvent.change(within(panel()).getByRole("slider", { name: "Rain, from drizzle to downpour" }), { target: { value: "1" } });
    fireEvent.change(strip("Rain"), { target: { value: "0" } });
    expect(reset().disabled).toBe(false);
  });

  it("names the key or the piece, and shifts it", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    expect(within(panel()).getByRole<HTMLButtonElement>("button", { name: "Shift" }).disabled).toBe(true);
    await press("Trio");
    await press("Shift");
    expect(within(panel()).getByText("Night in A minor")).toBeTruthy();
    fireEvent.change(strip("Classical"), { target: { value: "0.5" } });
    expect(within(panel()).getByText("Bach, Goldberg aria").title).toBe("Kimiko Ishizaka, piano");
  });

  it("stops after a time, and says how long is left", async () => {
    render(<SoundButton desk={desk} />);
    await userEvent.click(button());
    await userEvent.click(within(panel()).getByRole("button", { name: "25" }));
    await press("Fireside");
    expect(within(panel()).getByText("25 min left")).toBeTruthy();
    await press("Pause");
    expect(desk.state.playing).toBe(false);
  });
});
