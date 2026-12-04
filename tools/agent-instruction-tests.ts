import assert from "node:assert/strict";
import { extractReplacementInstruction, isExplicitStopInstruction } from "../src/lib/agentInstruction";

const replacements: Array<[string, string]> = [
  ["Stop that and instead build the notes workflow", "build the notes workflow"],
  ["Cancel the current task, then research this topic", "research this topic"],
  ["Please abandon this and create a new plan", "create a new plan"],
  ["Scrap the task and then search my inbox", "search my inbox"],
  ["Stop doing that. Create a project brief", "Create a project brief"],
];
for (const [input, expected] of replacements) assert.equal(extractReplacementInstruction(input), expected);
assert.equal(extractReplacementInstruction("Also add Instagram as a source"), null);
assert.equal(extractReplacementInstruction("Change the title and add a subtitle"), null);
assert.equal(isExplicitStopInstruction("stop that"), true);
assert.equal(isExplicitStopInstruction("please cancel the current task"), true);
assert.equal(isExplicitStopInstruction("stop that and then do this"), false);
console.log("agent-instruction-tests: 8 stop, replace and additive assertions passed");
