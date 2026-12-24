let held = 0;
const told = new Set<() => void>();
const tell = () => told.forEach((fn) => fn());

/**
 * Silences the background sound until the function returned is called: what the microphone hears would be written down
 * as the reader's words. Whoever listens need know nothing else of it.
 */
export function hold(): () => void {
  let over = false;
  held++;
  tell();
  return () => {
    if (over) return;
    over = true;
    held--;
    tell();
  };
}

export const isHeld = (): boolean => held > 0;

export function onHold(fn: () => void): () => void {
  told.add(fn);
  return () => told.delete(fn);
}
