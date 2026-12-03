/**
 * Usage-coverage tests: the ledger's normalisation, idempotency and error
 * pricing, plus a structural guard that fails when a provider call site
 * bypasses instrumentation.
 *
 * Runs with a throwaway CLYRA_USAGE_DATA_DIR, so the real ledger is never
 * touched. No network access is required.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.CLYRA_USAGE_DATA_DIR = mkdtempSync(path.join(tmpdir(), "clyra-usage-coverage-"));
const { recordApiUsage, getApiUsageSummary, canonicalModel } = await import("../lib/api-usage-ledger.mjs");
const { METER_PROVIDERS } = await import("../lib/api-usage-meter.mjs");

const ledgerFile = () => path.join(process.env.CLYRA_USAGE_DATA_DIR, "api-usage-ledger.json");
const events = () => existsSync(ledgerFile()) ? JSON.parse(readFileSync(ledgerFile(), "utf8")).events : [];

// ── (a) model alias normalisation dedups the explicit/metered twin ─────────
{
  const before = events().length;
  const explicit = await recordApiUsage({ provider: "deepseek", model: "deepseek-flash", feature: "chat", usage: { inputTokens: 900, outputTokens: 300 } });
  assert.equal(explicit.model, "deepseek-v4-flash", "legacy alias is stored canonically");
  assert.equal(explicit.costStatus, "verified-rate", "canonical id resolves the verified price");
  const metered = await recordApiUsage({ provider: "deepseek", model: "deepseek-v4-flash", feature: "auto-metered", usage: { inputTokens: 900, outputTokens: 300 }, metered: true });
  assert.equal(events().length, before + 1, "alias twin must be one event, not two");
  assert.equal(metered.id, explicit.id, "the twin call resolves to the first event");
}

// The remaining legacy aliases map to the canonical V4 ids.
{
  assert.equal(canonicalModel("deepseek-chat"), "deepseek-v4-pro");
  assert.equal(canonicalModel("deepseek-reasoner"), "deepseek-v4-pro");
  assert.equal(canonicalModel("deepseek/deepseek-v4-flash"), "deepseek-v4-flash");
  const chat = await recordApiUsage({ provider: "deepseek", model: "deepseek-chat", feature: "chat", usage: { inputTokens: 100, outputTokens: 10 } });
  assert.equal(chat.model, "deepseek-v4-pro");
  assert.equal(chat.costStatus, "verified-rate");
}

// ── (b) ingest idempotency: one requestId never creates two events ─────────
{
  const before = events().length;
  const first = await recordApiUsage({ requestId: "coverage-ingest-fixed", provider: "deepseek", model: "deepseek-v4-flash", feature: "voice-call", usage: { inputTokens: 10, outputTokens: 5 } });
  const second = await recordApiUsage({ requestId: "coverage-ingest-fixed", provider: "deepseek", model: "deepseek-v4-flash", feature: "voice-call", usage: { inputTokens: 10, outputTokens: 5 } });
  assert.equal(second.id, first.id, "the retried ingest returns the original event");
  assert.equal(events().length, before + 1, "the retried ingest did not create a second event");
  assert.equal(events().at(-1).requestId, "coverage-ingest-fixed", "the requestId is stored on the event");
}

// ── (c) status error costs $0 ──────────────────────────────────────────────
{
  const before = events().length;
  const failed = await recordApiUsage({ provider: "deepseek", model: "deepseek-v4-flash", feature: "voice-call", status: "error", usage: { inputTokens: 500, outputTokens: 100 } });
  assert.equal(failed.costUsd, 0, "a failed call is charged nothing even with tokens present");
  assert.equal(failed.costStatus, "no-charge");
  assert.equal(failed.status, "error");
  const summary = await getApiUsageSummary();
  assert.equal(summary.total.requests, before + 1, "the error event itself is still counted once");
}

// ── (d) structural guard: no provider call site bypasses instrumentation ──
const SCAN_FILES = [
  "lib/openbrowser/browser-runtime.ts",
  "lib/tool-agent.ts",
  "lib/maps/agent.ts",
  "lib/chat-agent/agent.ts",
  "lib/ai/provider-router.ts",
  "lib/shorts/ai.ts",
  "lib/openfilm/routes.ts",
];

// The global meter must keep covering the public provider hosts: a regression
// here silently un-meters every direct fetch in the codebase.
const CANONICAL_HOSTS = [
  "api.deepseek.com",
  "api.anthropic.com",
  "api.openai.com",
  "generativelanguage.googleapis.com",
  "openrouter.ai",
];
for (const host of CANONICAL_HOSTS) {
  assert.ok(
    METER_PROVIDERS.some(({ host: pattern }) => pattern.test(host)),
    `the global meter host list must cover ${host}`,
  );
}

// Env-configurable bases are NOT metered reliably (a custom base URL resolves
// to a host the meter's regexes do not know), so a call site using one must
// record usage itself by importing the ledger. `selectProviders` marks the
// registry-resolved provider chain the same way.
const ENV_BASE_PATTERN = /\b(DEEPSEEK_BASE_URL|OPENAI_BASE_URL|MY_LLM_BASE_URL|GEMINI_BASE_URL|baseUrl|\.baseUrl|\.base\b|selectProviders|model-capability-registry)\b/;
const HARD_HOST_PATTERN = /https?:\/\/([a-z0-9.-]+)/gi;

const violations = [];
for (const relative of SCAN_FILES) {
  const file = path.join(root, relative);
  assert.ok(existsSync(file), `coverage scan target missing: ${relative}`);
  const source = readFileSync(file, "utf8");
  const hasLedger = /api-usage-ledger/.test(source);
  const hasFetch = /fetch\s*\(/.test(source);
  const usesConfigurableBase = hasFetch && ENV_BASE_PATTERN.test(source);
  const fetchPattern = /fetch\s*\(/g;
  let match;
  while ((match = fetchPattern.exec(source))) {
    const line = source.slice(0, match.index).split("\n").length;
    const window = source.slice(match.index, match.index + 500);
    if (usesConfigurableBase && !hasLedger) {
      violations.push(`${relative}:${line} — fetch uses an env-configurable provider base but the file does not import api-usage-ledger, so a custom base URL would bypass the global meter`);
    }
    for (const host of window.matchAll(HARD_HOST_PATTERN)) {
      const hostname = host[1].toLowerCase();
      const isProviderHost = CANONICAL_HOSTS.some((canonical) => hostname === canonical || hostname.endsWith(`.${canonical}`));
      if (isProviderHost && !hasLedger && !METER_PROVIDERS.some(({ host: pattern }) => pattern.test(hostname))) {
        violations.push(`${relative}:${line} — fetch to ${hostname} is not covered by the global meter and the file does not record usage`);
      }
    }
  }
}

if (violations.length) {
  console.error("usage-coverage: uninstrumented provider call sites found:\n  " + violations.join("\n  "));
  process.exit(1);
}

console.log("usage-coverage-tests: passed");
