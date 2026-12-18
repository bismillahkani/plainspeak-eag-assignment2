// Try the real Gemini API from the terminal, with the exact same schema,
// validation and retry loop the extension uses.
//
//   cp .env.example .env      # then put your key in .env (never commit it)
//   node --env-file=.env scripts/try-live.mjs [--demo] [path/to/page.html]
//
// --demo breaks the first reply on purpose so you can watch the retry.

import { readFileSync } from "node:fs";
import { handleExplain } from "../src/lib/explain.js";

const args = process.argv.slice(2);
const demo = args.includes("--demo");
const file = args.find((a) => !a.startsWith("--")) || new URL("../demo/sample-article.html", import.meta.url);
const html = readFileSync(file, "utf8");
const pageText = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");

const settings = {
  apiKey: process.env.GEMINI_API_KEY,
  model: process.env.GEMINI_MODEL,
  demoForceRetry: demo,
};
if (!settings.apiKey) {
  console.error("Set GEMINI_API_KEY in .env first (see .env.example).");
  process.exit(1);
}

await handleExplain({
  pageText,
  settings,
  send(msg) {
    if (msg.type === "progress") {
      const e = msg.event;
      if (e.type === "calling") console.log(`\n⏳ Attempt ${e.attempt}/${e.totalAttempts}: asking Gemini…`);
      if (e.type === "passed") console.log(`✅ Attempt ${e.attempt}: valid`);
      if (e.type === "failed") console.log(`⚠️  Attempt ${e.attempt} failed validation:\n  - ${e.errors.join("\n  - ")}`);
      if (e.type === "gave_up") console.log(`❌ Gave up after ${e.totalAttempts} attempts.`);
    } else if (msg.type === "result" && msg.result.ok) {
      console.log("\n" + JSON.stringify(msg.result.value, null, 2));
    } else if (msg.type === "error") {
      console.error("❌", msg.message);
      process.exitCode = 1;
    }
  },
});
