import test from "node:test";
import assert from "node:assert/strict";
import {
  gmailQueryFromPrompt,
  notesFolderHint,
  wantsActivityReport,
  wantsEmailNotesArtifact,
  wantsFileTimeline,
} from "../lib/clyra-agent/mission-intents";

test("activity-report phrases enter the shared report mission", () => {
  assert.equal(wantsActivityReport("What happened with my project last week?"), true);
  assert.equal(wantsActivityReport("Give me a progress report"), true);
  assert.equal(wantsActivityReport("Show my activity"), true);
  assert.equal(wantsActivityReport("Explain what a progress report is"), false);
  assert.equal(wantsActivityReport("Tell me a joke"), false);
  assert.equal(wantsFileTimeline("What happened with my project last week?"), true);
});

test("email notes intent builds a sender-scoped Gmail search", () => {
  const prompt = "Look through my emails from Jordan Smith and make me notes for a financial report";
  assert.equal(wantsEmailNotesArtifact(prompt), true);
  assert.equal(gmailQueryFromPrompt(prompt), "from:(Jordan Smith)");
  assert.equal(notesFolderHint(prompt), "Finance");
});

test("generic inbox reads do not silently create Notes artifacts", () => {
  assert.equal(wantsEmailNotesArtifact("Show me the latest unread emails"), false);
});
