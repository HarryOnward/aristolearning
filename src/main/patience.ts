/** Gives up on what is waited for when nothing is heard of it for `ms`, however long all of it takes. */
export function patience(ms: number): { signal: AbortSignal; heard: () => void; over: () => void } {
  const control = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const over = () => clearTimeout(timer);
  const heard = () => {
    over();
    timer = setTimeout(() => control.abort(new DOMException("Nothing came in time.", "TimeoutError")), ms);
  };
  heard();
  return { signal: control.signal, heard, over };
}
