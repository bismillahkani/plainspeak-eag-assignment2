# Explaining Plainspeak in class (2-minute walk-through)

## 1. The contract: `src/lib/schema.js`

- `TERMS_SCHEMA` is the JSON schema sent to Gemini. It asks for `page_topic` (text), `reading_level` (grade 1 to 16) and `terms`, a list of 3 to 10 items. Each item has `term`, `plain_meaning`, `category` (a fixed list) and `difficulty` (1 to 5).
- `validateTermsReply(reply, pageText)` is our own check, because sending a schema doesn't guarantee the reply follows it. It returns a list of readable errors, and an empty list means the reply is valid.
- It checks every field: the type, the length or range, required fields that are missing, and fields that shouldn't be there.
- Three checks go beyond what a schema can express:
  1. **The term must appear in the page text.** This catches terms the model made up.
  2. **No term can appear twice.**
  3. **The meaning can't use the term itself.** This stops definitions like "stagflation is a kind of stagflation".
- Each error names its exact path, for example `terms[1].term: "monetary easing" does not appear in the page text`, so the model knows what to fix.

## 2. The loop: `src/lib/agent.js`

`runWithValidation({ callModel, prompt, validate, maxRetries = 1 })`:

1. Send the conversation to the model. The reply streams in (`gemini.js` reads server-sent events), and every chunk goes to the panel as a `streaming` event, so terms show up live. Validation still runs only on the complete reply.
2. `parseModelJson()`: turn the reply into JSON. Broken JSON counts as a failure, not a crash.
3. Run `validate()` on the result. If there are no errors, return the value.
4. If there are errors, add the model's bad reply and a message listing each error ("Your previous reply failed validation. Fix ONLY these problems…") to the conversation, then go back to step 1.
5. After the first try plus 1 retry (2 calls in all), stop and return `ok: false` with the last errors. The panel then says "Sorry, I couldn't get a valid answer", and nothing gets highlighted.

`callModel` is passed in as an argument, so the tests can use a fake model and check the loop with no network or key.

## 3. Likely questions

- **Why validate if Gemini already got a schema?** A schema shapes the reply but doesn't prove it's correct. The model can still make up a term, repeat one, or give a circular definition.
- **Why send the errors back instead of just asking again?** Telling the model exactly what was wrong fixes the problem in fewer tries.
- **Where is the API key?** It's saved on the extension's Options page in `chrome.storage.local`. It's never in the code or the repo.
- **How do you show a retry on demand?** Demo mode in Options (`src/lib/demo.js`) swaps one term in the first reply for "flux capacitor", which isn't on the page.
- **How is it tested?** `npm test` runs 34 tests, including a deliberately bad reply that a retry then fixes, and giving up after the limit.
