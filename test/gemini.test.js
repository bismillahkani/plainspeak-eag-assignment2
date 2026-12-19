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

// A streamed (SSE) response made of several chunks, like :streamGenerateContent?alt=sse returns.
function sseResponse(pieces, usage) {
  const enc = new TextEncoder();
  const events = pieces.map((p, i) => {
    const chunk = { candidates: [{ content: { parts: [{ text: p }] } }] };
    if (usage && i === pieces.length - 1) chunk.usageMetadata = usage;
    return `data: ${JSON.stringify(chunk)}\r\n\r\n`;
  });
  const body = new ReadableStream({
    start(controller) {
      // split events across reads on purpose, so a line can arrive in two halves
      const all = events.join("");
      for (let i = 0; i < all.length; i += 37) controller.enqueue(enc.encode(all.slice(i, i + 37)));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

test("streaming: calls streamGenerateContent with SSE and reports text as it arrives", async () => {
  const seen = [];
  const fetchImpl = async (url) => { seen.push(url); return sseResponse(['{"page_', 'topic": "ra', 'tes"}'], { promptTokenCount: 10, candidatesTokenCount: 5 }); };
  const call = makeGeminiCaller({ apiKey: "k", model: "gemini-test", schema: TERMS_SCHEMA, stream: true, fetchImpl });
  const chunks = [];
  const text = await call([{ role: "user", text: "hi" }], { onChunk: (soFar) => chunks.push(soFar) });

  assert.match(seen[0], /models\/gemini-test:streamGenerateContent\?alt=sse$/);
  assert.equal(text, '{"page_topic": "rates"}');
  assert.deepEqual(chunks, ['{"page_', '{"page_topic": "ra', '{"page_topic": "rates"}']);
  assert.equal(call.last.usage.candidatesTokenCount, 5);
  assert.ok(call.last.firstChunkMs >= 0 && call.last.totalMs >= call.last.firstChunkMs);
});

test("streaming: falls back to a plain JSON body when the server does not stream", async () => {
  const call = makeGeminiCaller({ apiKey: "k", schema: TERMS_SCHEMA, stream: true, fetchImpl: async () => okResponse('{"a":1}') });
  const chunks = [];
  assert.equal(await call([{ role: "user", text: "hi" }], { onChunk: (t) => chunks.push(t) }), '{"a":1}');
  assert.deepEqual(chunks, ['{"a":1}']);
});
