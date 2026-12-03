import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { homedir, platform } from "node:os";
import path from "node:path";

const VERSION = 1;
const MAX_EVENTS = 10_000;

function dataDirectory() {
  if (process.env.CLYRA_USAGE_DATA_DIR) return process.env.CLYRA_USAGE_DATA_DIR;
  if (platform() === "win32") return path.join(process.env.APPDATA || path.join(homedir(), "AppData", "Roaming"), "Clyra");
  if (platform() === "darwin") return path.join(homedir(), "Library", "Application Support", "Clyra");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "Clyra");
}

const ledgerFile = () => path.join(dataDirectory(), "api-usage-ledger.json");
const lockFile = () => `${ledgerFile()}.lock`;
const emptyLedger = () => ({ version: VERSION, updatedAt: new Date().toISOString(), events: [] });

async function sleep(ms) { await new Promise((resolve) => setTimeout(resolve, ms)); }

async function acquireLock() {
  const lock = lockFile();
  await mkdir(path.dirname(lock), { recursive: true });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      await writeFile(lock, String(process.pid), { flag: "wx" });
      return async () => { await unlink(lock).catch(() => undefined); };
    } catch {
      const age = await stat(lock).then((item) => Date.now() - item.mtimeMs).catch(() => 0);
      if (age > 12_000) await unlink(lock).catch(() => undefined);
      await sleep(18 + Math.min(attempt * 3, 90));
    }
  }
  throw new Error("Usage ledger is busy");
}

async function readLedger() {
  try {
    const value = JSON.parse(await readFile(ledgerFile(), "utf8"));
    return value?.version === VERSION && Array.isArray(value.events) ? value : emptyLedger();
  } catch { return emptyLedger(); }
}

async function saveLedger(ledger) {
  const file = ledgerFile();
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, JSON.stringify(ledger), "utf8");
  await rename(temporary, file);
}

// Verified public token prices in USD per one million tokens. Unknown model
// aliases deliberately have no entry: reporting an invented cost is worse than
// showing "unpriced". Operators can supply exact contract rates through
// CLYRA_USAGE_PRICING_JSON, e.g. {"provider/model":{"input":1,"output":2}}.
const VERIFIED_PRICES = {
  "deepseek/deepseek-v4-flash": { input: 0.14, cachedInput: 0.0028, output: 0.28, source: "DeepSeek API pricing" },
  "deepseek/deepseek-v4-pro": { input: 0.435, cachedInput: 0.003625, output: 0.87, source: "DeepSeek API pricing" },
  // Anthropic's standard cache read is 10% of input and its default 5-minute
  // cache write is 125% of input. This app requests the default ephemeral
  // cache lifetime for computer use, so the returned cache-creation token
  // count can be priced rather than silently folded into regular input.
  "anthropic/claude-haiku-4-5": { input: 1, cachedInput: 0.1, cacheWrite: 1.25, output: 5, source: "Anthropic API pricing" },
  "anthropic/claude-sonnet-4-5": { input: 3, cachedInput: 0.3, cacheWrite: 3.75, output: 15, source: "Anthropic API pricing" },
  "anthropic/claude-opus-5": { input: 5, cachedInput: 0.5, cacheWrite: 6.25, output: 25, source: "Anthropic API pricing" },
  // ── Google Gemini ─────────────────────────────────────────────────────
  // Paid-tier rates from ai.google.dev/gemini-api/docs/pricing, Sept 2026.
  // Gemini's audio input is billed at a higher rate than text/image/video;
  // the text rate is used here because Clyra's Gemini calls are vision and
  // text (see tools/gemini-vision.mjs), not audio input. An audio-input
  // Gemini path would need its own entry rather than reusing this one.
  //
  // These were previously absent, so real Gemini traffic was recorded as
  // "unpriced" and silently contributed $0 to totals.
  "gemini/gemini-3.1-flash-lite": { input: 0.25, cachedInput: 0.025, output: 1.5, source: "Google Gemini API pricing" },
  "google/gemini-3.1-flash-lite": { input: 0.25, cachedInput: 0.025, output: 1.5, source: "Google Gemini API pricing" },
  "gemini/gemini-3.1-pro": { input: 2, cachedInput: 0.2, output: 12, source: "Google Gemini API pricing (≤200k prompt)" },
  "google/gemini-3.1-pro": { input: 2, cachedInput: 0.2, output: 12, source: "Google Gemini API pricing (≤200k prompt)" },
  // ── Fish Audio ────────────────────────────────────────────────────────
  // Not token-priced. Fish bills TTS by the UTF-8 byte length of the request
  // text and ASR by audio duration, so these carry unit rates instead of
  // input/output token rates. Verified against Fish's published pricing
  // (docs.fish.audio → Pricing & Rate Limits), September 2026.
  //
  // Byte length matters rather than character count: non-Latin scripts use
  // 3–4 bytes per character, so pricing by characters would undercharge them
  // substantially. Callers pass `units.inputUtf8Bytes` for this reason.
  "fish-audio/s1": { perMillionUtf8Bytes: 15, source: "Fish Audio pricing (TTS)" },
  "fish-audio/s2-pro": { perMillionUtf8Bytes: 15, source: "Fish Audio pricing (TTS)" },
  "fish-audio/s2.1-pro": { perMillionUtf8Bytes: 15, source: "Fish Audio pricing (TTS)" },
  // Priced at the paid rate on purpose. A free tier is a quota that runs out,
  // not a price: recording $0 for it would understate real cost the moment
  // the allowance is exhausted, and would make the ledger disagree with the
  // provider invoice. Cost here always reflects the paid rate.
  "fish-audio/s2.1-pro-free": { perMillionUtf8Bytes: 15, source: "Fish Audio pricing (paid rate applied)" },
  // Fish rounds ASR duration up to the nearest second when billing.
  "fish-audio/transcribe-1": { perAudioHour: 0.36, roundAudioToSecond: true, source: "Fish Audio pricing (ASR)" },
  "fish-audio/fish-asr": { perAudioHour: 0.36, roundAudioToSecond: true, source: "Fish Audio pricing (ASR)" },
  "fish-audio/voice-design-1": { perRequest: 0.01, source: "Fish Audio pricing (voice design)" },
};

function customPrices() {
  try { return JSON.parse(process.env.CLYRA_USAGE_PRICING_JSON || "{}"); } catch { return {}; }
}

function normalizedModel(model = "") {
  return String(model).trim().toLowerCase().replace(/-\d{8}$/, "");
}

/**
 * Legacy aliases are retired provider-side but still appear in call sites and
 * in env vars. Normalising them to the canonical V4 ids BEFORE recording makes
 * the explicit recorder and the auto-meter write the same model string, so the
 * twin-dedup merges them into one event instead of double-counting one request.
 * Mirrors lib/deepseek-models.ts (DEEPSEEK_FLASH_MODEL / DEEPSEEK_PRO_MODEL),
 * replicated here because the ledger is ESM and cannot import TypeScript.
 */
const MODEL_ALIASES = Object.freeze({
  "deepseek-chat": "deepseek-v4-pro",
  "deepseek-reasoner": "deepseek-v4-pro",
  "deepseek-flash": "deepseek-v4-flash",
  flash: "deepseek-v4-flash",
  glsh: "deepseek-v4-flash",
  pro: "deepseek-v4-pro",
});

export function canonicalModel(model = "") {
  let value = normalizedModel(model);
  // Provider-prefixed ids such as "deepseek/deepseek-v4-flash" are how some
  // SDKs echo the model; the provider is recorded separately on the event.
  value = value.replace(/^deepseek\//, "");
  return MODEL_ALIASES[value] || value;
}

/** Provider family for a base URL, for call sites that know their endpoint but not a provider id. */
export function providerFromBaseUrl(value = "") {
  const url = String(value).toLowerCase();
  if (url.includes("api.openai.com")) return "openai";
  if (url.includes("deepseek.com")) return "deepseek";
  if (url.includes("api.anthropic.com")) return "anthropic";
  if (url.includes("generativelanguage.googleapis.com")) return "gemini";
  if (url.includes("openrouter.ai")) return "openrouter";
  return "openai-compatible";
}

function resolvePrice(provider, model) {
  const key = `${String(provider).toLowerCase()}/${normalizedModel(model)}`;
  const custom = customPrices();
  // Claude Sonnet 5 has a documented introductory price through 31 August
  // 2026. The ledger uses the usage event's date (not the viewer's date), so
  // past events remain correct after the scheduled rate transition.
  if (key === "anthropic/claude-sonnet-5") {
    const introductory = new Date() < new Date("2026-09-01T00:00:00Z");
    return introductory
      ? { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 10, source: "Anthropic API pricing (introductory rate)" }
      : { input: 3, cachedInput: 0.3, cacheWrite: 3.75, output: 15, source: "Anthropic API pricing" };
  }
  return custom[key] || VERIFIED_PRICES[key] || null;
}

// When a model has no verified rate, usage is still charged — at a deliberately high rate for its provider family,
// plus a small margin. Reporting $0 for something that cost money is worse than reporting a little too much.
const FALLBACK_PRICES = {
  anthropic: { input: 5, cachedInput: 0.5, cacheWrite: 6.25, output: 25 },
  deepseek: { input: 0.435, cachedInput: 0.0036, output: 0.87 },
  gemini: { input: 2, cachedInput: 0.2, output: 12 },
  google: { input: 2, cachedInput: 0.2, output: 12 },
  openai: { input: 5, cachedInput: 0.5, output: 15 },
  openrouter: { input: 5, cachedInput: 0.5, output: 15 },
};
const DEFAULT_FALLBACK = { input: 3, cachedInput: 0.3, output: 15 };
const ESTIMATE_MARGIN = 1.05;
const FLAT_REQUEST_ESTIMATE = 0.001;
const roundUp = (value) => Math.ceil(value * 1e6) / 1e6;

function estimateCost(provider, tokens, units) {
  const priced = computeCost(FALLBACK_PRICES[provider] || DEFAULT_FALLBACK, tokens, units);
  const base = tokens.totalTokens > 0 && priced != null ? priced : FLAT_REQUEST_ESTIMATE;
  return roundUp(base * ESTIMATE_MARGIN);
}

/** The cost an event counts for. Older events saved with no cost are charged the same conservative estimate as new ones. */
function effectiveCost(event) {
  if (event.costUsd != null) return event.costUsd;
  if (event.status === "error") return 0;
  return estimateCost(String(event.provider || "").toLowerCase(), { ...{ inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 }, ...(event.usage || {}) }, event.units);
}
const isEstimated = (event) => event.costStatus === "estimated" || (event.costUsd == null && event.status !== "error");

function finite(value) { return Number.isFinite(Number(value)) ? Number(value) : 0; }

/**
 * Cost in USD for one request, from whichever metering the provider bills on.
 *
 * Token rates and unit rates are summed rather than treated as alternatives:
 * a single request can legitimately carry both (a multimodal call billing
 * tokens plus per-image fees). A price entry with no matching usage
 * contributes nothing, so this stays correct for token-only and unit-only
 * providers alike.
 *
 * Returns null — not 0 — when nothing can be priced, so "unpriced" stays
 * visibly distinct from "genuinely free" in the ledger and the UI.
 */
function computeCost(price, tokens, units) {
  if (!price) return null;
  let cost = 0;
  let priced = false;

  const tokenRate =
    tokens.inputTokens * finite(price.input)
    + tokens.cachedInputTokens * finite(price.cachedInput ?? price.input)
    + tokens.cacheWriteTokens * finite(price.cacheWrite ?? price.input)
    + tokens.outputTokens * finite(price.output);
  if (price.input != null || price.output != null) {
    cost += tokenRate / 1_000_000;
    priced = true;
  }

  const measured = units && typeof units === "object" ? units : {};

  if (price.perMillionUtf8Bytes != null) {
    // Prefer real byte length; fall back to characters only when that is all
    // the caller measured, which is exact for ASCII and low for other scripts.
    const bytes = measured.inputUtf8Bytes != null
      ? finite(measured.inputUtf8Bytes)
      : finite(measured.inputCharacters);
    cost += (bytes * finite(price.perMillionUtf8Bytes)) / 1_000_000;
    priced = true;
  }

  if (price.perAudioHour != null) {
    let seconds = finite(measured.audioSeconds);
    if (price.roundAudioToSecond) seconds = Math.ceil(seconds);
    cost += (seconds / 3600) * finite(price.perAudioHour);
    priced = true;
  }

  if (price.perRequest != null) {
    const requests = measured.requests != null ? finite(measured.requests) : 1;
    cost += requests * finite(price.perRequest);
    priced = true;
  }

  if (price.perImage != null) {
    cost += finite(measured.images) * finite(price.perImage);
    priced = true;
  }

  if (price.perSearch != null) {
    cost += finite(measured.searches) * finite(price.perSearch);
    priced = true;
  }

  return priced ? cost : null;
}

export function usageFromOpenAi(payload = {}) {
  const usage = payload?.usage || {};
  const prompt = finite(usage.prompt_tokens ?? usage.input_tokens);
  const completion = finite(usage.completion_tokens ?? usage.output_tokens);
  const details = usage.prompt_tokens_details || usage.input_tokens_details || {};
  const cached = finite(details.cached_tokens ?? details.cache_read_input_tokens);
  return { inputTokens: Math.max(0, prompt - cached), cachedInputTokens: cached, outputTokens: completion, totalTokens: finite(usage.total_tokens) || prompt + completion };
}

export function usageFromAnthropic(payload = {}) {
  const usage = payload?.usage || {};
  return {
    inputTokens: finite(usage.input_tokens),
    cachedInputTokens: finite(usage.cache_read_input_tokens),
    cacheWriteTokens: finite(usage.cache_creation_input_tokens),
    outputTokens: finite(usage.output_tokens),
    totalTokens: finite(usage.input_tokens) + finite(usage.cache_read_input_tokens) + finite(usage.cache_creation_input_tokens) + finite(usage.output_tokens),
  };
}

export function usageFromGemini(payload = {}) {
  const usage = payload?.usageMetadata || payload?.usage_metadata || {};
  return {
    inputTokens: finite(usage.promptTokenCount ?? usage.prompt_token_count),
    cachedInputTokens: finite(usage.cachedContentTokenCount ?? usage.cached_content_token_count),
    outputTokens: finite(usage.candidatesTokenCount ?? usage.candidates_token_count),
    totalTokens: finite(usage.totalTokenCount ?? usage.total_token_count),
  };
}

export async function recordApiUsage(input) {
  const provider = String(input.provider || "unknown").toLowerCase();
  const model = canonicalModel(input.model);
  const tokens = {
    inputTokens: finite(input.usage?.inputTokens),
    cachedInputTokens: finite(input.usage?.cachedInputTokens),
    cacheWriteTokens: finite(input.usage?.cacheWriteTokens),
    outputTokens: finite(input.usage?.outputTokens),
    totalTokens: finite(input.usage?.totalTokens),
  };
  if (!tokens.totalTokens) tokens.totalTokens = tokens.inputTokens + tokens.cachedInputTokens + tokens.cacheWriteTokens + tokens.outputTokens;
  const price = resolvePrice(provider, model);
  const measured = input.costUsd != null ? finite(input.costUsd) : computeCost(price, tokens, input.units);
  const failed = input.status === "error";
  const costUsd = failed ? 0 : measured != null ? measured : estimateCost(provider, tokens, input.units);
  // A caller-supplied requestId makes an event idempotent: an out-of-process
  // reporter (voice pipeline, clipper) can retry its ingest safely because the
  // same requestId never creates two events. The generated hash stays unique
  // per write even when no id is supplied.
  const requestId = String(input.requestId || "").trim();
  const event = {
    id: createHash("sha256").update(`${Date.now()}:${Math.random()}:${provider}:${model}:${input.feature || "other"}`).digest("hex").slice(0, 18),
    at: new Date().toISOString(),
    provider, model, feature: String(input.feature || "other"),
    status: failed ? "error" : "success",
    usage: tokens,
    units: input.units && typeof input.units === "object" ? input.units : undefined,
    costUsd,
    costStatus: failed ? "no-charge" : input.costUsd != null ? "provider-reported" : measured != null ? "verified-rate" : "estimated",
    priceSource: failed ? null : price?.source || (measured == null ? "Conservative estimate (no verified rate for this model)" : null),
    metered: input.metered === true,
    ...(requestId ? { requestId } : {}),
  };
  const release = await acquireLock();
  try {
    const ledger = await readLedger();
    if (requestId) {
      const existing = ledger.events.find((other) => other.requestId === requestId);
      if (existing) return existing;
    }
    // The automatic meter and an explicit recorder can both see the same call: keep one.
    // A generous window because several in-flight streams can interleave between the two writers.
    const twin = ledger.events.slice(-200).find((other) => other.metered !== event.metered
      && other.provider === event.provider && other.model === event.model && event.usage.totalTokens > 0
      && other.usage?.outputTokens === event.usage.outputTokens
      && Math.abs(finite(other.usage?.totalTokens) - event.usage.totalTokens) <= Math.max(8, event.usage.totalTokens * 0.03)
      && Math.abs(Date.parse(other.at) - Date.parse(event.at)) < 30_000);
    if (twin) return twin;
    ledger.events = [...ledger.events, event].slice(-MAX_EVENTS);
    ledger.updatedAt = event.at;
    await saveLedger(ledger);
  } finally { await release(); }
  return event;
}

export async function getApiUsageSummary() {
  const ledger = await readLedger();
  const now = Date.now();
  const sinceDay = now - 24 * 60 * 60 * 1000;
  const summarize = (events) => events.reduce((total, event) => ({
    requests: total.requests + 1,
    pricedRequests: total.pricedRequests + (event.costUsd != null ? 1 : 0),
    unpricedRequests: total.unpricedRequests + (isEstimated(event) ? 1 : 0),
    estimatedCostUsd: total.estimatedCostUsd + (isEstimated(event) ? effectiveCost(event) : 0),
    costUsd: total.costUsd + effectiveCost(event),
    tokens: total.tokens + finite(event.usage?.totalTokens),
  }), { requests: 0, pricedRequests: 0, unpricedRequests: 0, estimatedCostUsd: 0, costUsd: 0, tokens: 0 });
  const groups = new Map();
  for (const event of ledger.events) {
    const key = `${event.provider}:${event.model}`;
    const current = groups.get(key) || { provider: event.provider, model: event.model, requests: 0, tokens: 0, costUsd: 0, unpricedRequests: 0, lastUsedAt: event.at };
    current.requests += 1; current.tokens += finite(event.usage?.totalTokens); current.costUsd += effectiveCost(event);
    current.unpricedRequests += isEstimated(event) ? 1 : 0;
    if (event.at > current.lastUsedAt) current.lastUsedAt = event.at;
    groups.set(key, current);
  }
  const features = new Map();
  for (const event of ledger.events) {
    const key = event.feature || "other";
    const current = features.get(key) || { feature: key, requests: 0, tokens: 0, costUsd: 0 };
    current.requests += 1; current.tokens += finite(event.usage?.totalTokens); current.costUsd += effectiveCost(event);
    features.set(key, current);
  }
  const since = (days) => ledger.events.filter((event) => Date.parse(event.at) >= now - days * 86_400_000);
  return {
    ok: true,
    currency: "USD",
    updatedAt: ledger.updatedAt,
    total: summarize(ledger.events),
    today: summarize(ledger.events.filter((event) => Date.parse(event.at) >= sinceDay)),
    week: summarize(since(7)),
    month: summarize(since(30)),
    byFeature: [...features.values()].sort((a, b) => b.costUsd - a.costUsd),
    byModel: [...groups.values()].sort((a, b) => Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt)),
    recent: ledger.events.slice(-30).reverse().map((event) => ({ ...event, costUsd: effectiveCost(event), costStatus: isEstimated(event) ? "estimated" : event.costStatus })),
    methodology: "Usage is read from each provider's own response. Dollar totals use verified public rates; where a model has no verified rate it is charged at a conservative rate for its provider (plus a small margin) and marked Estimated, so totals never fall short of what was really spent.",
  };
}

export async function clearApiUsage() {
  const release = await acquireLock();
  try { await saveLedger(emptyLedger()); } finally { await release(); }
}

/** Requests + tokens in the trailing N days — the window the quota engine
 * checks against. Rolling, not calendar-month, so it doesn't reset to zero
 * usage on the 1st the way a naive "requests this month" counter would. */
export async function getUsageInWindow(days) {
  const ledger = await readLedger();
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const inWindow = ledger.events.filter((event) => Date.parse(event.at) >= since);
  return {
    requests: inWindow.length,
    tokens: inWindow.reduce((sum, event) => sum + finite(event.usage?.totalTokens), 0),
    costUsd: inWindow.reduce((sum, event) => sum + effectiveCost(event), 0),
  };
}

/** Daily series for the trailing N days with every day present — including
 * zero-usage days — so a chart never silently skips a quiet day. */
export async function getDailyUsageSeries(days) {
  const ledger = await readLedger();
  const dayKey = (iso) => iso.slice(0, 10);
  const today = new Date();
  const buckets = new Map();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - offset);
    const key = date.toISOString().slice(0, 10);
    buckets.set(key, { date: key, requests: 0, tokens: 0, costUsd: 0 });
  }
  const earliestKey = [...buckets.keys()][0];
  for (const event of ledger.events) {
    const key = dayKey(event.at);
    if (key < earliestKey) continue;
    const bucket = buckets.get(key);
    if (!bucket) continue; // event newer than "today" (clock skew) — ignore rather than misplace
    bucket.requests += 1;
    bucket.tokens += finite(event.usage?.totalTokens);
    bucket.costUsd += effectiveCost(event);
  }
  return [...buckets.values()];
}
