import { t } from "../../../shared/i18n";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import { Close, Pause, Play } from "../icons";
import { Views } from "../Views";
import type { Desk } from "./desk";
import { MIXES, MOODS, MUSIC, NATURE, PIECES, isOn, isReset, isSilent, plays, wordFor, type SoundKind } from "./mixes";
import { WIDTH, HEIGHT, paint } from "./strip";

const TIMES = [
  { value: "0", label: t("Never") },
  { value: "25", label: "25" },
  { value: "50", label: "50" },
  { value: "90", label: t("90 min") },
];
const STEPS: Record<string, number> = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 };
/** Under this a strip is empty: the end of it need not be hit exactly. */
const OFF = 0.03;
const percent = (v: number) => Math.round(v * 100);

/** An arrow key moves by a square and a half, not by a hundredth. */
const byKey = (v: number, set: (v: number) => void) => (e: KeyboardEvent) => {
  const by = STEPS[e.key];
  if (!by) return;
  e.preventDefault();
  set(Math.min(1, Math.max(0, percent(v + by) / 100)));
};

export function SoundPanel({ desk }: { desk: Desk }) {
  const now = useSyncExternalStore(desk.subscribe, () => desk.state);
  const { levels, mood, piece, playing, mixes, gone, problem } = now;
  const silent = isSilent(levels);
  /** The mix that was pressed last, which can then be removed, until anything else is pressed. */
  const [pressed, setPressed] = useState<string | null>(null);
  const its = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (pressed === null) return;
    const elsewhere = (e: PointerEvent) => {
      if (!(e.target instanceof Node && its.current?.contains(e.target))) setPressed(null);
    };
    document.addEventListener("pointerdown", elsewhere, true);
    return () => document.removeEventListener("pointerdown", elsewhere, true);
  }, [pressed]);
  const recording = levels.classical ? PIECES.find((p) => p.id === piece) : undefined;
  const all = [...MIXES.filter((m) => !gone.includes(m.name)), ...mixes];

  return (
    <>
      <div className="sound-top">
        <h2 id="sound-name">{t("Background sound")}</h2>
        <button className="btn" title={t("Every sound off, and as it was at first")} disabled={isReset(now)} onClick={() => desk.reset()}>
          {t("Reset")}
        </button>
        <button className="btn" aria-label={t("Save mix")} title={t("Save this mix")} disabled={silent || all.some((m) => isOn(m, now))} onClick={() => desk.save()}>
          {t("Save")}
        </button>
        <button className="btn icon primary" aria-label={playing ? t("Pause") : t("Play")} title={playing ? t("Pause") : t("Play")} disabled={silent} onClick={() => (playing ? desk.pause() : desk.play())}>
          {playing ? <Pause /> : <Play />}
        </button>
      </div>
      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
      <ul className="mixes" aria-label={t("Mixes")}>
        {all.map((m) => (
          <li key={m.name} ref={pressed === m.name ? its : null}>
            <button
              className="btn"
              aria-pressed={isOn(m, now)}
              onClick={() => {
                desk.put(m);
                setPressed(pressed === m.name ? null : m.name);
              }}
            >
              {m.name}
            </button>
            {pressed === m.name && (
              <button
                className="gone"
                aria-label={t("Remove {0}", m.name)}
                title={t("Remove this mix")}
                onClick={(e) => {
                  // The keyboard stays in the panel when what it was on goes.
                  e.currentTarget.closest<HTMLElement>("[role=dialog]")?.focus();
                  desk.remove(m);
                  setPressed(null);
                }}
              >
                <Close />
              </button>
            )}
          </li>
        ))}
      </ul>
      {NATURE.map((s) => (
        <Row key={s.id} sound={s} desk={desk} />
      ))}
      <div className="sound-music">
        <h3>{t("Music")}</h3>
        <p role="status" title={recording?.player}>
          {recording?.name ?? MOODS.find((m) => m.id === mood)!.name}
        </p>
        <button className="btn" title={recording ? t("Go to another piece") : t("Go to another key")} disabled={!recording && !plays(levels)} onClick={() => desk.shift()}>
          {t("Shift")}
        </button>
      </div>
      {MUSIC.map((s) => (
        <Row key={s.id} sound={s} desk={desk} />
      ))}
      <div className="sound-foot">
        <Left ends={now.ends} timeUp={now.timeUp} />
        <Views label={t("Stop after")} value={String(now.minutes)} options={TIMES} onChange={(m) => desk.stopAfter(Number(m))} />
      </div>
    </>
  );
}

/** What the switch beside it is for, or, once it has been set, how long it still plays. */
function Left({ ends, timeUp }: { ends: number | null; timeUp: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!ends) return;
    const each = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(each);
  }, [ends]);
  return <p role="status">{ends ? t("{0} min left", Math.max(1, Math.ceil((ends - Date.now()) / 60_000))) : timeUp ? t("Time is up") : t("Stop after")}</p>;
}

/** One sound: a strip of squares that is as full as it is loud, and, while it is on, what it is like. */
function Row({ sound, desk }: { sound: SoundKind; desk: Desk }) {
  const { id, name, colour, words } = sound;
  const { levels, tones, playing } = useSyncExternalStore(desk.subscribe, () => desk.state);
  const v = levels[id];
  const tone = tones[id];
  const canvas = useRef<HTMLCanvasElement>(null);
  /** How strongly it was last seen to sound; it rises quickly and falls slowly. */
  const glow = useRef(0);

  useEffect(() => {
    const pen = canvas.current!.getContext("2d");
    if (!pen) return;
    const dpr = Math.max(2, devicePixelRatio);
    canvas.current!.width = WIDTH * dpr;
    canvas.current!.height = HEIGHT * dpr;
    pen.scale(dpr, dpr);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const samples = new Float32Array(1024);
    let frame = 0;
    const draw = (t: number) => {
      const heard = desk.heard(id, samples);
      glow.current += (heard - glow.current) * (heard > glow.current ? 0.45 : 0.07);
      paint(pen, { id, colour, level: v, glow: glow.current, waits: desk.waits(id), still, t });
      if ((v > 0 && playing) || glow.current > 0.01) frame = requestAnimationFrame(draw);
    };
    draw(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [desk, id, colour, v, playing]);

  const turn = (to: number) => desk.set(id, to < OFF ? 0 : to);
  const like = (to: number) => desk.tone(id, to);
  return (
    <div className="sound-row" data-on={v > 0 || undefined} style={{ "--c": colour, "--at": tone } as CSSProperties}>
      <span>{name}</span>
      <div className="strip">
        <canvas ref={canvas} />
        <input type="range" min="0" max="1" step="0.01" aria-label={name} aria-valuetext={v ? t("{0} percent", percent(v)) : t("off")} value={v} onChange={(e) => turn(Number(e.target.value))} onKeyDown={byKey(v, turn)} />
      </div>
      {v > 0 && (
        <div className="tone">
          <b>{wordFor(sound, tone)}</b>
          <i />
          <input type="range" min="0" max="1" step="0.01" aria-label={t("{0}, from {1} to {2}", name, words[0].toLowerCase(), words[2].toLowerCase())} aria-valuetext={wordFor(sound, tone)} value={tone} onChange={(e) => like(Number(e.target.value))} onKeyDown={byKey(tone, like)} />
        </div>
      )}
    </div>
  );
}
