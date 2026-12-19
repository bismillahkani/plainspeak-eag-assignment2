// Demo mode: corrupt the FIRST real model reply on purpose, so the retry loop
// is guaranteed to show up when recording a demo. Off by default; turned on
// with a clearly labelled checkbox on the options page.

export const FAKE_TERM = "flux capacitor";

export function breakFirstReply(callModel) {
  let calls = 0;
  return async (messages, opts) => {
    const text = await callModel(messages, opts);
    calls++;
    if (calls !== 1) return text;
    try {
      const obj = JSON.parse(text);
      if (Array.isArray(obj.terms) && obj.terms.length) {
        obj.terms[0].term = FAKE_TERM; // a term that is not on the page
        const broken = JSON.stringify(obj);
        opts?.onChunk?.(broken, ""); // let the live view show the broken reply too
        return broken;
      }
    } catch {
      /* already broken, leave it */
    }
    return text;
  };
}
