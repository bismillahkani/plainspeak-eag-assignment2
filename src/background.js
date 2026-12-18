// Service worker: injects the panel when the toolbar button is clicked, and
// runs the Gemini call + validation loop (lib/explain.js) for the panel.

import { handleExplain } from "./lib/explain.js";

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["src/content.css"] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["src/content.js"] });
  } catch (e) {
    console.warn("Plainspeak cannot run on this page:", e.message);
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "openOptions") chrome.runtime.openOptionsPage();
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "plainspeak") return;
  port.onMessage.addListener(async (msg) => {
    if (msg?.type !== "explain") return;
    const send = (m) => {
      try { port.postMessage(m); } catch { /* panel was closed */ }
    };
    const settings = await chrome.storage.local.get(["apiKey", "model", "maxRetries", "demoForceRetry"]);
    await handleExplain({ pageText: msg.pageText, settings, send });
  });
});
