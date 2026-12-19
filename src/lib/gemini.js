// Minimal Gemini REST client used by the background service worker.
// The API key is read from chrome.storage at call time (set on the options
// page). It is never bundled with the extension or committed to the repo.
//
// Streaming: with `stream: true` the client calls :streamGenerateContent with
// server-sent events and reports the text so far through `onChunk`, so the
// panel can show the reply while it arrives. The full text is still returned
// at the end, and validation only ever runs on that full text.

export const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

function toContents(messages) {
  return messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
}

// Current docs put the schema under generationConfig.responseFormat.text;
// older API versions use responseMimeType + responseJsonSchema. We try the
// current shape first and fall back if the API rejects the field name.
function generationConfigs(schema) {
  return [
    { temperature: 0.2, responseFormat: { text: { mimeType: "APPLICATION_JSON", schema } } },
    { temperature: 0.2, responseMimeType: "application/json", responseJsonSchema: schema },
  ];
}

export function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
}

/**
 * Read a streamed (SSE) Gemini response. Each `data:` line is a JSON chunk with
 * a piece of the reply. Falls back to a plain JSON body if the server did not
 * stream (some proxies and our tests answer with one JSON object).
 * @returns {Promise<{text: string, usage: object|null, firstChunkMs: number|null}>}
 */
export async function readStream(res, onChunk = () => {}, t0 = Date.now()) {
  let text = "";
  let usage = null;
  let firstChunkMs = null;
  let raw = "";
  let sawEvent = false;

  const handleEvent = (json) => {
    let data;
    try { data = JSON.parse(json); } catch { return; }
    sawEvent = true;
    if (data.usageMetadata) usage = data.usageMetadata;
    const piece = extractText(data);
    if (piece) {
      if (firstChunkMs === null) firstChunkMs = Date.now() - t0;
      text += piece;
      onChunk(text, piece);
    }
  };

  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const s = decoder.decode(value, { stream: true });
      raw += s;
      buf += s;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, "");
        buf = buf.slice(nl + 1);
        if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
      }
    }
    if (buf.startsWith("data:")) handleEvent(buf.slice(5).trim());
  } else {
    raw = await res.text();
    for (const line of raw.split(/\r?\n/)) if (line.startsWith("data:")) handleEvent(line.slice(5).trim());
  }

  if (!sawEvent) {
    // Not an event stream: treat the whole body as one ordinary response.
    try {
      const data = JSON.parse(raw);
      text = extractText(data);
      usage = data.usageMetadata ?? null;
      firstChunkMs = Date.now() - t0;
      if (text) onChunk(text, text);
    } catch { /* leave text empty; the validator will report it */ }
  }
  return { text, usage, firstChunkMs };
}

/**
 * Make a callModel(messages, opts) function for agent.js.
 * opts.onChunk(textSoFar, piece) is called while a streamed reply arrives.
 * After each call, callModel.last holds {usage, firstChunkMs, totalMs} for the
 * benchmark.
 * @param {{apiKey: string, model?: string, schema: object, systemInstruction?: string, stream?: boolean, fetchImpl?: typeof fetch}} cfg
 */
export function makeGeminiCaller({ apiKey, model = DEFAULT_MODEL, schema, systemInstruction, stream = false, fetchImpl = fetch }) {
  if (!apiKey) throw new Error("No Gemini API key set. Open the extension's options page and add one.");
  let configIndex = 0;

  async function callModel(messages, { onChunk } = {}) {
    const method = stream ? "streamGenerateContent?alt=sse" : "generateContent";
    const url = `${BASE}/${encodeURIComponent(model)}:${method}`;
    for (;;) {
      const body = {
        contents: toContents(messages),
        generationConfig: generationConfigs(schema)[configIndex],
      };
      if (systemInstruction) body.systemInstruction = { parts: [{ text: systemInstruction }] };

      const t0 = Date.now();
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        if (stream) {
          const out = await readStream(res, onChunk, t0);
          callModel.last = { usage: out.usage, firstChunkMs: out.firstChunkMs, totalMs: Date.now() - t0 };
          return out.text;
        }
        const data = await res.json();
        callModel.last = { usage: data.usageMetadata ?? null, firstChunkMs: Date.now() - t0, totalMs: Date.now() - t0 };
        return extractText(data);
      }

      const detail = await res.text().catch(() => "");
      const fieldRejected = res.status === 400 && /unknown name|invalid json payload|cannot find field/i.test(detail);
      if (fieldRejected && configIndex === 0) {
        configIndex = 1; // fall back to the older field names
        continue;
      }
      throw new Error(`Gemini API error ${res.status}: ${detail.slice(0, 300)}`);
    }
  }
  callModel.last = null;
  return callModel;
}
