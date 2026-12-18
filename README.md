# 🗣️ Plainspeak – Jargon Buster (Chrome extension)

EAG V4 · Assignment 2: add an LLM to an app, ask for JSON that matches a schema, **validate every field**, send the errors back and **retry**, and tell the user honestly when it can't be solved.

Plainspeak reads the page you are on, asks Gemini for the hardest jargon on it, and explains each term in plain English. The terms are highlighted on the page with a hover tooltip, colour-coded by category (technical, legal, financial, medical, acronym), with a difficulty rating and the page's reading level.

## How the validation works

```
page text ──► prompt + JSON schema ──► Gemini
                                         │
                       parse JSON ◄──────┘
                           │
                   validate every field ── ok ──► highlight terms + show panel
                           │
                         errors
                           │
       send the bad reply + exact errors back ──► retry (up to 3 times)
                           │
                    still failing ──► "Sorry, I couldn't get a valid answer"
```

| File | What it does |
|---|---|
| [`src/lib/schema.js`](src/lib/schema.js) | The JSON schema sent to Gemini **and** `validateTermsReply()`, our own field-by-field check |
| [`src/lib/agent.js`](src/lib/agent.js) | `runWithValidation()`: the call → parse → validate → feed errors back → retry loop |
| [`src/lib/gemini.js`](src/lib/gemini.js) | Gemini REST client (key in the `x-goog-api-key` header, structured JSON output) |
| [`src/lib/explain.js`](src/lib/explain.js) | Wires prompt, Gemini, validation and progress events together |
| [`src/lib/demo.js`](src/lib/demo.js) | Optional demo mode that breaks the first reply on purpose |
| [`docs/CLASS_NOTES.md`](docs/CLASS_NOTES.md) | A 2-minute walk-through of the validation and retry code |
| [`src/content.js`](src/content.js) | The floating panel, page-text extraction, highlighting and tooltips |
| [`src/background.js`](src/background.js) | MV3 service worker: injects the panel, runs the job |

### What gets validated

The schema helps Gemini, but we never trust it blindly. `validateTermsReply()` checks:

- the reply is a JSON object with exactly `page_topic`, `reading_level`, `terms` (no missing or extra fields)
- `page_topic` is a string of 3–80 characters
- `reading_level` is a whole number from 1 to 16
- `terms` is an array of 3–10 items, each with exactly `term`, `plain_meaning`, `category`, `difficulty`
- `term` is 2–60 characters and **actually appears in the page text** (catches hallucinated terms)
- no term is listed twice
- `plain_meaning` is 15–200 characters and **doesn't use the term it explains** (no circular definitions)
- `category` is one of the allowed values; `difficulty` is a whole number from 1 to 5

The last three are rules a JSON schema can't express, which is exactly why the app validates on its own side.

When a check fails, the model's own reply and the exact error list go back to it, for example:

```
Your previous reply failed validation. Fix ONLY these problems and return the complete corrected JSON, nothing else:
- terms[0].term: "flux capacitor" does not appear in the page text; copy terms exactly from the page
```

## Set up

1. Get a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Clone this repo, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the repo folder.
3. Right-click the Plainspeak icon → **Options**, paste your key, click **Save**. The key stays in `chrome.storage.local` in your browser; it is never in the code or the repo.
4. Open any article (or `demo/sample-article.html`), click the Plainspeak icon, then **Explain the jargon on this page**.

Options: model name (default `gemini-3.5-flash-lite`), number of retries (default 3), and **Demo mode**, which swaps one term in Gemini's first reply for one that isn't on the page so you can watch the validation fail and the retry fix it.

### Try it from the terminal

The same schema, validation and retry loop can run against the real API without Chrome:

```bash
cp .env.example .env              # put your key in .env (it's git-ignored)
node --env-file=.env scripts/try-live.mjs          # normal run
node --env-file=.env scripts/try-live.mjs --demo   # force one retry
```

## Tests

```bash
npm install
npm test
```

29 tests, no network and no key needed:

- `test/schema.test.js`: every validation rule, including hallucinated, duplicate and circular terms
- `test/agent.test.js`: the retry loop: pass first time, a forced bad reply fixed on retry (and the errors really are sent back), broken JSON, giving up after the limit
- `test/gemini.test.js`: request shape, key kept out of the URL, API errors, field-name fallback
- `test/extension.test.js`: runs the real content script in jsdom against a fake Gemini API: highlighting, the retry shown in the panel, the "couldn't solve it" message

## Privacy

Only the visible text of the current page (up to 8,000 characters) is sent, only to Google's Gemini API, and only when you click the button. Nothing is stored or sent anywhere else.

## License

MIT
