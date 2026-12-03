/**
 * Durable state for Clyra Bots: bot profiles, providers, conversations,
 * assignments and the recent event log. One JSON file (data/clyra-bots.json)
 * written atomically, matching the chat-sync store's style — no new database,
 * no cloud state. API keys are encrypted at rest with AES-256-GCM using a
 * machine-local key file (mode 0600) and are never returned to the client.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { clyraDataPath } from "../runtime-paths";
import type {
  ApprovalRequest,
  BotAssignment,
  BotMessage,
  BotProfile,
  BotProviderRecord,
  BotThread,
  BotEvent,
} from "./types";

interface BotsState {
  version: 1;
  providers: BotProviderRecord[];
  bots: BotProfile[];
  threads: BotThread[];
  assignments: BotAssignment[];
  approvals: ApprovalRequest[];
  events: Array<BotEvent & { id: string; ts: number }>;
}

const STATE_FILE = () => path.join(clyraDataPath("data"), "clyra-bots.json");
const KEY_FILE = () => path.join(clyraDataPath("data"), "clyra-bots.key");
const MAX_EVENTS = 600;
const MAX_THREAD_MESSAGES = 400;

export class BotsStore {
  /** Live event bus: runtime → SSE. */
  readonly bus = new EventEmitter();
  private state: BotsState | null = null;
  private writeTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.bus.setMaxListeners(100);
  }

  private load(): BotsState {
    if (this.state) return this.state;
    try {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE(), "utf8"));
      if (raw && raw.version === 1 && Array.isArray(raw.bots)) {
        this.state = raw as BotsState;
        return this.state;
      }
    } catch { /* first run */ }
    this.state = { version: 1, providers: [], bots: [], threads: [], assignments: [], approvals: [], events: [] };
    return this.state;
  }

  private persistSoon() {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      try {
        const target = STATE_FILE();
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const temp = `${target}.tmp`;
        fs.writeFileSync(temp, JSON.stringify(this.load()), "utf8");
        fs.renameSync(temp, target);
      } catch (error) {
        console.warn("[clyra-bots] could not save:", error instanceof Error ? error.message : error);
      }
    }, 300);
  }

  /* ------------------------------------------------ events */

  emit(event: BotEvent) {
    const record = { ...event, id: `${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`, ts: Date.now() };
    const events = this.load().events;
    events.push(record);
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    this.persistSoon();
    this.bus.emit("event", record);
    return record;
  }

  recentEvents(sinceId?: string): Array<BotEvent & { id: string; ts: number }> {
    const events = this.load().events;
    if (!sinceId) return events.slice(-120);
    const index = events.findIndex((event) => event.id === sinceId);
    return index >= 0 ? events.slice(index + 1) : events.slice(-120);
  }

  /* ------------------------------------------------ providers */

  listProviders(): BotProviderRecord[] {
    return this.load().providers.map((provider) => ({ ...provider }));
  }

  getProvider(id: string): BotProviderRecord | null {
    return this.load().providers.find((provider) => provider.id === id) ?? null;
  }

  upsertProvider(input: Omit<BotProviderRecord, "hasKey" | "createdAt" | "updatedAt">, apiKey?: string | null): BotProviderRecord {
    const state = this.load();
    const now = Date.now();
    const existing = state.providers.find((provider) => provider.id === input.id);
    const record: BotProviderRecord = {
      ...input,
      hasKey: Boolean(apiKey !== null ? apiKey || existing?.hasKey : existing?.hasKey),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (apiKey != null) this.storeApiKey(record.id, apiKey);
    if (existing) Object.assign(existing, record);
    else state.providers.push(record);
    this.persistSoon();
    return { ...record };
  }

  removeProvider(id: string) {
    const state = this.load();
    state.providers = state.providers.filter((provider) => provider.id !== id);
    this.deleteApiKey(id);
    this.persistSoon();
  }

  /* ------------------------------------------------ API keys (AES-256-GCM at rest) */

  private key(): Buffer {
    const file = KEY_FILE();
    try {
      return Buffer.from(fs.readFileSync(file, "utf8").trim(), "base64url");
    } catch {
      const generated = crypto.randomBytes(32);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, generated.toString("base64url"), { encoding: "utf8", mode: 0o600 });
      try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
      return generated;
    }
  }

  private storeApiKey(providerId: string, apiKey: string) {
    if (!apiKey) return;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.key(), iv);
    const encrypted = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const state = this.load();
    // Keys never live inside the main JSON document.
    const keysDir = path.join(clyraDataPath("data"), "clyra-bots-keys");
    fs.mkdirSync(keysDir, { recursive: true });
    fs.writeFileSync(
      path.join(keysDir, `${providerId}.key`),
      JSON.stringify({ iv: iv.toString("base64url"), tag: tag.toString("base64url"), data: encrypted.toString("base64url") }),
      { mode: 0o600 },
    );
    void state;
  }

  readApiKey(providerId: string): string | null {
    try {
      const file = path.join(clyraDataPath("data"), "clyra-bots-keys", `${providerId}.key`);
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      const decipher = crypto.createDecipheriv("aes-256-gcm", this.key(), Buffer.from(parsed.iv, "base64url"));
      decipher.setAuthTag(Buffer.from(parsed.tag, "base64url"));
      return Buffer.concat([decipher.update(Buffer.from(parsed.data, "base64url")), decipher.final()]).toString("utf8");
    } catch {
      return null;
    }
  }

  private deleteApiKey(providerId: string) {
    try {
      fs.unlinkSync(path.join(clyraDataPath("data"), "clyra-bots-keys", `${providerId}.key`));
    } catch { /* no key stored */ }
  }

  /* ------------------------------------------------ bots */

  listBots(): BotProfile[] {
    return this.load().bots.map((bot) => ({ ...bot }));
  }

  getBot(id: string): BotProfile | null {
    return this.load().bots.find((bot) => bot.id === id || bot.slug === id) ?? null;
  }

  upsertBot(input: BotProfile): BotProfile {
    const state = this.load();
    const now = Date.now();
    const existing = state.bots.find((bot) => bot.id === input.id);
    const record: BotProfile = { ...input, createdAt: existing?.createdAt ?? now, updatedAt: now };
    if (existing) Object.assign(existing, record);
    else state.bots.push(record);
    this.persistSoon();
    return { ...record };
  }

  removeBot(id: string) {
    const state = this.load();
    state.bots = state.bots.filter((bot) => bot.id !== id);
    state.threads = state.threads.filter((thread) => thread.botId !== id);
    state.assignments = state.assignments.filter((assignment) => assignment.assigneeBotId !== id && assignment.requesterBotId !== id);
    this.persistSoon();
  }

  /* ------------------------------------------------ threads */

  /** The default conversation for a bot (id === botId), created on first use. */
  threadFor(botId: string): BotThread {
    const state = this.load();
    let thread = state.threads.find((candidate) => candidate.id === botId);
    if (!thread) {
      thread = { id: botId, botId, title: "New conversation", createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
      state.threads.push(thread);
      this.persistSoon();
    }
    return thread;
  }

  getThread(botId: string): BotThread | null {
    const thread = this.threadFor(botId);
    return { ...thread, messages: thread.messages.slice(-MAX_THREAD_MESSAGES) };
  }

  getThreadById(id: string): BotThread | null {
    const thread = this.load().threads.find((candidate) => candidate.id === id);
    return thread ? { ...thread, messages: thread.messages.slice(-MAX_THREAD_MESSAGES) } : null;
  }

  listThreads(botId: string): BotThread[] {
    return this.load().threads
      .filter((thread) => thread.botId === botId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((thread) => ({ ...thread, messages: thread.messages.slice(-MAX_THREAD_MESSAGES) }));
  }

  createThread(botId: string, title?: string): BotThread {
    const state = this.load();
    const thread: BotThread = {
      id: `thread-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`,
      botId,
      title: (title || "New conversation").slice(0, 80),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    state.threads.push(thread);
    this.persistSoon();
    return { ...thread };
  }

  renameThread(id: string, title: string): BotThread | null {
    const thread = this.load().threads.find((candidate) => candidate.id === id);
    if (!thread) return null;
    thread.title = String(title || "Conversation").slice(0, 80);
    thread.updatedAt = Date.now();
    this.persistSoon();
    return { ...thread };
  }

  deleteThread(id: string): boolean {
    const state = this.load();
    const index = state.threads.findIndex((candidate) => candidate.id === id);
    if (index < 0) return false;
    state.threads.splice(index, 1);
    this.persistSoon();
    return true;
  }

  appendMessage(threadId: string, message: BotMessage) {
    const thread = this.load().threads.find((candidate) => candidate.id === threadId) ?? this.threadFor(threadId);
    thread.messages.push(message);
    if (thread.messages.length > MAX_THREAD_MESSAGES) thread.messages.splice(0, thread.messages.length - MAX_THREAD_MESSAGES);
    thread.updatedAt = Date.now();
    if (message.role === "user" && thread.messages.length <= 2) {
      thread.title = message.content.replace(/\s+/g, " ").trim().slice(0, 48) || "Conversation";
    }
    this.persistSoon();
  }

  updateMessage(threadId: string, messageId: string, patch: Partial<BotMessage>) {
    const thread = this.load().threads.find((candidate) => candidate.id === threadId);
    if (!thread) return null;
    const message = thread.messages.find((candidate) => candidate.id === messageId);
    if (message) {
      Object.assign(message, patch);
      thread.updatedAt = Date.now();
      this.persistSoon();
    }
    return message ?? null;
  }

  /* ------------------------------------------------ assignments */

  listAssignments(): BotAssignment[] {
    return this.load().assignments.map((assignment) => ({ ...assignment }));
  }

  getAssignment(id: string): BotAssignment | null {
    return this.load().assignments.find((assignment) => assignment.id === id) ?? null;
  }

  createAssignment(input: BotAssignment): BotAssignment {
    this.load().assignments.push(input);
    this.persistSoon();
    return { ...input };
  }

  updateAssignment(id: string, patch: Partial<BotAssignment>): BotAssignment | null {
    const assignment = this.load().assignments.find((candidate) => candidate.id === id);
    if (!assignment) return null;
    Object.assign(assignment, patch);
    this.persistSoon();
    return { ...assignment };
  }

  /* ------------------------------------------------ approvals */

  createApproval(input: ApprovalRequest): ApprovalRequest {
    this.load().approvals.push(input);
    this.persistSoon();
    return { ...input };
  }

  updateApproval(id: string, patch: Partial<ApprovalRequest>): ApprovalRequest | null {
    const approval = this.load().approvals.find((candidate) => candidate.id === id);
    if (!approval) return null;
    Object.assign(approval, patch);
    this.persistSoon();
    return { ...approval };
  }

  getApproval(id: string): ApprovalRequest | null {
    return this.load().approvals.find((candidate) => candidate.id === id) ?? null;
  }

  listApprovals(): ApprovalRequest[] {
    return this.load().approvals.map((approval) => ({ ...approval }));
  }
}
