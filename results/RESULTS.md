# Plainspeak baseline: gemini-3.5-flash-lite vs gemini-3.1-flash-lite

Run on 2026-12-19 with `node --env-file=.env scripts/benchmark.mjs`: 10 page texts from [bench/tasks.json](../bench/tasks.json) (financial, medical, legal, technical, science and acronym-heavy), the extension's own prompt, schema, field-by-field validation and retry-once loop, with streaming on.

| Model | Success | Valid on 1st try | Valid-JSON rate (all replies) | Retries | Median first token | Median total latency | Cost per task | Cost for all tasks |
|---|---|---|---|---|---|---|---|---|
| `gemini-3.5-flash-lite` | 100% | 100% | 100% | 0 | 0.58 s | 1.40 s | $0.00097 | $0.00974 |
| `gemini-3.1-flash-lite` | 100% | 100% | 100% | 0 | 0.61 s | 1.57 s | $0.00067 | $0.00673 |

- **Success**: a reply that passed every validation rule within the first try plus one retry.
- **Valid-JSON rate**: replies that parsed as JSON *and* passed `validateTermsReply()`, out of all replies (retries included).
- **Latency**: wall-clock time for the whole task (retries included); first token is when the first streamed chunk arrived.
- **Cost**: from the token counts Gemini reports (`usageMetadata`, thinking tokens billed as output) and the standard paid-tier prices on 2026-12-19. Free-tier keys pay nothing.

## Also tried: `gemini-3.6-flash`

An earlier run the same day compared `gemini-3.5-flash-lite` with the larger `gemini-3.6-flash` (input $0.75 / output $3.75 per 1M tokens until 2026-12-31). Its replies were just as valid, but it was far slower and about 6x the cost, and one task hit a network timeout after 300 s while the API was under heavy load:

| Model | Success | Valid on 1st try | Valid-JSON rate (all replies) | Median first token | Median total latency | Cost per task |
|---|---|---|---|---|---|---|
| `gemini-3.6-flash` | 90% (1 timeout) | 90% | 100% | 54.36 s | 55.56 s | $0.00580 |

That is why the extension defaults to `gemini-3.5-flash-lite`.

## Per task

| Model | Task | Result | Attempts | First token | Total | Tokens in / out | Cost | First-try errors |
|---|---|---|---|---|---|---|---|---|
| `gemini-3.5-flash-lite` | finance-rates | ✅ | 1 | 769 ms | 1575 ms | 240 / 379 | $0.00102 |  |
| `gemini-3.5-flash-lite` | finance-ipo | ✅ | 1 | 575 ms | 1515 ms | 230 / 393 | $0.00105 |  |
| `gemini-3.5-flash-lite` | medical-afib | ✅ | 1 | 634 ms | 1401 ms | 227 / 310 | $0.00084 |  |
| `gemini-3.5-flash-lite` | medical-discharge | ✅ | 1 | 597 ms | 1611 ms | 239 / 479 | $0.00127 |  |
| `gemini-3.5-flash-lite` | legal-contract | ✅ | 1 | 583 ms | 1119 ms | 238 / 214 | $0.00061 |  |
| `gemini-3.5-flash-lite` | legal-privacy | ✅ | 1 | 549 ms | 1212 ms | 237 / 301 | $0.00082 |  |
| `gemini-3.5-flash-lite` | tech-k8s | ✅ | 1 | 595 ms | 1860 ms | 232 / 549 | $0.00144 |  |
| `gemini-3.5-flash-lite` | tech-llm | ✅ | 1 | 546 ms | 1594 ms | 237 / 428 | $0.00114 |  |
| `gemini-3.5-flash-lite` | science-climate | ✅ | 1 | 665 ms | 1202 ms | 239 / 240 | $0.00067 |  |
| `gemini-3.5-flash-lite` | acronyms-gov | ✅ | 1 | 559 ms | 1335 ms | 238 / 321 | $0.00087 |  |
| `gemini-3.1-flash-lite` | finance-rates | ✅ | 1 | 633 ms | 1643 ms | 240 / 463 | $0.00075 |  |
| `gemini-3.1-flash-lite` | finance-ipo | ✅ | 1 | 616 ms | 1607 ms | 230 / 394 | $0.00065 |  |
| `gemini-3.1-flash-lite` | medical-afib | ✅ | 1 | 677 ms | 1746 ms | 227 / 494 | $0.00080 |  |
| `gemini-3.1-flash-lite` | medical-discharge | ✅ | 1 | 604 ms | 1440 ms | 239 / 388 | $0.00064 |  |
| `gemini-3.1-flash-lite` | legal-contract | ✅ | 1 | 626 ms | 1355 ms | 238 / 338 | $0.00057 |  |
| `gemini-3.1-flash-lite` | legal-privacy | ✅ | 1 | 582 ms | 1223 ms | 237 / 314 | $0.00053 |  |
| `gemini-3.1-flash-lite` | tech-k8s | ✅ | 1 | 534 ms | 1622 ms | 232 / 493 | $0.00080 |  |
| `gemini-3.1-flash-lite` | tech-llm | ✅ | 1 | 591 ms | 1573 ms | 237 / 436 | $0.00071 |  |
| `gemini-3.1-flash-lite` | science-climate | ✅ | 1 | 820 ms | 1478 ms | 239 / 319 | $0.00054 |  |
| `gemini-3.1-flash-lite` | acronyms-gov | ✅ | 1 | 610 ms | 1687 ms | 238 / 454 | $0.00074 |  |
