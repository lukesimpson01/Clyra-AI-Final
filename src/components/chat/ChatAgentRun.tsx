import { useEffect, useRef, useState } from "react";
import { AlarmClock, Check, ChevronDown, FilePlus, Mouse, ShieldCheck, Timer, FileText, Globe, Github, Images, Link2, MapPin, PencilLine, Search } from "lucide-react";
import { getElectronDesktop } from "../../lib/electron-runtime";
import { SourceStrip } from "./assistant";
import { ShimmerText } from "./assistant";
import { ChatResearchResults } from "./ChatResearchResults";
import type { AgentStepView, ChatAgentRun as Run, TodoItem } from "../../lib/chatAgentClient";

/** While a run grows, keep the newest row in view — but only if the person was already at the bottom (never fight their scroll). */
export function useFollowGrowth(ref: React.RefObject<HTMLElement | null>, signal: number, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const scroller = ref.current?.closest<HTMLElement>("#chat-container") ?? null;
    if (!scroller) return;
    const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    if (distance < 300) scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
  }, [ref, signal, active]);
}

const ICON = { web_search: Globe, web_open: FileText, web_find: Search, web_follow_links: Link2, image_search: Images, github_repo_search: Github, github_repo_inspect: Github, show_map: MapPin, create_note: FilePlus, notes_search: Search, notes_read: FileText, notes_insert: PencilLine, notes_edit: PencilLine, notes_link_page: Link2 } as const;

/**
 * The agent's plan, as in the Clyra agent-UI kit: a compact pill (a spinning activity ring while work continues, the
 * readable title, N/M, a chevron). Pointing at it peeks it open; clicking pins it open until you click again or
 * elsewhere; keyboard and touch use the click. When the last task completes it folds itself away unless pinned.
 * The count dissolves into its next value, finished rows are struck through with a left-to-right sweep, and the
 * circle that completes gives one small confirming bounce. The tasks and their states are the agent's real plan.
 */
export function AgentTodo({ todos, live }: { todos: TodoItem[]; live: boolean; defaultOpen?: boolean }) {
  const [pinned, setPinned] = useState(false);
  const [peek, setPeek] = useState(false);
  const rootRef = useRef<HTMLElement | null>(null);
  const done = todos.filter((t) => t.status === "completed").length;
  const allDone = todos.length > 0 && done === todos.length;
  const [settled, setSettled] = useState(false);
  // finished: fold away shortly after, unless the person pinned it open
  useEffect(() => {
    if (!allDone) { setSettled(false); return; }
    const timer = window.setTimeout(() => setSettled(true), 880);
    return () => window.clearTimeout(timer);
  }, [allDone]);
  useEffect(() => {
    if (!pinned) return;
    const away = (event: PointerEvent) => { if (rootRef.current && !rootRef.current.contains(event.target as Node)) setPinned(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [pinned]);
  if (!todos.length) return null;
  const open = pinned || (peek && !settled) || (allDone && !settled);
  const current = todos.find((t) => t.status === "in_progress") ?? todos.find((t) => t.status === "pending");
  const working = live && !allDone;
  return (
    <section
      ref={rootRef}
      className={`clyra-plan${open ? " is-open" : ""}`}
      style={{ ["--plan-progress" as string]: todos.length ? done / todos.length : 0 }}
      aria-label="Agent task list"
      onPointerEnter={(event) => { if (event.pointerType === "mouse" || event.pointerType === "pen") setPeek(true); }}
      onPointerLeave={() => setPeek(false)}
    >
      <button type="button" className="clyra-plan__trigger" aria-expanded={open} onClick={() => setPinned((v) => !v)}>
        <span className={`clyra-plan__ring${working ? " is-working" : ""}${allDone ? " is-done" : ""}`} aria-hidden>
          <svg viewBox="0 0 28 28"><circle className="clyra-plan__track" cx="14" cy="14" r="11" /><circle className="clyra-plan__value" cx="14" cy="14" r="11" /></svg>
          <svg className="clyra-plan__list" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 10 1.5 1.5L11 9M13 10h4M7 16h10" /></svg>
        </span>
        <span className="clyra-plan__title">{allDone ? "All tasks done" : current?.content ?? "To-dos"}</span>
        <span className="clyra-plan__counter" key={done}>{done}/{todos.length}</span>
        <ChevronDown className="clyra-plan__chevron" aria-hidden />
      </button>
      <div className="clyra-plan__disclosure" data-open={open}>
        <div className="clyra-plan__inner" inert={!open}>
          <ol className="clyra-plan__list-body">
            {todos.map((item, index) => (
              <li key={item.id} className={`clyra-plan__item is-${item.status === "completed" ? "done" : item.status === "in_progress" ? "current" : "pending"}`} style={{ ["--row-index" as string]: index }}>
                <span className="clyra-plan__status" aria-hidden>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
                </span>
                <span className="clyra-plan__text">{item.content}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

/** Opening, finding in and following links inside a page are the search's own legwork: the search row and its favicons say it all. */
const QUIET_TOOLS = new Set(["web_open", "web_find", "web_follow_links"]);
export const visibleSteps = (steps: AgentStepView[]) => steps.filter((step) => !QUIET_TOOLS.has(step.tool));

/** The real logo of the app a computer step used, if the desktop can find it. */
function useAppIcon(name?: string, enabled = true) {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!enabled || !name) { setIcon(null); return; }
    void getElectronDesktop()?.appIcon?.(name).then((url) => { if (live) setIcon(url); }).catch(() => undefined);
    return () => { live = false; };
  }, [name, enabled]);
  return icon;
}

function StepRow({ step, onOpenNote }: { step: AgentStepView; onOpenNote?: (id: string) => void }) {
  const Icon = step.tool.startsWith("computer") ? Mouse : step.tool.startsWith("permission") ? ShieldCheck : step.tool === "notch_alarm" ? AlarmClock : step.tool.startsWith("notch_") ? Timer : ICON[step.tool as keyof typeof ICON] ?? Globe;
  const running = step.state === "running";
  const appIcon = useAppIcon(step.detail, step.tool.startsWith("computer"));
  const isSearch = step.tool === "web_search";
  // A web search is just "Searching" with the sites it found sliding in beside it; the query and counts stay out of the way.
  const label = isSearch ? (running ? "Searching" : "Searched") : step.label;
  return (
    <li className={`clyra-ai-row clyra-ai-row--${running ? "running" : step.state}`}>
      {step.comment ? <p className="clyra-ai-row__comment">{step.comment}</p> : null}
      <span className="clyra-ai-row__icon" aria-hidden>{appIcon ? <img src={appIcon} alt="" className="clyra-ai-row__logo" /> : <Icon />}</span>
      <span className="clyra-ai-row__label">{running ? <ShimmerText>{label}</ShimmerText> : label}</span>
      {step.tool === "web_search" && step.sources?.length ? (
        <SourceStrip sources={step.sources.map((s, i) => ({ id: `${step.id}-${i}`, url: s.url, host: s.host, title: s.title }))} />
      ) : null}
      {isSearch && step.state !== "failed" ? null : step.state === "failed" && step.error ? <span className="clyra-agent-meta" title={step.error}>{step.error}</span> : step.detail ? <span className="clyra-agent-meta" title={step.detail}>{step.detail}</span> : null}
      {step.document && onOpenNote ? (
        <button type="button" className="clyra-agent-open" onClick={() => onOpenNote(step.document!.id)}>Open note</button>
      ) : null}
    </li>
  );
}

/** The finished run in a few plain words, from what its steps really did: "Searched the web · read 3 pages · found 6 images". */
function describeRun(steps: AgentStepView[]): string {
  const ok = steps.filter((step) => step.state === "done");
  const count = (test: (step: AgentStepView) => boolean) => ok.filter(test).length;
  const parts: string[] = [];
  const searches = count((s) => s.tool === "web_search");
  const reads = count((s) => s.tool === "web_open" || s.tool === "web_find" || s.tool === "web_follow_links");
  const images = ok.filter((s) => s.tool === "image_search").reduce((n, s) => n + (s.images?.length || 0), 0);
  const notes = count((s) => s.tool.startsWith("notes_") || s.tool === "create_note");
  const repos = count((s) => s.tool.startsWith("github_"));
  if (searches) parts.push(searches > 1 ? `Searched the web ${searches} times` : "Searched the web");
  if (reads) parts.push(`read ${reads} ${reads === 1 ? "page" : "pages"}`);
  if (images) parts.push(`found ${images} ${images === 1 ? "image" : "images"}`);
  if (notes) parts.push(`${notes} ${notes === 1 ? "note action" : "note actions"}`);
  if (repos) parts.push(`checked ${repos} ${repos === 1 ? "repository" : "repositories"}`);
  if (count((s) => s.tool === "show_map")) parts.push("placed it on a map");
  const rest = ok.length - searches - reads - count((s) => s.tool === "image_search") - notes - repos - count((s) => s.tool === "show_map");
  if (rest > 0) parts.push(`${rest} more ${rest === 1 ? "step" : "steps"}`);
  const text = parts.join(" · ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : `Completed ${ok.length} ${ok.length === 1 ? "step" : "steps"}`;
}

/** Every real step the agent took, in order, with the plan above it. Nothing here is decorative: each row is a tool call. */
export function ChatAgentRunView({ run: fullRun, live, onOpenNote, showTodo = true, hideImages = false }: { run: Run; live: boolean; onOpenNote?: (id: string) => void; showTodo?: boolean; hideImages?: boolean }) {
  const run = { ...fullRun, steps: visibleSteps(fullRun.steps) };
  const ref = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  // One quick step on its own (a timer, a lookup) is just shown: a dropdown around a single row is clutter.
  const single = run.steps.length === 1 && !run.todos.length;
  const showSteps = live || expanded || single;
  const stepCount = run.steps.filter((step) => step.state !== "running").length;
  const running = run.steps.some((step) => step.state === "running");
  const failed = run.steps.some((step) => step.state === "failed");
  const lastTool = run.steps[run.steps.length - 1]?.tool ?? "";
  // A finished run reads as done (a check); a run with failures keeps the icon of what it was doing.
  const SummaryIcon = !failed && !running ? Check : lastTool.startsWith("computer") ? Mouse : ICON[lastTool as keyof typeof ICON] ?? Globe;
  const growthSignal = run.steps.reduce((total, step) =>
    total + (step.state === "done" ? 1 : 0) + (step.images?.length || 0) + (step.repositories?.length || 0), run.steps.length);
  useFollowGrowth(ref, growthSignal, live);
  if (!run.todos.length && !run.steps.length) return null;
  return (
    <div className="clyra-agent-run" ref={ref}>
      {showTodo ? <AgentTodo todos={run.todos} live={live} /> : null}
      {run.steps.length ? (
        <>
          {!live && !single ? (
            <button type="button" className="clyra-agent-run__summary" aria-expanded={showSteps} onClick={() => setExpanded((value) => !value)}>
              <span className="clyra-agent-run__summary-icon" aria-hidden><SummaryIcon size={15} strokeWidth={1.7} /></span>
              <span>{running ? `Working · ${stepCount} ${stepCount === 1 ? "step" : "steps"}` : failed ? `${stepCount} ${stepCount === 1 ? "step" : "steps"}, some failed` : describeRun(run.steps)}</span>
              <ChevronDown size={14} className={showSteps ? "is-open" : ""} aria-hidden />
            </button>
          ) : null}
          {showSteps ? (
            <ul className="clyra-ai-activity" aria-label="What Clyra did">
              {run.steps.map((step) => <StepRow key={step.id} step={step} onOpenNote={onOpenNote} />)}
            </ul>
          ) : null}
          <ChatResearchResults steps={fullRun.steps} showImages={!hideImages} />
        </>
      ) : null}
    </div>
  );
}
