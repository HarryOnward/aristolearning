// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Desk } from "../../src/renderer/src/sound/desk";
import type { Maker } from "../../src/renderer/src/sound/maker";
import { onto, outline, shapeOf } from "../../src/renderer/src/sound/pour";
import { SoundButton } from "../../src/renderer/src/sound/SoundButton";
import { FakeContext, FakeRecording } from "./helpers/fake-audio";

const PANEL = { left: 20, top: 100, width: 340, height: 530 };
const NOTE = { left: 20, top: 638, width: 30, height: 30 };
const rows = Array.from({ length: 25 }, (_, i) => i / 24);

describe("the shape of the panel as it is poured into its button", () => {
  it("is the panel itself at first", () => {
    const at = shapeOf(PANEL, NOTE, 0);
    for (const v of rows) expect(at(v)).toEqual({ left: 20, right: 360, y: 100 + v * 530 });
  });

  it("is all inside the button at last", () => {
    const at = shapeOf(PANEL, NOTE, 1);
    for (const v of rows) {
      const { left, right, y } = at(v);
      expect(left).toBeGreaterThanOrEqual(20);
      expect(right).toBeLessThanOrEqual(50);
      expect(y).toBeGreaterThan(638);
      expect(y).toBeLessThan(668);
    }
  });

  it("is narrow at the foot first, while the head has hardly moved", () => {
    const at = shapeOf(PANEL, NOTE, 0.35);
    expect(at(1).right - at(1).left).toBeLessThan(100);
    expect(at(0).right - at(0).left).toBeGreaterThan(320);
    expect(at(0).y).toBeLessThan(170);
  });

  it("never turns back on its way, and its edge never jumps", () => {
    for (let p = 0; p < 1; p += 0.01) {
      const [now, next] = [shapeOf(PANEL, NOTE, p), shapeOf(PANEL, NOTE, p + 0.01)];
      for (const v of rows) {
        expect(next(v).y).toBeGreaterThanOrEqual(now(v).y);
        expect(next(v).right).toBeLessThanOrEqual(now(v).right + 1e-9);
        expect(next(v).y - now(v).y).toBeLessThan(25);
      }
    }
  });
});

it("draws the panel's own outline around it at first, and none once it is all in the button", () => {
  const xy = (path: string) => path.match(/-?[\d.]+/g)!.map(Number);
  const first = xy(outline(shapeOf(PANEL, NOTE, 0), PANEL.height));
  const [xs, ys] = [first.filter((_, i) => i % 2 === 0), first.filter((_, i) => i % 2 === 1)];
  expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([20, 360, 100, 630]);
  expect(outline(shapeOf(PANEL, NOTE, 1), PANEL.height)).toBe("");
});

it("lays a strip's four corners exactly where they are wanted", () => {
  const [a, b] = [{ left: 30, right: 230, y: 400 }, { left: 34, right: 130, y: 418 }];
  const m = onto(340, 23, a, b).match(/-?[\d.]+(e-?\d+)?/g)!.slice(1).map(Number); // (after the 3 of "matrix3d")
  const put = (x: number, y: number) => {
    const w = m[3]! * x + m[7]! * y + m[15]!;
    return [(m[0]! * x + m[4]! * y + m[12]!) / w, (m[1]! * x + m[5]! * y + m[13]!) / w];
  };
  for (const [from, to] of [[[0, 0], [30, 400]], [[340, 0], [230, 400]], [[0, 23], [34, 418]], [[340, 23], [130, 418]]] as const) {
    const [x, y] = put(from[0], from[1]);
    expect(x).toBeCloseTo(to[0], 3);
    expect(y).toBeCloseTo(to[1], 3);
  }
});

describe("closing the panel", () => {
  let desk: Desk;
  let frames: ((t: number) => void)[];
  let now: number;
  const run = (ms: number) => {
    for (const end = now + ms; now < end; ) {
      now += 16;
      frames.splice(0).forEach((f) => f(now));
    }
  };
  const button = () => screen.getByRole("button", { name: /^Background sound/ });
  const poured = () => document.querySelector(".sound-pour");
  let still = false;

  beforeEach(() => {
    localStorage.clear();
    [frames, now, still] = [[], 1000, false];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.stubGlobal("requestAnimationFrame", (f: (t: number) => void) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener() {}, removeEventListener() {} }));
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const { left, top, width, height } = this.matches(".sound") ? PANEL : NOTE;
      return new DOMRect(left, top, width, height);
    });
    const sound = async () => ({ rate: 44100, ch: [new Float32Array(8)] });
    const maker: Maker = { bed: sound, note: sound, room: sound };
    desk = new Desk({ context: () => new FakeContext() as unknown as AudioContext, maker: () => maker, recording: () => new FakeRecording() as unknown as HTMLAudioElement });
  });
  afterEach(() => {
    cleanup();
    desk.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Opens the panel, and waits until it is there. */
  const opened = () => {
    fireEvent.click(button());
    run(800);
    return screen.getByRole("dialog");
  };

  it("opens out of the button: its picture comes up first, and the panel is seen when that is there", () => {
    render(<SoundButton desk={desk} />);
    fireEvent.click(button());
    const panel = screen.getByRole("dialog");
    expect(panel.contains(document.activeElement)).toBe(true); // It can be used at once.
    expect(panel.style.opacity).toBe("0");
    expect(poured()).not.toBeNull();
    run(800);
    expect(poured()).toBeNull();
    expect(panel.style.opacity).toBe("");
  });

  it("takes the panel away at once, and leaves only a picture of it to be poured into the button", () => {
    render(<SoundButton desk={desk} />);
    opened();
    fireEvent.click(button());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(poured()!.getAttribute("aria-hidden")).toBe("true");
    expect(poured()!.querySelectorAll("[id], [role], [tabindex]")).toHaveLength(0);
    run(200);
    expect(poured()).not.toBeNull();
    run(600);
    expect(poured()).toBeNull();
  });

  it("comes back up when the button is pressed on the way, and is then the panel again", () => {
    render(<SoundButton desk={desk} />);
    opened();
    fireEvent.click(button());
    run(200);
    fireEvent.click(button());
    const panel = screen.getByRole("dialog");
    expect(document.querySelectorAll(".sound-pour")).toHaveLength(1);
    expect(panel.style.opacity).toBe("0");
    run(800);
    expect(poured()).toBeNull();
    expect(panel.style.opacity).toBe("");
  });

  it("can be sent down again while it comes up", () => {
    render(<SoundButton desk={desk} />);
    fireEvent.click(button());
    run(200);
    fireEvent.click(button());
    expect(document.querySelectorAll(".sound-pour")).toHaveLength(1);
    run(900);
    expect(poured()).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is simply there, and simply gone, for a reader who asked for less motion", () => {
    still = true;
    render(<SoundButton desk={desk} />);
    fireEvent.click(button());
    expect(poured()).toBeNull();
    expect(screen.getByRole("dialog").style.opacity).toBe("");
    fireEvent.click(button());
    expect(poured()).toBeNull();
  });

  it("leaves nothing behind when the button itself goes", () => {
    const { unmount } = render(<SoundButton desk={desk} />);
    fireEvent.click(button());
    unmount();
    expect(poured()).toBeNull();
  });
});
