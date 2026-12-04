import assert from "node:assert/strict";
import { isNotchBuildStale } from "../electron/notch-build-freshness.mjs";

assert.equal(isNotchBuildStale(Number.NaN, [1_000]), true, "a missing bundle must build");
assert.equal(isNotchBuildStale(2_000, [1_000, 1_900]), false, "older inputs reuse the existing bundle");
assert.equal(isNotchBuildStale(2_000, [2_100], 250), false, "checkout timestamp noise is tolerated");
assert.equal(isNotchBuildStale(2_000, [2_251], 250), true, "a pulled source change rebuilds the bundle");
assert.equal(isNotchBuildStale(2_000, [1_900, 3_000]), true, "the newest Swift input controls freshness");
assert.equal(isNotchBuildStale(2_000, [Number.NaN, 2_251], 250), true, "unreadable inputs do not hide newer sources");

console.log("notch-build-freshness: 6 assertions passed");
