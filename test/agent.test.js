import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithValidation, parseModelJson } from "../src/lib/agent.js";
import { validateTermsReply } from "../src/lib/schema.js";
import { PAGE_TEXT, goodReply } from "./fixtures.js";

// A fake model that returns scripted replies and records what it was sent.
function scriptedModel(replies) {
  const calls = [];
  const callModel = async (messages) => {
    calls.push(structuredClone(messages));
    const next = replies[Math.min(calls.length - 1, replies.length - 1)];
    return typeof next === "string" ? next : JSON.stringify(next);
  };
  return { callModel, calls };
}
const validate = (v) => validateTermsReply(v, PAGE_TEXT);

test("valid on the first try: one call, no retry", async () => {
  const { callModel, calls } = scriptedModel([goodReply()]);
  const res = await runWithValidation({ callModel, prompt: "p", validate });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(res.value, goodReply());
});

test("forced bad reply (hallucinated term) is sent back with the error, then fixed", async () => {
  const bad = goodReply();
  bad.terms[1].term = "monetary easing"; // not on the page
  const { callModel, calls } = scriptedModel([bad, goodReply()]);
  const events = [];
  const res = await runWithValidation({ callModel, prompt: "p", validate, onAttempt: (e) => events.push(e.type) });

  assert.equal(res.ok, true);
  assert.equal(res.attempts.length, 2);
  assert.equal(res.attempts[0].ok, false);
  assert.deepEqual(events, ["calling", "failed", "calling", "passed"]);

  // The retry conversation contains the bad reply and the exact error.
  const retryMessages = calls[1];
  assert.equal(retryMessages.length, 3);
  assert.equal(retryMessages[1].role, "model");
  assert.match(retryMessages[1].text, /monetary easing/);
  assert.equal(retryMessages[2].role, "user");
  assert.match(retryMessages[2].text, /failed validation/);
  assert.match(retryMessages[2].text, /"monetary easing" does not appear in the page text/);
});

test("broken JSON counts as a failure and is retried", async () => {
  const { callModel, calls } = scriptedModel(['{"page_topic": "rates", "terms": [', goodReply()]);
  const res = await runWithValidation({ callModel, prompt: "p", validate });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 2);
  assert.match(calls[1][2].text, /not valid JSON/);
});

test("gives up after the first try plus maxRetries, and reports the last errors", async () => {
  const bad = { ...goodReply(), reading_level: 99 };
  const { callModel, calls } = scriptedModel([bad]);
  const events = [];
  const res = await runWithValidation({ callModel, prompt: "p", validate, maxRetries: 3, onAttempt: (e) => events.push(e) });
  assert.equal(res.ok, false);
  assert.equal(calls.length, 4);
  assert.match(res.errors.join("\n"), /reading_level: must be between 1 and 16, got 99/);
  assert.equal(events.at(-1).type, "gave_up");
  assert.equal(events.at(-1).totalAttempts, 4);
});

test("maxRetries: 0 means a single attempt", async () => {
  const { callModel, calls } = scriptedModel(["nope"]);
  const res = await runWithValidation({ callModel, prompt: "p", validate, maxRetries: 0 });
  assert.equal(res.ok, false);
  assert.equal(calls.length, 1);
});

test("parseModelJson accepts ```json fences and rejects empty replies", () => {
  assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { ok: true, value: { a: 1 } });
  assert.equal(parseModelJson("").ok, false);
  assert.equal(parseModelJson(undefined).ok, false);
});
