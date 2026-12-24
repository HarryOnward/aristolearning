import { EventEmitter } from "node:events";
import { vi } from "vitest";

export class FakeChild extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  /** What it was sent on its standard input, once that was closed. */
  sent: string | null = null;
  stdin = Object.assign(new EventEmitter(), { end: (text: string) => void (this.sent = text) });
  kill = vi.fn();
  out(s: string): void {
    this.stdout.emit("data", Buffer.from(s));
  }
  close(code: number | null): void {
    this.emit("close", code);
  }
}

export const line = (o: unknown): string => JSON.stringify(o) + "\n";
export const INIT = (sid = "s1") => line({ type: "system", subtype: "init", session_id: sid });
export const TEXT = (t: string) => line({ type: "assistant", message: { content: [{ type: "text", text: t }] } });
/** With --include-partial-messages the CLI also reports a text block starting and each piece of it. Shapes observed from CLI 2.1.282. */
export const TEXT_START = () => line({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
export const DELTA = (t: string) => line({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } } });
/** It begins to use a tool. Shape observed from CLI 2.1.282. */
export const TOOL_START = () => line({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "Read", input: {} } } });
export const RESULT = (text: string, sid = "s1", cost = 0.01, isError = false) =>
  line({ type: "result", is_error: isError, result: text, total_cost_usd: cost, session_id: sid });
