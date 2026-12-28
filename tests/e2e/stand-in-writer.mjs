#!/usr/bin/env node
// Stands in for the `claude` program in tests of the wrap-up: writes the text that lies in `reply` in STAND_IN_DIR, a few
// letters at a time. How many of its paragraphs it may write is in the file `go` there, which the test raises as it goes
// on: none until there is one. How each asking began and ended is written into `notes` there, a line each. Whatever else
// it is asked it answers with a word.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.STAND_IN_DIR;
const note = (how) => appendFileSync(join(dir, "notes"), `${how}\n`);
if (process.argv[2] === "auth") {
  process.stdout.write('{ "loggedIn": true }\n');
  process.exit(0);
}
const line = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const say = (text) => line({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const allowed = () => {
  try {
    return Number(readFileSync(join(dir, "go"), "utf8")) || 0;
  } catch {
    return 0;
  }
};
const wrapping = (process.argv[process.argv.indexOf("--system-prompt") + 1] ?? "").includes("Write up what those questions and answers come to");
process.on("SIGTERM", () => {
  if (wrapping) note("stopped");
  process.exit(143);
});
process.stdin.resume();
process.stdin.on("end", async () => {
  if (wrapping) note("began");
  line({ type: "system", subtype: "init", session_id: "stand-in" });
  line({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  const paragraphs = wrapping ? readFileSync(join(dir, "reply"), "utf8").trim().split(/\n\s*\n/) : ["Yes."];
  for (const [n, paragraph] of paragraphs.entries()) {
    if (wrapping) while (allowed() <= n) await pause(20);
    for (const piece of `${n > 0 ? "\n\n" : ""}${paragraph}`.match(/[\s\S]{1,9}/g)) {
      say(piece);
      await pause(1);
    }
    // The blank line after it, which says that it is finished, comes with it; the last one is finished with the whole.
    if (n < paragraphs.length - 1) say("\n\n");
  }
  line({ type: "result", subtype: "success", is_error: false, result: paragraphs.join("\n\n"), session_id: "stand-in", total_cost_usd: 0 });
  if (wrapping) note("done");
  process.exit(0);
});
