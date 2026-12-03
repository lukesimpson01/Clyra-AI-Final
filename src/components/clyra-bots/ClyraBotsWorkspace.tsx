import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { botsApi } from "./api";
import { BotsComposer } from "./BotsComposer";
import { BotsConversation } from "./BotsConversation";
import { BotsInspector } from "./BotsInspector";
import { BotsSettings } from "./BotsSettings";
import { BotsSidebar } from "./BotsSidebar";
import "./bots.css";
import type {
  BotsEvent,
  BotsStatePayload,
  ClientApproval,
  ClientAssignment,
  ClientBot,
  ClientBrowserState,
  ClientThread,
  ClientToolCall,
  ClientToolDef,
} from "./types";

interface CursorState {
  x: number;
  y: number;
  kind?: string;
  id: number;
  viewport: { width: number; height: number };
}

interface LiveRun {
  text: string;
  tools: ClientToolCall[];
}

function patchToolCall(tools: ClientToolCall[], id: string, patch: Partial<ClientToolCall>): ClientToolCall[] {
  return tools.map((call) => (call.id === id ? { ...call, ...patch } : call));
}

export function ClyraBotsWorkspace() {
  const [bots, setBots] = useState<ClientBot[]>([]);
  const [providers, setProviders] = useState<BotsStatePayload["providers"]>({ builtin: null, custom: [] });
  const [assignments, setAssignments] = useState<ClientAssignment[]>([]);
  const [approvals, setApprovals] = useState<ClientApproval[]>([]);
  const [tools, setTools] = useState<ClientToolDef[]>([]);
  const [activeBotId, setActiveBotId] = useState<string>("bot-chief");
  const [threads, setThreads] = useState<Record<string, ClientThread>>({});
  const [live, setLive] = useState<Record<string, LiveRun>>({});
  const [browsers, setBrowsers] = useState<Record<string, ClientBrowserState>>({});
  const [cursors, setCursors] = useState<Record<string, CursorState>>({});
  const [taskLabels, setTaskLabels] = useState<Record<string, string>>({});
  const [settingsMode, setSettingsMode] = useState<"providers" | "bots" | "create" | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"screen" | "team" | "tasks">("screen");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [screenBotId, setScreenBotId] = useState<string>("bot-chief");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const activeBotRef = useRef(activeBotId);
  activeBotRef.current = activeBotId;

  const applyState = useCallback((state: BotsStatePayload) => {
    setBots(state.bots);
    setProviders(state.providers);
    setAssignments(state.assignments);
    setApprovals(state.approvals);
    setTools(state.tools);
    setBrowsers((current) => {
      const next = { ...current };
      for (const browser of state.browsers) {
        next[browser.botId] = { ...browser };
      }
      return next;
    });
  }, []);

  const refresh = useCallback(() => {
    void botsApi.state().then(applyState).catch(() => undefined);
  }, [applyState]);

  const loadThread = useCallback((botId: string, force = false) => {
    if (!force && threads[botId]) return;
    void botsApi.thread(botId).then((thread) => {
      setThreads((current) => ({ ...current, [botId]: thread }));
    }).catch(() => undefined);
  }, [threads]);

  useEffect(() => {
    refresh();
    let closed = false;
    let retry = 0;
    let source: EventSource | null = null;
    const connect = () => {
      source = new EventSource("/api/clyra-bots/events");
      source.onmessage = (message) => {
        try {
          const event = JSON.parse(message.data as string) as BotsEvent & { id?: string; ts?: number };
          handleEvent(event);
        } catch { /* ignore malformed keep-alives */ }
      };
      source.onerror = () => {
        if (closed) return;
        source?.close();
        retry += 1;
        window.setTimeout(connect, Math.min(6_000, 500 * retry));
      };
    };
    const handleEvent = (event: BotsEvent) => {
      switch (event.type) {
        case "bot.status": {
          const status = event.status;
          setBots((current) => current.map((bot) => (bot.id === event.botId ? { ...bot, status } : bot)));
          setTaskLabels((current) => (event.task ? { ...current, [event.botId]: event.task } : current));
          break;
        }
        case "run.started": {
          setLive((current) => ({ ...current, [event.botId]: { text: "", tools: [] } }));
          setBots((current) => current.map((bot) => (bot.id === event.botId ? { ...bot, status: "working" } : bot)));
          break;
        }
        case "assistant.delta": {
          setLive((current) => ({
            ...current,
            [event.botId]: {
              text: `${current[event.botId]?.text ?? ""}${event.text}`,
              tools: current[event.botId]?.tools ?? [],
            },
          }));
          break;
        }
        case "assistant.complete": {
          setLive((current) => ({
            ...current,
            [event.botId]: { text: event.content, tools: current[event.botId]?.tools ?? [] },
          }));
          break;
        }
        case "tool.started": {
          setLive((current) => ({
            ...current,
            [event.botId]: {
              text: current[event.botId]?.text ?? "",
              tools: [...(current[event.botId]?.tools ?? []), {
                id: event.toolCallId, name: event.tool, status: "running", label: event.label, startedAt: Date.now(),
              }],
            },
          }));
          break;
        }
        case "tool.completed": {
          setLive((current) => ({
            ...current,
            [event.botId]: {
              text: current[event.botId]?.text ?? "",
              tools: patchToolCall(current[event.botId]?.tools ?? [], event.toolCallId, { status: "completed", result: event.result, finishedAt: Date.now() }),
            },
          }));
          break;
        }
        case "tool.failed": {
          setLive((current) => ({
            ...current,
            [event.botId]: {
              text: current[event.botId]?.text ?? "",
              tools: patchToolCall(current[event.botId]?.tools ?? [], event.toolCallId, { status: "failed", error: event.error, finishedAt: Date.now() }),
            },
          }));
          break;
        }
        case "run.finished": {
          setLive((current) => {
            const next = { ...current };
            delete next[event.botId];
            return next;
          });
          void botsApi.thread(event.botId).then((thread) => {
            setThreads((current) => ({ ...current, [event.botId]: thread }));
          }).catch(() => undefined);
          void botsApi.state().then(applyState).catch(() => undefined);
          break;
        }
        case "assignment.created":
        case "assignment.updated": {
          void botsApi.state().then(applyState).catch(() => undefined);
          break;
        }
        case "approval.required": {
          setApprovals((current) => [
            ...current,
            { id: event.requestId, botId: event.botId, toolName: event.tool, description: event.description, status: "pending", createdAt: Date.now() },
          ]);
          break;
        }
        case "approval.resolved": {
          setApprovals((current) => current.filter((approval) => approval.id !== event.requestId));
          break;
        }
        case "browser.opened": {
          setBrowsers((current) => ({ ...current, [event.botId]: { botId: event.botId, url: event.url, tool: event.tool, frameVersion: (current[event.botId]?.frameVersion ?? 0) + 1 } }));
          break;
        }
        case "browser.cursor": {
          setCursors((current) => ({ ...current, [event.botId]: { ...event.cursor, viewport: event.viewport } }));
          break;
        }
        case "browser.frame": {
          setBrowsers((current) => current[event.botId]
            ? { ...current, [event.botId]: { ...current[event.botId], frameVersion: event.version } }
            : current);
          break;
        }
        default:
          break;
      }
    };
    connect();
    return () => {
      closed = true;
      source?.close();
    };
  }, [applyState, refresh]);

  useEffect(() => {
    loadThread(activeBotId);
    setLive((current) => {
      if (current[activeBotId]) return current;
      return current;
    });
  }, [activeBotId, loadThread]);

  const send = useCallback(async (text: string) => {
    setSending(true);
    try {
      const result = await botsApi.send(activeBotRef.current, text);
      if (!result.ok) {
        setNotice(result.error ?? "Could not start the run.");
        return;
      }
      setLive((current) => ({ ...current, [activeBotRef.current]: { text: "", tools: [] } }));
      const thread = await botsApi.thread(activeBotRef.current);
      setThreads((current) => ({ ...current, [activeBotRef.current]: thread }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The message could not be sent.");
    } finally {
      setSending(false);
    }
  }, []);

  const stopBot = useCallback((botId: string) => {
    void botsApi.stop(botId);
  }, []);

  const resolveApproval = useCallback((requestId: string, accepted: boolean) => {
    void botsApi.resolveApproval(requestId, accepted).catch(() => undefined);
  }, []);

  const activeBot = bots.find((bot) => bot.id === activeBotId) ?? bots[0] ?? null;
  const thread = activeBot ? threads[activeBot.id] : null;
  const liveRun = activeBot ? live[activeBot.id] : null;
  const botApprovals = approvals.filter((approval) => approval.botId === activeBotId);

  const chief = useMemo(() => bots.find((bot) => bot.chiefOfStaff) ?? bots[0] ?? null, [bots]);

  if (!chief && bots.length === 0 && !notice) {
    // First paint before state arrives: quiet loading surface.
    return <div className="clyra-bots-root"><div className="clyra-bots-loading">Loading the team…</div></div>;
  }

  return (
    <div className="clyra-bots-root clyra-chat-ui">
      <BotsSidebar
        bots={bots}
        activeBotId={activeBotId}
        taskLabels={taskLabels}
        onSelect={(botId) => setActiveBotId(botId)}
        onCreate={() => setSettingsMode("create")}
        onSettings={() => setSettingsMode("providers")}
        onStopTeam={() => { void botsApi.stopTeam(); setNotice("The whole team was stopped."); }}
      />
      <main className="clyra-bots-main">
        {activeBot ? (
          <BotsConversation
            bot={activeBot}
            bots={bots}
            thread={thread ?? null}
            liveRun={liveRun ?? null}
            assignments={assignments}
            approvals={botApprovals}
            taskLabel={taskLabels[activeBot.id]}
            onResolveApproval={resolveApproval}
            onStop={() => stopBot(activeBot.id)}
          />
        ) : null}
        {notice ? (
          <div className="clyra-bots-notice" role="status">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)}>Dismiss</button>
          </div>
        ) : null}
        {activeBot ? (
          <BotsComposer
            bot={activeBot}
            bots={bots}
            disabled={!activeBot || sending}
            onSend={send}
          />
        ) : null}
      </main>
      <BotsInspector
        open={inspectorOpen}
        tab={inspectorTab}
        onTab={setInspectorTab}
        onToggle={() => setInspectorOpen((open) => !open)}
        bots={bots}
        assignments={assignments}
        screenBotId={screenBotId}
        onScreenBot={setScreenBotId}
        browsers={browsers}
        cursors={cursors}
        taskLabels={taskLabels}
        onOpenTool={(botId, tool) => { void botsApi.openBrowser(botId, tool); }}
        onStopBot={stopBot}
        onStopTeam={() => void botsApi.stopTeam()}
      />
      {settingsMode ? (
        <BotsSettings
          mode={settingsMode}
          bots={bots}
          providers={providers}
          tools={tools}
          onClose={() => setSettingsMode(null)}
          onChanged={() => {
            refresh();
            loadThread(activeBotRef.current, true);
          }}
        />
      ) : null}
    </div>
  );
}
