// Baseline benchmark: run the same task set on two Gemini models with the
// exact prompt, schema, validation and retry-once loop the extension uses.
//
//   node --env-file=.env scripts/benchmark.mjs [modelA] [modelB]
//
// Writes results/benchmark.json (every attempt) and results/RESULTS.md (table).

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { TERMS_SCHEMA, validateTermsReply } from "../src/lib/schema.js";
import { runWithValidation } from "../src/lib/agent.js";
import { makeGeminiCaller } from "../src/lib/gemini.js";
import { SYSTEM_INSTRUCTION, buildPrompt, preparePageText } from "../src/lib/prompt.js";

// Standard paid-tier prices in USD per 1M tokens (output includes thinking tokens),
// from https://ai.google.dev/gemini-api/docs/pricing on 2026-12-19.
const PRICES = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.6-flash": { input: 0.75, output: 3.75 }, // rises to $1.50 / $7.50 on 2027-01-01
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
};

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) { console.error("Set GEMINI_API_KEY in .env first (see .env.example)."); process.exit(1); }
const models = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (models.length === 0) models.push("gemini-3.5-flash-lite", "gemini-3.6-flash");
const tasks = JSON.parse(readFileSync(new URL("../bench/tasks.json", import.meta.url), "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Transient API errors (503 overloaded, 429) are retried by the harness and are
// not counted against the model; validation failures are the model's.
async function withApiRetry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i < 4 && /error (429|500|503)/.test(e.message)) { await sleep(3000 * 2 ** i); continue; }
      throw e;
    }
  }
}

const tokensOf = (u) => ({
  input: u?.promptTokenCount ?? 0,
  output: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
});

const rows = [];
for (const model of models) {
  for (const task of tasks) {
    const text = preparePageText(task.text);
    const call = makeGeminiCaller({ apiKey, model, schema: TERMS_SCHEMA, systemInstruction: SYSTEM_INSTRUCTION, stream: true });
    const tracked = async (messages, opts) => withApiRetry(() => call(messages, opts));
    tracked.last = null;
    const wrapped = async (messages, opts) => { const t = await tracked(messages, opts); wrapped.last = call.last; return t; };
    const t0 = Date.now();
    let res, error = null;
    try {
      res = await runWithValidation({ callModel: wrapped, prompt: buildPrompt(text), validate: (v) => validateTermsReply(v, text), maxRetries: 1 });
    } catch (e) { error = e.message; }
    const totalMs = Date.now() - t0;
    const attempts = res?.attempts ?? [];
    const tok = attempts.reduce((a, at) => { const t = tokensOf(at.metrics?.usage); return { input: a.input + t.input, output: a.output + t.output }; }, { input: 0, output: 0 });
    const price = PRICES[model];
    const cost = price ? (tok.input * price.input + tok.output * price.output) / 1e6 : null;
    const row = {
      model, task: task.id, domain: task.domain,
      success: !!res?.ok, error,
      attempts: attempts.length,
      firstTryValid: attempts[0]?.ok ?? false,
      repliesParsed: attempts.filter((a) => a.jsonOk).length,
      repliesValid: attempts.filter((a) => a.ok).length,
      firstTokenMs: attempts[0]?.metrics?.firstChunkMs ?? null,
      totalMs, tokens: tok, costUsd: cost,
      firstErrors: attempts[0]?.errors ?? [],
      terms: res?.ok ? res.value.terms.map((t) => t.term) : [],
    };
    rows.push(row);
    console.log(`${model.padEnd(22)} ${task.id.padEnd(18)} ${row.success ? "ok " : "FAIL"} attempts=${row.attempts} first=${row.firstTokenMs}ms total=${totalMs}ms $${cost?.toFixed(5)}${row.firstErrors.length ? "  1st-try errors: " + row.firstErrors.join(" | ") : ""}${error ? "  " + error : ""}`);
  }
}

const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "n/a");
const summary = models.map((model) => {
  const r = rows.filter((x) => x.model === model);
  const replies = r.reduce((a, x) => a + x.attempts, 0);
  return {
    model,
    tasks: r.length,
    success: pct(r.filter((x) => x.success).length, r.length),
    firstTryValid: pct(r.filter((x) => x.firstTryValid).length, r.length),
    validJsonRate: pct(r.reduce((a, x) => a + x.repliesValid, 0), replies),
    parsedJsonRate: pct(r.reduce((a, x) => a + x.repliesParsed, 0), replies),
    retries: r.filter((x) => x.attempts > 1).length,
    medianFirstTokenS: (median(r.map((x) => x.firstTokenMs)) / 1000).toFixed(2),
    medianTotalS: (median(r.map((x) => x.totalMs)) / 1000).toFixed(2),
    costPerTask: r.every((x) => x.costUsd != null) ? r.reduce((a, x) => a + x.costUsd, 0) / r.length : null,
    totalCost: r.every((x) => x.costUsd != null) ? r.reduce((a, x) => a + x.costUsd, 0) : null,
  };
});

mkdirSync(new URL("../results/", import.meta.url), { recursive: true });
writeFileSync(new URL("../results/benchmark.json", import.meta.url), JSON.stringify({ date: new Date().toISOString(), prices: PRICES, summary, rows }, null, 2));
const usd = (x) => (x == null ? "n/a" : `$${x.toFixed(5)}`);
const md = [
  `# Plainspeak baseline: ${models.join(" vs ")}`,
  "",
  `Run on ${new Date().toISOString().slice(0, 10)} with \`node --env-file=.env scripts/benchmark.mjs\`: ${tasks.length} page texts from [bench/tasks.json](../bench/tasks.json) (financial, medical, legal, technical, science and acronym-heavy), the extension's own prompt, schema, field-by-field validation and retry-once loop, with streaming on.`,
  "",
  "| Model | Success | Valid on 1st try | Valid-JSON rate (all replies) | Retries | Median first token | Median total latency | Cost per task | Cost for all tasks |",
  "|---|---|---|---|---|---|---|---|---|",
  ...summary.map((s) => `| \`${s.model}\` | ${s.success} | ${s.firstTryValid} | ${s.validJsonRate} | ${s.retries} | ${s.medianFirstTokenS} s | ${s.medianTotalS} s | ${usd(s.costPerTask)} | ${usd(s.totalCost)} |`),
  "",
  "- **Success**: a reply that passed every validation rule within the first try plus one retry.",
  "- **Valid-JSON rate**: replies that parsed as JSON *and* passed `validateTermsReply()`, out of all replies (retries included).",
  "- **Latency**: wall-clock time for the whole task (retries included); first token is when the first streamed chunk arrived.",
  "- **Cost**: from the token counts Gemini reports (`usageMetadata`, thinking tokens billed as output) and the standard paid-tier prices on 2026-12-19. Free-tier keys pay nothing.",
  "",
  "## Per task",
  "",
  "| Model | Task | Result | Attempts | First token | Total | Tokens in / out | Cost | First-try errors |",
  "|---|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| \`${r.model}\` | ${r.task} | ${r.success ? "✅" : "❌"} | ${r.attempts} | ${r.firstTokenMs ?? "n/a"} ms | ${r.totalMs} ms | ${r.tokens.input} / ${r.tokens.output} | ${usd(r.costUsd)} | ${r.firstErrors.join("; ").replace(/\|/g, "\\|") || (r.error ? r.error.slice(0, 80) : "")} |`),
  "",
].join("\n");
writeFileSync(new URL("../results/RESULTS.md", import.meta.url), md);
console.log("\n" + md.split("\n").slice(4, 6 + summary.length).join("\n"));
