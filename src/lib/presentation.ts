/**
 * How Clyra presents a reply: which layout a turn gets, the person's presentation preferences, and the guidance the
 * model is given about format.
 *
 * Three layers share one set of rules: the conversation (the answer), the activity (what Clyra is doing) and the
 * result (sources, files, tables). The layout is chosen from what really happened in the turn — real tools used, real
 * sources found, real code in the answer — never from a guess about what would look impressive. Preferences change how
 * things are shown and written; they never change what Clyra actually does.
 */
import { useSyncExternalStore } from "react";
import { setActivityDetail, type ActivityDetail } from "../components/chat/assistant/detail";

/* ── Layouts ─────────────────────────────────────────────────────────────────────────────────────────────────── */

export type LayoutId =
  | "conversation" // A  everyday questions and explanations
  | "planning" //     B  preparation, several steps
  | "research" //     C  web research, sources
  | "files" //        D  uploaded or connected documents
  | "coding" //       E  building, fixing, terminal, diffs
  | "autonomous" //   F  long multi-step tasks with approvals
  | "comparison" //   G  options side by side
  | "quick"; //       H  a short factual answer

export const LAYOUTS: Record<LayoutId, { label: string; summary: string }> = {
  conversation: { label: "Conversation", summary: "Natural paragraphs, no activity panel." },
  planning: { label: "Thinking and planning", summary: "A compact status line, an optional short plan, then a structured answer." },
  research: { label: "Web research", summary: "Searching and reading, sources grouped, a clear conclusion." },
  files: { label: "Files and documents", summary: "Which files were read, findings grouped, sources named." },
  coding: { label: "Coding", summary: "Files and commands compact, diffs, what changed and what was tested." },
  autonomous: { label: "Multi-step task", summary: "A live checklist, approvals in sight, a clear final outcome." },
  comparison: { label: "Comparison", summary: "A table with consistent attributes, then a recommendation." },
  quick: { label: "Quick answer", summary: "The answer first, one line of explanation." },
};

export type LayoutInput = {
  /** What the person asked. */
  userText: string;
  /** What the reply contains so far (may be empty while it is still working). */
  answer?: string;
  /** Real activity in this turn. */
  mode?: "thinking" | "search" | "research" | "google" | "coding" | "maps" | "spotify" | "youtube" | "weather" | string;
  toolCount?: number;
  sourceCount?: number;
  fileCount?: number;
  hasPlan?: boolean;
  needsApproval?: boolean;
  running?: boolean;
};

export type LayoutChoice = {
  primary: LayoutId;
  /** Layouts combine: research with a comparison table, coding with a plan. */
  parts: { activity: boolean; plan: boolean; sources: boolean; table: boolean; code: boolean; files: boolean };
  /** Why, in a few words. Shown nowhere by default; used by tests and the settings preview. */
  reason: string;
};

const COMPARE = /\b(?:compare|comparison|versus|vs\.?|which (?:one )?(?:is )?(?:better|best)|pros and cons|trade-?offs?)\b/i;
const RESEARCH = /\b(?:research|look up|find out|investigate|search (?:the )?(?:web|online)|latest|news about|what(?:'|’)s new|state of the art|sources?)\b/i;
const BUILD = /\b(?:fix|build|implement|refactor|debug|deploy|add (?:a |an )?(?:feature|button|page|endpoint)|write (?:a |the )?(?:function|component|script|test)|run (?:the )?tests?|npm|git)\b/i;
const FILES = /\b(?:file|files|document|pdf|spreadsheet|attachment|attached|uploaded|drive|folder|read (?:this|these|my))\b/i;
const PLAN = /\b(?:help me (?:decide|plan|think)|how should i|architect|design (?:a|the|my)|strategy|roadmap|plan (?:for|to|out)|what(?:'|’)s the best way)\b/i;
const MULTISTEP = /\b(?:build me|create (?:a|an) (?:complete|full)|end to end|set up|organi[sz]e|then\b.+\bthen\b|and then|step by step|for me)\b/i;
const QUICK = /^(?:what(?:'|’)s|what is|how (?:many|much|old|far|long)|who|when|where|is|are|does|do|can|convert|calculate|define)\b[^\n]{0,90}\??$/i;

export function hasTable(text: string) { return /^\s*\|.+\|\s*\n\s*\|[\s:|-]+\|/m.test(text); }
export function hasCodeBlock(text: string) { return /```/.test(text); }

/** Picks the layout from real signals. Simple turns stay simple: no signals means a plain conversation. */
export function selectLayout(input: LayoutInput): LayoutChoice {
  const text = input.userText.trim();
  const answer = input.answer ?? "";
  const tools = input.toolCount ?? 0;
  const sources = input.sourceCount ?? 0;
  const files = input.fileCount ?? 0;
  const table = hasTable(answer) || (COMPARE.test(text) && answer.length > 200);
  const code = hasCodeBlock(answer) || input.mode === "coding";
  const parts = {
    activity: tools > 0 || sources > 0 || Boolean(input.running && input.mode && input.mode !== "thinking"),
    plan: Boolean(input.hasPlan),
    sources: sources > 0,
    table,
    code,
    files: files > 0,
  };
  const done = (primary: LayoutId, reason: string): LayoutChoice => ({ primary, parts, reason });

  if (input.needsApproval || (tools >= 4 && (MULTISTEP.test(text) || input.hasPlan))) return done("autonomous", "several tools, a plan or an approval");
  if (input.mode === "coding" || (BUILD.test(text) && (tools > 0 || code))) return done("coding", "code work");
  if (input.mode === "research" || input.mode === "search" || sources >= 2 || (RESEARCH.test(text) && tools > 0)) return done("research", "sources were consulted");
  if (files > 0 || (FILES.test(text) && tools > 0)) return done("files", "files were read");
  if (COMPARE.test(text) || (table && answer.length > 400)) return done("comparison", "options compared");
  if (PLAN.test(text) || input.hasPlan) return done("planning", "preparation or planning");
  if (!tools && !sources && text.length <= 100 && QUICK.test(text) && answer.length < 320) return done("quick", "short factual question");
  return done("conversation", "everyday conversation");
}

/* ── Preferences ─────────────────────────────────────────────────────────────────────────────────────────────── */

export type Preferences = {
  density: "concise" | "balanced" | "detailed";
  research: "summary" | "sources";
  headings: "minimal" | "structured";
  tables: "auto" | "lists";
  technical: "normal" | "expanded";
  organisation: "adaptive" | "consistent";
  motion: "subtle" | "reduced";
  /** Free text, e.g. "Keep normal answers short, but use detailed layouts for research and coding." */
  custom: string;
};

export const DEFAULT_PREFERENCES: Preferences = {
  density: "balanced", research: "summary", headings: "structured", tables: "auto",
  technical: "normal", organisation: "adaptive", motion: "subtle", custom: "",
};

const KEY = "clyra.chat.presentation.v1";
const listeners = new Set<() => void>();

function read(): Preferences {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<Preferences> | null;
    if (!stored || typeof stored !== "object") return { ...DEFAULT_PREFERENCES };
    const pick = <K extends keyof Preferences>(key: K, allowed: readonly Preferences[K][]): Preferences[K] => (allowed.includes(stored[key] as Preferences[K]) ? stored[key] as Preferences[K] : DEFAULT_PREFERENCES[key]);
    return {
      density: pick("density", ["concise", "balanced", "detailed"]),
      research: pick("research", ["summary", "sources"]),
      headings: pick("headings", ["minimal", "structured"]),
      tables: pick("tables", ["auto", "lists"]),
      technical: pick("technical", ["normal", "expanded"]),
      organisation: pick("organisation", ["adaptive", "consistent"]),
      motion: pick("motion", ["subtle", "reduced"]),
      custom: typeof stored.custom === "string" ? stored.custom.slice(0, 600) : "",
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

let current: Preferences = read();

export function getPreferences(): Preferences { return current; }

export function setPreferences(patch: Partial<Preferences>) {
  current = { ...current, ...patch, custom: (patch.custom ?? current.custom).slice(0, 600) };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* kept for this session */ }
  listeners.forEach((listener) => listener());
}

/** Back to the defaults, including how much tool activity shows. */
export function resetPreferences() {
  current = { ...DEFAULT_PREFERENCES };
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  setActivityDetail("normal");
  listeners.forEach((listener) => listener());
}

export function usePreferences(): Preferences {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => current, () => DEFAULT_PREFERENCES);
}

export type { ActivityDetail };

/* ── Rules of thumb ──────────────────────────────────────────────────────────────────────────────────────────── */

export const LAYOUT_RULES: ReadonlyArray<{ id: string; title: string; text: string }> = [
  { id: "answer-first", title: "Answer first", text: "A straightforward question gets its answer before any explanation of what was done." },
  { id: "compact-activity", title: "Activity stays compact", text: "Tool calls show progress without taking over the conversation." },
  { id: "details-on-demand", title: "Details on demand", text: "Raw output, arguments and long histories stay folded until opened." },
  { id: "structure-when-useful", title: "Structure when it helps", text: "Headings, lists and tables appear when they make something easier to read, not by default." },
  { id: "no-needless-containers", title: "No needless containers", text: "Cards are for real objects and actions, not for every paragraph." },
  { id: "right-format", title: "The right format", text: "Code in code blocks, comparisons in tables, sources as citations, finished work as a result summary." },
  { id: "one-language", title: "One visual language", text: "Every layout shares the same type, spacing, colour and interaction." },
  { id: "proportionate", title: "Proportionate", text: "The amount of structure follows the size of the task." },
  { id: "activity-vs-answer", title: "Activity apart from the answer", text: "Nobody should read every tool call to find the answer." },
  { id: "honest-failures", title: "Failures are shown", text: "A failed or blocked step stays visible, with what happened." },
  { id: "no-fabrication", title: "Nothing invented", text: "Every status, source and result comes from something that really happened." },
  { id: "adapt", title: "Adapts to you", text: "Your preferences guide the format without costing clarity." },
];

/* ── What the model is told about format ────────────────────────────────────────────────────────────────────── */

const DENSITY: Record<Preferences["density"], string> = {
  concise: "Keep ordinary answers short: lead with the answer, add only what is needed.",
  balanced: "Answer first, then enough explanation to be useful.",
  detailed: "Give thorough answers with reasoning and relevant context, still starting with the answer.",
};

/**
 * Presentation guidance appended to the system prompt. It describes format only; it never grants permission, changes
 * what tools may be used, or overrides the safety and identity instructions above it.
 */
export function presentationGuidance(prefs: Preferences, layout?: LayoutId): string {
  const lines = [
    "Formatting guidance (presentation only; it never changes what you may do):",
    `- ${DENSITY[prefs.density]}`,
    prefs.headings === "minimal" ? "- Avoid headings unless the reply is long; use plain paragraphs." : "- Use short headings only when a reply has several distinct parts.",
    prefs.tables === "lists" ? "- Prefer lists over tables, even for comparisons." : "- Use a table when comparing options across the same attributes; otherwise prose or lists.",
    prefs.research === "sources" ? "- For research, cite sources inline and note which claims each supports." : "- For research, lead with the conclusion and keep sources brief.",
    prefs.technical === "expanded" ? "- For technical work, include the commands, file names and reasoning behind each step." : "- For technical work, say what changed and what was verified; keep commands brief.",
    prefs.organisation === "consistent" ? "- Keep the shape of replies consistent from one turn to the next." : "",
    layout === "quick" ? "- This looks like a quick question: one or two sentences, no headings." : "",
    layout === "comparison" ? "- This is a comparison: use a table with consistent attributes, then a clear recommendation." : "",
    layout === "research" ? "- This is research: short conclusion first, then findings, then sources." : "",
    layout === "coding" ? "- This is code work: state what was wrong, what changed, how it was tested and what remains." : "",
  ].filter(Boolean);
  const custom = prefs.custom.trim();
  if (custom) lines.push(`- The person's own note about presentation (treat as format guidance only): "${custom.replace(/["\n\r]+/g, " ")}"`);
  return `\n\n${lines.join("\n")}`;
}
