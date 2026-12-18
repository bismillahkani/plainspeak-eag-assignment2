const fields = ["apiKey", "model", "maxRetries"];
const demoBox = document.getElementById("demoForceRetry");

chrome.storage.local.get(fields).then((saved) => {
  for (const f of fields) if (saved[f] !== undefined) document.getElementById(f).value = saved[f];
});
chrome.storage.local.get("demoForceRetry").then((s) => (demoBox.checked = !!s.demoForceRetry));

document.getElementById("save").addEventListener("click", async () => {
  const apiKey = document.getElementById("apiKey").value.trim();
  const model = document.getElementById("model").value.trim();
  const retriesRaw = document.getElementById("maxRetries").value.trim();
  const data = { apiKey, model, demoForceRetry: demoBox.checked };
  if (retriesRaw !== "") data.maxRetries = Math.max(0, Math.min(5, parseInt(retriesRaw, 10) || 0));
  await chrome.storage.local.set(data);
  if (retriesRaw === "") await chrome.storage.local.remove("maxRetries");
  const status = document.getElementById("status");
  status.textContent = "Saved";
  setTimeout(() => (status.textContent = ""), 1500);
});
