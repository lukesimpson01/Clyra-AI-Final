import type { BotTint, BotsEvent, BotsStatePayload, ClientBot, ClientThread } from "./types";

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error((payload as { error?: string } | null)?.error || `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export const botsApi = {
  state: () => fetch("/api/clyra-bots/state").then((response) => json<{ ok: true; state: BotsStatePayload }>(response).then((payload) => payload.state)),

  thread: (botId: string) =>
    fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}/thread`)
      .then((response) => json<{ ok: true; thread: ClientThread }>(response))
      .then((payload) => payload.thread),

  send: (botId: string, text: string, threadId?: string) =>
    fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, ...(threadId ? { threadId } : {}) }),
    }).then((response) => json<{ ok: boolean; runId?: string; error?: string }>(response)),

  threads: (botId: string) =>
    fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}/threads`)
      .then((response) => json<{ ok: true; threads: ClientThread[] }>(response))
      .then((payload) => payload.threads),

  threadById: (threadId: string) =>
    fetch(`/api/clyra-bots/threads/${encodeURIComponent(threadId)}`)
      .then((response) => json<{ ok: true; thread: ClientThread }>(response))
      .then((payload) => payload.thread),

  createThread: (botId: string, title?: string) =>
    fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}/threads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    }).then((response) => json<{ ok: true; thread: ClientThread }>(response)),

  renameThread: (threadId: string, title: string) =>
    fetch(`/api/clyra-bots/threads/${encodeURIComponent(threadId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    }).then((response) => json<{ ok: true; thread: ClientThread }>(response)),

  deleteThread: (threadId: string) =>
    fetch(`/api/clyra-bots/threads/${encodeURIComponent(threadId)}`, { method: "DELETE" }).then((response) => json<{ ok: true }>(response)),

  stop: (botId: string) => fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}/stop`, { method: "POST" }).then((response) => json<{ ok: true }>(response)),
  stopTeam: () => fetch("/api/clyra-bots/stop-team", { method: "POST" }).then((response) => json<{ ok: true }>(response)),

  openBrowser: (botId: string, tool: string) =>
    fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}/browser/open`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool }),
    }).then((response) => json<{ ok: true; url: string; tool?: string }>(response)),

  resolveApproval: (requestId: string, accepted: boolean) =>
    fetch(`/api/clyra-bots/approvals/${encodeURIComponent(requestId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accepted }),
    }).then((response) => json<{ ok: true }>(response)),

  createBot: (input: Partial<ClientBot>) =>
    fetch("/api/clyra-bots/bots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }).then((response) => json<{ ok: true; bot: ClientBot }>(response)),

  updateBot: (botId: string, input: Partial<ClientBot>) =>
    fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }).then((response) => json<{ ok: true; bot: ClientBot }>(response)),

  deleteBot: (botId: string) =>
    fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}`, { method: "DELETE" }).then((response) => json<{ ok: true }>(response)),

  saveProvider: (input: { id?: string; name: string; baseUrl: string; modelId: string; apiKey?: string | null; enabled?: boolean }) =>
    fetch(input.id ? `/api/clyra-bots/providers/${encodeURIComponent(input.id)}` : "/api/clyra-bots/providers", {
      method: input.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }).then((response) => json<{ ok: true; provider: { id: string; name: string; baseUrl: string; modelId: string; hasKey: boolean; enabled: boolean } }>(response)),

  deleteProvider: (id: string) =>
    fetch(`/api/clyra-bots/providers/${encodeURIComponent(id)}`, { method: "DELETE" }).then((response) => json<{ ok: true }>(response)),

  testProvider: (input: { baseUrl: string; apiKey?: string }) =>
    fetch("/api/clyra-bots/providers/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }).then((response) => json<{ ok: boolean; models?: string[]; streaming?: boolean; toolCalls?: boolean; error?: string }>(response)),
};

export type { BotsEvent, BotTint };
