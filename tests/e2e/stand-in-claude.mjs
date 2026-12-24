#!/usr/bin/env node
// Stands in for the `claude` program in tests: once it is given a question, starts an answer and never finishes it.
import { writeFileSync } from "node:fs";

writeFileSync(process.env.STAND_IN_PID_FILE, String(process.pid));
const line = (o) => process.stdout.write(JSON.stringify(o) + "\n");
line({ type: "system", subtype: "init", session_id: "stand-in" });
process.stdin.once("data", () => {
  line({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  line({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Half an answer" } } });
});
setInterval(() => {}, 1000);
