/** The app's few pictures, in one line weight. Each is beside a name or on a button that has one, so none is read out. */
const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d={back ? "M9 2.5L4.5 7 9 11.5" : "M5 2.5L9.5 7 5 11.5"} />
    </svg>
  );
}

export function Plus() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M7 2.5v9M2.5 7h9" />
    </svg>
  );
}

export function Minus() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M2.5 7h9" />
    </svg>
  );
}

/** One for another, as a player goes to another song. */
export function Swap() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" {...line}>
      <path d="M1.75 4.5h1.9c1 0 1.9.5 2.45 1.3l3.3 4.4c.55.8 1.45 1.3 2.45 1.3h2.4M1.75 11.5h1.9c1 0 1.9-.5 2.45-1.3l.4-.55M9 6.35l.4-.55c.55-.8 1.45-1.3 2.45-1.3h2.4M12.25 2.5l2 2-2 2M12.25 9.5l2 2-2 2" />
    </svg>
  );
}

/** Four pictures side by side: all there are. */
export function Grid() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" {...line}>
      <rect x="2.25" y="2.25" width="4.75" height="4.75" rx="1" />
      <rect x="9" y="2.25" width="4.75" height="4.75" rx="1" />
      <rect x="2.25" y="9" width="4.75" height="4.75" rx="1" />
      <rect x="9" y="9" width="4.75" height="4.75" rx="1" />
    </svg>
  );
}

export function More() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.25" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.75" cy="8" r="1.25" />
    </svg>
  );
}

export function Close() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M3 3l8 8M11 3l-8 8" />
    </svg>
  );
}

/** Out to two corners. */
export function Larger() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M8.5 2.5h3v3M11.5 2.5 8 6M5.5 11.5h-3v-3M2.5 11.5 6 8" />
    </svg>
  );
}

/** Back in from them. */
export function Smaller() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M11 6H8V3M8 6l3.75-3.75M3 8h3v3M6 8l-3.75 3.75" />
    </svg>
  );
}

export function Copy() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <rect x="4.75" y="4.75" width="7" height="7" rx="1.25" />
      <path d="M9.25 2.25h-6a1 1 0 0 0-1 1v6" />
    </svg>
  );
}

export function Bin() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M2.5 4h9M5.5 4V2.5h3V4M3.75 4l.6 7.5h5.3l.6-7.5M5.9 6.3v3.2M8.1 6.3v3.2" />
    </svg>
  );
}

export function Lens() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" {...line}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </svg>
  );
}

export function Send() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" {...line} strokeWidth={1.75}>
      <path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" />
    </svg>
  );
}

export function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line} strokeWidth={1.75}>
      <path d="M2 7.5L5.5 11 12 3.5" />
    </svg>
  );
}

/** Days in rows, some of them read on: filled, as the days themselves are. */
export function Days() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      {[1.5, 6.2, 10.9].flatMap((y, row) => [1.5, 6.2, 10.9].map((x, col) => <rect key={`${row}${col}`} x={x} y={y} width="3.6" height="3.6" opacity={[0, 2, 4, 6].includes(3 * row + col) ? 0.35 : undefined} />))}
    </svg>
  );
}

export function Note() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" {...line}>
      <path d="M6 12V3.75L13 2.5v8" />
      <circle cx="4.25" cy="12" r="1.75" />
      <circle cx="11.25" cy="10.5" r="1.75" />
    </svg>
  );
}

export function Play() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M4 2.5v9L11.5 7z" />
    </svg>
  );
}

export function Pause() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" {...line}>
      <path d="M4.5 3v8M9.5 3v8" />
    </svg>
  );
}
