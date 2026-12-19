// The whole "explain this page" job, independent of Chrome APIs so it can be
// tested: build the prompt, call Gemini, validate, retry, report progress.

import { TERMS_SCHEMA, validateTermsReply } from "./schema.js";
import { runWithValidation, DEFAULT_MAX_RETRIES } from "./agent.js";
import { makeGeminiCaller, DEFAULT_MODEL } from "./gemini.js";
import { SYSTEM_INSTRUCTION, buildPrompt, preparePageText } from "./prompt.js";
import { breakFirstReply } from "./demo.js";

export const MIN_PAGE_CHARS = 200;

/**
 * @param {object} args
 * @param {string} args.pageText
 * @param {{apiKey?: string, model?: string, maxRetries?: number, demoForceRetry?: boolean, stream?: boolean}} args.settings
 * @param {(msg: object) => void} args.send   posts messages back to the panel
 * @param {typeof fetch} [args.fetchImpl]
 */
export async function handleExplain({ pageText, settings, send, fetchImpl = fetch }) {
  try {
    if (!settings.apiKey) {
      send({ type: "error", message: "Add your Gemini API key on the options page first.", needsKey: true });
      return;
    }
    const text = preparePageText(pageText);
    if (text.length < MIN_PAGE_CHARS) {
      send({ type: "error", message: "This page doesn't have enough text to explain." });
      return;
    }

    let callModel = makeGeminiCaller({
      apiKey: settings.apiKey,
      model: settings.model || DEFAULT_MODEL,
      schema: TERMS_SCHEMA,
      systemInstruction: SYSTEM_INSTRUCTION,
      stream: settings.stream !== false, // stream by default so the panel fills in live
      fetchImpl,
    });
    if (settings.demoForceRetry) callModel = breakFirstReply(callModel);

    const result = await runWithValidation({
      callModel,
      prompt: buildPrompt(text),
      validate: (value) => validateTermsReply(value, text),
      maxRetries: Number.isInteger(settings.maxRetries) ? settings.maxRetries : DEFAULT_MAX_RETRIES,
      onAttempt: (event) => send({ type: "progress", event }),
    });

    send({ type: "result", result: { ok: result.ok, value: result.value, errors: result.errors } });
  } catch (e) {
    send({ type: "error", message: e.message });
  }
}
