import path from "node:path";
import crypto from "node:crypto";
import { clyraDataPath } from "../runtime-paths";
import * as notes from "../notes/store";
import { runWebSearchResearch } from "../research/research-handlers";
import { webSearch } from "../agent/research-tools";
import { inspectYoutube } from "../shorts/media";
import { readProjectFile as readShortsProject } from "../shorts/store";
import { createClipsFromUrl } from "../clipper/agent-runner";
import { clipConfigFromPrompt } from "./clip-config";
import { createClyraToolRegistry, routeObjective } from "./catalog";
import { MissionRuntime, validateJson, type Json, type MissionPlan, type MissionRecord, type ToolResult } from "./core";
import { MissionStore } from "./mission-store";
import { replanVoiceMission } from "./mission-revision";
import { filesList, filesSearch, filesRecent, filesRead, filesWrite, filesMove, filesDelete, pathExists } from "./fs-tools";
import { terminalRun, gitStatus, gitDiff, gitCommit } from "./terminal-tools";
import { getManagedBrowserObservation, navigateManagedBrowser, actOnManagedBrowser, type BrowserAction } from "../openbrowser/browser-runtime";
import type { MemoryService } from "../memory/service";
import { memoryToolBindings } from "../memory/tools";

function requestedArtifactTitle(objective: string) {
  const explicit = objective.match(/\b(?:note|report|comparison)\s+(?:called|titled)\s+["“]?(.+?)["”]?(?:\s+(?:in|to)\s+(?:clyra\s+)?notes?|\s+and\s+|$)/i)
    || objective.match(/\b(?:create|make|write|save)\s+(?:a\s+)?(?:note|report|comparison)\s+(?:in|to)\s+(?:clyra\s+)?notes?\s*(?:about|on|for)?\s*(.+)?$/i);
  const candidate = explicit?.[1]?.replace(/[.?!]+$/, "").trim();
  return (candidate || "Research report").slice(0, 180);
}

function wantsNoteArtifact(objective: string) {
  return /\b(?:create|make|write|save)\s+(?:a\s+)?(?:clyra\s+)?(?:note|report|comparison)\b/i.test(objective)
    && /\b(?:note|report|comparison|notes?)\b/i.test(objective);
}

function wantsResearch(objective: string) {
  return /\b(?:find|research|compare|read|competitor|competitors|pricing|documentation|caf(?:e|é)s?|business(?:es)?)\b/i.test(objective);
}

function wantsClip(objective: string) {
  return /\b(?:clip|make clips?|create clips?|turn .{0,60} into shorts|shorts from)\b/i.test(objective)
    && /\b(?:video|youtube|latest|newest|upload|mrbeast|creator)\b/i.test(objective);
}

export function clipSearchQuery(objective: string) {
  const cleaned = objective
    .replace(/^\s*(?:please\s+)?(?:clip|make|create)\s+(?:me\s+)?/i, "")
    .replace(/\b(?:the\s+)?(?:latest|newest|most recent)\s+(?:youtube\s+)?(?:video|upload)\b/gi, " ")
    .replace(/\b\d{1,2}\s+(?:(?:vertical|horizontal|square|portrait|landscape)\s+)?(?:\d{1,3}[-\s]*(?:seconds?|secs?|minutes?|mins?)\s+)?(?:clips?|shorts?)\b/gi, " ")
    .replace(/\b(?:from|between|at|around|near)\s+\d{1,2}(?::\d{2}){1,2}(?:\s+(?:to|and|[-–])\s+\d{1,2}(?::\d{2}){1,2})?/gi, " ")
    .replace(/\b(?:find|focus on|use|clip)\s+(?:the\s+)?(?:moment|part|section|scene)\s+(?:where|when|about|at)\s+.+$/i, " ")
    .replace(/\b(?:when|where)\s+(?:he|she|they|the creator|the host|someone|it)\s+.+$/i, " ")
    .replace(/\b(?:use|with)\s+(?:[\w#\x27-]+\s+){0,5}(?:font|captions?|subtitles?|words?|outline|animation)\b.*$/i, " ")
    .replace(/\b(?:video|upload|youtube|on|from|into|the|and|please|for me|part|moment|section|scene|where|when|about|use|with|vertical|horizontal|square|portrait|landscape|karaoke|yellow|white|black|red|blue|green|captions?|subtitles?|font|style|animation|outline|pop|fade|Sora|Impact|Poppins|Montserrat|Bebas|Anton|Oswald|Inter)\b/gi, " ")
    .replace(/[“”"?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || objective.trim();
}

/**
 * Server-side bindings for the subset of cross-surface actions that genuinely
 * exist in the web service today. Desktop-only integrations are registered by
 * Electron, not fabricated here. This is deliberately small and additive.
 */
export class ServerMissionService {
  private store = new MissionStore(path.join(clyraDataPath("data"), "clyra-missions.sqlite"));
  /** Active runtimes remain in-memory only; their complete checkpoint is
   * persisted after every state boundary. A restart therefore never silently
   * resumes work, while Pause and Stop can still interrupt an active tool. */
  private active = new Map<string, MissionRuntime>();
  /** A single running job per mission prevents a revision racing its previous tools. */
  private jobs = new Map<string, Promise<void>>();
  private memoryService: MemoryService | null;

  constructor(memoryService?: MemoryService) {
    this.memoryService = memoryService || null;
  }
  async context(prompt: string) {
    const wantsFileTimeline = /\\b(?:file|files|folder|folders|workspace|project|recent|recently|edited|modified|changed|history|timeline|report|what happened|last done)\\b/i.test(prompt);
    const fileResult = wantsFileTimeline ? await filesRecent({ limit: 30, days: 365 }) : null;
    const recentFiles = fileResult?.ok && Array.isArray((fileResult.data as { entries?: unknown[] } | undefined)?.entries)
      ? (fileResult.data as { entries: Array<{ path?: string; name?: string; size?: number; modifiedAt?: number }> }).entries
      : [];
    const missions = this.store.recent(20).map((mission) => ({
      id: mission.id,
      objective: mission.plan.objective,
      state: mission.state,
      startedAt: mission.startedAt,
      updatedAt: mission.updatedAt,
      steps: mission.plan.steps.map((step) => ({
        id: step.id,
        description: step.description,
        toolId: step.toolId,
        status: step.status,
        updatedAt: step.progress?.at,
        progress: step.progress?.value,
        verification: step.verification?.status,
      })),
      trace: mission.traces.slice(-30).map((event) => ({
        at: event.at, state: event.state, event: event.event, stepId: event.stepId,
        toolId: event.toolId, durationMs: event.durationMs, errorCode: event.errorCode,
      })),
      artifacts: Object.values(mission.outputs).flatMap((output) => (output.evidence || []).map((item) => ({
        kind: item.kind, value: item.value,
      }))).slice(0, 30),
      error: mission.error?.message,
    }));
    return {
      files: recentFiles.map((file) => ({
        path: file.path, name: file.name, size: file.size,
        modifiedAt: file.modifiedAt ? new Date(file.modifiedAt).toISOString() : "",
      })),
      filesTruncated: Boolean((fileResult?.data as { truncated?: boolean } | undefined)?.truncated),
      missions,
    };
  }
  route(prompt: string) {
    const tools = createClyraToolRegistry(this.bindings());
    return { decision: routeObjective(prompt, new Set(tools.map((tool) => tool.id))), tools: tools.map(({ id, name, category, riskLevel, permissions }) => ({ id, name, category, riskLevel, permissions })) };
  }
  /**
   * The native tool surface used by the local agent bridge. It is derived
   * from the same registry as deterministic Missions, so a tool is never
   * advertised just because a Clyra tab happens to exist.
   */
  nativeTools() {
    return createClyraToolRegistry(this.bindings()).map((tool) => ({
      id: tool.id,
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      permissions: tool.permissions,
      riskLevel: tool.riskLevel,
      availability: tool.availability || "available",
    }));
  }
  /** Execute a Clyra-owned adapter for the MCP bridge. Review/sensitive
   * mutations deliberately stay out of this unattended bridge until Chat has
   * rendered an exact approval request for the action. */
  async executeNativeTool(toolId: string, args: Json, signal?: AbortSignal): Promise<ToolResult> {
    const tool = createClyraToolRegistry(this.bindings()).find((candidate) => candidate.id === toolId);
    if (!tool) return { ok: false, error: { code: "TOOL_NOT_FOUND", message: `Clyra tool ${toolId} is not available in this host.` } };
    if (tool.riskLevel !== "safe") return { ok: false, error: { code: "PERMISSION_REQUIRED", message: `${tool.name} requires an in-chat Clyra approval before it can run.` } };
    const errors = validateJson(tool.inputSchema, args);
    if (errors.length) return { ok: false, error: { code: "INVALID_ARGUMENTS", message: errors.join("; ") } };
    try {
      const result = await tool.execute(args, {
        missionId: `hermes-${crypto.randomUUID()}`,
        signal: signal || AbortSignal.timeout(tool.timeoutMs),
        attempt: 1,
      });
      if (!result.ok) return result;
      const verified = await this.verify(tool.id, result);
      return verified.ok
        ? result
        : { ok: false, data: result.data, evidence: result.evidence, error: { code: "VERIFICATION_FAILED", message: verified.reason || "Clyra could not verify this action." } };
    } catch (error) {
      return { ok: false, error: { code: "TOOL_CRASH", message: error instanceof Error ? error.message : "The Clyra tool stopped unexpectedly.", retryable: true } };
    }
  }
  /** A conservative first planner for server-owned capabilities. It creates
   * explicit data dependencies; richer desktop plans are supplied by the
   * Electron capability host, never guessed by this web-only service. */
  plan(prompt: string): MissionPlan | null {
    const text = prompt.trim();
    const note = text.match(/\b(?:make|create|write)\s+(?:a\s+)?note\s+(?:called|titled)\s+(.+?)(?:\s+and\s+|$)/i);
    const needsResearch = wantsResearch(text);
    const noteArtifact = wantsNoteArtifact(text);
    const projectScopedFiles = /\b(?:vibe|project|workspace|repo|codebase|repository)\b/i.test(text);
    const asksFileContents = /\b(?:read|open|contents?|summari[sz]e|explain|what(?:'s| is) in)\b/i.test(text);
    if (!projectScopedFiles && /\b(?:recent|recently|last|latest|modified|edited|changed)\b/i.test(text) && /\b(?:file|files|folder|folders|document|documents)\b/i.test(text)) {
      const steps = [{ id: "recent-files", description: "Find recently edited files and their modification times", toolId: "files.recent", args: { limit: 30, days: 90 }, dependsOn: [], status: "pending" as const }];
      if (asksFileContents) steps.push({ id: "read-file", description: "Read the most recently edited matching file", toolId: "files.read", args: { path: "$steps.recent-files.data.firstPath" }, dependsOn: ["recent-files"], status: "pending" as const });
      return { objective: text, steps };
    }
    if (!projectScopedFiles && /\b(?:find|search|locate|show|list|read|open|what)\b/i.test(text) && /\b(?:file|files|folder|folders|document|documents)\b/i.test(text)) {
      const query = text.replace(/\b(?:find|search|locate|show|list|read|open|me|my|the|a|an|file|files|folder|folders|document|documents|please|for|contents?|what|is|in|of|it|summari[sz]e|explain)\b/gi, " ").replace(/\s+/g, " ").trim();
      if (query.length < 2) return { objective: text, steps: [{ id: "file-list", description: "List files in the user home folder", toolId: "files.list", args: {}, dependsOn: [], status: "pending" }] };
      if (query.length >= 2) {
        const steps = [{ id: "file-search", description: "Search user files by name and inspect modification times", toolId: "files.search", args: { query }, dependsOn: [], status: "pending" as const }];
        if (asksFileContents) steps.push({ id: "read-file", description: "Read the matching file and return its contents", toolId: "files.read", args: { path: "$steps.file-search.data.firstPath" }, dependsOn: ["file-search"], status: "pending" as const });
        return { objective: text, steps };
      }
    }
    if (wantsClip(text)) {
      const clipConfig = clipConfigFromPrompt(text);
      return { objective: text, steps: [
        { id: "video", description: "Find and inspect the latest matching public YouTube video", toolId: "youtube.search", args: { query: clipSearchQuery(text) }, dependsOn: [], status: "pending" },
        { id: "clip", description: "Run Clyra AI Clipper with the requested moments, framing and subtitle settings", toolId: "media.create", args: { source: "$steps.video.data.url", config: clipConfig as unknown as Json }, dependsOn: ["video"], status: "pending" },
      ] };
    }
    if (noteArtifact && needsResearch) {
      const title = requestedArtifactTitle(text);
      return { objective: text, steps: [
        { id: "research", description: "Collect verified public sources", toolId: "browser.search", args: { query: text }, dependsOn: [], status: "pending" },
        { id: "note", description: "Create the requested source-backed Note", toolId: "notes.create", args: { title, markdown: `# ${title}\n\n## Verified sources\n\n$steps.research.data.urls\n\n_Source list retrieved and verified by Clyra. Open the sources before treating an excerpt as a final conclusion._` }, dependsOn: ["research"], status: "pending" },
      ] };
    }
    // A research-only Mission is still useful: it returns a durable,
    // evidence-backed source set that Chat and Cowork can present while a
    // user decides what artifact should be created next. Do not pretend to
    // have performed analysis that no installed adapter can verify.
    if (needsResearch) {
      return { objective: text, steps: [
        { id: "research", description: "Collect verified public sources", toolId: "browser.search", args: { query: text }, dependsOn: [], status: "pending" },
      ] };
    }
    if (noteArtifact) {
      const title = note ? (note[1].replace(/[.?!]+$/, "").slice(0, 180) || "Untitled note") : requestedArtifactTitle(text);
      const body = note ? (text.slice(note[0].length).replace(/^add\s+/i, "").trim() || text) : text;
      return { objective: text, steps: [{ id: "note", description: "Create the requested note", toolId: "notes.create", args: { title, markdown: body }, dependsOn: [], status: "pending" }] };
    }
    return null;
  }
  async execute(input: { missionId?: string; projectId?: string; plan: MissionPlan; approvedStepIds?: string[] }) {
    const runtime = this.createRuntime(input.plan, input.missionId, input.projectId, input.approvedStepIds);
    // Save before the first action, then on every runtime checkpoint. A host
    // restart can therefore return the caller to the last safe boundary.
    this.store.save(runtime.snapshot());
    const id = runtime.snapshot().id;
    this.active.set(id, runtime);
    try {
      const record = await runtime.run();
      this.store.save(record);
      return record;
    } finally {
      this.active.delete(id);
    }
  }
  /** Background runs checkpoint every stage and never block a live voice response. */
  private schedule(runtime: MissionRuntime, run: () => Promise<MissionRecord>) {
    const id = runtime.snapshot().id;
    this.active.set(id, runtime);
    const job: Promise<void> = Promise.resolve()
      .then(run)
      .then((record) => { this.store.save(record); })
      .catch((error) => {
        this.store.save(runtime.snapshot());
        console.warn("[clyra-agent] background mission stopped unexpectedly", error instanceof Error ? error.message : error);
      })
      .finally(() => {
        if (this.active.get(id) === runtime) this.active.delete(id);
        if (this.jobs.get(id) === job) this.jobs.delete(id);
      });
    this.jobs.set(id, job);
    return runtime.snapshot();
  }

  /** Start a durable task and return its receipt before any tool executes. */
  start(input: { missionId?: string; projectId?: string; plan: MissionPlan; approvedStepIds?: string[] }) {
    const runtime = this.createRuntime(input.plan, input.missionId, input.projectId, input.approvedStepIds);
    const initial = runtime.snapshot();
    if (this.active.has(initial.id)) throw new Error("This mission is already running.");
    this.store.save(initial);
    return this.schedule(runtime, () => runtime.run());
  }

  /** Voice control uses this non-blocking form; existing synchronous resume stays compatible. */
  async resumeBackground(input: { missionId: string; approvedStepIds?: string[] }) {
    const active = this.active.get(input.missionId);
    if (active) {
      const snapshot = active.snapshot();
      if (snapshot.state !== "PAUSED") return snapshot;
      // A user can tap Resume immediately after Pause; don't claim to have
      // resumed while the previous abortable adapter still owns this mission.
      const job = this.jobs.get(input.missionId);
      if (job) {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            job,
            new Promise<never>((_resolve, reject) => {
              timeout = setTimeout(() => reject(new Error("The previous action is still pausing. Please try Resume again.")), 10_000);
            }),
          ]);
        } finally {
          if (timeout) clearTimeout(timeout);
        }
      }
    }
    const saved = this.store.get(input.missionId);
    if (!saved) return null;
    if (["COMPLETED", "FAILED", "CANCELLED", "WAITING_FOR_USER"].includes(saved.state)) return saved;
    const approved = new Set(input.approvedStepIds || []);
    const approvalStep = saved.approval?.stepId;
    if (saved.state === "WAITING_FOR_APPROVAL" && (!approvalStep || !approved.has(approvalStep))) return saved;
    const runtime = this.createRuntime(saved.plan, saved.id, saved.projectId, input.approvedStepIds, saved);
    return this.schedule(runtime, () => saved.state === "WAITING_FOR_APPROVAL" && approvalStep
      ? runtime.approveAndResume(approvalStep)
      : runtime.resumePersisted());
  }

  /** Apply a live user correction to the SAME durable mission.
   * Stop the in-flight adapter first; preserve only verified steps whose
   * exact tool inputs and dependencies are unchanged. Replan everything else. */
  async revise(missionId: string, instruction: string) {
    const addition = instruction.trim();
    if (!addition || addition.length > 2000) throw new Error("A short instruction is required.");
    const prior = this.store.get(missionId);
    if (!prior) return null;
    if (["COMPLETED", "FAILED", "CANCELLED"].includes(prior.state)) throw new Error("This task has already ended. Start a follow-up task instead.");
    const active = this.active.get(missionId);
    if (active) {
      this.pause(missionId);
      const job = this.jobs.get(missionId);
      if (job) {
        // Never resume a second runtime while a previous adapter may still write.
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            job,
            new Promise<never>((_resolve, reject) => {
              timeout = setTimeout(() => reject(new Error("The current action is still stopping. Try that correction again.")), 10_000);
            }),
          ]);
        } finally {
          if (timeout) clearTimeout(timeout);
        }
      }
    }
    const saved = this.store.get(missionId);
    if (!saved) return null;
    if (["COMPLETED", "FAILED", "CANCELLED"].includes(saved.state)) throw new Error("This task completed before it could be changed.");
    const objective = `${saved.plan.objective}\nFollow-up instruction: ${addition}`;
    if (objective.length > 8_000) throw new Error("This mission has reached its instruction limit. Finish it and start a follow-up.");
    const planned = this.plan(objective);
    if (!planned) throw new Error("The available tools cannot safely replan this instruction.");
    const revised = replanVoiceMission(saved, planned, addition);
    this.store.save(revised);
    return this.resumeBackground({ missionId });
  }

  get(missionId: string) { return this.store.get(missionId); }
  pause(missionId: string) {
    const runtime = this.active.get(missionId);
    if (runtime) {
      runtime.pause();
      const record = runtime.snapshot();
      this.store.save(record);
      return record;
    }
    return this.store.get(missionId);
  }
  cancel(missionId: string) {
    const runtime = this.active.get(missionId);
    if (runtime) {
      runtime.cancel();
      const record = runtime.snapshot();
      this.store.save(record);
      return record;
    }
    const saved = this.store.get(missionId);
    if (!saved || ["COMPLETED", "FAILED", "CANCELLED"].includes(saved.state)) return saved;
    const runtimeFromCheckpoint = this.createRuntime(saved.plan, saved.id, saved.projectId, [], saved);
    runtimeFromCheckpoint.cancel();
    const record = runtimeFromCheckpoint.snapshot();
    this.store.save(record);
    return record;
  }
  async resume(input: { missionId: string; approvedStepIds?: string[] }) {
    const saved = this.store.get(input.missionId);
    if (!saved) return null;
    const approved = new Set(input.approvedStepIds || []);
    const runtime = this.createRuntime(saved.plan, saved.id, saved.projectId, input.approvedStepIds, saved);
    const record = saved.state === "WAITING_FOR_APPROVAL" && saved.approval && approved.has(saved.approval.stepId)
      ? await runtime.approveAndResume(saved.approval.stepId)
      : await runtime.resumePersisted();
    this.store.save(record);
    return record;
  }
  interrupted() { return this.store.interrupted(); }
  private createRuntime(plan: MissionPlan, missionId?: string, projectId?: string, approvedStepIds?: string[], initialRecord?: MissionRecord) {
    const approved = new Set(approvedStepIds || []);
    return new MissionRuntime(plan, {
      tools: createClyraToolRegistry(this.bindings()),
      requestApproval: async (step) => approved.has(step.id),
      verify: async (step, result) => this.verify(step.toolId, result),
      recover: async ({ error }) => error.code === "NETWORK_ERROR" || error.code === "RATE_LIMIT" || error.code === "TOOL_TIMEOUT" ? "retry" : "fail",
      checkpoint: (record) => this.store.save(record),
      initialRecord,
    }, missionId, projectId);
  }
  private bindings() {
    const memory = this.memoryService ? memoryToolBindings(this.memoryService) : {};
    return {
      ...memory,
      "notes.search": async (args: Json): Promise<ToolResult> => {
        const query = String((args as { query?: string }).query || "");
        const hits = notes.search(query).slice(0, 12) as Array<{ page_id?: string }>;
        return { ok: true, data: { hits: hits as unknown as Json[] }, evidence: hits.flatMap((hit) => hit.page_id ? [{ kind: "record" as const, value: hit.page_id }] : []) };
      },
      "notes.read": async (args: Json): Promise<ToolResult> => {
        const pageId = String((args as { pageId?: string }).pageId || ""); const page = notes.getPage(pageId);
        return page ? { ok: true, data: { pageId, title: String(page.title || "") }, evidence: [{ kind: "record", value: pageId }] } : { ok: false, error: { code: "FILE_NOT_FOUND", message: "The requested note no longer exists." } };
      },
      "notes.create": async (args: Json): Promise<ToolResult> => {
        const payload = args as { title: string; markdown: string };
        const page = notes.createPage({ title: payload.title, markdown: payload.markdown });
        return { ok: Boolean(page?.id), data: { pageId: String(page?.id || "") }, evidence: page?.id ? [{ kind: "record", value: String(page.id) }] : [] };
      },
      "browser.search": async (args: Json): Promise<ToolResult> => {
        const outcome = await runWebSearchResearch({ query: String((args as { query?: string }).query || ""), maxResults: 6, fetchTop: 3 });
        const urls = outcome.ok ? outcome.urls.filter((url): url is string => typeof url === "string") : [];
        return outcome.ok ? { ok: true, data: { urls }, evidence: urls.map((value) => ({ kind: "url" as const, value })) } : { ok: false, error: { code: "NETWORK_ERROR", message: outcome.error?.message || "Search failed.", retryable: true } };
      },
      "youtube.search": async (args: Json, context): Promise<ToolResult> => {
        const query = String((args as { query?: string }).query || "").trim();
        if (!query) return { ok: false, error: { code: "INVALID_ARGUMENTS", message: "A creator or video topic is required." } };
        try {
          const found = await webSearch("site:youtube.com/watch " + query + " latest video", 10);
          const candidates = [...new Set(found.filter((url) => {
            try {
              const parsed = new URL(url);
              const host = parsed.hostname.toLowerCase();
              return (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") && !/\/channel\/|\/playlist\//i.test(parsed.pathname);
            } catch { return false; }
          }))].slice(0, 8);
          const inspected = [];
          for (const url of candidates) {
            if (context.signal.aborted) return { ok: false, error: { code: "CANCELLED", message: "Video search was cancelled." } };
            try { inspected.push(await inspectYoutube(url)); } catch { /* skip unavailable, live or non-video results */ }
          }
          if (!inspected.length) return { ok: false, error: { code: "FILE_NOT_FOUND", message: "No inspectable public YouTube video was found for " + query + ". Try naming the channel or video more precisely." } };
          const queryTerms = query.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2 && !["latest", "video", "videos", "upload", "youtube"].includes(term));
          const creatorMatches = inspected.filter((video) => queryTerms.some((term) => video.channel.toLowerCase().includes(term)));
          const pool = creatorMatches.length ? creatorMatches : inspected;
          pool.sort((a, b) => String(b.uploadDate || "").localeCompare(String(a.uploadDate || "")));
          const selected = pool[0]!;
          if (queryTerms.length && !creatorMatches.length && pool.length > 1) {
            return { ok: false, error: { code: "USER_INPUT_REQUIRED", message: "I found videos related to " + query + ", but couldn't verify the creator channel. Please give me the exact YouTube channel name or link." } };
          }
          return { ok: true, data: { url: selected.url, title: selected.title, channel: selected.channel, uploadDate: selected.uploadDate, durationMs: selected.durationMs, thumbnail: selected.thumbnail, candidates: pool.slice(0, 5).map((video) => ({ url: video.url, title: video.title, channel: video.channel, uploadDate: video.uploadDate, thumbnail: video.thumbnail })) as unknown as Json[] }, evidence: [{ kind: "url", value: selected.url }] };
        } catch (error) {
          return { ok: false, error: { code: "NETWORK_ERROR", message: error instanceof Error ? error.message : "YouTube search failed.", retryable: true } };
        }
      },
      "media.create": async (args: Json, context): Promise<ToolResult> => {
        const input = args as { source?: string; config?: Record<string, unknown> };
        return createClipsFromUrl(String(input.source || ""), input.config || {}, context.signal, context.onProgress);
      },
      "browser.inspect": async (): Promise<ToolResult> => {
        try {
          const observation = await getManagedBrowserObservation();
          const fingerprint = (observation as { page?: { fingerprint?: string; url?: string } })?.page?.fingerprint
            || (observation as { page?: { url?: string } })?.page?.url || "observation";
          return { ok: true, data: observation as unknown as Json, evidence: [{ kind: "observation", value: fingerprint }] };
        } catch (error) {
          return { ok: false, error: { code: "NETWORK_ERROR", message: error instanceof Error ? error.message : "The browser could not be observed.", retryable: true } };
        }
      },
      "browser.navigate": async (args: Json): Promise<ToolResult> => {
        const url = String((args as { url?: string }).url || "");
        try {
          const state = await navigateManagedBrowser(url);
          const finalUrl = (state as { url?: string })?.url || url;
          return { ok: true, data: state as unknown as Json, evidence: [{ kind: "url", value: finalUrl }] };
        } catch (error) {
          return { ok: false, error: { code: "NETWORK_ERROR", message: error instanceof Error ? error.message : "Navigation failed.", retryable: true } };
        }
      },
      "browser.action": async (args: Json): Promise<ToolResult> => {
        const action = (args as { action?: BrowserAction }).action;
        if (!action || typeof action !== "object" || !("type" in action)) {
          return { ok: false, error: { code: "INVALID_ARGUMENTS", message: "A browser action requires a type." } };
        }
        try {
          const result = await actOnManagedBrowser(action);
          const verified = Boolean((result as { verification?: { verified?: boolean } })?.verification?.verified ?? true);
          return {
            ok: verified,
            data: result as unknown as Json,
            evidence: [{ kind: "observation", value: `${action.type}:${Date.now()}` }],
            ...(verified ? {} : { error: { code: "VERIFICATION_FAILED", message: "The browser did not reach the expected state after this action." } }),
          };
        } catch (error) {
          return { ok: false, error: { code: "ELEMENT_NOT_FOUND", message: error instanceof Error ? error.message : "The browser action failed.", retryable: true } };
        }
      },
      "files.list": filesList,
      "files.search": filesSearch,
      "files.recent": filesRecent,
      "files.read": filesRead,
      "files.write": filesWrite,
      "files.move": filesMove,
      "files.delete": filesDelete,
      "terminal.run": terminalRun,
      "git.status": gitStatus,
      "git.diff": gitDiff,
      "git.commit": gitCommit,
    };
  }
  private async verify(toolId: string, result: ToolResult) {
    if (!result.evidence?.length) return { ok: false, reason: "The tool returned no independently checkable evidence." };
    if (toolId === "notes.create" || toolId === "notes.read") {
      const id = result.evidence.find((item) => item.kind === "record")?.value;
      return { ok: Boolean(id && notes.getPage(id)), evidence: result.evidence, reason: "The note could not be reopened after the operation." };
    }
    if (toolId === "media.create") {
      const ids = result.evidence.filter((item) => item.kind === "record").map((item) => item.value);
      const existing = ids.filter((id) => Boolean(readShortsProject(id)));
      return { ok: existing.length > 0, evidence: existing.map((id) => ({ kind: "record" as const, value: id })), reason: "No imported Shorts project could be reopened after clipping." };
    }
    if (toolId === "browser.search") return { ok: result.evidence.some((item) => item.kind === "url" && /^https?:\/\//.test(item.value)), evidence: result.evidence, reason: "Search returned no valid source URL." };
    if (toolId === "files.write" || toolId === "files.move") {
      const target = result.evidence.find((item) => item.kind === "file")?.value;
      return { ok: Boolean(target && await pathExists(target)), evidence: result.evidence, reason: "The file was not present after the operation." };
    }
    if (toolId === "files.delete") {
      const target = result.evidence.find((item) => item.kind === "record")?.value;
      return { ok: Boolean(target && !(await pathExists(target))), evidence: result.evidence, reason: "The file still exists after the delete." };
    }
    return { ok: true, evidence: result.evidence };
  }
}
