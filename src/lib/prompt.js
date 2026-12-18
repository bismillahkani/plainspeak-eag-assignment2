// Prompt text and page-text preparation.

export const MAX_PAGE_CHARS = 8000;

export const SYSTEM_INSTRUCTION = [
  "You are Plainspeak. You find jargon on a web page and explain it in plain English.",
  "Reply with JSON only, matching the schema you are given.",
  "Every term must be copied EXACTLY as it is written in the page text (same words, same spelling).",
  "Each plain_meaning must make sense to a 12-year-old and must not use the term it explains.",
].join(" ");

export function preparePageText(text, max = MAX_PAGE_CHARS) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max) : clean;
}

export function buildPrompt(pageText) {
  return [
    "Find the 3 to 10 hardest jargon terms (technical words, acronyms, legal or financial phrases) in this page text.",
    "Also give the page topic and the school grade needed to read it.",
    "",
    "PAGE TEXT START",
    pageText,
    "PAGE TEXT END",
  ].join("\n");
}
