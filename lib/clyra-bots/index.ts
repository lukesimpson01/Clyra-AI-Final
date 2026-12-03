/**
 * Clyra Bots service — the single runtime boundary for the Bots app.
 *
 *   UI  →  API routes  →  this service  →  configured model endpoint
 *                             ├─ Clyra native tool catalogue (real tools)
 *                             ├─ per-bot local browser contexts (real screens)
 *                             └─ durable store (profiles, chats, assignments)
 *
 * Every bot — Chief included — runs the same engine. The Chief additionally
 * carries delegation tools that create durable assignments, spawn specialist
 * runs (bounded parallelism) and resume its own loop when results land.
 */
import crypto from "node:crypto";
import type { ServerMissionService } from "../clyra-agent/server-mission-service";
import { BotsStore } from "./store";
import { BotsBrowserManager } from "./browser-sessions";
import { BotRunEngine, type DriveState, type RunContext, type RunTool } from "./runtime";
import { BUILTIN_PROVIDER_ID, resolveBotProvider, streamModelCall, testOpenAiCompatibleEndpoint, type BotModelMessage } from "./providers";
import type {
  AssignmentStatus,
  BotAssignment,
  BotEvent,
  BotMessage,
  BotProfile,
  BotStatus,
} from "./types";

const MAX_PARALLEL_ASSIGNMENTS = 3;
const CHIEF_MAX_ITERATIONS = 60;
const WORKER_MAX_ITERATIONS = 26;
/** A privileged action left unanswered auto-declines after this grace period. */
const APPROVAL_TIMEOUT_MS = 30 * 60_000;

interface ActiveRun {
  runId: string;
  botId: string;
  threadId: string;
  assignmentId?: string;
  abort: AbortController;
  status: "working" | "waiting" | "needs_approval" | "completed" | "failed" | "cancelled";
  startedAt: number;
}

interface ChiefWait {
  run: ActiveRun;
  messages: BotModelMessage[];
  iterationsUsed: number;
  pending: Map<string, string>; // toolCallId → assignmentId
}

interface ApprovalWaiter {
  resolve: (granted: boolean) => void;
}

const DEFAULT_TEAM: BotProfile[] = [
  {
    id: "bot-chief", slug: "chief", name: "Chief", description: "Central leader and your primary assistant", role: "Chief of Staff",
    instructions: "You are Chief, the central coordinator of the person's AI team. Understand the goal, plan the work, delegate to the right specialists, verify their results and return one consolidated, truthful outcome. Only delegate when a specialist genuinely helps; do small work yourself. Never claim work is done because a worker said so — inspect evidence before reporting success.",
    systemIdentity: "Chief — the person's central AI coordinator.",
    providerId: BUILTIN_PROVIDER_ID, modelId: "", chiefOfStaff: true, permissions: ["*"],
    color: "#3b82f6", tint: "blue", memory: "", createdAt: 0, updatedAt: 0,
  },
  {
    id: "bot-researcher", slug: "researcher", name: "Researcher", description: "Research, competitor analysis, information gathering", role: "Research Specialist",
    instructions: "You are Researcher. Gather sources, compare conflicting information, check important facts, remove unsupported claims, and return citations with useful conclusions. Use web research, browser and reading tools. Report with evidence.",
    systemIdentity: "Researcher — the team's research specialist.",
    providerId: BUILTIN_PROVIDER_ID, modelId: "", chiefOfStaff: false, parentBotId: "bot-chief", permissions: ["*"],
    homeTool: "browser", color: "#64748b", tint: "slate", memory: "", createdAt: 0, updatedAt: 0,
  },
  {
    id: "bot-developer", slug: "developer", name: "Developer", description: "Software engineering, code, debugging and implementation", role: "Software Engineer",
    instructions: "You are Developer. Read the existing code, understand the architecture, make the changes, run real tests, inspect actual errors, fix failures, re-run tests, inspect the final diff and report the actual outcome. Never claim success on a failing run.",
    systemIdentity: "Developer — the team's software engineer.",
    providerId: BUILTIN_PROVIDER_ID, modelId: "", chiefOfStaff: false, parentBotId: "bot-chief", permissions: ["*"],
    homeTool: "vibe", color: "#22c55e", tint: "green", memory: "", createdAt: 0, updatedAt: 0,
  },
  {
    id: "bot-designer", slug: "designer", name: "Designer", description: "UI, UX, visual systems and design critique", role: "Designer",
    instructions: "You are Designer. Inspect the existing design system, implement proposed changes, run the real app, inspect the result through DOM/browser evidence, refine spacing, hierarchy and interactions, and recheck. Critique honestly.",
    systemIdentity: "Designer — the team's design specialist.",
    providerId: BUILTIN_PROVIDER_ID, modelId: "", chiefOfStaff: false, parentBotId: "bot-chief", permissions: ["*"],
    homeTool: "browser", color: "#a855f7", tint: "violet", memory: "", createdAt: 0, updatedAt: 0,
  },
  {
    id: "bot-qa", slug: "qa", name: "QA", description: "Testing, verification, finding defects and requesting fixes", role: "QA Engineer",
    instructions: "You are QA. Independently inspect the deliverable with real tests and browser evidence. Return one verdict: pass, pass with minor issues, needs rework, or failed — with specific, actionable defects. Never treat a worker's final message as proof.",
    systemIdentity: "QA — the team's independent verifier.",
    providerId: BUILTIN_PROVIDER_ID, modelId: "", chiefOfStaff: false, parentBotId: "bot-chief", permissions: ["*"],
    homeTool: "browser", color: "#f59e0b", tint: "amber", memory: "", createdAt: 0, updatedAt: 0,
  },
];

export class ClyraBotsService {
  readonly store = new BotsStore();
  readonly browsers = new BotsBrowserManager();
  private engine: BotRunEngine;
  private missionService: ServerMissionService;
  private runs = new Map<string, ActiveRun>();
  private chiefWaits = new Map<string, ChiefWait>();
  private approvalWaiters = new Map<string, ApprovalWaiter>();
  private assignmentQueue: string[] = [];
  private activeChildren = 0;
  private nativeDefs: Array<{ id: string; name: string; description: string; inputSchema: unknown; riskLevel: "safe" | "review" | "sensitive" }> = [];

  constructor(missionService: ServerMissionService) {
    this.missionService = missionService;
    this.refreshNativeTools();
    this.engine = new BotRunEngine({
      store: this.store,
      emit: (event) => { void this.store.emit(event); },
      modelCall: async (args, context) => this.modelCallForBot(context.bot, args),
      resolveProvider: (bot) => this.resolveProvider(bot),
      buildSystemMessages: (context) => this.systemMessages(context),
    });
    this.seedDefaultTeam();
  }

  /** A reference to the live event bus id from the last event. */
  emit(event: BotEvent) { return this.store.emit(event); }

  private refreshNativeTools() {
    try {
      this.nativeDefs = this.missionService.nativeTools();
    } catch (error) {
      console.warn("[clyra-bots] native tool catalogue unavailable:", error instanceof Error ? error.message : error);
      this.nativeDefs = [];
    }
  }

  private seedDefaultTeam() {
    const now = Date.now();
    if (!this.store.listBots().length) {
      for (const bot of DEFAULT_TEAM) this.store.upsertBot({ ...bot, createdAt: now, updatedAt: now });
    } else if (!this.store.getBot("bot-chief")) {
      this.store.upsertBot({ ...DEFAULT_TEAM[0], createdAt: now, updatedAt: now });
    }
    // Backfill a Bloub colour for bots created before colour existed (and any
    // custom bot that predates it), keyed off their tint.
    const tintColor: Record<string, string> = { blue: "#3b82f6", green: "#22c55e", amber: "#f59e0b", violet: "#a855f7", slate: "#64748b" };
    for (const bot of this.store.listBots()) {
      if (!bot.color) this.store.upsertBot({ ...bot, color: tintColor[bot.tint] ?? "#3b82f6" });
    }
  }

  /* --------------------------------------------------------------- providers */

  listProviders() {
    const builtin = resolveBotProvider(BUILTIN_PROVIDER_ID, "", () => null);
    const custom = this.store.listProviders();
    return {
      builtin: builtin
        ? { id: BUILTIN_PROVIDER_ID, name: builtin.displayName, modelId: builtin.modelId, baseUrl: builtin.baseUrl, hasKey: true, enabled: true, protocol: "openai-compatible" as const }
        : null,
      custom,
    };
  }

  upsertProvider(input: { id?: string; name: string; baseUrl: string; modelId: string; apiKey?: string | null; enabled?: boolean }) {
    const id = input.id || `provider-${crypto.randomBytes(4).toString("hex")}`;
    const baseUrl = input.baseUrl.trim().replace(/\/$/, "");
    if (!/^https?:\/\//.test(baseUrl)) throw new Error("Enter a full API base URL, e.g. https://api.example.com/v1");
    const record = this.store.upsertProvider({
      id,
      name: input.name.trim().slice(0, 60) || "My model API",
      baseUrl,
      modelId: input.modelId.trim().slice(0, 120),
      protocol: "openai-compatible",
      enabled: input.enabled ?? true,
    }, input.apiKey != null ? input.apiKey : null);
    return record;
  }

  deleteProvider(id: string) {
    if (id === BUILTIN_PROVIDER_ID) throw new Error("The built-in provider cannot be removed.");
    const bots = this.store.listBots().filter((bot) => bot.providerId === id);
    for (const bot of bots) this.store.upsertBot({ ...bot, providerId: BUILTIN_PROVIDER_ID, modelId: "" });
    this.store.removeProvider(id);
  }

  async testProvider(input: { baseUrl: string; apiKey?: string }) {
    return testOpenAiCompatibleEndpoint(input);
  }

  resolveProvider(bot: BotProfile) {
    const custom = bot.providerId === BUILTIN_PROVIDER_ID ? null : this.store.getProvider(bot.providerId);
    if (custom && !custom.enabled) return { provider: null, error: "This bot's provider is disabled. Enable it in Settings → Providers." };
    const provider = resolveBotProvider(bot.providerId, bot.modelId, (id) => this.store.readApiKey(id), custom ? { baseUrl: custom.baseUrl, name: custom.name } : null);
    if (!provider) {
      return {
        provider: null,
        error: custom
          ? "This provider has no API key stored. Open Settings → Providers and add the key."
          : "No model is configured for Clyra. Add your own API in Settings → Providers, or configure Clyra's built-in model credentials.",
      };
    }
    return { provider };
  }

  private modelCallForBot(bot: BotProfile, args: { messages: BotModelMessage[]; tools: unknown[]; signal?: AbortSignal; onText?: (chunk: string) => void }) {
    const { provider, error } = this.resolveProvider(bot);
    if (!provider) return Promise.reject(new Error(error ?? "No provider."));
    // Text-only guarantee: strip anything image-like from every message before it leaves this process.
    const messages = args.messages.map((message) => ({
      ...message,
      content: typeof message.content === "string" ? message.content : (message.content ? "[attachments are not sent to the model]" : null),
    }));
    return streamModelCall(provider, { ...args, messages });
  }

  /* ------------------------------------------------------------------- bots */

  listBots() {
    return this.store.listBots().map((bot) => ({ ...bot, status: this.botStatus(bot.id) }));
  }

  getBot(id: string) {
    const bot = this.store.getBot(id);
    if (!bot) return null;
    return { ...bot, status: this.botStatus(bot.id) };
  }

  private botStatus(botId: string): BotStatus {
    const run = [...this.runs.values()].find((candidate) => candidate.botId === botId && (candidate.status === "working" || candidate.status === "waiting" || candidate.status === "needs_approval"));
    if (!run) return "available";
    if (run.status === "needs_approval") return "needs_approval";
    if (run.status === "waiting") return "waiting";
    return "working";
  }

  createBot(input: Partial<BotProfile>): BotProfile {
    const id = `bot-${crypto.randomBytes(5).toString("hex")}`;
    const slug = String(input.slug || input.name || "bot").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `bot-${id}`;
    const bot: BotProfile = {
      id,
      slug,
      name: String(input.name || "New bot").slice(0, 40),
      description: String(input.description || "").slice(0, 200),
      role: String(input.role || "Specialist").slice(0, 60),
      instructions: String(input.instructions || "You are a specialist on the person's team.").slice(0, 6000),
      systemIdentity: String(input.systemIdentity || input.name || "Specialist").slice(0, 120),
      providerId: input.providerId || BUILTIN_PROVIDER_ID,
      modelId: String(input.modelId || "").slice(0, 120),
      chiefOfStaff: Boolean(input.chiefOfStaff),
      parentBotId: input.parentBotId,
      permissions: Array.isArray(input.permissions) && input.permissions.length ? input.permissions : ["*"],
      homeTool: input.homeTool,
      color: String(input.color || "#3b82f6"),
      tint: input.tint ?? "slate",
      memory: String(input.memory || "").slice(0, 20_000),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.store.upsertBot(bot);
    this.store.threadFor(bot.id);
    return bot;
  }

  updateBot(id: string, patch: Partial<BotProfile>): BotProfile | null {
    const existing = this.store.getBot(id);
    if (!existing) return null;
    const merged: BotProfile = {
      ...existing,
      ...patch,
      id: existing.id,
      slug: patch.slug?.trim() ? String(patch.slug).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : existing.slug,
      name: patch.name != null ? String(patch.name).slice(0, 40) : existing.name,
      instructions: patch.instructions != null ? String(patch.instructions).slice(0, 6000) : existing.instructions,
      memory: patch.memory != null ? String(patch.memory).slice(0, 20_000) : existing.memory,
      modelId: patch.modelId != null ? String(patch.modelId).slice(0, 120) : existing.modelId,
      updatedAt: Date.now(),
    };
    this.store.upsertBot(merged);
    return merged;
  }

  deleteBot(id: string) {
    const bot = this.store.getBot(id);
    if (!bot) return false;
    if (bot.chiefOfStaff) throw new Error("The Chief cannot be deleted.");
    this.stopBot(id);
    void this.browsers.closeSession(id);
    this.store.removeBot(id);
    return true;
  }

  /* ------------------------------------------------------------- native tools */

  availableNativeTools() {
    return this.nativeDefs.map((tool) => ({ ...tool }));
  }

  private nativeToolList(): RunTool[] {
    return this.nativeDefs.map((def) => {
      const name = def.id.replace(/\./g, "_");
      return {
        name,
        description: `${def.description}${def.riskLevel === "safe" ? "" : " — this privileged action pauses for the person's approval before it runs."}`,
        parameters: (def.inputSchema as Record<string, unknown>) ?? { type: "object", properties: {} },
        risk: def.riskLevel === "safe" ? ("safe" as const) : ("approval" as const),
        label: (args) => this.nativeToolLabel(def.name, args),
        execute: async (args, context) => {
          const result = def.riskLevel === "safe"
            ? await this.missionService.executeNativeTool(def.id, args as never, context.signal)
            : await this.executeApprovedNativeTool(def, args as never, context);
          return { ok: result.ok, result: result.ok ? result.data : undefined, error: result.error?.message };
        },
      };
    });
  }

  private async executeApprovedNativeTool(def: { id: string; name: string }, args: never, context: RunContext): Promise<{ ok: boolean; data?: unknown; error?: { code: string; message: string } }> {
    const granted = await context.requestApproval(
      def.name,
      `“${def.name}” wants to take a privileged action. Review it before it runs.`,
      args as Record<string, unknown>,
    );
    if (!granted) {
      return { ok: false, error: { code: "USER_REJECTED", message: "You declined this action." } };
    }
    return this.missionService.executeNativeTool(def.id, args, context.signal, { approvedForRisk: true });
  }

  private nativeToolLabel(name: string, args: Record<string, unknown>): string {
    const short = (value: unknown, limit = 60) => String(value ?? "").replace(/\s+/g, " ").slice(0, limit);
    switch (name) {
      case "browser.search": return `Searching “${short(args.query, 48)}”`;
      case "browser.navigate": return `Opening ${short(args.url, 60)}`;
      case "browser.inspect": return "Inspecting the browser page";
      case "browser.action": return `Browser: ${short((args.action as { type?: string })?.type ?? "action")}`;
      case "files.read": return `Reading ${short(args.path, 70)}`;
      case "files.write": return `Writing ${short(args.path, 70)}`;
      case "files.list": return `Listing ${short(args.path || "files", 60)}`;
      case "files.move": return `Moving ${short((args as { from?: string }).from, 50)}`;
      case "files.delete": return `Deleting ${short(args.path, 70)}`;
      case "terminal.run": return `Running ${short(args.command, 70)}`;
      case "git.status": return "Reading git status";
      case "git.diff": return "Reading git diff";
      case "git.commit": return `Committing “${short(args.message, 50)}”`;
      case "notes.search": return `Searching notes for “${short(args.query, 48)}”`;
      case "notes.read": return `Reading note ${short((args as { pageId?: string }).pageId)}`;
      case "notes.create": return `Creating note “${short(args.title, 48)}”`;
      case "memory.search": return `Searching memory for “${short(args.query, 48)}”`;
      case "memory.add": return "Saving a memory";
      default: return name;
    }
  }

  /* ------------------------------------------------------------ browser tools */

  private browserToolList(): RunTool[] {
    const browser = this.browsers;
    const toolList: RunTool[] = [
      {
        name: "bots_browser_open_tool",
        description: "Open this bot's own browser at a specific Clyra tool of the local Clyra web app (its workspace, not the welcome screen). Tools: chat, browser, vibe, study, notes, maps, spotify.",
        parameters: { type: "object", properties: { tool: { type: "string" } }, required: ["tool"] },
        risk: "safe",
        label: (args) => `Opening Clyra ${String(args.tool ?? "")} for this bot`,
        execute: async (args, context) => {
          browser.setWorking(context.bot.id, true);
          try {
            const result = await browser.openTool(context.bot.id, String(args.tool || "chat").slice(0, 30));
            browser.setWorking(context.bot.id, false);
            this.emit({ type: "browser.opened", botId: context.bot.id, url: result.url, tool: result.tool });
            return { ok: true, result: { url: result.url, tool: result.tool } };
          } catch (error) {
            browser.setWorking(context.bot.id, false);
            return { ok: false, error: error instanceof Error ? error.message : "Could not open the tool." };
          }
        },
      },
      {
        name: "bots_browser_navigate",
        description: "Navigate this bot's own browser to a URL (external sites or a path of the local Clyra app).",
        parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] },
        risk: "safe",
        label: (args) => `Navigating to ${String(args.url ?? "").slice(0, 60)}`,
        execute: async (args, context) => {
          browser.setWorking(context.bot.id, true);
          try {
            const result = await browser.navigate(context.bot.id, String(args.url ?? ""));
            browser.setWorking(context.bot.id, false);
            return { ok: true, result };
          } catch (error) {
            browser.setWorking(context.bot.id, false);
            return { ok: false, error: error instanceof Error ? error.message : "Navigation failed." };
          }
        },
      },
      {
        name: "bots_browser_snapshot",
        description: "Text-only snapshot of this bot's current browser page: URL, title, headings, interactive elements (with ref numbers, roles and accessible names) and visible text. Use ref numbers with bots_browser_click / bots_browser_type. No images are involved.",
        parameters: { type: "object", properties: {} },
        risk: "safe",
        label: () => "Reading the page (DOM snapshot)",
        execute: async (_args, context) => {
          try {
            const result = await browser.snapshot(context.bot.id);
            return { ok: true, result };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : "The page could not be read." };
          }
        },
      },
      {
        name: "bots_browser_click",
        description: "Click an element in this bot's browser by its ref number from the last snapshot (or a CSS selector / aria-label).",
        parameters: { type: "object", properties: { ref: { type: "string" } }, required: ["ref"] },
        risk: "safe",
        label: (args) => `Clicking ${String(args.ref ?? "").slice(0, 60)}`,
        execute: async (args, context) => {
          browser.setWorking(context.bot.id, true);
          try {
            const ref = String(args.ref ?? "");
            const result = await browser.click(context.bot.id, /^\d+$/.test(ref) ? Number(ref) : ref);
            browser.setWorking(context.bot.id, false);
            this.emitCursor(context.bot.id);
            return { ok: true, result };
          } catch (error) {
            browser.setWorking(context.bot.id, false);
            return { ok: false, error: error instanceof Error ? error.message : "Click failed." };
          }
        },
      },
      {
        name: "bots_browser_type",
        description: "Click an element in this bot's browser (ref number, selector or aria-label) and type text into it.",
        parameters: { type: "object", properties: { ref: { type: "string" }, text: { type: "string" } }, required: ["ref", "text"] },
        risk: "safe",
        label: (args) => `Typing into ${String(args.ref ?? "").slice(0, 48)}`,
        execute: async (args, context) => {
          browser.setWorking(context.bot.id, true);
          try {
            const ref = String(args.ref ?? "");
            const result = await browser.type(context.bot.id, /^\d+$/.test(ref) ? Number(ref) : ref, String(args.text ?? ""));
            browser.setWorking(context.bot.id, false);
            this.emitCursor(context.bot.id);
            return { ok: true, result };
          } catch (error) {
            browser.setWorking(context.bot.id, false);
            return { ok: false, error: error instanceof Error ? error.message : "Typing failed." };
          }
        },
      },
      {
        name: "bots_browser_scroll",
        description: "Scroll this bot's browser page.",
        parameters: { type: "object", properties: { direction: { type: "string", enum: ["down", "up"] } }, required: ["direction"] },
        risk: "safe",
        label: (args) => `Scrolling ${String(args.direction ?? "down")}`,
        execute: async (args, context) => {
          try {
            const result = await browser.scroll(context.bot.id, String(args.direction ?? "down") === "up" ? "up" : "down");
            return { ok: true, result };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : "Scroll failed." };
          }
        },
      },
      {
        name: "bots_browser_back",
        description: "Go back one page in this bot's browser.",
        parameters: { type: "object", properties: {} },
        risk: "safe",
        label: () => "Going back a page",
        execute: async (_args, context) => {
          try {
            const result = await browser.back(context.bot.id);
            return { ok: true, result };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : "Could not go back." };
          }
        },
      },
    ];
    return toolList;
  }

  private emitCursor(botId: string) {
    const session = this.browsers.sessionState(botId);
    if (!session?.cursor) return;
    this.emit({ type: "browser.cursor", botId, cursor: session.cursor, viewport: session.viewport });
  }

  /* -------------------------------------------------------------- delegation */

  private chiefTools(context: RunContext): RunTool[] {
    const chief = this;
    return [
      {
        name: "list_bots",
        description: "List the team: every bot's id, name, role and current status. Use before delegating.",
        parameters: { type: "object", properties: {} },
        risk: "safe",
        label: () => "Checking the team roster",
        execute: async () => ({
          ok: true,
          result: {
            team: chief.listBots().map((bot) => ({ id: bot.id, slug: bot.slug, name: bot.name, role: bot.role, status: bot.status, chiefOfStaff: bot.chiefOfStaff })),
          },
        }),
      },
      {
        name: "consult",
        description: "Ask a specialist for advice WITHOUT giving it permission to act or access tools. Its reply is advisory only.",
        parameters: { type: "object", properties: { bot: { type: "string", description: "Bot id, slug or name" }, question: { type: "string" } }, required: ["bot", "question"] },
        risk: "safe",
        label: (args) => `Consulting ${String(args.bot ?? "")}`,
        execute: async (args, runContext) => {
          const target = chief.findBot(String(args.bot ?? ""));
          if (!target) return { ok: false, error: `No bot matches “${String(args.bot ?? "")}”. Use list_bots.` };
          try {
            const { provider, error } = chief.resolveProvider(target);
            if (!provider) return { ok: false, error: error };
            const messages: BotModelMessage[] = [
              { role: "system", content: `${target.systemIdentity}\n\n${target.instructions}\n\nAdvice mode: you have no tools here. Answer the question directly as your specialist self.` },
              { role: "user", content: String(args.question ?? "").slice(0, 4000) },
            ];
            const result = await streamModelCall(provider, { messages, tools: [], signal: runContext.signal });
            return { ok: true, result: { bot: target.name, advice: result.content } };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : "Consultation failed." };
          }
        },
      },
      {
        name: "delegate",
        description: "Assign a clear, independent task to one specialist bot and wait for its verified result. Give the objective, the expected deliverable (definition of done), and any context. The specialist runs its own tools and reports back. After delegating, give the person a brief status update and stop — your run resumes automatically with the result when the work settles, so do not poll check_assignment repeatedly.",
        parameters: {
          type: "object",
          properties: {
            bot: { type: "string", description: "Bot id, slug or name from list_bots" },
            objective: { type: "string", description: "The complete task for the specialist" },
            expected_outcome: { type: "string", description: "Definition of done — what must be true for the task to be finished" },
            context: { type: "string", description: "Optional background the specialist needs" },
          },
          required: ["bot", "objective", "expected_outcome"],
        },
        risk: "safe",
        label: (args) => `Delegating to ${String(args.bot ?? "")}`,
        execute: async (args, runContext) => {
          const target = chief.findBot(String(args.bot ?? ""));
          if (!target) return { ok: false, error: `No bot matches “${String(args.bot ?? "")}”. Use list_bots.` };
          if (target.chiefOfStaff) return { ok: false, error: "Chief cannot delegate to itself." };
          const callId = runContext.activeToolCallId;
          const assignment = chief.createAssignment({
            requesterBotId: runContext.bot.id,
            assigneeBotId: target.id,
            objective: String(args.objective ?? "").slice(0, 8000),
            expectedOutcome: String(args.expected_outcome ?? "").slice(0, 4000),
            context: args.context ? String(args.context).slice(0, 8000) : undefined,
            toolCallId: callId ?? undefined,
          });
          chief.trackDelegation(runContext.runId, callId, assignment.id);
          chief.enqueueAssignment(assignment.id);
          return {
            ok: true,
            result: {
              assignmentId: assignment.id,
              bot: target.name,
              note: `Assigned to ${target.name}. The team will report back when the work is done.`,
            },
          };
        },
      },
      {
        name: "check_assignment",
        description: "Check the status and current result of one of your assignments.",
        parameters: { type: "object", properties: { assignment_id: { type: "string" } }, required: ["assignment_id"] },
        risk: "safe",
        label: (args) => `Checking assignment ${String(args.assignment_id ?? "")}`,
        execute: async (args) => {
          const assignment = chief.store.getAssignment(String(args.assignment_id ?? ""));
          if (!assignment) return { ok: false, error: "Unknown assignment id." };
          return { ok: true, result: chief.assignmentSummary(assignment) };
        },
      },
      {
        name: "request_rework",
        description: "Send a completed assignment back to its specialist with specific corrections. Bounded: at most two rework rounds per assignment.",
        parameters: { type: "object", properties: { assignment_id: { type: "string" }, feedback: { type: "string" } }, required: ["assignment_id", "feedback"] },
        risk: "safe",
        label: (args) => `Requesting rework on ${String(args.assignment_id ?? "")}`,
        execute: async (args, runContext) => {
          const assignment = chief.store.getAssignment(String(args.assignment_id ?? ""));
          if (!assignment) return { ok: false, error: "Unknown assignment id." };
          if (assignment.attempt >= 3) return { ok: false, error: "This assignment has already had two rework rounds. Verify what exists and report honestly instead." };
          chief.reworkAssignment(assignment, String(args.feedback ?? "").slice(0, 6000));
          if (runContext.activeToolCallId) chief.trackDelegation(runContext.runId, runContext.activeToolCallId, assignment.id);
          return { ok: true, result: { assignmentId: assignment.id, note: "Rework requested. The specialist is on it." } };
        },
      },
    ];
  }

  private findBot(ref: string): BotProfile | null {
    const needle = ref.trim().toLowerCase();
    if (!needle) return null;
    return this.store.listBots().find((bot) =>
      bot.id.toLowerCase() === needle
      || bot.slug.toLowerCase() === needle
      || bot.name.toLowerCase() === needle
      || bot.name.toLowerCase().startsWith(needle),
    ) ?? null;
  }

  private createAssignment(input: {
    requesterBotId: string;
    assigneeBotId: string;
    objective: string;
    expectedOutcome: string;
    context?: string;
    toolCallId?: string;
  }): BotAssignment {
    // Guard against delegation loops: an identical, still-open assignment to
    // the same specialist is handed back instead of being duplicated.
    const duplicate = this.store.listAssignments().find((assignment) =>
      assignment.requesterBotId === input.requesterBotId
      && assignment.assigneeBotId === input.assigneeBotId
      && assignment.objective === input.objective
      && ["queued", "running", "waiting"].includes(assignment.status),
    );
    if (duplicate) return duplicate;
    const id = `a-${crypto.randomBytes(4).toString("hex")}`;
    const assignment: BotAssignment = {
      id,
      rootId: id,
      requesterBotId: input.requesterBotId,
      assigneeBotId: input.assigneeBotId,
      threadId: input.assigneeBotId,
      childIds: [],
      objective: input.objective,
      expectedOutcome: input.expectedOutcome,
      status: "queued",
      createdAt: Date.now(),
      attempt: 1,
      evidence: [],
    };
    if (input.context) assignment.objective = `${assignment.objective}\n\nContext:\n${input.context}`;
    this.store.createAssignment(assignment);
    this.emit({
      type: "assignment.created",
      assignmentId: assignment.id,
      requesterBotId: assignment.requesterBotId,
      assigneeBotId: assignment.assigneeBotId,
      objective: assignment.objective,
    });
    return assignment;
  }

  private reworkAssignment(assignment: BotAssignment, feedback: string) {
    this.store.updateAssignment(assignment.id, {
      status: "queued",
      attempt: assignment.attempt + 1,
      result: undefined,
      error: undefined,
      startedAt: undefined,
      completedAt: undefined,
      objective: `${assignment.objective}\n\nRework feedback from Chief:\n${feedback}`,
    });
    this.emit({ type: "assignment.updated", assignmentId: assignment.id, status: "queued" });
    this.enqueueAssignment(assignment.id);
  }

  private trackDelegation(runId: string, toolCallId: string | null, assignmentId: string) {
    const wait = this.chiefWaits.get(runId);
    if (!wait) return;
    if (toolCallId) wait.pending.set(toolCallId, assignmentId);
  }

  private enqueueAssignment(assignmentId: string) {
    if (this.activeChildren >= MAX_PARALLEL_ASSIGNMENTS) {
      if (!this.assignmentQueue.includes(assignmentId)) this.assignmentQueue.push(assignmentId);
      return;
    }
    this.activeChildren += 1;
    void this.runAssignment(assignmentId).finally(() => {
      this.activeChildren -= 1;
      const next = this.assignmentQueue.shift();
      if (next) this.enqueueAssignment(next);
    });
  }

  private assignmentSummary(assignment: BotAssignment) {
    return {
      id: assignment.id,
      assignee: this.store.getBot(assignment.assigneeBotId)?.name ?? assignment.assigneeBotId,
      status: assignment.status,
      attempt: assignment.attempt,
      objective: assignment.objective.slice(0, 400),
      expectedOutcome: assignment.expectedOutcome.slice(0, 300),
      result: assignment.result?.slice(0, 6000),
      evidence: assignment.evidence,
      error: assignment.error,
    };
  }

  private async runAssignment(assignmentId: string) {
    const assignment = this.store.getAssignment(assignmentId);
    if (!assignment) return;
    const assignee = this.store.getBot(assignment.assigneeBotId);
    if (!assignee) {
      this.settleAssignment(assignment, { status: "failed", error: "The assigned bot no longer exists." });
      return;
    }
    this.store.updateAssignment(assignment.id, { status: "running", startedAt: Date.now() });
    this.emit({ type: "assignment.updated", assignmentId: assignment.id, status: "running" });

    const runId = `run-${assignment.id}-${Date.now().toString(36)}`;
    const abort = new AbortController();
    const run: ActiveRun = { runId, botId: assignee.id, threadId: assignee.id, assignmentId: assignment.id, abort, status: "working", startedAt: Date.now() };
    this.runs.set(runId, run);
    this.emit({ type: "run.started", runId, botId: assignee.id, threadId: assignee.id, assignmentId: assignment.id });
    this.emit({ type: "bot.status", botId: assignee.id, status: "working", task: assignment.objective.slice(0, 120) });

    const context = this.runContext(run, assignment);
    // Assignment runs get a synthetic kick-off message (not a chat turn).
    const state: DriveState = { messages: this.engine.seedMessages(context), iterationsUsed: 0, ended: false };
    const tools = this.toolsFor(assignee, context);

    try {
      const { outcome } = await this.engine.drive(context, tools, state, { maxIterations: WORKER_MAX_ITERATIONS });
      if (outcome.status === "completed") {
        const result = outcome.structured?.summary ?? outcome.content;
        this.settleAssignment(assignment, {
          status: "completed",
          result,
          evidence: outcome.structured?.evidence ?? [result.slice(0, 300)],
        });
      } else if (outcome.status === "cancelled") {
        this.settleAssignment(assignment, { status: "cancelled", error: "Stopped by the user." });
      } else {
        this.settleAssignment(assignment, { status: "failed", error: outcome.error ?? "The specialist did not finish." });
      }
    } catch (error) {
      this.settleAssignment(assignment, { status: "failed", error: error instanceof Error ? error.message : "The assignment run stopped unexpectedly." });
    } finally {
      const finished = this.runs.get(runId);
      const status = finished && ["completed", "failed", "cancelled"].includes(finished.status)
        ? (finished.status as "completed" | "failed" | "cancelled")
        : "completed";
      this.emit({ type: "run.finished", runId, botId: assignee.id, threadId: assignee.id, status });
      this.runs.delete(runId);
      this.emit({ type: "bot.status", botId: assignee.id, status: "available" });
    }
  }

  private settleAssignment(assignment: BotAssignment, outcome: { status: AssignmentStatus; result?: string; evidence?: string[]; error?: string }) {
    const existing = this.store.getAssignment(assignment.id);
    if (!existing || ["completed", "failed", "cancelled"].includes(existing.status)) return;
    this.store.updateAssignment(assignment.id, {
      status: outcome.status,
      result: outcome.result,
      evidence: outcome.evidence,
      error: outcome.error,
      completedAt: Date.now(),
    });
    this.emit({ type: "assignment.updated", assignmentId: assignment.id, status: outcome.status, result: outcome.result });
    this.resolveChiefWaits();
  }

  /**
   * Inject settled assignment results into any waiting Chief run and resume
   * its loop. An actively-driving Chief simply sees the injected tool message
   * on its next model turn; a waiting one is woken here.
   */
  private resolveChiefWaits() {
    for (const wait of [...this.chiefWaits.values()]) {
      this.pumpChiefWait(wait);
    }
  }

  private pumpChiefWait(wait: ChiefWait) {
    if (wait.run.status !== "waiting") return;
    let injected = false;
    for (const [toolCallId, assignmentId] of [...wait.pending.entries()]) {
      const assignment = this.store.getAssignment(assignmentId);
      if (!assignment || !["completed", "failed", "cancelled"].includes(assignment.status)) continue;
      // The provider requires every `tool` message to answer the assistant
      // `tool_calls` turn it belongs to, in order. Replace the placeholder
      // result the delegate tool returned ("assigned, waiting") with the real
      // settled result at its exact position in the conversation.
      const anchor = wait.messages.findIndex((message) =>
        message.role === "assistant" && Array.isArray(message.tool_calls)
        && message.tool_calls.some((call) => call.id === toolCallId),
      );
      wait.pending.delete(toolCallId);
      if (anchor < 0) continue; // this turn is no longer part of the conversation
      // If the Chief already learned the settled result through its own
      // check_assignment call and reported on it, a second injected resume
      // would only repeat the report. Drop the pending entry instead.
      const alreadyReported = wait.messages.slice(-6).some((message) =>
        message.role === "tool" && message.tool_call_id !== toolCallId
        && typeof message.content === "string"
        && message.content.includes(`"id":"${assignmentId}"`)
        && message.content.includes(`"status":"${assignment.status}"`),
      );
      if (alreadyReported) continue;
      let nextAssistant = wait.messages.findIndex((message, index) => index > anchor && message.role === "assistant");
      if (nextAssistant < 0) nextAssistant = wait.messages.length;
      let replaced = false;
      for (let index = anchor + 1; index < nextAssistant; index += 1) {
        const message = wait.messages[index];
        if (message.role === "tool" && message.tool_call_id === toolCallId) {
          wait.messages[index] = { role: "tool", tool_call_id: toolCallId, content: JSON.stringify(this.assignmentSummary(assignment)) };
          replaced = true;
          break;
        }
      }
      if (!replaced) {
        wait.messages.splice(nextAssistant, 0, { role: "tool", tool_call_id: toolCallId, content: JSON.stringify(this.assignmentSummary(assignment)) });
      }
      injected = true;
    }
    if (!injected) {
      if (!wait.pending.size) this.finishChiefRun(wait.run, { status: "completed", content: "" });
      return;
    }
    void this.resumeChief(wait).catch((error) => {
      console.warn("[clyra-bots] chief resume failed:", error instanceof Error ? error.message : error);
      this.finishChiefRun(wait.run, { status: "failed", content: "", error: error instanceof Error ? error.message : "resume failed" });
    });
  }

  private async resumeChief(wait: ChiefWait) {
    const context = this.runContext(wait.run, null);
    const tools = this.toolsFor(context.bot, context);
    const state: DriveState = { messages: wait.messages, iterationsUsed: wait.iterationsUsed, ended: false };
    const { outcome } = await this.engine.drive(context, tools, state, {
      maxIterations: CHIEF_MAX_ITERATIONS,
      markWaiting: true,
      onText: (chunk) => {
        this.emit({ type: "assistant.delta", runId: wait.run.runId, botId: context.bot.id, threadId: context.threadId, text: chunk });
      },
    });
    wait.messages = state.messages;
    wait.iterationsUsed = state.iterationsUsed;
    if (outcome.status === "waiting") {
      if (wait.pending.size) {
        wait.run.status = "waiting";
        this.emit({ type: "bot.status", botId: context.bot.id, status: "waiting", task: "Waiting for the team" });
        this.pumpChiefWait(wait);
        return;
      }
      this.finishChiefRun(wait.run, { status: "completed", content: outcome.content });
      return;
    }
    this.finishChiefRun(wait.run, outcome);
  }

  private finishChiefRun(run: ActiveRun, outcome: { status: string; content: string; error?: string }) {
    run.status = outcome.status === "failed" ? "failed" : "completed";
    this.chiefWaits.delete(run.runId);
    this.emit({ type: "run.finished", runId: run.runId, botId: run.botId, threadId: run.threadId, status: run.status });
    this.emit({ type: "bot.status", botId: run.botId, status: "available" });
    this.runs.delete(run.runId);
  }

  /* ------------------------------------------------------------- chat turns */

  /** Start a chat run for a bot (user turn). Returns the run id. */
  startChat(botId: string, text: string, threadId?: string): { ok: boolean; runId?: string; error?: string } {
    const bot = this.store.getBot(botId);
    if (!bot) return { ok: false, error: "Unknown bot." };
    const busy = [...this.runs.values()].some((run) => run.botId === bot.id && (run.status === "working" || run.status === "waiting" || run.status === "needs_approval"));
    if (busy) return { ok: false, error: `${bot.name} is already working. Stop the current run first.` };
    // Resolve the target thread (default = the bot's first conversation).
    const thread = threadId ? this.store.getThreadById(threadId) : null;
    const resolvedThreadId = thread?.id ?? this.store.threadFor(bot.id).id;
    const message: BotMessage = { id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, role: "user", content: text, createdAt: Date.now() };
    this.store.appendMessage(resolvedThreadId, message);

    const runId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const abort = new AbortController();
    const run: ActiveRun = { runId, botId: bot.id, threadId: resolvedThreadId, abort, status: "working", startedAt: Date.now() };
    this.runs.set(runId, run);
    this.emit({ type: "run.started", runId, botId: bot.id, threadId: resolvedThreadId });
    this.emit({ type: "bot.status", botId: bot.id, status: "working", task: text.slice(0, 120) });

    const context = this.runContext(run, null);
    const tools = this.toolsFor(bot, context);
    const state: DriveState = { messages: this.engine.seedMessages(context), iterationsUsed: 0, ended: false };
    if (bot.chiefOfStaff) {
      this.chiefWaits.set(runId, { run, messages: state.messages, iterationsUsed: 0, pending: new Map() });
    }

    void this.engine.drive(context, tools, state, {
      maxIterations: bot.chiefOfStaff ? CHIEF_MAX_ITERATIONS : WORKER_MAX_ITERATIONS,
      markWaiting: bot.chiefOfStaff,
      onText: (chunk) => {
        this.emit({ type: "assistant.delta", runId, botId: bot.id, threadId: bot.id, text: chunk });
      },
    }).then(({ outcome }) => {
      if (outcome.status === "waiting") {
        const wait = this.chiefWaits.get(runId);
        if (!wait) return;
        wait.messages = state.messages;
        wait.iterationsUsed = state.iterationsUsed;
        run.status = "waiting";
        this.emit({ type: "bot.status", botId: bot.id, status: "waiting", task: "Waiting for the team" });
        this.pumpChiefWait(wait);
        return;
      }
      run.status = outcome.status === "failed" ? "failed" : "completed";
      this.chiefWaits.delete(runId);
      this.emit({ type: "run.finished", runId, botId: bot.id, threadId: bot.id, status: run.status });
      this.emit({ type: "bot.status", botId: bot.id, status: outcome.status === "failed" ? "failed" : "available" });
      this.runs.delete(runId);
    }).catch((error) => {
      run.status = "failed";
      this.chiefWaits.delete(runId);
      this.emit({ type: "run.finished", runId, botId: bot.id, threadId: bot.id, status: "failed" });
      this.emit({ type: "bot.status", botId: bot.id, status: "failed" });
      this.runs.delete(runId);
      console.warn("[clyra-bots] run failed:", error instanceof Error ? error.message : error);
    });
    return { ok: true, runId };
  }

  stopBot(botId: string) {
    for (const run of [...this.runs.values()]) {
      if (run.botId !== botId) continue;
      run.abort.abort();
      this.chiefWaits.delete(run.runId);
      this.emit({ type: "run.finished", runId: run.runId, botId: run.botId, threadId: run.threadId, status: "cancelled" });
      this.emit({ type: "bot.status", botId: run.botId, status: "available" });
      this.runs.delete(run.runId);
      // Fail any assignment this bot was carrying so the Chief learns the truth.
      for (const assignment of this.store.listAssignments()) {
        if (assignment.assigneeBotId === botId && ["queued", "running", "waiting"].includes(assignment.status)) {
          this.settleAssignment(assignment, { status: "failed", error: "Stopped by the user." });
        }
      }
    }
  }

  stopTeam() {
    for (const run of [...this.runs.values()]) run.abort.abort();
    for (const bot of this.store.listBots()) this.stopBot(bot.id);
    for (const assignment of this.store.listAssignments()) {
      if (["queued", "running", "waiting"].includes(assignment.status)) {
        this.settleAssignment(assignment, { status: "cancelled", error: "The whole team was stopped." });
      }
    }
    this.assignmentQueue = [];
  }

  private runContext(run: ActiveRun, assignment: BotAssignment | null): RunContext {
    return {
      runId: run.runId,
      bot: this.store.getBot(run.botId)!,
      threadId: run.threadId,
      assignment,
      signal: run.abort.signal,
      activeToolCallId: null,
      requestApproval: async (tool, description, args) => {
        run.status = "needs_approval";
        this.emit({ type: "bot.status", botId: run.botId, status: "needs_approval", task: tool });
        const requestId = `apr-${crypto.randomBytes(4).toString("hex")}`;
        this.store.createApproval({
          id: requestId,
          botId: run.botId,
          runId: run.runId,
          toolId: tool,
          toolName: tool,
          args,
          description,
          status: "pending",
          createdAt: Date.now(),
        });
        this.emit({ type: "approval.required", requestId, botId: run.botId, runId: run.runId, tool, description });
        let timeout: NodeJS.Timeout | null = null;
        const granted = await new Promise<boolean>((resolve) => {
          const settle = (value: boolean) => {
            if (timeout) clearTimeout(timeout);
            this.approvalWaiters.delete(requestId);
            resolve(value);
          };
          this.approvalWaiters.set(requestId, { resolve: settle });
          run.abort.signal.addEventListener("abort", () => settle(false), { once: true });
          // An unattended privileged action must never wait forever: after a
          // grace period it expires as declined, the record says so, and the
          // run continues with an honest "declined" result instead of stalling.
          timeout = setTimeout(() => {
            if (!this.approvalWaiters.has(requestId)) return;
            this.approvalWaiters.delete(requestId);
            this.store.updateApproval(requestId, { status: "rejected", resolvedAt: Date.now() });
            this.emit({ type: "approval.resolved", requestId, botId: run.botId, accepted: false });
            resolve(false);
          }, APPROVAL_TIMEOUT_MS);
        });
        if (run.status === "needs_approval") {
          run.status = "working";
          this.emit({ type: "bot.status", botId: run.botId, status: "working" });
        }
        return granted;
      },
    };
  }

  resolveApproval(requestId: string, accepted: boolean): boolean {
    this.store.updateApproval(requestId, { status: accepted ? "approved" : "rejected", resolvedAt: Date.now() });
    const waiter = this.approvalWaiters.get(requestId);
    if (!waiter) return false;
    this.approvalWaiters.delete(requestId);
    this.emit({ type: "approval.resolved", requestId, botId: this.store.getApproval(requestId)?.botId ?? "", accepted });
    waiter.resolve(accepted);
    return true;
  }

  private toolsFor(bot: BotProfile, context: RunContext): RunTool[] {
    const tools: RunTool[] = [];
    // Every authorised bot gets the full live Clyra native catalogue plus its own browser.
    tools.push(...this.nativeToolList());
    tools.push(...this.browserToolList());
    tools.push({
      name: "bots_finish",
      description: "Finish the current run with a structured report: what was done, evidence and any outstanding issues.",
      parameters: {
        type: "object",
        properties: {
          summary: { type: "string" },
          evidence: { type: "array", items: { type: "string" } },
          issues: { type: "array", items: { type: "string" } },
        },
        required: ["summary"],
      },
      risk: "safe",
      label: () => "Finalising the report",
      execute: async (args) => ({
        ok: true,
        endRun: true,
        result: args,
        structured: {
          summary: String(args.summary ?? "").slice(0, 8000),
          evidence: (Array.isArray(args.evidence) ? args.evidence : []).map(String).slice(0, 24),
          issues: (Array.isArray(args.issues) ? args.issues : []).map(String).slice(0, 24),
        },
      }),
    });
    tools.push({
      name: "bots_memory_read",
      description: "Read this bot's own persistent memory notes.",
      parameters: { type: "object", properties: {} },
      risk: "safe",
      label: () => "Reading this bot's memory",
      execute: async () => ({ ok: true, result: { memory: this.store.getBot(bot.id)?.memory || "(no memory yet)" } }),
    });
    tools.push({
      name: "bots_memory_write",
      description: "Append a durable lesson or preference to this bot's own memory.",
      parameters: { type: "object", properties: { note: { type: "string" } }, required: ["note"] },
      risk: "safe",
      label: (args) => `Remembering “${String(args.note ?? "").slice(0, 60)}”`,
      execute: async (args) => {
        const current = this.store.getBot(bot.id)?.memory ?? "";
        const note = String(args.note ?? "").slice(0, 4000);
        this.store.upsertBot({ ...this.store.getBot(bot.id)!, memory: `${current}\n- ${note}`.trim().slice(-20_000) });
        return { ok: true, result: { remembered: true } };
      },
    });
    if (bot.chiefOfStaff) tools.push(...this.chiefTools(context));
    return tools;
  }

  private systemMessages(context: RunContext): BotModelMessage[] {
    const bot = context.bot;
    const roster = this.store.listBots().map((entry) => `- ${entry.name} (${entry.id}) — ${entry.role}`).join("\n");
    const assignmentBrief = context.assignment
      ? `\n\nYou are working on an assignment from ${this.store.getBot(context.assignment.requesterBotId)?.name ?? "the Chief"}.\nObjective:\n${context.assignment.objective}\n\nDefinition of done:\n${context.assignment.expectedOutcome}\n\nWork autonomously: plan, execute with your tools, test/verify your own work, and finish with bots_finish containing a truthful summary, evidence and any outstanding issues. If something genuinely cannot be done, say so instead of pretending.`
      : "";
    const chiefRole = bot.chiefOfStaff
      ? `\n\nYou are the team's Chief of Staff. The team roster:\n${roster}\n\nDelegate to specialists when it genuinely helps (delegate tool), consult them for advice without granting action (consult), check assignment status (check_assignment) and send work back with specific corrections (request_rework, at most two rounds). After delegating, give the person a short status update and stop talking — your run resumes automatically with the real result when the team finishes, so never poll check_assignment more than once. You are responsible for the final consolidated result: verify evidence yourself, never pass a worker's claim along unexamined, and report honestly what is finished and what remains.`
      : "";
    return [
      {
        role: "system",
        content: `${bot.systemIdentity}\n\n${bot.instructions}${bot.memory ? `\n\nYour long-term memory:\n${bot.memory.slice(0, 4000)}` : ""}${chiefRole}${assignmentBrief}\n\nYou operate inside Clyra. Your tools are real and their results are real. Work like a persistent teammate, not a chatbot: read before changing, run real tests, inspect actual errors, and never claim success you did not verify. This is a text-only environment — describe pages from structured snapshots, never from images.`,
      },
    ];
  }

  /* ------------------------------------------------------------------ state */

  state() {
    return {
      bots: this.listBots(),
      providers: this.listProviders(),
      assignments: this.store.listAssignments().slice(-60).reverse(),
      approvals: this.store.listApprovals().filter((approval) => approval.status === "pending"),
      tools: this.availableNativeTools(),
      runs: [...this.runs.values()].map((run) => ({ runId: run.runId, botId: run.botId, status: run.status })),
      browsers: this.browsers.listSessions().map((session) => ({ botId: session.botId, url: session.url, title: session.title, tool: session.openTool, frameVersion: session.frameVersion })),
    };
  }

  threadFor(botId: string) {
    const bot = this.store.getBot(botId);
    if (!bot) return null;
    return this.store.getThread(bot.id);
  }

  listThreads(botId: string) {
    const bot = this.store.getBot(botId);
    if (!bot) return [];
    return this.store.listThreads(bot.id);
  }

  getThreadById(id: string) {
    return this.store.getThreadById(id);
  }

  createThread(botId: string, title?: string) {
    const bot = this.store.getBot(botId);
    if (!bot) return null;
    return this.store.createThread(bot.id, title);
  }

  renameThread(id: string, title: string) {
    return this.store.renameThread(id, title);
  }

  deleteThread(id: string) {
    // Never delete a bot's default conversation outright; just clear it.
    const thread = this.store.getThreadById(id);
    if (!thread) return false;
    if (thread.id === thread.botId) {
      const cleared: BotMessage[] = [];
      this.store.renameThread(id, "New conversation");
      return true;
    }
    return this.store.deleteThread(id);
  }
}
