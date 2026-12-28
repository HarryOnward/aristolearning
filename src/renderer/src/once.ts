/**
 * Asks for each thing once: whoever asks for it again is given the same answer. What could not be had is asked
 * for anew the next time.
 */
export function once<T>(ask: (name: string) => Promise<T>): (name: string) => Promise<T> {
  const asked = new Map<string, Promise<T>>();
  return (name) => {
    let answer = asked.get(name);
    if (!answer) {
      answer = ask(name);
      asked.set(name, answer);
      answer.catch(() => asked.delete(name));
    }
    return answer;
  };
}
