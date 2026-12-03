import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.CLYRA_USAGE_DATA_DIR = mkdtempSync(path.join(tmpdir(), "clyra-usage-"));
const { recordApiUsage, getApiUsageSummary } = await import("../lib/api-usage-ledger.mjs");

// A verified rate is exact.
const verified = await recordApiUsage({ provider: "deepseek", model: "deepseek-v4-flash", feature: "chat", usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 } });
assert.equal(verified.costStatus, "verified-rate");
assert.ok(Math.abs(verified.costUsd - 0.42) < 1e-9);

// An unknown model is never $0: it is charged at a conservative rate, marked estimated, and rounded up.
const unknown = await recordApiUsage({ provider: "anthropic", model: "claude-mystery-9", feature: "chat", usage: { inputTokens: 1000, outputTokens: 1000 } });
assert.equal(unknown.costStatus, "estimated");
assert.ok(unknown.costUsd >= (1000 * 5 + 1000 * 25) / 1e6 * 1.05 - 1e-9, "at least the dearest known rate plus margin");

// A call with no readable usage still costs something small rather than nothing.
const blind = await recordApiUsage({ provider: "mystery", model: "x", feature: "other", usage: {} });
assert.ok(blind.costUsd > 0 && blind.costStatus === "estimated");

// A failed call costs nothing.
const failed = await recordApiUsage({ provider: "deepseek", model: "deepseek-v4-flash", feature: "chat", status: "error", usage: {} });
assert.equal(failed.costUsd, 0);

// The automatic meter and an explicit recorder seeing the same call count once.
const explicit = await recordApiUsage({ provider: "deepseek", model: "deepseek-v4-pro", feature: "chat", usage: { inputTokens: 900, outputTokens: 300 } });
const metered = await recordApiUsage({ provider: "deepseek", model: "deepseek-v4-pro", feature: "auto-metered", usage: { inputTokens: 880, cachedInputTokens: 20, outputTokens: 300 }, metered: true });
assert.equal(metered.id, explicit.id, "the twin is not counted twice");
// Two genuine explicit calls with identical numbers both count.
await recordApiUsage({ provider: "deepseek", model: "deepseek-v4-pro", feature: "chat", usage: { inputTokens: 900, outputTokens: 300 } });

const summary = await getApiUsageSummary();
assert.equal(summary.total.requests, 6);
assert.ok(summary.byFeature.some((item) => item.feature === "chat"));
assert.ok(summary.total.estimatedCostUsd > 0);
assert.equal(summary.total.unpricedRequests, 2);
console.log("usage-ledger-tests: passed");

// Events saved before estimates existed (no cost) are charged the same conservative estimate when read back.
import { mkdtempSync as mk, writeFileSync } from "node:fs";
const legacyDir = mk(path.join(tmpdir(), "clyra-usage-legacy-"));
writeFileSync(path.join(legacyDir, "api-usage-ledger.json"), JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), events: [
  { id: "old1", at: new Date().toISOString(), provider: "deepseek", model: "deepseek-flash", feature: "chat", status: "success", usage: { inputTokens: 100000, outputTokens: 8000, totalTokens: 108000 }, costUsd: null, costStatus: "unpriced" },
] }));
process.env.CLYRA_USAGE_DATA_DIR = legacyDir;
const legacy = await getApiUsageSummary();
assert.ok(legacy.total.costUsd > 0.04, "a legacy unpriced event now counts for something");
assert.equal(legacy.total.unpricedRequests, 1);
assert.ok(legacy.byModel[0].costUsd > 0);
console.log("usage-ledger-tests: legacy events passed");
