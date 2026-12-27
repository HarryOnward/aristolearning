#!/usr/bin/env node
// Stands in for the `claude` program in tests of the explain page: gives three questions to explain, a listener that has
// nothing to ask, and a check that finds the explanation clear. The check answers only once the test says to go on (a file
// called `go` in STAND_IN_DIR). What it was asked for and how it ended is written into `notes` there, a line each.
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.STAND_IN_DIR;
const note = (o) => appendFileSync(join(dir, "notes"), JSON.stringify(o) + "\n");
if (process.argv[2] === "auth") {
  process.stdout.write('{ "loggedIn": true }\n');
  process.exit(0);
}
const line = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const system = process.argv[process.argv.indexOf("--system-prompt") + 1] ?? "";
const kind = /You are the listener/.test(system) ? "listening" : /You compare what they said with the document/.test(system) ? "checking" : /questions they could ask first/.test(system) ? "starters" : "other";
process.on("SIGTERM", () => {
  note({ stopped: kind });
  process.exit(143);
});
let asked = "";
process.stdin.on("data", (d) => (asked += d));
process.stdin.on("end", async () => {
  note({ began: kind });
  if (kind === "checking") while (!existsSync(join(dir, "go"))) await pause(20);
  const question = /The reader was explaining this: (.+)/.exec(asked)?.[1] ?? "";
  const text = kind === "starters" ? "1. What is it about?\n2. What does it claim?\n3. What does the claim rest on?" : kind === "listening" ? '{"ask": null}' : kind === "checking" ? JSON.stringify({ clear: [question.replace(/\?$/, "")], look_again: [] }) : "An answer.";
  line({ type: "system", subtype: "init", session_id: "stand-in" });
  line({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  line({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
  line({ type: "result", subtype: "success", is_error: false, result: text, session_id: "stand-in", total_cost_usd: 0 });
  note({ done: kind });
  process.exit(0);
});
