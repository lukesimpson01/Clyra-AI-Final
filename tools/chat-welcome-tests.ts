import assert from "node:assert/strict";
import { WELCOME_GREETINGS, chooseWelcomeGreeting, welcomeDaypart } from "../src/lib/chatWelcome";

const expectedDayparts = ["morning", "midday", "afternoon", "night", "lateNight"] as const;
for (const part of expectedDayparts) {
  assert.equal(WELCOME_GREETINGS[part].length, 20, `${part} must provide 20 distinct authored greetings`);
  assert.ok(WELCOME_GREETINGS[part].every((greeting) => greeting.highlight.trim().length > 0), `${part} greetings need a blue-highlight phrase`);
}
assert.equal(Object.values(WELCOME_GREETINGS).reduce((sum, list) => sum + list.length, 0), 100);

const timeCases: Array<[number, typeof expectedDayparts[number]]> = [
  [0, "lateNight"], [4, "lateNight"], [5, "morning"], [10, "morning"],
  [11, "midday"], [13, "midday"], [14, "afternoon"], [16, "afternoon"],
  [17, "night"], [21, "night"], [22, "lateNight"], [23, "lateNight"],
];
for (const [hour, expected] of timeCases) {
  assert.equal(welcomeDaypart(hour), expected, `${hour}:00 should use the ${expected} greeting set`);
}
const first = chooseWelcomeGreeting(undefined, 8, () => 0);
const next = chooseWelcomeGreeting(first.key, 8, () => 0);
assert.notEqual(next.key, first.key, "re-entering the welcome page should not repeat the previous greeting in the same daypart");
assert.equal(first.key.split("-")[0], "morning");
assert.equal(next.key.split("-")[0], "morning");
console.log("chat-welcome-tests: 100 greetings, 12 time boundaries, and repeat avoidance passed");
