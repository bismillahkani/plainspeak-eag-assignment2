import { test } from "node:test";
import assert from "node:assert/strict";
import { makeGeminiCaller, extractText } from "../src/lib/gemini.js";
import { TERMS_SCHEMA } from "../src/lib/schema.js";

const okResponse = (text) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });

test("sends the key in a header, the schema, and the whole conversation", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url, init }); return okResponse('{"ok":true}'); };
  const call = makeGeminiCaller({ apiKey: "test-key", model: "gemini-test", schema: TERMS_SCHEMA, systemInstruction: "sys", fetchImpl });
  const text = await call([{ role: "user", text: "hi" }, { role: "model", text: "bad" }, { role: "user", text: "fix" }]);

  assert.equal(text, '{"ok":true}');
  assert.match(seen[0].url, /models\/gemini-test:generateContent$/);
  assert.ok(!seen[0].url.includes("test-key"), "key must not be in the URL");
  assert.equal(seen[0].init.headers["x-goog-api-key"], "test-key");
  const body = JSON.parse(seen[0].init.body);
  assert.deepEqual(body.contents.map((c) => c.role), ["user", "model", "user"]);
  assert.deepEqual(body.generationConfig.responseFormat.text.schema, TERMS_SCHEMA);
  assert.equal(body.systemInstruction.parts[0].text, "sys");
});

test("falls back to older field names if the API rejects responseFormat", async () => {
  const bodies = [];
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    if (bodies.length === 1) return new Response('Invalid JSON payload received. Unknown name "responseFormat"', { status: 400 });
    return okResponse("{}");
  };
  const call = makeGeminiCaller({ apiKey: "k", schema: TERMS_SCHEMA, fetchImpl });
  await call([{ role: "user", text: "hi" }]);
  await call([{ role: "user", text: "again" }]);
  assert.equal(bodies.length, 3);
  assert.equal(bodies[1].generationConfig.responseMimeType, "application/json");
  assert.deepEqual(bodies[1].generationConfig.responseJsonSchema, TERMS_SCHEMA);
  assert.equal(bodies[2].generationConfig.responseMimeType, "application/json", "remembers the fallback");
});

test("other API errors are thrown with the status", async () => {
  const call = makeGeminiCaller({ apiKey: "k", schema: TERMS_SCHEMA, fetchImpl: async () => new Response("quota", { status: 429 }) });
  await assert.rejects(call([{ role: "user", text: "hi" }]), /Gemini API error 429/);
});

test("no key gives a clear message", () => {
  assert.throws(() => makeGeminiCaller({ apiKey: "", schema: TERMS_SCHEMA }), /options page/);
});

test("extractText joins parts and survives odd shapes", () => {
  assert.equal(extractText({ candidates: [{ content: { parts: [{ text: "a" }, { text: "b" }] } }] }), "ab");
  assert.equal(extractText({}), "");
});
