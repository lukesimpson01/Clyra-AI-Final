import type { ClyraTool, Json, JsonSchema, ToolExecutionContext, ToolResult } from "./core";

/**
 * The catalog is intentionally assembled from live adapters. A descriptor is
 * never advertised simply because a product surface exists: if its adapter is
 * unavailable it is omitted, allowing the planner to choose a real fallback.
 */
export type ToolAdapter = (args: Json, context: ToolExecutionContext) => Promise<ToolResult>;
export type ClyraToolBindings = Partial<Record<
  | "chat.ask" | "activity.report" | "notes.search" | "notes.create" | "notes.read"
  | "browser.navigate" | "browser.inspect" | "browser.action" | "browser.search"
  | "vibe.createProject" | "vibe.modifyFiles" | "vibe.build" | "vibe.preview"
  | "youtube.search" | "media.create" | "media.render" | "computer.observe" | "computer.action"
  | "spotify.search" | "spotify.control" | "email.search" | "email.draft" | "email.send"
  | "project.memory.get" | "project.memory.update"
  | "memory.search" | "memory.list" | "memory.add" | "memory.patch" | "memory.remove"
  | "memory.inspect" | "memory.history" | "memory.restore" | "memory.propose"
  | "skill.list" | "skill.read" | "skill.create" | "skill.update" | "skill.archive"
  | "session.search"
  | "files.list" | "files.search" | "files.recent" | "files.read" | "files.write" | "files.move" | "files.delete"
  | "terminal.run" | "git.status" | "git.diff" | "git.commit", ToolAdapter>>;

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({ type: "object", properties, required, additionalProperties: false });
const string = (minLength = 1): JsonSchema => ({ type: "string", minLength });
const optional = (schema: JsonSchema): JsonSchema => ({ anyOf: [schema, { type: "null" }] });
type Spec = Omit<ClyraTool, "execute"> & { binding: keyof ClyraToolBindings };
const specs: readonly Spec[] = [
  { binding: "chat.ask", id: "chat.ask", name: "Ask Clyra", description: "Generate a grounded Clyra response.", category: "chat", inputSchema: object({ prompt: string() }, ["prompt"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 45_000, supportsCancellation: true },
  { binding: "activity.report", id: "activity.report", name: "Review activity", description: "Retrieve recent mission traces, file edit times and Notes changes for a user-requested activity report.", category: "memory", inputSchema: object({ query: string(), googleActivity: optional(string()) }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 15_000, supportsCancellation: true },
  { binding: "notes.search", id: "notes.search", name: "Search Notes", description: "Search saved Clyra Notes.", category: "notes", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "notes.read", id: "notes.read", name: "Read Note", description: "Read a saved Clyra Note by ID.", category: "notes", inputSchema: object({ pageId: string() }, ["pageId"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "notes.create", id: "notes.create", name: "Create Note", description: "Create a Clyra Note, optionally inside an existing matching folder.", category: "notes", inputSchema: object({ title: string(), markdown: string(), folderName: optional(string()) }, ["title", "markdown"]), permissions: ["write"], riskLevel: "safe", timeoutMs: 12_000, supportsCancellation: true },
  { binding: "browser.search", id: "browser.search", name: "Search the web", description: "Research public sources through Clyra's structured research backend.", category: "browser", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 45_000, supportsCancellation: true },
  { binding: "browser.navigate", id: "browser.navigate", name: "Navigate browser", description: "Navigate Clyra's managed browser to a URL.", category: "browser", inputSchema: object({ url: string() }, ["url"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 30_000, supportsCancellation: true },
  { binding: "browser.inspect", id: "browser.inspect", name: "Inspect browser", description: "Read the current browser accessibility and page state.", category: "browser", inputSchema: object({}, []), permissions: ["read"], riskLevel: "safe", timeoutMs: 15_000, supportsCancellation: true },
  // `action` is intentionally not locked to `{ type }` only: `BrowserAction`
  // (lib/openbrowser/browser-runtime.ts) is a discriminated union whose real
  // shapes carry a `target`/`x`/`y`/`text`/`key`/`url` etc. depending on
  // `type` — this schema's job is only to require a `type` string; the
  // runtime's own `validateBrowserAction` enforces the real per-type shape.
  { binding: "browser.action", id: "browser.action", name: "Browser action", description: "Perform an authorised browser action (click, type, scroll, navigate within the page, etc.) against a fresh observation.", category: "browser", inputSchema: object({ action: { type: "object", properties: { type: string() }, required: ["type"], additionalProperties: true }, observationId: optional(string()) }, ["action"]), permissions: ["write"], riskLevel: "review", timeoutMs: 30_000, supportsCancellation: true },
  { binding: "vibe.createProject", id: "vibe.createProject", name: "Create Vibe project", description: "Create a Clyra Vibe project.", category: "vibe", inputSchema: object({ name: string(), prompt: string() }, ["name", "prompt"]), permissions: ["write"], riskLevel: "review", timeoutMs: 30_000, supportsCancellation: true },
  { binding: "vibe.modifyFiles", id: "vibe.modifyFiles", name: "Modify Vibe files", description: "Write validated files inside a Vibe project workspace.", category: "vibe", inputSchema: object({ projectId: string(), files: { type: "array", minItems: 1, items: object({ path: string(), content: string() }, ["path", "content"]) } }, ["projectId", "files"]), permissions: ["write"], riskLevel: "review", timeoutMs: 45_000, supportsCancellation: true },
  { binding: "vibe.build", id: "vibe.build", name: "Build Vibe project", description: "Run the project's build validation in the Vibe sandbox.", category: "vibe", inputSchema: object({ projectId: string() }, ["projectId"]), permissions: ["write"], riskLevel: "review", timeoutMs: 180_000, supportsCancellation: true },
  { binding: "vibe.preview", id: "vibe.preview", name: "Preview Vibe project", description: "Start or inspect a Vibe preview.", category: "vibe", inputSchema: object({ projectId: string() }, ["projectId"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 45_000, supportsCancellation: true },
  { binding: "youtube.search", id: "youtube.search", name: "Find a YouTube video", description: "Find and verify a public YouTube video from a creator and topic, returning its canonical URL and inspected metadata.", category: "browser", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 90_000, supportsCancellation: true },
  { binding: "media.create", id: "media.create", name: "Create AI clips", description: "Run Clyra AI Clipper on a verified public video and import finished, validated clips into Shorts Studio using the user's requested moment and subtitle settings.", category: "media", inputSchema: object({ source: string(), config: optional(object({
    clip_count: optional({ type: "number" }), clip_duration: optional({ type: "number" }),
    aspect_ratio: optional(string()), moment_type: optional(string()), captions_enabled: optional({ type: "boolean" }),
    subtitle_style: optional(string()), moment_request: optional(string()),
    source_start_seconds: optional({ type: "number" }), source_duration_seconds: optional({ type: "number" }),
    position: optional(string()),
    caption: optional(object({
      mode: optional(string()), font: optional(string()), weight: optional({ type: "number" }),
      italic: optional({ type: "boolean" }), upper: optional({ type: "boolean" }),
      fill: optional(string()), active: optional(string()), stroke: optional(string()),
      strokeW: optional({ type: "number" }), animation: optional(string()),
      sizePct: optional({ type: "number" }), yPct: optional({ type: "number" }),
    }, [])),
  }, [])) }, ["source"]), permissions: ["write"], riskLevel: "safe", timeoutMs: 12 * 60_000, supportsCancellation: true },
  { binding: "media.render", id: "media.render", name: "Render media", description: "Render a Clyra Shorts Studio artifact.", category: "media", inputSchema: object({ jobId: string() }, ["jobId"]), permissions: ["write"], riskLevel: "review", timeoutMs: 300_000, supportsCancellation: true },
  { binding: "computer.observe", id: "computer.observe", name: "Observe computer", description: "Read structured accessibility, window, and screen state without interpreting screenshots as authority.", category: "computer", inputSchema: object({}, []), permissions: ["read", "computer-control"], riskLevel: "safe", timeoutMs: 20_000, supportsCancellation: true },
  { binding: "computer.action", id: "computer.action", name: "Control computer", description: "Perform a bounded computer-use action after a fresh structured observation.", category: "computer", inputSchema: object({ action: object({ type: string() }, ["type"]), observationId: string() }, ["action", "observationId"]), permissions: ["computer-control"], riskLevel: "sensitive", timeoutMs: 30_000, supportsCancellation: true },
  { binding: "spotify.search", id: "spotify.search", name: "Search Spotify", description: "Search Spotify through the connected structured integration.", category: "spotify", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 20_000, supportsCancellation: true },
  { binding: "spotify.control", id: "spotify.control", name: "Control Spotify", description: "Control connected Spotify playback and verify playback state.", category: "spotify", inputSchema: object({ action: string(), contextUri: optional(string()) }, ["action"]), permissions: ["write"], riskLevel: "review", timeoutMs: 20_000, supportsCancellation: true },
  { binding: "email.search", id: "email.search", name: "Search email", description: "Search the connected email account.", category: "email", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 30_000, supportsCancellation: true },
  { binding: "email.draft", id: "email.draft", name: "Draft email", description: "Create an email draft without sending it.", category: "email", inputSchema: object({ to: string(), subject: string(), body: string() }, ["to", "subject", "body"]), permissions: ["write"], riskLevel: "review", timeoutMs: 30_000, supportsCancellation: true },
  { binding: "email.send", id: "email.send", name: "Send email", description: "Send a specific reviewed email.", category: "email", inputSchema: object({ draftId: string() }, ["draftId"]), permissions: ["external-send"], riskLevel: "sensitive", timeoutMs: 30_000, supportsCancellation: false },
  { binding: "project.memory.get", id: "project.memory.get", name: "Get project memory", description: "Retrieve memory scoped to the active project only.", category: "memory", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "project.memory.update", id: "project.memory.update", name: "Update project memory", description: "Store an explicit memory in the active project only.", category: "memory", inputSchema: object({ text: string() }, ["text"]), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.search", id: "memory.search", name: "Search memory", description: "Search durable memories (user profile, learned knowledge, project facts).", category: "memory", inputSchema: object({ query: string(), kind: optional(string()), scope: optional(string()) }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.list", id: "memory.list", name: "List memories", description: "List memory entries with optional kind/category/scope filters.", category: "memory", inputSchema: object({ kind: optional(string()), category: optional(string()), scope: optional(string()) }, []), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.add", id: "memory.add", name: "Add memory", description: "Save a durable memory entry for the user, the agent, or a project.", category: "memory", inputSchema: object({ content: string(), kind: optional(string()), category: optional(string()), scope: optional(string()), projectRef: optional(string()) }, ["content"]), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.patch", id: "memory.patch", name: "Patch memory", description: "Update a single memory entry by exact id (or an unambiguous match).", category: "memory", inputSchema: object({ id: optional(string()), match: optional(string()), content: optional(string()) }, []), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.remove", id: "memory.remove", name: "Remove memory", description: "Remove a memory entry by exact id (recoverable from history).", category: "memory", inputSchema: object({ id: string() }, ["id"]), permissions: ["write", "delete"], riskLevel: "sensitive", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.inspect", id: "memory.inspect", name: "Inspect memory", description: "Read a single memory entry with its full metadata.", category: "memory", inputSchema: object({ id: string() }, ["id"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.history", id: "memory.history", name: "Memory history", description: "List the version history of a memory entry.", category: "memory", inputSchema: object({ id: string() }, ["id"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.restore", id: "memory.restore", name: "Restore memory", description: "Restore a previous revision of a memory entry.", category: "memory", inputSchema: object({ id: string(), revision: { type: "number" } }, ["id", "revision"]), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "memory.propose", id: "memory.propose", name: "Propose memory change", description: "Stage a memory change for user review instead of applying it.", category: "memory", inputSchema: object({ content: string(), rationale: optional(string()) }, ["content"]), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "skill.list", id: "skill.list", name: "List skills", description: "List reusable procedural skills with their short descriptions.", category: "skill", inputSchema: object({ query: optional(string()) }, []), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "skill.read", id: "skill.read", name: "Read skill", description: "Load a skill's full SKILL.md procedure when the task needs it.", category: "skill", inputSchema: object({ name: string() }, ["name"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "skill.create", id: "skill.create", name: "Create skill", description: "Create a reusable procedural skill from a verified workflow.", category: "skill", inputSchema: object({ name: string(), description: string(), content: string() }, ["name", "description", "content"]), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "skill.update", id: "skill.update", name: "Update skill", description: "Update a skill's procedure, preserving unrelated content.", category: "skill", inputSchema: object({ name: string(), content: optional(string()), description: optional(string()) }, ["name"]), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "skill.archive", id: "skill.archive", name: "Archive skill", description: "Archive (or restore) a skill so it is no longer offered.", category: "skill", inputSchema: object({ name: string() }, ["name"]), permissions: ["write"], riskLevel: "review", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "session.search", id: "session.search", name: "Search sessions", description: "Search past conversation sessions to recover prior work.", category: "memory", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 8_000, supportsCancellation: true },
  { binding: "files.search", id: "files.search", name: "Search files", description: "Find files by name across the user's home folder and return paths, sizes and last-modified times without reading their contents.", category: "files", inputSchema: object({ query: string() }, ["query"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 45_000, supportsCancellation: true },
  { binding: "files.recent", id: "files.recent", name: "Recently edited files", description: "Find recently modified user files and their exact modification times without reading contents.", category: "files", inputSchema: object({ limit: optional({ type: "number" }), days: optional({ type: "number" }) }, []), permissions: ["read"], riskLevel: "safe", timeoutMs: 45_000, supportsCancellation: true },
  { binding: "files.list", id: "files.list", name: "List files", description: "List a directory inside the signed-in user's files.", category: "files", inputSchema: object({ path: optional(string()) }, []), permissions: ["read"], riskLevel: "safe", timeoutMs: 10_000, supportsCancellation: true },
  { binding: "files.read", id: "files.read", name: "Read file", description: "Read a file inside the signed-in user's files.", category: "files", inputSchema: object({ path: string() }, ["path"]), permissions: ["read"], riskLevel: "safe", timeoutMs: 10_000, supportsCancellation: true },
  { binding: "files.write", id: "files.write", name: "Write file", description: "Create or overwrite a file inside the signed-in user's files.", category: "files", inputSchema: object({ path: string(), content: string(0), mode: optional(string()) }, ["path", "content"]), permissions: ["write"], riskLevel: "review", timeoutMs: 15_000, supportsCancellation: true },
  { binding: "files.move", id: "files.move", name: "Move file", description: "Move or rename a file inside the signed-in user's files.", category: "files", inputSchema: object({ from: string(), to: string() }, ["from", "to"]), permissions: ["write"], riskLevel: "review", timeoutMs: 10_000, supportsCancellation: true },
  { binding: "files.delete", id: "files.delete", name: "Delete file", description: "Permanently delete a file or folder inside the signed-in user's files.", category: "files", inputSchema: object({ path: string() }, ["path"]), permissions: ["write", "delete"], riskLevel: "sensitive", timeoutMs: 10_000, supportsCancellation: true },
  { binding: "terminal.run", id: "terminal.run", name: "Run terminal command", description: "Run a shell command scoped to the signed-in user's files.", category: "terminal", inputSchema: object({ command: string(), cwd: optional(string()), timeoutMs: optional({ type: "number" }) }, ["command"]), permissions: ["write"], riskLevel: "review", timeoutMs: 130_000, supportsCancellation: true },
  { binding: "git.status", id: "git.status", name: "Git status", description: "Read the working-tree status of a project.", category: "git", inputSchema: object({ path: optional(string()) }, []), permissions: ["read"], riskLevel: "safe", timeoutMs: 15_000, supportsCancellation: true },
  { binding: "git.diff", id: "git.diff", name: "Git diff", description: "Read the current diff of a project.", category: "git", inputSchema: object({ path: optional(string()), staged: optional({ type: "boolean" }) }, []), permissions: ["read"], riskLevel: "safe", timeoutMs: 15_000, supportsCancellation: true },
  { binding: "git.commit", id: "git.commit", name: "Git commit", description: "Commit currently staged changes in a project.", category: "git", inputSchema: object({ path: optional(string()), message: string() }, ["message"]), permissions: ["write"], riskLevel: "review", timeoutMs: 15_000, supportsCancellation: true },
] as const;

export function createClyraToolRegistry(bindings: ClyraToolBindings): ClyraTool[] {
  return specs.flatMap((spec) => {
    const execute = bindings[spec.binding];
    if (!execute) return [];
    const browserOrComputer = spec.category === "browser" || spec.category === "computer";
    return [{
      ...spec,
      // Every live Clyra adapter exposes this same contract. It lets the
      // planner choose native/structured/browser/computer paths without
      // guessing from labels and keeps unavailable integrations out of the
      // registry entirely.
      capabilities: [spec.category, spec.binding.split(".")[1]],
      outputSchema: { type: "object" },
      availability: "available",
      operatingSystems: browserOrComputer ? ["darwin", "win32", "linux", "web"] : ["darwin", "win32", "linux", "web"],
      requiresApproval: spec.riskLevel !== "safe",
      canRunConcurrently: spec.riskLevel === "safe" && !["browser.inspect", "browser.action", "computer.observe", "computer.action"].includes(spec.id),
      retryPolicy: {
        maxAttempts: 3,
        retryableCodes: ["NETWORK_ERROR", "RATE_LIMIT", "TOOL_TIMEOUT", "ELEMENT_NOT_FOUND", "WINDOW_CHANGED"],
        fallbackOrder: browserOrComputer ? ["native", "structured-api", "browser", "computer"] : ["native", "structured-api", "browser", "computer"],
      },
      verification: {
        method: spec.id === "notes.create" ? "reopen" : spec.id.includes("build") ? "process-exit" : "evidence",
        description: spec.id === "notes.create" ? "Reopen the created note by returned ID." : "Require fresh evidence from the adapter before marking the step complete.",
      },
      execute,
    }];
  });
}

export type RouteKind = "DIRECT_RESPONSE" | "SINGLE_TOOL" | "SHORT_WORKFLOW" | "MISSION";
export type ToolStrategy = "native" | "structured-api" | "browser" | "computer";
export type RouteDecision = { kind: RouteKind; category: string; strategy: ToolStrategy; reason: string };
/** Deterministic first-pass routing. The model can refine a plan, never bypass this priority order. */
export function routeObjective(prompt: string, available = new Set<string>()): RouteDecision {
  const text = prompt.toLowerCase().trim();
  if (/\b(?:what happened|what(?:'s| is) happening|recent activity|activity report|progress report|status report|what have you done|what did (?:you|i) do|report on (?:my|the) activity|show (?:my|the) activity)\b/.test(text) && available.has("activity.report") && available.has("chat.ask")) {
    return { kind: "MISSION", category: "activity", strategy: "native", reason: "An activity report needs the durable mission, file and Notes history, then grounded synthesis." };
  }
  if (/\b(?:emails?|gmail|inbox|mailbox)\b/.test(text)
    && /\b(?:make|create|write|save|compile|prepare|turn|put)\b/.test(text)
    && /\b(?:notes?|report|brief|dossier|summary|comparison)\b/.test(text)
    && available.has("email.search") && available.has("chat.ask") && available.has("notes.create")) {
    return { kind: "MISSION", category: "email", strategy: "native", reason: "Searching, analysing and saving email evidence requires one verified cross-tool mission." };
  }
  if (/^(what is|calculate|solve|explain|define)\b/.test(text) && !/\b(open|use|create|save|play)\b/.test(text)) return { kind: "DIRECT_RESPONSE", category: "chat", strategy: "native", reason: "Answer does not need an external side effect." };
  if (/\b(play|pause|next|previous)\b.*\b(spotify|playlist|music)\b|\bspotify\b.*\b(play|pause)\b/.test(text) && available.has("spotify.control")) return { kind: "SINGLE_TOOL", category: "spotify", strategy: "native", reason: "Connected Spotify is preferred over UI control." };
  if (!/\b(?:vibe|project|workspace|repo|codebase|repository)\b/.test(text) && /\b(?:recent|recently|last|latest|modified|edited|changed)\b/.test(text) && /\b(?:file|files|folder|folders|document|documents)\b/.test(text) && available.has("files.recent")) return { kind: "SINGLE_TOOL", category: "files", strategy: "native", reason: "Recent file metadata can answer this without reading file contents." };
  if (!/\b(?:vibe|project|workspace|repo|codebase|repository)\b/.test(text) && (/\b(?:find|search|locate|show|list|read|open|what)\b.{0,60}\b(?:file|files|folder|folders|document|documents)\b|\bwhat(?:\x27s| is) in\b.{0,50}\b(?:file|files|document|documents)\b/.test(text)) && available.has("files.search")) return { kind: "SINGLE_TOOL", category: "files", strategy: "native", reason: "Search the user file index by name and return exact paths and edit times." };
  if (/\b(?:clip|make clips?|create clips?|shorts from)\b/.test(text) && /\b(?:video|youtube|latest|newest|upload|creator)\b/.test(text) && available.has("youtube.search") && available.has("media.create")) return { kind: "MISSION", category: "media", strategy: "native", reason: "Finding a video and producing validated clips requires a dependent multi-tool mission." };
  if (/\b(create|write|save)\b.*\b(note|report|comparison)\b/.test(text) && /\b(find|research|compare|caf(?:e|é)s?|business)\b/.test(text)) return { kind: "SHORT_WORKFLOW", category: "browser", strategy: "structured-api", reason: "Research and a saved artifact need a verified multi-tool workflow." };
  // Artifact intent outranks incidental words inside a title (for example,
  // “Route QA”). A plain Note request must not turn into a browser task.
  if (/\b(?:make|create|write|save)\b.*\b(?:clyra\s+)?note\b/.test(text) && available.has("notes.create")) return { kind: "SINGLE_TOOL", category: "notes", strategy: "native", reason: "Create the requested Note, then reopen it to verify the artifact." };
  if (/\b(caf(?:e|é)s?|restaurant|eat|nearby|route|directions)\b/.test(text)) return { kind: "SINGLE_TOOL", category: "browser", strategy: "structured-api", reason: "This installation has no verified category/nearby-places backend; use structured research rather than pretending the geocoder can rank businesses." };
  if (/\b(build|landing page|website|dashboard|prototype)\b/.test(text)) return { kind: "MISSION", category: "vibe", strategy: "native", reason: "A build needs files, validation, preview, and verification." };
  if (/\b(research|compare|competitor|business)\b/.test(text)) return { kind: "SHORT_WORKFLOW", category: "browser", strategy: available.has("browser.search") ? "structured-api" : "browser", reason: "Research begins with structured source retrieval." };
  if (/\b(open calculator|open .* app|computer use)\b/.test(text)) return { kind: "SINGLE_TOOL", category: "computer", strategy: "computer", reason: "No native integration is available for the requested app." };
  return { kind: "DIRECT_RESPONSE", category: "chat", strategy: "native", reason: "No verified tool action is required." };
}
