// Content script: the floating panel, page-text extraction and highlighting.
// Injected on demand by background.js when the toolbar button is clicked.

(() => {
  if (window.__plainspeak) {
    window.__plainspeak.toggle();
    return;
  }

  const CATEGORY_COLORS = {
    technical: "#2563eb",
    legal: "#7c3aed",
    financial: "#059669",
    medical: "#dc2626",
    acronym: "#d97706",
    other: "#64748b",
  };

  // ---------- page text ----------
  function getPageText() {
    const root = document.querySelector("article, main, [role=main]") || document.body;
    return root.innerText || "";
  }

  // ---------- highlighting ----------
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function clearHighlights() {
    document.querySelectorAll("mark.plainspeak-term").forEach((m) => {
      m.replaceWith(document.createTextNode(m.textContent));
    });
    document.body.normalize();
  }

  function highlightTerms(terms) {
    clearHighlights();
    const root = document.querySelector("article, main, [role=main]") || document.body;
    let count = 0;
    for (const t of terms) {
      const re = new RegExp(escapeRe(t.term).replace(/\s+/g, "\\s+"), "i");
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement;
          if (!p || p.closest("script, style, textarea, mark.plainspeak-term, #plainspeak-host")) {
            return NodeFilter.FILTER_REJECT;
          }
          return re.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        },
      });
      let marked = 0;
      let node;
      // Mark up to 3 occurrences per term so the page doesn't get noisy.
      while (marked < 3 && (node = walker.nextNode())) {
        const m = node.nodeValue.match(re);
        if (!m) continue;
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const mark = document.createElement("mark");
        mark.className = "plainspeak-term";
        mark.style.setProperty("--ps-color", CATEGORY_COLORS[t.category] || CATEGORY_COLORS.other);
        mark.dataset.tip = t.plain_meaning;
        mark.dataset.category = t.category;
        range.surroundContents(mark);
        marked++;
        count++;
      }
    }
    return count;
  }

  // Tooltip shared by all marks.
  const tip = document.createElement("div");
  tip.className = "plainspeak-tip";
  document.documentElement.appendChild(tip);
  document.addEventListener("mouseover", (e) => {
    const mark = e.target.closest?.("mark.plainspeak-term");
    if (!mark) { tip.style.display = "none"; return; }
    tip.textContent = mark.dataset.tip;
    const r = mark.getBoundingClientRect();
    tip.style.display = "block";
    tip.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 300))}px`;
    tip.style.top = `${r.bottom + 6}px`;
  });

  // ---------- panel ----------
  const host = document.createElement("div");
  host.id = "plainspeak-host";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .panel { position: fixed; top: 16px; right: 16px; z-index: 2147483647; width: 340px; max-height: calc(100vh - 32px);
        display: flex; flex-direction: column; background: #fff; color: #0f172a; border-radius: 14px;
        box-shadow: 0 12px 40px rgba(15,23,42,.25); font: 14px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; overflow: hidden; }
      header { display: flex; align-items: center; gap: 8px; padding: 12px 14px; background: #0f172a; color: #fff; }
      header b { flex: 1; font-size: 15px; }
      header button { background: none; border: 0; color: #cbd5e1; font-size: 18px; cursor: pointer; }
      .body { padding: 12px 14px; overflow: auto; }
      .go { width: 100%; padding: 10px; border: 0; border-radius: 10px; background: #2563eb; color: #fff; font-weight: 600; font-size: 14px; cursor: pointer; }
      .go:disabled { background: #94a3b8; cursor: default; }
      .log { margin: 10px 0 0; padding: 0; list-style: none; font-size: 12.5px; }
      .log li { padding: 6px 8px; border-radius: 8px; margin-bottom: 6px; background: #f1f5f9; }
      .log li.failed { background: #fef3c7; }
      .log li.passed { background: #dcfce7; }
      .log li.gave_up, .log li.error { background: #fee2e2; }
      .log ul { margin: 4px 0 0 16px; padding: 0; }
      .live { margin-top: 6px; padding: 6px 8px; border-radius: 8px; background: #0f172a; color: #e2e8f0; font: 11.5px/1.45 ui-monospace, Consolas, monospace; height: 74px; overflow: hidden; white-space: pre-wrap; word-break: break-all; display: flex; flex-direction: column; justify-content: flex-end; }
      .live .cur { display: inline-block; width: 7px; height: 12px; background: #60a5fa; vertical-align: -2px; animation: blink 1s steps(1) infinite; }
      @keyframes blink { 50% { opacity: 0; } }
      .livechips { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px; }
      .livechips span { padding: 1px 7px; border-radius: 999px; background: #dbeafe; color: #1e3a8a; font-size: 11.5px; }
      .meta { margin: 12px 0 6px; color: #475569; font-size: 13px; }
      .term { padding: 8px 0; border-top: 1px solid #e2e8f0; }
      .term .name { font-weight: 600; }
      .chip { display: inline-block; margin-left: 6px; padding: 0 7px; border-radius: 999px; color: #fff; font-size: 11px; vertical-align: 1px; }
      .dots { color: #f59e0b; letter-spacing: 1px; font-size: 11px; margin-left: 4px; }
      .term p { margin: 3px 0 0; color: #334155; }
      .hint { color: #64748b; font-size: 12px; margin-top: 8px; }
      a { color: #2563eb; }
    </style>
    <div class="panel" role="dialog" aria-label="Plainspeak">
      <header><span>🗣️</span><b>Plainspeak</b><button class="close" title="Close">×</button></header>
      <div class="body">
        <button class="go">Explain the jargon on this page</button>
        <ul class="log"></ul>
        <div class="results"></div>
      </div>
    </div>`;
  document.documentElement.appendChild(host);

  const $ = (sel) => shadow.querySelector(sel);
  const goBtn = $(".go");
  const log = $(".log");
  const results = $(".results");

  function addLog(cls, html) {
    const li = document.createElement("li");
    li.className = cls;
    li.innerHTML = html;
    log.appendChild(li);
    li.scrollIntoView({ block: "nearest" });
    return li;
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const errorList = (errors) => `<ul>${errors.slice(0, 5).map((e) => `<li>${esc(e)}</li>`).join("")}${errors.length > 5 ? `<li>…and ${errors.length - 5} more</li>` : ""}</ul>`;

  // Live view of a streamed reply: the tail of the raw JSON as it arrives,
  // plus each term as soon as its "term" field is complete.
  let liveLi = null;
  function showStreaming(ev) {
    if (!liveLi) return;
    const terms = [...ev.text.matchAll(/"term"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    const tail = ev.text.length > 160 ? "…" + ev.text.slice(-160) : ev.text;
    liveLi.innerHTML = `✍️ Attempt ${ev.attempt} of ${ev.totalAttempts}: streaming… ${ev.text.length.toLocaleString()} characters` +
      `<div class="live"><div>${esc(tail)}<span class="cur"></span></div></div>` +
      (terms.length ? `<div class="livechips">${terms.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : "");
  }

  function onProgress(ev) {
    if (ev.type === "calling") {
      liveLi = addLog("calling", `⏳ Attempt ${ev.attempt} of ${ev.totalAttempts}: asking Gemini…`);
    } else if (ev.type === "streaming") {
      showStreaming(ev);
    } else if (ev.type === "passed") {
      if (liveLi) liveLi.innerHTML = `⏳ Attempt ${ev.attempt} of ${ev.totalAttempts}: reply received`;
      addLog("passed", `✅ Attempt ${ev.attempt}: every field passed validation`);
    } else if (ev.type === "failed") {
      if (liveLi) liveLi.innerHTML = `⏳ Attempt ${ev.attempt} of ${ev.totalAttempts}: reply received`;
      const retry = ev.attempt < ev.totalAttempts ? " Sending the errors back and retrying." : "";
      addLog("failed", `⚠️ Attempt ${ev.attempt}: ${ev.errors.length} validation error${ev.errors.length > 1 ? "s" : ""}.${retry}${errorList(ev.errors)}`);
    } else if (ev.type === "gave_up") {
      addLog("gave_up", `❌ Sorry, I couldn't get a valid answer after ${ev.totalAttempts} attempts, so I'm not showing anything I can't trust.`);
    }
  }

  function renderResult(value) {
    const marked = highlightTerms(value.terms);
    results.innerHTML = `
      <div class="meta"><b>${esc(value.page_topic)}</b><br>Reading level: grade ${value.reading_level} · ${value.terms.length} terms, ${marked} highlighted on the page</div>
      ${value.terms
        .map(
          (t) => `<div class="term"><span class="name">${esc(t.term)}</span><span class="chip" style="background:${CATEGORY_COLORS[t.category] || CATEGORY_COLORS.other}">${esc(t.category)}</span><span class="dots" title="difficulty ${t.difficulty}/5">${"●".repeat(t.difficulty)}${"○".repeat(5 - t.difficulty)}</span><p>${esc(t.plain_meaning)}</p></div>`
        )
        .join("")}
      <div class="hint">Hover any highlighted word on the page to see its meaning.</div>`;
  }

  goBtn.addEventListener("click", () => {
    goBtn.disabled = true;
    goBtn.textContent = "Working…";
    log.innerHTML = "";
    results.innerHTML = "";
    clearHighlights();

    const port = chrome.runtime.connect({ name: "plainspeak" });
    const done = () => {
      goBtn.disabled = false;
      goBtn.textContent = "Explain again";
      try { port.disconnect(); } catch { /* already closed */ }
    };
    port.onMessage.addListener((msg) => {
      if (msg.type === "progress") onProgress(msg.event);
      else if (msg.type === "result") {
        if (msg.result.ok) renderResult(msg.result.value);
        done();
      } else if (msg.type === "error") {
        addLog("error", `❌ ${esc(msg.message)}${msg.needsKey ? ` <a href="#" class="opts">Open options</a>` : ""}`);
        shadow.querySelector(".opts")?.addEventListener("click", (e) => {
          e.preventDefault();
          chrome.runtime.sendMessage({ type: "openOptions" });
        });
        done();
      }
    });
    port.postMessage({ type: "explain", pageText: getPageText() });
  });

  function toggle() {
    host.style.display = host.style.display === "none" ? "" : "none";
  }
  $(".close").addEventListener("click", () => {
    host.style.display = "none";
  });

  window.__plainspeak = { toggle };
})();
