/* A tiny OpenAI-compatible mock used to exercise the Clyra Bots runtime
 * end-to-end without real credentials. It streams scripted responses and
 * tool calls. Only for local verification — not shipped anywhere. */
import http from "node:http";
import { randomUUID } from "node:crypto";

const port = Number(process.env.MOCK_PORT || 9494);
let chatCount = 0;

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const url = (req.url || "").replace(/^\/v1/, "");
    if (url === "/models" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: "mock-agent-1", object: "model" }] }));
      return;
    }
    if (url === "/chat/completions" && req.method === "POST") {
      const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      const messages = body.messages || [];
      const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
      const last = messages[messages.length - 1];
      const lastUser = [...messages].reverse().find((m) => m.role === "user");
      const userText = String(lastUser?.content || "");
      chatCount += 1;

      // The connection test sends a forced tool choice named ping_probe.
      if ((body.tool_choice?.function?.name === "ping_probe") || userText.includes("REPLY READY")) {
        return sseToolCall(res, "ping_probe", { word: "ready" });
      }

      // After a tool result lands, answer in plain text and finish the turn.
      if (hasTools && last?.role !== "tool") {
        // Scripted agent behaviour: first turn takes one real tool step.
        if (userText.includes("BROWSER")) return sseToolCall(res, "bots_browser_open_tool", { tool: "vibe" });
        if (userText.includes("DELEGATE")) return sseToolCall(res, "delegate", { bot: "researcher", objective: "Research something useful and report back.", expected_outcome: "A short written summary." });
        return sseToolCall(res, "bots_memory_read", {});
      }
      return sseText(res, `Mock answer ${chatCount}: received “${userText.slice(0, 60)}”.`);
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  });
});

function sse(res, id, name, args) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  const callId = `call_${randomUUID().slice(0, 8)}`;
  const parts = [
    { index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: callId, type: "function", function: { name, arguments: "" } }] } },
    { index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] } },
  ];
  for (const part of parts) {
    res.write(`data: ${JSON.stringify({ id: `chatcmpl-${id}`, object: "chat.completion.chunk", choices: [part] })}\n\n`);
  }
  res.write("data: [DONE]\n\n");
  res.end();
}

function sseToolCall(res, name, args) {
  sse(res, "t", name, args);
}

function sseText(res, text) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  for (const word of text.split(" ")) {
    res.write(`data: ${JSON.stringify({ id: `chatcmpl-${chatCount}`, object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: word + " " } }] })}\n\n`);
  }
  res.write("data: [DONE]\n\n");
  res.end();
}

server.listen(port, "127.0.0.1", () => console.log(`[mock-llm] listening on ${port}`));
