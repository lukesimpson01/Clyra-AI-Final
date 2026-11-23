import { createCodeDeps } from "../lib/chat-agent/code-sandbox";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
// the project folder sits inside a path the sandbox otherwise hides, as it does under Clyra's data directory
const hidden = path.join(os.homedir(), "Library", "Application Support", "Clyra", "projects", "chat-sandbox-test");
const d = createCodeDeps(hidden);
d.writeFile("fib.js", "let a=0,b=1,o=[];for(let i=0;i<10;i++){o.push(a);[a,b]=[b,a+b]}console.log(o.join(' '))\n");
const run = await d.run("node fib.js");
console.log(run.ok && run.output.trim() === "0 1 1 2 3 5 8 13 21 34" ? "run ok" : "run FAILED " + JSON.stringify(run));
const escape = await d.run("echo x > ../escape.txt");
console.log(escape.refused ? "escape refused" : "escape NOT refused");
fs.rmSync(hidden, { recursive: true, force: true });
