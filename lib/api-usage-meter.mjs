/**
 * Automatic AI-usage metering for the whole server process.
 *
 * Wraps `fetch` once. Any call to a known model provider that succeeds is read for the provider's own `usage` fields
 * and written to the same ledger the Usage settings read, so a feature that forgets to record its spend is still
 * counted. Calls that already record themselves are de-duplicated by the ledger. Nothing about prompts or replies is
 * kept, and the caller receives the original response untouched (a clone is read in the background).
 */
import { recordApiUsage, usageFromAnthropic, usageFromGemini, usageFromOpenAi } from "./api-usage-ledger.mjs";

const PROVIDERS = [
  { name: "deepseek", host: /(^|\.)api\.deepseek\.com$/ },
  { name: "anthropic", host: /(^|\.)api\.anthropic\.com$/ },
  { name: "gemini", host: /(^|\.)generativelanguage\.googleapis\.com$/ },
  { name: "openai", host: /(^|\.)api\.openai\.com$/ },
  { name: "openrouter", host: /(^|\.)openrouter\.ai$/ },
];

/** The host patterns the global meter counts automatically; exported for the
 * coverage guard so a call site can be judged "metered" only against the real list. */
export const METER_PROVIDERS = PROVIDERS.map(({ name, host }) => ({ name, host }));

const empty = (usage) => !usage || !(usage.totalTokens > 0);

function requestInfo(input, init) {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const provider = PROVIDERS.find((candidate) => candidate.host.test(url.hostname));
  if (!provider) return null;
  let model = "";
  try { if (typeof init?.body === "string") model = String(JSON.parse(init.body)?.model || ""); } catch { /* not JSON */ }
  const fromPath = /\/models\/([^/:?]+)/.exec(url.pathname);
  if (!model && fromPath) model = decodeURIComponent(fromPath[1]);
  return { provider: provider.name, model: model || "unknown", path: url.pathname };
}

function usageOf(provider, payload) {
  if (provider === "anthropic") return usageFromAnthropic(payload);
  if (provider === "gemini") return usageFromGemini(payload);
  return usageFromOpenAi(payload);
}

/** Folds the events of a streamed reply into one usage figure. */
function usageFromStream(provider, text) {
  let merged = null;
  for (const line of text.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5).trim();
    if (!raw || raw === "[DONE]") continue;
    let chunk;
    try { chunk = JSON.parse(raw); } catch { continue; }
    if (provider === "anthropic") {
      const usage = chunk.message?.usage || chunk.usage;
      if (usage) merged = { ...(merged || {}), ...Object.fromEntries(Object.entries(usage).filter(([, value]) => value != null)) };
    } else if (chunk.usage || chunk.usageMetadata) {
      merged = chunk;
    }
  }
  if (!merged) return null;
  return provider === "anthropic" ? usageFromAnthropic({ usage: merged }) : usageOf(provider, merged);
}

export function installUsageMeter() {
  const marker = Symbol.for("clyra.usageMeter");
  if (globalThis[marker]) return;
  globalThis[marker] = true;
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    let info = null;
    try { info = requestInfo(input, init); } catch { /* not a URL we can read */ }
    const response = await realFetch(input, init);
    if (!info || !response.ok || !response.body) return response;
    const type = response.headers.get("content-type") || "";
    const copy = response.clone();
    void (async () => {
      try {
        const body = await copy.text();
        let usage = null;
        let model = info.model;
        if (/event-stream/i.test(type)) usage = usageFromStream(info.provider, body);
        else if (/json/i.test(type)) {
          const payload = JSON.parse(body);
          usage = usageOf(info.provider, payload);
          if (payload?.model) model = String(payload.model);
        }
        if (empty(usage)) return;
        await recordApiUsage({ provider: info.provider, model, feature: "auto-metered", usage, metered: true });
      } catch { /* metering must never affect the call */ }
    })();
    return response;
  };
}
