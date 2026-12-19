// The validate-and-retry loop.
//
// 1. Send the prompt (plus the schema) to the model.
// 2. Parse the reply as JSON and validate EVERY field.
// 3. If it fails, send the model its own reply and the exact errors, and ask
//    it to fix them. By default it retries once (`maxRetries` = 1).
// 4. If it still fails, give up and tell the user honestly.
//
// `callModel` is injected so the loop can be tested without a network or key.

export const DEFAULT_MAX_RETRIES = 1;

/** Turn a raw model reply into JSON, tolerating ```json fences. */
export function parseModelJson(text) {
  if (typeof text !== "string" || !text.trim()) {
    return { ok: false, error: "reply was empty" };
  }
  let body = text.trim();
  const fenced = body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) body = fenced[1];
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch (e) {
    return { ok: false, error: `reply is not valid JSON (${e.message})` };
  }
}

export function buildRetryMessage(errors) {
  return [
    "Your previous reply failed validation. Fix ONLY these problems and return the complete corrected JSON, nothing else:",
    ...errors.map((e) => `- ${e}`),
  ].join("\n");
}

/**
 * @param {object} opts
 * @param {(messages: {role: "user"|"model", text: string}[], opts?: {onChunk?: (textSoFar: string) => void}) => Promise<string>} opts.callModel
 * @param {string} opts.prompt                     first user message
 * @param {(value: unknown) => string[]} opts.validate  returns errors; [] = valid
 * @param {number} [opts.maxRetries]               retries after the first attempt
 * @param {(event: object) => void} [opts.onAttempt] progress callback for the UI
 *   (calling, streaming with the text so far, passed, failed, gave_up)
 * @returns {Promise<{ok: true, value: unknown, attempts: object[]} | {ok: false, errors: string[], attempts: object[]}>}
 */
export async function runWithValidation({ callModel, prompt, validate, maxRetries = DEFAULT_MAX_RETRIES, onAttempt = () => {} }) {
  const messages = [{ role: "user", text: prompt }];
  const attempts = [];
  const totalAttempts = maxRetries + 1;

  for (let n = 1; n <= totalAttempts; n++) {
    onAttempt({ type: "calling", attempt: n, totalAttempts });

    const raw = await callModel(messages, {
      onChunk: (text) => onAttempt({ type: "streaming", attempt: n, totalAttempts, text }),
    });
    const parsed = parseModelJson(raw);
    const errors = parsed.ok ? validate(parsed.value) : [parsed.error];

    const record = { attempt: n, ok: errors.length === 0, jsonOk: parsed.ok, errors, raw, metrics: callModel.last ?? null };
    attempts.push(record);
    onAttempt({ type: record.ok ? "passed" : "failed", attempt: n, totalAttempts, errors });

    if (record.ok) return { ok: true, value: parsed.value, attempts };

    // Feed the model its own answer and the precise errors, then try again.
    messages.push({ role: "model", text: String(raw ?? "") });
    messages.push({ role: "user", text: buildRetryMessage(errors) });
  }

  const lastErrors = attempts[attempts.length - 1].errors;
  onAttempt({ type: "gave_up", attempt: totalAttempts, totalAttempts, errors: lastErrors });
  return { ok: false, errors: lastErrors, attempts };
}
