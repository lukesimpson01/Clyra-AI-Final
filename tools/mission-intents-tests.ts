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


import { wantsCompoundMission } from "../lib/clyra-agent/mission-intents";

test("compound mission detection recognises explicit action sequences", () => {
  assert.equal(wantsCompoundMission("Find MrBeast's latest video, clip the best moments, then add captions"), true);
  assert.equal(wantsCompoundMission("Compare three laptops and then write a buying brief"), true);
  assert.equal(wantsCompoundMission("Search my emails from Jordan and create a Notes summary"), true);
  assert.equal(wantsCompoundMission("Explain how to search for a video and then add captions"), false);
  assert.equal(wantsCompoundMission("What happens when I search and then save a file?"), false);
  assert.equal(wantsCompoundMission("Find the latest upload"), false);
  assert.equal(wantsCompoundMission("Tell me how to create a spreadsheet"), false);
});
