import assert from "node:assert/strict";
import { classifyVibeRequest, shouldAutoUsePlan } from "../lib/vibe-coder/harness/smart-mode-router";

const cases: Array<{ input: string; expectedPlan: boolean; label: string }> = [
  { input: "Change the button colour", expectedPlan: false, label: "single UI tweak" },
  { input: "Add a search box to settings", expectedPlan: false, label: "small feature" },
  { input: "Build a complete project management SaaS app with a dashboard", expectedPlan: true, label: "full application" },
  { input: "Add authentication and roles, a database schema and API integrations", expectedPlan: true, label: "cross-cutting integration" },
  { input: "Explain how the existing login flow works in this project", expectedPlan: false, label: "explanation" },
  { input: "First inspect the repo, then add the feature and finally run all tests", expectedPlan: true, label: "explicit multi-stage request" },
  { input: "Can you explain the current login flow and then show me where the config lives?", expectedPlan: false, label: "explanation with sequencing language" },
];

for (const item of cases) {
  assert.equal(shouldAutoUsePlan(item.input), item.expectedPlan, item.label);
}
assert.equal(classifyVibeRequest("Change the button colour").kind, "design_change");
assert.equal(classifyVibeRequest("Explain how the existing login flow works in this project").kind, "explain_code");
console.log(`vibe-auto-mode-routing: ${cases.length + 2} assertions passed`);
