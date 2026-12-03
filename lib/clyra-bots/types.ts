/**
 * Clyra Bots — a native AI team inside Clyra.
 *
 * One Chief (chief-of-staff) coordinates a persistent roster of specialist
 * bots. Every bot is a real agent session on a configured model endpoint,
 * runs the real Clyra native tool catalogue, and can operate the local Clyra
 * web app through its own isolated browser context (text-only: DOM/structured
 * observations for the model, frames for the human viewer).
 */

export type ProviderProtocol = "openai-compatible";

export interface BotProviderRecord {
  id: string;
  name: string;
  /** OpenAI-compatible base URL, e.g. https://api.example.com/v1 */
  baseUrl: string;
  modelId: string;
  /** True when an API key is stored server-side (never returned to the client). */
  hasKey: boolean;
  protocol: ProviderProtocol;
  enabled: boolean;
  /** Detected capabilities, filled by the connection test. */
  supportsStreaming?: boolean;
  supportsToolCalls?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type BotStatus =
  | "available"
  | "working"
  | "waiting"
  | "needs_approval"
  | "completed"
  | "failed"
  | "offline";

export interface BotProfile {
  id: string;
  slug: string;
  name: string;
  description: string;
  role: string;
  instructions: string;
  systemIdentity: string;
  providerId: string;
  modelId: string;
  chiefOfStaff: boolean;
  parentBotId?: string;
  /** Tool permissions: "*" for the full authorised catalogue, or explicit tool ids. */
  permissions: string[];
  /** The Clyra tool this bot opens into (deep-link target for its browser session). */
  homeTool?: string;
  /** Bloub mascot colour (hex). */
  color: string;
  /** Monogram tint key (one of the restrained identity set). */
  tint: "slate" | "blue" | "green" | "amber" | "violet";
  memory: string;
  createdAt: number;
  updatedAt: number;
}

export type AssignmentStatus =
  | "queued"
  | "running"
  | "waiting"
  | "needs_input"
  | "reviewing"
  | "completed"
  | "failed"
  | "cancelled";

export interface BotAssignment {
  id: string;
  rootId: string;
  parentId?: string;
  childIds: string[];
  requesterBotId: string;
  assigneeBotId: string;
  threadId: string;
  projectId?: string;
  objective: string;
  expectedOutcome: string;
  status: AssignmentStatus;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  result?: string;
  evidence?: string[];
  attempt: number;
  error?: string;
  /** Independent review verdicts attached by a reviewer bot. */
  review?: { verdict: "pass" | "pass_with_issues" | "needs_rework" | "failed"; notes?: string; at: number };
}

export interface BotToolCall {
  id: string;
  name: string;
  args: unknown;
  status: "running" | "completed" | "failed";
  label?: string;
  result?: string;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

export interface BotMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: BotToolCall[];
  assignmentId?: string;
  delegatedAssignmentIds?: string[];
  approval?: { requestId: string; tool: string; description: string; status: "pending" | "approved" | "rejected" };
  error?: string;
  createdAt: number;
}

export interface BotThread {
  id: string;
  botId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: BotMessage[];
}

export interface ApprovalRequest {
  id: string;
  botId: string;
  runId: string;
  toolId: string;
  toolName: string;
  args: unknown;
  description: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
  resolvedAt?: number;
}

export type BotEvent =
  | { type: "run.started"; runId: string; botId: string; threadId: string; assignmentId?: string }
  | { type: "run.finished"; runId: string; botId: string; threadId: string; status: "completed" | "failed" | "cancelled"; messageId?: string }
  | { type: "assistant.delta"; runId: string; botId: string; threadId: string; text: string }
  | { type: "assistant.complete"; runId: string; botId: string; threadId: string; messageId: string; content: string }
  | { type: "tool.started"; runId: string; botId: string; threadId: string; toolCallId: string; tool: string; label?: string }
  | { type: "tool.completed"; runId: string; botId: string; threadId: string; toolCallId: string; result: string }
  | { type: "tool.failed"; runId: string; botId: string; threadId: string; toolCallId: string; error: string }
  | { type: "assignment.created"; assignmentId: string; parentId?: string; requesterBotId: string; assigneeBotId: string; objective: string }
  | { type: "assignment.updated"; assignmentId: string; status: AssignmentStatus; result?: string }
  | { type: "approval.required"; requestId: string; botId: string; runId: string; tool: string; description: string }
  | { type: "approval.resolved"; requestId: string; botId: string; accepted: boolean }
  | { type: "bot.status"; botId: string; status: BotStatus; task?: string }
  | { type: "browser.opened"; botId: string; url: string; tool?: string }
  | { type: "browser.cursor"; botId: string; cursor: { x: number; y: number; kind?: string; id: number }; viewport: { width: number; height: number } }
  | { type: "browser.frame"; botId: string; version: number };

export interface BotRunSnapshot {
  runId: string;
  botId: string;
  threadId: string;
  assignmentId?: string;
  status: "working" | "waiting" | "completed" | "failed" | "cancelled" | "needs_approval";
  currentTask?: string;
  startedAt: number;
}

/** Server-side provider resolution (never leaves the process). */
export interface ResolvedBotProvider {
  baseUrl: string;
  modelId: string;
  apiKey: string;
  displayName: string;
  builtin: boolean;
}
