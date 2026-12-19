// End-to-end test of the page side: runs the real content script in jsdom,
// wired to the real explain handler (schema + retry loop + Gemini client)
// with a fake Gemini API. Covers: panel renders, a bad first reply is
// retried, the good reply is highlighted on the page, and giving up.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { handleExplain } from "../src/lib/explain.js";

const root = new URL("../", import.meta.url);
const CONTENT_JS = readFileSync(new URL("src/content.js", root), "utf8");
const ARTICLE = readFileSync(new URL("demo/sample-article.html", root), "utf8");

const GOOD = {
  page_topic: "A central bank rate rise and what it means for loans",
  reading_level: 11,
  terms: [
    { term: "repo rate", plain_meaning: "The interest rate the central bank charges banks when it lends them money for a short time.", category: "financial", difficulty: 3 },
    { term: "basis points", plain_meaning: "A tiny unit for interest rates; 100 of them make one percent.", category: "financial", difficulty: 3 },
    { term: "EMI", plain_meaning: "The fixed amount you pay back to the bank every month for a loan.", category: "acronym", difficulty: 2 },
    { term: "stagflation", plain_meaning: "When prices keep rising but the economy stops growing.", category: "financial", difficulty: 4 },
  ],
};

const geminiResponse = (obj) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200 });

function setup({ replies, settings = {}, fetchImpl: customFetch }) {
  const dom = new JSDOM(ARTICLE, { runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  // jsdom gaps
  Object.defineProperty(window.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  window.Element.prototype.scrollIntoView = () => {};

  let calls = 0;
  const fetchImpl = customFetch ? async (...a) => { calls++; return customFetch(...a); } : async () => geminiResponse(replies[Math.min(calls++, replies.length - 1)]);
  const finished = new Promise((resolve) => {
    window.chrome = {
      runtime: {
        sendMessage() {},
        connect() {
          const listeners = [];
          return {
            onMessage: { addListener: (fn) => listeners.push(fn) },
            disconnect() {},
            postMessage(msg) {
              const send = (m) => {
                listeners.forEach((fn) => fn(structuredClone(m)));
                if (m.type === "result" || m.type === "error") setTimeout(resolve, 0);
              };
              handleExplain({ pageText: msg.pageText, settings: { apiKey: "fake", ...settings }, send, fetchImpl });
            },
          };
        },
      },
    };
  });
  window.eval(CONTENT_JS);
  const shadow = window.document.getElementById("plainspeak-host").shadowRoot;
  return { window, shadow, finished, calls: () => calls };
}

test("panel appears and a good reply highlights terms on the page", async () => {
  const { window, shadow, finished, calls } = setup({ replies: [GOOD] });
  assert.equal(shadow.querySelector(".go").textContent, "Explain the jargon on this page");
  shadow.querySelector(".go").click();
  await finished;

  assert.equal(calls(), 1);
  const marks = [...window.document.querySelectorAll("mark.plainspeak-term")];
  assert.ok(marks.length >= 4, `expected highlights, got ${marks.length}`);
  assert.ok(marks.some((m) => m.textContent === "stagflation" && /prices keep rising/.test(m.dataset.tip)));
  assert.equal(shadow.querySelectorAll(".term").length, 4);
  assert.match(shadow.querySelector(".log").textContent, /Attempt 1: every field passed validation/);
});

test("demo mode breaks the first reply, the panel shows the retry, then succeeds", async () => {
  const { window, shadow, finished, calls } = setup({ replies: [GOOD, GOOD], settings: { demoForceRetry: true } });
  shadow.querySelector(".go").click();
  await finished;

  assert.equal(calls(), 2);
  const log = shadow.querySelector(".log").textContent;
  assert.match(log, /Attempt 1: 1 validation error\. Sending the errors back and retrying\./);
  assert.match(log, /"flux capacitor" does not appear in the page text/);
  assert.match(log, /Attempt 2: every field passed validation/);
  assert.ok(window.document.querySelectorAll("mark.plainspeak-term").length >= 4);
});

test("after all retries fail the user is told, and nothing is highlighted", async () => {
  const bad = { ...GOOD, reading_level: 42 };
  const { window, shadow, finished, calls } = setup({ replies: [bad], settings: { maxRetries: 2 } });
  shadow.querySelector(".go").click();
  await finished;

  assert.equal(calls(), 3);
  assert.match(shadow.querySelector(".log").textContent, /couldn't get a valid answer after 3 attempts/);
  assert.equal(window.document.querySelectorAll("mark.plainspeak-term").length, 0);
  assert.equal(shadow.querySelector(".go").disabled, false);
});

test("without a key the panel asks for one", async () => {
  const { shadow, finished } = setup({ replies: [GOOD], settings: { apiKey: "" } });
  shadow.querySelector(".go").click();
  await finished;
  assert.match(shadow.querySelector(".log").textContent, /Add your Gemini API key/);
});

test("a streamed reply shows up live in the panel before it is validated", async () => {
  const full = JSON.stringify(GOOD);
  const cut = full.indexOf('"basis points"') + 20; // first chunk ends after the second term
  let release;
  const gate = new Promise((r) => (release = r));
  const enc = new TextEncoder();
  const sse = (t) => enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`);
  const fetchImpl = async (url) => {
    assert.match(url, /streamGenerateContent\?alt=sse/);
    const body = new ReadableStream({
      async start(c) { c.enqueue(sse(full.slice(0, cut))); await gate; c.enqueue(sse(full.slice(cut))); c.close(); },
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  };
  const { window, shadow, finished } = setup({ replies: [], fetchImpl });
  shadow.querySelector(".go").click();
  for (let i = 0; i < 50 && !shadow.querySelector(".livechips"); i++) await new Promise((r) => setTimeout(r, 10));

  const log = shadow.querySelector(".log").textContent;
  assert.match(log, /Attempt 1 of 2: streaming/);
  assert.deepEqual([...shadow.querySelectorAll(".livechips span")].map((s) => s.textContent), ["repo rate", "basis points"]);
  assert.equal(window.document.querySelectorAll("mark.plainspeak-term").length, 0, "nothing is highlighted before validation");

  release();
  await finished;
  assert.match(shadow.querySelector(".log").textContent, /Attempt 1: every field passed validation/);
  assert.ok(window.document.querySelectorAll("mark.plainspeak-term").length >= 4);
});
