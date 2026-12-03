/** Client-side types for the Clyra Bots app (mirrors lib/clyra-bots/types.ts). */

export type BotStatus =
  | "available"
  | "working"
  | "waiting"
  | "needs_approval"
  | "completed"
  | "failed"
  | "offline";

export type BotTint = "slate" | "blue" | "green" | "amber" | "violet";

export interface ClientBot {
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
  permissions: string[];
  homeTool?: string;
  tint: BotTint;
  /** Bloub mascot colour (hex). */
  color: string;
  memory: string;
  status?: BotStatus;
  createdAt: number;
  updatedAt: number;
}

export interface ClientProvider {
  id: string;
  name: string;
  baseUrl: string;
  modelId: string;
  hasKey: boolean;
  protocol: string;
  enabled: boolean;
}

export interface ClientToolCall {
  id: string;
  name: string;
  args?: unknown;
  status: "running" | "completed" | "failed";
  label?: string;
  result?: string;
  error?: string;
  startedAt: number;
  finishedAt?: number;
}

export interface ClientMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ClientToolCall[];
  assignmentId?: string;
  approval?: { requestId: string; tool: string; description: string; status: "pending" | "approved" | "rejected" };
  createdAt: number;
}

export interface ClientThread {
  id: string;
  botId: string;
  title: string;
  messages: ClientMessage[];
  updatedAt: number;
}

export type ClientAssignmentStatus =
  | "queued"
  | "running"
  | "waiting"
  | "needs_input"
  | "reviewing"
  | "completed"
  | "failed"
  | "cancelled";

export interface ClientAssignment {
  id: string;
  rootId: string;
  parentId?: string;
  requesterBotId: string;
  assigneeBotId: string;
  objective: string;
  expectedOutcome: string;
  status: ClientAssignmentStatus;
  result?: string;
  evidence?: string[];
  attempt: number;
  error?: string;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
}

export interface ClientApproval {
  id: string;
  botId: string;
  toolName: string;
  description: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
}

export interface ClientBrowserState {
  botId: string;
  url: string;
  title?: string;
  tool?: string;
  frameVersion: number;
}

export interface ClientToolDef {
  id: string;
  name: string;
  description: string;
  riskLevel: "safe" | "review" | "sensitive";
}

export interface BotsStatePayload {
  bots: ClientBot[];
  providers: { builtin: ClientProvider | null; custom: ClientProvider[] };
  assignments: ClientAssignment[];
  approvals: ClientApproval[];
  tools: ClientToolDef[];
  browsers: ClientBrowserState[];
}

export type BotsEvent =
  | { type: "run.started"; runId: string; botId: string; threadId: string; assignmentId?: string }
  | { type: "run.finished"; runId: string; botId: string; threadId: string; status: string; messageId?: string }
  | { type: "assistant.delta"; runId: string; botId: string; threadId: string; text: string }
  | { type: "assistant.complete"; runId: string; botId: string; threadId: string; messageId: string; content: string }
  | { type: "tool.started"; runId: string; botId: string; threadId: string; toolCallId: string; tool: string; label?: string }
  | { type: "tool.completed"; runId: string; botId: string; threadId: string; toolCallId: string; result: string }
  | { type: "tool.failed"; runId: string; botId: string; threadId: string; toolCallId: string; error: string }
  | { type: "assignment.created"; assignmentId: string; parentId?: string; requesterBotId: string; assigneeBotId: string; objective: string }
  | { type: "assignment.updated"; assignmentId: string; status: ClientAssignmentStatus; result?: string }
  | { type: "approval.required"; requestId: string; botId: string; runId: string; tool: string; description: string }
  | { type: "approval.resolved"; requestId: string; botId: string; accepted: boolean }
  | { type: "bot.status"; botId: string; status: BotStatus; task?: string }
  | { type: "browser.opened"; botId: string; url: string; tool?: string }
  | { type: "browser.cursor"; botId: string; cursor: { x: number; y: number; kind?: string; id: number }; viewport: { width: number; height: number } }
  | { type: "browser.frame"; botId: string; version: number };
