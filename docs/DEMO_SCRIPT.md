# Demo video script (about 90 seconds)

Record in Chrome with the extension loaded and your key saved. Use `demo/sample-article.html` (drag it into a tab) or any news article.

1. **Intro (10 s).** "This is Plainspeak, a Chrome extension for EAG Assignment 2. It explains the jargon on any page using Gemini, and it validates every field of Gemini's JSON reply before showing anything."
2. **Normal run (25 s).** Click the Plainspeak icon, then **Explain the jargon on this page**. Point at the log: "Attempt 1, every field passed validation." Hover two highlighted words to show the tooltips. Point at the category colours, difficulty dots and reading level.
3. **Retry run (30 s).** Open Options, tick **Demo mode**, Save. Back on the page, click **Explain again**. Point at the yellow line: "Attempt 1 failed: flux capacitor doesn't appear in the page text. The app sends that error back to Gemini." Then: "Attempt 2 passed." Untick Demo mode afterwards.
4. **Code (20 s).** Show `src/lib/schema.js` (`validateTermsReply`) and `src/lib/agent.js` (`runWithValidation`): "Every field is checked here, including rules a schema can't express: the term must really be on the page, no duplicates, no circular definitions. Errors go back to the model, up to three retries, then the user is told it couldn't be solved."
5. **Tests (5 s).** Run `npm test` and show 29 passing.

## YouTube details

**Title:** Plainspeak: a jargon-busting Chrome extension with schema-validated Gemini replies (EAG V4 Assignment 2)

**Description:**
Plainspeak finds the jargon on any web page, explains it in plain English and highlights it. Gemini returns JSON against a schema; the extension validates every field (including that each term really appears on the page), sends errors back and retries up to 3 times, and tells the user if it still can't get a valid answer.
Code: <your GitHub repo link>

Suggested visibility: Unlisted, unless the course asks for Public.
