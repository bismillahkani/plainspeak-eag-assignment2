// Minimal Gemini REST client used by the background service worker.
// The API key is read from chrome.storage at call time (set on the options
// page). It is never bundled with the extension or committed to the repo.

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
  return parts.map((p) => p.text ?? "").join("");
}

/**
 * Make a callModel(messages) function for agent.js.
 * @param {{apiKey: string, model?: string, schema: object, systemInstruction?: string, fetchImpl?: typeof fetch}} cfg
 */
export function makeGeminiCaller({ apiKey, model = DEFAULT_MODEL, schema, systemInstruction, fetchImpl = fetch }) {
  if (!apiKey) throw new Error("No Gemini API key set. Open the extension's options page and add one.");
  let configIndex = 0;

  return async function callModel(messages) {
    const url = `${BASE}/${encodeURIComponent(model)}:generateContent`;
    for (;;) {
      const body = {
        contents: toContents(messages),
        generationConfig: generationConfigs(schema)[configIndex],
      };
      if (systemInstruction) body.systemInstruction = { parts: [{ text: systemInstruction }] };

      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
      });

      if (res.ok) return extractText(await res.json());

      const detail = await res.text().catch(() => "");
      const fieldRejected = res.status === 400 && /unknown name|invalid json payload|cannot find field/i.test(detail);
      if (fieldRejected && configIndex === 0) {
        configIndex = 1; // fall back to the older field names
        continue;
      }
      throw new Error(`Gemini API error ${res.status}: ${detail.slice(0, 300)}`);
    }
  };
}
