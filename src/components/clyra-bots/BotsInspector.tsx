import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ChevronRight, Monitor, PanelRightClose, PanelRightOpen, Square } from "lucide-react";
import { AgentCursorGlyph } from "../agent/AgentCursorGlyph";
import type { ClientAssignment, ClientBot, ClientBrowserState } from "./types";

const OPEN_TOOLS = [
  { id: "chat", label: "Chat" },
  { id: "browser", label: "Browser" },
  { id: "vibe", label: "Vibe Coder" },
  { id: "study", label: "Study" },
  { id: "notes", label: "Notes" },
  { id: "maps", label: "Maps" },
  { id: "spotify", label: "Music" },
];

function useBotFrame(botId: string | null, active: boolean) {
  const [frame, setFrame] = useState<{ src: string; version: number } | null>(null);
  const current = useRef<{ src: string; version: number } | null>(null);
  useEffect(() => {
    if (!botId || !active) {
      setFrame(null);
      return;
    }
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      try {
        const response = await fetch(`/api/clyra-bots/bots/${encodeURIComponent(botId)}/frame?t=${Date.now()}`, { cache: "no-store" });
        if (response.ok) {
          const blob = await response.blob();
          if (blob.size) {
            const version = Number(response.headers.get("X-Clyra-Bots-Frame") || "0");
            if (stopped) return;
            const src = URL.createObjectURL(blob);
            const previous = current.current;
            current.current = { src, version };
            setFrame({ src, version });
            if (previous) window.setTimeout(() => URL.revokeObjectURL(previous.src), 1_600);
          }
        }
      } catch { /* next tick tries again */ }
      if (!stopped) timer = window.setTimeout(tick, 850);
    };
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      if (current.current) URL.revokeObjectURL(current.current.src);
      current.current = null;
    };
  }, [botId, active]);
  return frame;
}

export function BotsInspector({ open, tab, onTab, onToggle, bots, assignments, screenBotId, onScreenBot, browsers, cursors, taskLabels, onOpenTool, onStopBot, onStopTeam }: {
  open: boolean;
  tab: "screen" | "team" | "tasks";
  onTab: (tab: "screen" | "team" | "tasks") => void;
  onToggle: () => void;
  bots: ClientBot[];
  assignments: ClientAssignment[];
  screenBotId: string;
  onScreenBot: (botId: string) => void;
  browsers: Record<string, ClientBrowserState>;
  cursors: Record<string, { x: number; y: number; kind?: string; id: number; viewport: { width: number; height: number } }>;
  taskLabels: Record<string, string>;
  onOpenTool: (botId: string, tool: string) => void;
  onStopBot: (botId: string) => void;
  onStopTeam: () => void;
}) {
  const screenBot = bots.find((bot) => bot.id === screenBotId) ?? bots[0] ?? null;
  const browser = screenBot ? browsers[screenBot.id] : undefined;
  const cursor = screenBot ? cursors[screenBot.id] : undefined;
  const working = screenBot?.status === "working" || screenBot?.status === "waiting" || screenBot?.status === "needs_approval";
  const frame = useBotFrame(screenBot?.id ?? null, open && tab === "screen");
  const [toolMenuOpen, setToolMenuOpen] = useState(false);

  return (
    <aside className={`clyra-bots-inspector${open ? "" : " is-closed"}`} aria-label="Inspector">
      {!open ? (
        <button type="button" className="clyra-bots-inspector-rail" onClick={onToggle} aria-label="Open the inspector" title="Open the inspector">
          <PanelRightOpen className="h-4 w-4" />
        </button>
      ) : null}
      <div className="clyra-bots-inspector__inner">
      <div className="clyra-bots-inspector__head">
        <div className="clyra-bots-inspector__tabs" role="tablist" aria-label="Inspector views">
          {([["screen", "Screen"], ["team", "Team"], ["tasks", "Tasks"]] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? "is-active" : ""}
              onClick={() => onTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="clyra-bots-inspector__close" onClick={onToggle} aria-label="Close the inspector">
          <PanelRightClose className="h-4 w-4" />
        </button>
      </div>

      {tab === "screen" ? (
        <div className="clyra-bots-screen">
          <div className="clyra-bots-screen__picker">
            <select
              value={screenBot?.id ?? ""}
              onChange={(event) => onScreenBot(event.target.value)}
              aria-label="Bot whose screen to show"
            >
              {bots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  {bot.name}{bot.status === "working" || bot.status === "waiting" ? " · active" : ""}
                </option>
              ))}
            </select>
            <span className="clyra-bots-screen__controls">
              <button
                type="button"
                onClick={() => setToolMenuOpen((value) => !value)}
                title="Open a Clyra tool in this bot's browser"
                aria-label="Open a Clyra tool"
              >
                <Monitor className="h-3.5 w-3.5" />
                <ChevronRight className={`clyra-bots-screen__chevron${toolMenuOpen ? " is-open" : ""}`} />
              </button>
              {working && screenBot ? (
                <button type="button" onClick={() => onStopBot(screenBot.id)} title={`Stop ${screenBot.name}`} aria-label={`Stop ${screenBot.name}`}>
                  <Square className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </span>
            {toolMenuOpen && screenBot ? (
              <div className="clyra-bots-screen__tools" role="menu" aria-label="Clyra tools">
                {OPEN_TOOLS.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onOpenTool(screenBot.id, tool.id);
                      setToolMenuOpen(false);
                    }}
                  >
                    {tool.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="clyra-bots-screen__window">
            <div className="clyra-bots-screen__bar" aria-hidden>
              <i /><i /><i />
              <span className="clyra-bots-screen__url">
                {browser?.url ? (() => { try { return new URL(browser.url).hostname.replace(/^www\./, ""); } catch { return browser.url; } })() : "Opening the browser…"}
              </span>
            </div>
            <div className="clyra-bots-screen__view">
              {frame ? (
                <img src={frame.src} alt={`${screenBot?.name ?? "Bot"}'s screen on ${browser?.title || "Clyra"}`} draggable={false} />
              ) : (
                <div className="clyra-bots-screen__wait">
                  {screenBot?.status === "working"
                    ? "Working… the screen appears here."
                    : `Open a Clyra tool for ${screenBot?.name ?? "this bot"} to see its live screen.`}
                </div>
              )}
              <span className={`clyra-bf${working && browser ? " is-working" : ""}`} aria-hidden />
              {cursor && frame ? (
                <motion.div
                  className="clyra-pointer"
                  initial={false}
                  animate={{
                    left: `${Math.min(100, Math.max(0, (cursor.x / (cursor.viewport?.width || 1280)) * 100))}%`,
                    top: `${Math.min(100, Math.max(0, (cursor.y / (cursor.viewport?.height || 800)) * 100))}%`,
                  }}
                  transition={{ type: "spring", stiffness: 430, damping: 38, mass: 0.38, restDelta: 0.1 }}
                  aria-hidden
                >
                  <span className="clyra-pointer__halo" />
                  <AgentCursorGlyph dragging={cursor.kind === "drag"} pressed={cursor.kind === "click" || cursor.kind === "double_click" || cursor.kind === "right_click"} />
                  {cursor.kind === "click" || cursor.kind === "double_click" || cursor.kind === "right_click" ? (
                    <span key={`w${cursor.id}`} className="clyra-pointer__wave" aria-hidden>
                      <i className="clyra-pointer__flash" />
                      {[0, 1].map((n) => <i key={n} className="clyra-pointer__ripple" style={{ "--n": n } as React.CSSProperties} />)}
                    </span>
                  ) : null}
                </motion.div>
              ) : null}
            </div>
          </div>

          {screenBot ? (
            <div className="clyra-bots-screen__meta">
              <span className={`clyra-bots-status clyra-bots-status--${screenBot.status ?? "available"}`} />
              <span>
                {working && taskLabels[screenBot.id]
                  ? taskLabels[screenBot.id].slice(0, 110)
                  : `${screenBot.name} is available`}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "team" ? (
        <div className="clyra-bots-team">
          {bots.length === 0 ? (
            <p className="clyra-bots-team__empty">The team is empty. Create a bot to get started.</p>
          ) : (
            <ul>
              {bots.map((bot) => (
                <li key={bot.id}>
                  <span className={`clyra-bots-mono clyra-bots-mono--${bot.tint}`} aria-hidden>{bot.name.charAt(0).toUpperCase()}</span>
                  <span className="clyra-bots-team__body">
                    <strong>{bot.name}</strong>
                    <small>
                      {taskLabels[bot.id] && (bot.status === "working" || bot.status === "waiting" || bot.status === "needs_approval")
                        ? taskLabels[bot.id].slice(0, 70)
                        : bot.status === "available" ? "Idle" : bot.status?.replace("_", " ")}
                    </small>
                  </span>
                  <span className={`clyra-bots-status clyra-bots-status--${bot.status ?? "available"}`} />
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="clyra-bots-team__stop" onClick={onStopTeam}>
            <Square aria-hidden /> Stop the whole team
          </button>
        </div>
      ) : null}

      {tab === "tasks" ? (
        <div className="clyra-bots-tasks">
          {assignments.length === 0 ? (
            <p className="clyra-bots-tasks__empty">No assignments yet. Ask Chief to organise some work.</p>
          ) : (
            <ul>
              {assignments.map((assignment) => {
                const assignee = bots.find((bot) => bot.id === assignment.assigneeBotId);
                return (
                  <li key={assignment.id} className={`clyra-bots-task is-${assignment.status}`}>
                    <span className="clyra-bots-task__head">
                      <strong>{assignee?.name ?? assignment.assigneeBotId}</strong>
                      <span className={`clyra-bots-delegation__badge is-${assignment.status}`}>{assignment.status}</span>
                    </span>
                    <p>{assignment.objective.split("\n")[0].slice(0, 140)}</p>
                    {assignment.status === "completed" && assignment.result ? (
                      <details className="clyra-bots-task__result">
                        <summary>Result</summary>
                        <p>{assignment.result.slice(0, 1000)}</p>
                      </details>
                    ) : null}
                    {assignment.error ? <p className="clyra-bots-task__error">{assignment.error.slice(0, 200)}</p> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
      </div>
    </aside>
  );
}
