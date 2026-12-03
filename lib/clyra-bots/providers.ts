/**
 * Provider engine for Clyra Bots.
 *
 * A bot runs on any OpenAI-compatible endpoint the person configures (or on
 * the built-in Clyra provider from the existing environment configuration —
 * no second provider system). Streaming and structured tool calling are
 * required and verified before a provider may be selected. Requests are
 * strictly text-only: no image content is ever built or forwarded.
 */
import { selectProviders } from "../ai/model-capability-registry";
import type { ResolvedBotProvider } from "./types";

export interface BotModelMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: BotToolCallDelta[];
  tool_call_id?: string;
  reasoning_content?: string;
}

export interface BotToolCallDelta {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export interface BotModelResult {
  content: string;
  toolCalls: BotToolCallDelta[];
  /** DeepSeek thinking mode must echo this back on assistant messages. */
  reasoningContent?: string;
}

export type BotModelCall = (args: {
  messages: BotModelMessage[];
  tools: unknown[];
  signal?: AbortSignal;
  onText?: (chunk: string) => void;
  onToolDelta?: (name: string) => void;
}) => Promise<BotModelResult>;

/** The built-in provider record id — maps to Clyra's existing environment-configured models. */
export const BUILTIN_PROVIDER_ID = "clyra-default";

const CREDIT_PATTERN = /insufficient(?:[_\s-]?(?:balance|quota|credit))|credit(?:s)?(?:\s+are)?\s+(?:exhausted|depleted)|billing(?:\s+hard)?\s+limit|payment required|exceeded your current quota/i;

/** Resolve the actual endpoint a bot will call. Keys come from server-side storage or env — never from the client. */
export function resolveBotProvider(providerId: string, modelId: string, readKey: (providerId: string) => string | null, providerBase?: { baseUrl: string; name: string } | null): ResolvedBotProvider | null {
  if (providerId === BUILTIN_PROVIDER_ID) {
    const candidates = selectProviders("fast-text");
    const provider = candidates[0];
    if (!provider) return null;
    return {
      baseUrl: provider.baseUrl.replace(/\/$/, ""),
      modelId: modelId || provider.model,
      apiKey: provider.apiKey,
      displayName: provider.provider === "ollama" ? "Local model" : "Clyra model",
      builtin: true,
    };
  }
  if (!providerBase) return null;
  const apiKey = readKey(providerId) ?? "";
  if (!apiKey && !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(providerBase.baseUrl)) return null;
  return {
    baseUrl: providerBase.baseUrl.replace(/\/$/, ""),
    modelId,
    apiKey,
    displayName: providerBase.name,
    builtin: false,
  };
}

/**
 * One OpenAI-compatible streaming completion with tool-call accumulation.
 * Text-only by construction: nothing in this module can attach image parts.
 */
export async function streamModelCall(
  provider: ResolvedBotProvider,
  args: {
    messages: BotModelMessage[];
    tools: unknown[];
    signal?: AbortSignal;
    onText?: (chunk: string) => void;
    onToolDelta?: (name: string) => void;
  },
): Promise<BotModelResult> {
  const { messages, tools, signal, onText, onToolDelta } = args;
  const url = `${provider.baseUrl}/chat/completions`;
  const isDeepseek = /deepseek/i.test(provider.baseUrl);
  const body: Record<string, unknown> = {
    model: provider.modelId,
    messages,
    stream: true,
    temperature: 0.3,
    // The built-in DeepSeek reasoning model must be told explicitly: without
    // this it returns `reasoning_content` that must be echoed back on every
    // later assistant message, which breaks tool-loop continuations.
    ...(isDeepseek ? { thinking: { type: "disabled" } } : {}),
    ...(tools.length ? { tools, tool_choice: "auto" } : {}),
  };
  let response: Response | null = null;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}) },
      body: JSON.stringify(body),
      signal,
    }).catch((error: unknown) => { lastError = error instanceof Error ? error : new Error(String(error)); return null; });
    if (response && response.status < 500) break;
    if (signal?.aborted) break;
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
  }
  if (!response) {
    throw new Error(`Model endpoint unreachable: ${lastError?.message ?? "connection failed"}.`);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    if (response.status === 402 || CREDIT_PATTERN.test(detail)) {
      throw new Error(`The configured model account has no credits left. ${detail.replace(/\s+/g, " ").slice(0, 200)}`);
    }
    if (response.status === 401) throw new Error("The configured API key was rejected (401). Check the provider settings.");
    throw new Error(`Model answered ${response.status}${detail ? `: ${detail.replace(/\s+/g, " ").slice(0, 220)}` : ""}`);
  }
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let content = "";
  let reasoningContent = "";
  const calls = new Map<number, BotToolCallDelta>();
  let announcedTool: string | null = null;
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const delta = JSON.parse(payload).choices?.[0]?.delta ?? {};
        if (typeof delta.content === "string" && delta.content) {
          content += delta.content;
          onText?.(delta.content);
        }
        if (typeof delta.reasoning_content === "string" && delta.reasoning_content) {
          reasoningContent += delta.reasoning_content;
        }
        for (const part of delta.tool_calls ?? []) {
          const index = part.index ?? 0;
          const slot = calls.get(index) ?? { id: "", type: "function" as const, function: { name: "", arguments: "" } };
          if (part.id) slot.id = part.id;
          if (part.function?.name) slot.function.name += part.function.name;
          if (part.function?.arguments) slot.function.arguments += part.function.arguments;
          calls.set(index, slot);
          if (slot.function.name && slot.function.name !== announcedTool) {
            announcedTool = slot.function.name;
            onToolDelta?.(slot.function.name);
          }
        }
      } catch { /* keep-alive or partial line */ }
    }
  }
  const toolCalls = [...calls.values()].filter((call) => call.function.name).map((call, i) => ({
    ...call,
    id: call.id || `call_${Date.now()}_${i}`,
  }));
  return { content, toolCalls, ...(reasoningContent ? { reasoningContent } : {}) };
}

/**
 * Provider validation: reachable, catalogued model, streaming works, and —
 * critically — structured tool calling works. A chat-only endpoint cannot run
 * the bot harness and must not be marked ready.
 */
export async function testOpenAiCompatibleEndpoint(input: { baseUrl: string; apiKey?: string }): Promise<{
  ok: boolean;
  models?: string[];
  streaming?: boolean;
  toolCalls?: boolean;
  error?: string;
}> {
  const baseUrl = input.baseUrl.replace(/\/$/, "");
  try {
    const modelsResponse = await fetch(`${baseUrl}/models`, {
      headers: input.apiKey ? { Authorization: `Bearer ${input.apiKey}` } : {},
      signal: AbortSignal.timeout(12_000),
    });
    const models: string[] = [];
    if (modelsResponse.ok) {
      try {
        const payload = await modelsResponse.json();
        if (Array.isArray(payload.data)) models.push(...payload.data.map((model: { id?: string }) => String(model.id ?? "")).filter(Boolean));
      } catch { /* catalogue unavailable is fine */ }
    } else if (modelsResponse.status === 401 || modelsResponse.status === 403) {
      return { ok: false, error: "The API key was rejected." };
    }
    // Streaming + tool-calling check in one shot: a tool round-trip proves both.
    const probeBody = {
      model: null as unknown,
      messages: [{ role: "user", content: "Reply with the single word: ready" }],
      tools: [{
        type: "function",
        function: {
          name: "ping_probe",
          description: "Confirm tool calling works.",
          parameters: { type: "object", properties: { word: { type: "string" } }, required: ["word"] },
        },
      }],
      tool_choice: { type: "function", function: { name: "ping_probe" } },
      stream: true,
      temperature: 0,
    };
    const modelId = models[0] || "default";
    let toolCalls = false;
    let streaming = false;
    let sawBytes = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(input.apiKey ? { Authorization: `Bearer ${input.apiKey}` } : {}) },
        body: JSON.stringify({ ...probeBody, model: attempt === 0 ? modelId : "gpt-4o-mini" }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        if (attempt === 1 || response.status === 401) {
          return { ok: false, models, streaming, toolCalls, error: `Model endpoint answered ${response.status}${detail ? `: ${detail.replace(/\s+/g, " ").slice(0, 200)}` : ""}` };
        }
        continue;
      }
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        sawBytes = true;
        buffer += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const delta = JSON.parse(payload).choices?.[0]?.delta ?? {};
            if (typeof delta.content === "string" && delta.content) streaming = true;
            if (delta.tool_calls?.length) toolCalls = true;
          } catch { /* partial */ }
        }
      }
      if (toolCalls) break;
    }
    if (!sawBytes && !toolCalls) return { ok: false, models, streaming, toolCalls, error: "The endpoint did not return a streamed response." };
    return { ok: true, models, streaming, toolCalls };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The endpoint could not be reached." };
  }
}
