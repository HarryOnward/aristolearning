#!/usr/bin/env node
// Stands in for the `claude` program in tests of the translation: answers a page in the app's form, a block for each
// line of it, and after the first three waits until the test says to go on (a file called `go` in STAND_IN_DIR). What it
// was asked for and how it ended is written into `notes` there, a line each. Each marker goes out cut in two.
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.STAND_IN_DIR;
const note = (o) => appendFileSync(join(dir, "notes"), JSON.stringify(o) + "\n");
if (process.argv[2] === "auth") {
  process.stdout.write('{ "loggedIn": true }\n');
  process.exit(0);
}
const line = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const say = (text) => line({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let asked = "";
let page = 0;
let language = "";
process.on("SIGTERM", () => {
  note({ stopped: page, language });
  process.exit(143);
});
process.stdin.on("data", (d) => (asked += d));
process.stdin.on("end", async () => {
  language = /^Translate this page into (.+?)\.$/m.exec(asked)?.[1] ?? "";
  page = Number(/This is its page (\d+)\./.exec(asked)?.[1]);
  const lines = (/\nThe page:\n"""\n([\s\S]*?)\n"""/.exec(asked)?.[1] ?? "").split("\n").filter((l) => l.trim());
  note({ began: page, language });
  line({ type: "system", subtype: "init", session_id: "stand-in" });
  line({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } });
  let whole = "";
  for (const [n, l] of lines.entries()) {
    if (n === 3) while (!existsSync(join(dir, "go"))) await pause(20);
    const words = l.trim().split(/\s+/);
    const block = `@@ p | ${words.slice(0, 5).join(" ")} | ${words.slice(-4).join(" ")}\n[${language}, page ${page}] ${l.trim()}\n\n`;
    say(block.slice(0, 9));
    say(block.slice(9));
    whole += block;
    await pause(2);
  }
  line({ type: "result", subtype: "success", is_error: false, result: whole, session_id: "stand-in", total_cost_usd: 0 });
  note({ done: page, language });
  process.exit(0);
});
