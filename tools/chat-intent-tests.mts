import { isVibeBuildRequest } from "../src/lib/chatIntent";
const yes = ["build me a tiny stopwatch page with start and stop", "build me a small todo app", "make me a landing page for my bakery", "code me a snake game", "create a dashboard for sales"];
const no = ["show me code for hello world python", "give me a basic hello world in python", "write a small python script to rename files", "explain how a for loop works", "what is a REST api", "hello"];
let bad = 0;
for (const t of yes) if (!isVibeBuildRequest(t)) { console.log("should build:", t); bad++; }
for (const t of no) if (isVibeBuildRequest(t)) { console.log("should NOT build:", t); bad++; }
console.log(bad ? `${bad} wrong` : "chat intent: ok");
