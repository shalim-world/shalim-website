const keep = setInterval(()=>{}, 1000);

const calls = [];
let mode = {};
globalThis.Netlify = { env: { get: (k) => mode.noKey ? undefined : (k === "RESEND_API_KEY" ? "test" : undefined) } };
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  calls.push({ url, body });
  if (url.includes("hsforms")) {
    if (mode.hsHang) return new Promise((_, rej) => opts.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "TimeoutError" }))));
    if (mode.hsNotOnForm && !mode.retried) { mode.retried = true; return new Response(JSON.stringify({ status: "error", errors: [{ message: "Error in 'fields.party_x'. Field not in form", errorType: "FIELD_NOT_IN_FORM_DEFINITION" }] }), { status: 400 }); }
    if (mode.hs500) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify({ inlineMessage: "ok" }), { status: 200 });
  }
  if (mode.resendFail) return new Response(JSON.stringify({ message: "nope" }), { status: 422 });
  return new Response(JSON.stringify({ id: "x" }), { status: 200 });
};
const { default: handler } = await import("../site/netlify/functions/send-priority-access.mjs");
const mk = (b) => new Request("https://x/.netlify/functions/send-priority-access", { method: "POST", headers: { "content-type": "application/json", referer: "https://shalim.world/" }, body: JSON.stringify(b) });
const base = { name: "Test Person Two", email: "t@example.com", country: "Australia", "collection-interest": "madrid", "preferred-language": "English", profile: "Other", consent: "on" };
async function run(label, m, b = base) { mode = m; calls.length = 0; const t = Date.now(); const r = await handler(mk(b)); console.log(label, r.status, JSON.stringify(await r.json()), "calls:", calls.map(c => c.url.includes("hsforms") ? "HS" : "RS").join(","), (Date.now()-t)+"ms"); return calls; }
const c = await run("normal", {});
console.log(JSON.stringify(c.find(x=>x.url.includes("hsforms")).body.fields.map(f=>f.name+"="+f.value)));
await run("hs500", { hs500: true });
await run("hsHang", { hsHang: true });
await run("notOnForm", { hsNotOnForm: true });
await run("resendFail", { resendFail: true });
await run("noKey", { noKey: true });
await run("honeypot", {}, { ...base, "bot-field": "x" });
await run("noConsent", {}, { ...base, consent: "" });
clearInterval(keep);
