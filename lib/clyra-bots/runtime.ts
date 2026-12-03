/**
 * The bot run engine: one agent loop (model call → tool dispatch → results →
 * continue) per run, shared by every bot — the Chief, the specialists and
 * delegated assignments all execute through this same robust loop.
 *
 * The loop is pure over its message array, so a Chief run can pause while it
 * waits for delegated assignments and resume later with the results injected
 * as tool messages. Text-only by construction; every step is persisted.
 */
import type {
  BotAssignment,
  BotEvent,
  BotMessage,
  BotProfile,
  ResolvedBotProvider,
} from "./types";
import type { BotModelMessage, BotModelResult } from "./providers";
import type { BotsStore } from "./store";

export interface RunTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  risk: "safe" | "approval";
  /** Display label generated from the args for the activity row. */
  label: (args: Record<string, unknown>) => string;
  execute: (args: Record<string, unknown>, context: RunContext) => Promise<{ ok: boolean; result?: unknown; error?: string; endRun?: boolean; structured?: { summary: string; evidence?: string[]; issues?: string[] } }>;
}

export interface RunContext {
  runId: string;
  bot: BotProfile;
  threadId: string;
  signal: AbortSignal;
  /** The durable assignment this run is executing, if any. */
  assignment?: BotAssignment | null;
  /** Ask the person for approval before a privileged action (returns true when granted). */
  requestApproval: (tool: string, description: string, args: Record<string, unknown>) => Promise<boolean>;
  /** Set by the engine while a tool call executes; lets delegation tools track their call id. */
  activeToolCallId: string | null;
}

export interface RunOutcome {
  status: "completed" | "failed" | "cancelled" | "waiting";
  content: string;
  error?: string;
  structured?: { summary: string; evidence?: string[]; issues?: string[] };
}

export interface RunEngineDeps {
  store: BotsStore;
  emit: (event: BotEvent) => void;
  modelCall: (args: { messages: BotModelMessage[]; tools: unknown[]; signal?: AbortSignal; onText?: (chunk: string) => void }, context: RunContext) => Promise<BotModelResult>;
  resolveProvider: (bot: BotProfile) => { provider: ResolvedBotProvider | null; error?: string };
  buildSystemMessages: (context: RunContext) => BotModelMessage[];
}

const MAX_RESULT_CHARS = 12_000;

function resultText(result: unknown): string {
  const text = typeof result === "string" ? result : JSON.stringify(result);
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n…(truncated)` : text;
}

/** A run in flight or waiting for delegation results. */
export interface DriveState {
  messages: BotModelMessage[];
  iterationsUsed: number;
  ended: boolean;
}

export class BotRunEngine {
  constructor(private deps: RunEngineDeps) {}

  /** Seed a run's message list from the durable thread history. */
  seedMessages(context: RunContext): BotModelMessage[] {
    const thread = this.deps.store.getThreadById(context.threadId) ?? this.deps.store.threadFor(context.bot.id);
    const messages: BotModelMessage[] = [...this.deps.buildSystemMessages(context)];
    for (const message of thread.messages.slice(-24)) {
      if (message.role === "user") {
        messages.push({ role: "user", content: message.content });
      } else if (message.role === "assistant") {
        const toolCalls = (message.toolCalls ?? [])
          .filter((call) => call.status === "completed")
          .map((call) => ({
            id: call.id,
            type: "function" as const,
            function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
          }));
        if (!message.content && !toolCalls.length) continue;
        messages.push({ role: "assistant", content: message.content || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) });
        for (const call of toolCalls) {
          const record = message.toolCalls?.find((item) => item.id === call.id);
          messages.push({ role: "tool", tool_call_id: call.id, content: record?.result ?? "completed" });
        }
      }
    }
    return messages;
  }

  /**
   * Drive the loop for one batch of iterations. Returns `waiting` when the
   * model stopped while delegated work is still pending — the caller keeps
   * `state.messages` and calls again when the work settles.
   */
  async drive(
    context: RunContext,
    tools: RunTool[],
    state: DriveState,
    options: { maxIterations: number; markWaiting?: boolean; onText?: (chunk: string) => void },
  ): Promise<{ outcome: RunOutcome; state: DriveState }> {
    const { store, emit, modelCall, resolveProvider } = this.deps;
    const providerInfo = resolveProvider(context.bot);
    if (!providerInfo.provider) {
      return {
        outcome: { status: "failed", content: "", error: providerInfo.error ?? "No model provider is configured for this bot. Open Clyra Bots → Settings → Providers." },
        state: { ...state, ended: true },
      };
    }
    const openAiTools = tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
    const messages = state.messages;

    while (state.iterationsUsed < options.maxIterations) {
      if (context.signal.aborted) return { outcome: { status: "cancelled", content: "" }, state: { ...state, ended: true } };
      state.iterationsUsed += 1;

      const modelOutcome = await modelCall({
        messages,
        tools: openAiTools,
        signal: context.signal,
        onText: options.onText,
      }, context);
      const messageId = `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const assistantMessage: BotMessage = {
        id: messageId,
        role: "assistant",
        content: modelOutcome.content,
        toolCalls: [],
        createdAt: Date.now(),
      };
      store.appendMessage(context.threadId, assistantMessage);
      emit({ type: "assistant.complete", runId: context.runId, botId: context.bot.id, threadId: context.threadId, messageId, content: modelOutcome.content });

      if (!modelOutcome.toolCalls.length) {
        if (options.markWaiting) {
          return {
            outcome: { status: "waiting", content: modelOutcome.content },
            state: { ...state, ended: false },
          };
        }
        return {
          outcome: { status: "completed", content: modelOutcome.content },
          state: { ...state, ended: true },
        };
      }

      messages.push({
        role: "assistant",
        content: modelOutcome.content || null,
        ...(modelOutcome.reasoningContent ? { reasoning_content: modelOutcome.reasoningContent } : {}),
        tool_calls: modelOutcome.toolCalls,
      });
      for (const call of modelOutcome.toolCalls) {
        if (context.signal.aborted) return { outcome: { status: "cancelled", content: modelOutcome.content }, state: { ...state, ended: true } };
        const tool = tools.find((candidate) => candidate.name === call.function.name);
        let args: Record<string, unknown> = {};
        try {
          args = call.function.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
        } catch { args = {}; }
        if (!tool) {
          assistantMessage.toolCalls = [...(assistantMessage.toolCalls ?? []), { id: call.id, name: call.function.name, args, status: "failed", label: call.function.name, error: "Unknown tool", startedAt: Date.now(), finishedAt: Date.now() }];
          store.updateMessage(context.threadId, messageId, { toolCalls: assistantMessage.toolCalls });
          messages.push({ role: "tool", tool_call_id: call.id, content: `Unknown tool ${call.function.name}` });
          continue;
        }
        const label = tool.label(args);
        assistantMessage.toolCalls = [...(assistantMessage.toolCalls ?? []), {
          id: call.id, name: call.function.name, args, status: "running", label, startedAt: Date.now(),
        }];
        store.updateMessage(context.threadId, messageId, { toolCalls: assistantMessage.toolCalls });
        emit({ type: "tool.started", runId: context.runId, botId: context.bot.id, threadId: context.threadId, toolCallId: call.id, tool: call.function.name, label });

        let executed: { ok: boolean; result?: unknown; error?: string; endRun?: boolean; structured?: RunOutcome["structured"] };
        context.activeToolCallId = call.id;
        try {
          executed = await tool.execute(args, context);
        } catch (error) {
          executed = { ok: false, error: error instanceof Error ? error.message : "The tool stopped unexpectedly." };
        } finally {
          context.activeToolCallId = null;
        }
        if (executed.endRun) {
          const finalText = executed.structured?.summary ?? modelOutcome.content ?? "The bot completed the task.";
          store.updateMessage(context.threadId, messageId, { content: finalText });
          return {
            outcome: { status: "completed", content: finalText, structured: executed.structured },
            state: { ...state, ended: true },
          };
        }
        const result = executed.ok ? resultText(executed.result) : `Error: ${executed.error ?? "failed"}`;
        store.updateMessage(context.threadId, messageId, {
          toolCalls: (assistantMessage.toolCalls ?? []).map((item) => item.id === call.id
            ? {
                ...item,
                status: (executed.ok ? "completed" : "failed") as "completed" | "failed",
                result: executed.ok ? result.slice(0, 6000) : undefined,
                error: executed.ok ? undefined : executed.error,
                finishedAt: Date.now(),
              }
            : item),
        });
        if (executed.ok) {
          emit({ type: "tool.completed", runId: context.runId, botId: context.bot.id, threadId: context.threadId, toolCallId: call.id, result: result.slice(0, 4000) });
        } else {
          emit({ type: "tool.failed", runId: context.runId, botId: context.bot.id, threadId: context.threadId, toolCallId: call.id, error: executed.error ?? "failed" });
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: result });
      }
    }
    return {
      outcome: { status: "failed", content: "", error: "The bot reached its step budget for this task and stopped rather than guessing." },
      state: { ...state, ended: true },
    };
  }
}
