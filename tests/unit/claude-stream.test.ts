import { describe, expect, it } from "vitest";
import { LineBuffer, parseStreamLine } from "../../src/core/providers/claude-stream";

describe("parseStreamLine", () => {
  it("reads session id from init", () =>
    expect(parseStreamLine('{"type":"system","subtype":"init","session_id":"s1"}')).toEqual([{ type: "init", sessionId: "s1" }]));
  it("splits assistant blocks, ignores thinking", () =>
    expect(
      parseStreamLine(
        JSON.stringify({
          type: "assistant",
          message: {
            content: [
              { type: "thinking", thinking: "x" },
              { type: "text", text: "Hi" },
              { type: "tool_use", name: "Read", input: { file_path: "/a.pdf", pages: "3-5" } },
            ],
          },
        }),
      ),
    ).toEqual([{ type: "text", text: "Hi" }, { type: "read", pages: "3-5", file: "/a.pdf" }]));
  it("reads result with cost", () =>
    expect(parseStreamLine('{"type":"result","is_error":false,"result":"A","total_cost_usd":0.012,"session_id":"s1"}')).toEqual([
      { type: "result", text: "A", isError: false, cost: 0.012, sessionId: "s1" },
    ]));
  it("error result without result text falls back to subtype", () =>
    expect(parseStreamLine('{"type":"result","subtype":"error_during_execution","is_error":true}')[0]).toMatchObject({
      type: "result",
      isError: true,
      text: "error_during_execution",
    }));
  it("ignores garbage and unknown types", () => {
    expect(parseStreamLine("not json")).toEqual([]);
    expect(parseStreamLine('{"type":"user"}')).toEqual([]);
    expect(parseStreamLine("")).toEqual([]);
  });
});

describe("parseStreamLine: writes", () => {
  const use = (name: string, input: object) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
  it("Write and Edit report the file", () => {
    expect(parseStreamLine(use("Write", { file_path: "/a/f1.html", content: "x" }))).toEqual([{ type: "write", file: "/a/f1.html" }]);
    expect(parseStreamLine(use("Edit", { file_path: "/a/f1.html" }))).toEqual([{ type: "write", file: "/a/f1.html" }]);
  });
  it("Read reports the file too, pages as before", () =>
    expect(parseStreamLine(use("Read", { file_path: "/a.pdf", pages: "3-5" }))).toEqual([{ type: "read", pages: "3-5", file: "/a.pdf" }]));
  it("says which lines of a file it was given to read", () =>
    expect(parseStreamLine(JSON.stringify({ type: "user", message: { content: [] }, tool_use_result: { type: "text", file: { filePath: "/a.txt", content: "x", startLine: 3000, numLines: 101 } } }))).toEqual([{ type: "took", file: "/a.txt", from: 3000, lines: 101 }]));
  it("a write with no path is ignored", () => expect(parseStreamLine(use("Write", {}))).toEqual([]));
});

describe("LineBuffer", () => {
  it("joins split chunks", () => {
    const b = new LineBuffer();
    expect(b.push('{"a"')).toEqual([]);
    expect(b.push(':1}\n{"b":2}\n{"c"')).toEqual(['{"a":1}', '{"b":2}']);
    expect(b.flush()).toEqual(['{"c"']);
  });
});

describe("partial messages", () => {
  const event = (e: unknown) => JSON.stringify({ type: "stream_event", event: e, session_id: "s1" });

  it("reports each piece of text as it arrives", () => {
    expect(parseStreamLine(event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "'ll read both" } }))).toEqual([{ type: "delta", text: "'ll read both" }]);
  });

  it("says when its maker has stopped an answer, and nothing where a message ends as it should", () => {
    const ends = (stop_reason: string, stop_details: unknown = null) => event({ type: "message_delta", delta: { stop_reason, stop_sequence: null, stop_details }, usage: { output_tokens: 136 } });
    expect(parseStreamLine(ends("refusal", { type: "refusal", category: "reasoning_extraction", explanation: "This request was blocked." }))).toEqual([{ type: "refused" }]);
    expect(parseStreamLine(ends("end_turn"))).toEqual([]);
  });

  it("reports the start of a block of text", () => {
    expect(parseStreamLine(event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }))).toEqual([{ type: "textStart" }]);
  });

  it("says when a tool is begun, and ignores the pieces of its call and the other stream events", () => {
    expect(parseStreamLine(event({ type: "content_block_start", index: 1, content_block: { type: "tool_use", name: "Read" } }))).toEqual([{ type: "toolStart" }]);
    expect(parseStreamLine(event({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{" } }))).toEqual([]);
    expect(parseStreamLine(event({ type: "message_start", message: {} }))).toEqual([]);
    expect(parseStreamLine(event({ type: "content_block_stop", index: 0 }))).toEqual([]);
    expect(parseStreamLine(JSON.stringify({ type: "stream_event" }))).toEqual([]);
  });
});
