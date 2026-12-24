import type { AskRequest, Provider } from "./types";

/** A request that can be stopped from outside. */
export interface Run {
  stop: () => void;
  stopped: boolean;
}

export async function ready(provider: Provider): Promise<void> {
  const availability = await provider.available();
  if (!availability.ok) throw new Error(availability.reason ?? `${provider.name} is not available.`);
}

/** The whole of what a provider writes back. Rejects when it fails, and when it is stopped. */
export function replyOf(provider: Provider, req: AskRequest, run: Run): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    const asked = provider.ask(req, (e) => {
      if (e.type === "text") text += e.delta;
      else if (e.type === "done") resolve(text);
      else if (e.type === "failed") reject(new Error(e.message));
    });
    run.stop = () => {
      asked.stop();
      reject(new Error("Stopped."));
    };
  });
}
