export type StreamEvent =
  | { type: "init"; sessionId: string }
  | { type: "text"; text: string }
  /** With --include-partial-messages: a block of text begins, then arrives piece by piece; the whole block still follows as "text". */
  | { type: "textStart" }
  /** It thinks before it writes. What it thinks is not told. */
  | { type: "thinks" }
  | { type: "delta"; text: string }
  /** With the same option: it begins to use a tool. */
  | { type: "toolStart" }
  /** Its maker stopped what it was writing. The program has it begin again, in the same run. */
  | { type: "refused" }
  /** It could not reach its maker, and will try again; `attempt` counts from 1. */
  | { type: "retry"; attempt: number }
  | { type: "read"; pages: string | null; file: string | null; /** The line it begins at, in a file read in parts. */ line?: number }
  /** The lines of a file it was given when it asked for them. */
  | { type: "took"; file: string; from: number; lines: number }
  | { type: "write"; file: string }
  | { type: "result"; text: string; isError: boolean; cost: number | null; sessionId: string | null };

/** One line of `claude -p --output-format stream-json` → the events the panel cares about. */
export function parseStreamLine(line: string): StreamEvent[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  let ev: any;
  try {
    ev = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!ev || typeof ev !== "object") return [];
  if (ev.type === "system" && ev.subtype === "init" && typeof ev.session_id === "string") {
    return [{ type: "init", sessionId: ev.session_id }];
  }
  if (ev.type === "system" && ev.subtype === "api_retry") return [{ type: "retry", attempt: Number(ev.attempt) || 1 }];
  if (ev.type === "stream_event") {
    const e = ev.event;
    if (e?.type === "content_block_start" && e.content_block?.type === "thinking") return [{ type: "thinks" }];
    if (e?.type === "content_block_start" && e.content_block?.type === "text") return [{ type: "textStart" }];
    if (e?.type === "content_block_start" && e.content_block?.type === "tool_use") return [{ type: "toolStart" }];
    if (e?.type === "message_delta" && e.delta?.stop_reason === "refusal") return [{ type: "refused" }];
    if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && typeof e.delta.text === "string") return [{ type: "delta", text: e.delta.text }];
    return [];
  }
  if (ev.type === "user") {
    const f = ev.tool_use_result?.file;
    return typeof f?.filePath === "string" && f.startLine > 0 && f.numLines > 0 ? [{ type: "took", file: f.filePath, from: f.startLine, lines: f.numLines }] : [];
  }
  // What the program itself has to say (that it is signed out, that there is no connection) comes as a message too, and then again as the result.
  if (ev.type === "assistant" && ev.message?.model !== "<synthetic>") {
    const content = Array.isArray(ev.message?.content) ? ev.message.content : [];
    const out: StreamEvent[] = [];
    for (const b of content) {
      if (b?.type === "text" && typeof b.text === "string") out.push({ type: "text", text: b.text });
      else if (b?.type === "tool_use" && b.name === "Read") {
        const pages = b.input?.pages;
        const file = typeof b.input?.file_path === "string" ? b.input.file_path : null;
        const from = Number(b.input?.offset);
        out.push({ type: "read", pages: pages == null ? null : String(pages), file, ...(from > 0 ? { line: from } : {}) });
      } else if (b?.type === "tool_use" && (b.name === "Write" || b.name === "Edit") && typeof b.input?.file_path === "string") {
        out.push({ type: "write", file: b.input.file_path });
      }
    }
    return out;
  }
  if (ev.type === "result") {
    const errors = Array.isArray(ev.errors) && ev.errors.length ? ev.errors.join("; ") : null;
    const text = typeof ev.result === "string" ? ev.result : (errors ?? String(ev.subtype ?? "error"));
    return [
      {
        type: "result",
        text,
        isError: ev.is_error === true,
        cost: typeof ev.total_cost_usd === "number" ? ev.total_cost_usd : null,
        sessionId: typeof ev.session_id === "string" ? ev.session_id : null,
      },
    ];
  }
  return [];
}

/** Splits a byte stream into complete lines. */
export class LineBuffer {
  private rest = "";

  push(chunk: string): string[] {
    const parts = (this.rest + chunk).split("\n");
    this.rest = parts.pop() ?? "";
    return parts;
  }

  flush(): string[] {
    const r = this.rest;
    this.rest = "";
    return r ? [r] : [];
  }
}
