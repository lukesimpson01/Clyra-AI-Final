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
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threads, setThreads] = useState<Record<string, ClientThread>>({});
  const [chats, setChats] = useState<ClientThread[]>([]);
  const [live, setLive] = useState<Record<string, LiveRun>>({});
  const [browsers, setBrowsers] = useState<Record<string, ClientBrowserState>>({});
  const [cursors, setCursors] = useState<Record<string, CursorState>>({});
  const [taskLabels, setTaskLabels] = useState<Record<string, string>>({});
  const [unreadBotIds, setUnreadBotIds] = useState<Set<string>>(new Set());
  const [targets, setTargets] = useState<string[]>([]);
  const [settingsMode, setSettingsMode] = useState<"create" | "edit" | null>(null);
  const [editingBotId, setEditingBotId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"screen" | "team" | "tasks">("screen");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [screenBotId, setScreenBotId] = useState<string>("bot-chief");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const activeBotRef = useRef(activeBotId);
  activeBotRef.current = activeBotId;
  const activeThreadRef = useRef(activeThreadId);
  activeThreadRef.current = activeThreadId;

  const applyState = useCallback((state: BotsStatePayload) => {
    setBots(state.bots);
    setProviders(state.providers);
    setAssignments(state.assignments);
    setApprovals(state.approvals);
    setTools(state.tools);
    setBrowsers((current) => {
      const next = { ...current };
      for (const browser of state.browsers) next[browser.botId] = { ...browser };
      return next;
    });
  }, []);

  const refresh = useCallback(() => {
    void botsApi.state().then(applyState).catch(() => undefined);
  }, [applyState]);

  /** Merge a thread into the map and keep the chats list in sync. */
  const mergeThread = useCallback((thread: ClientThread) => {
    setThreads((current) => ({ ...current, [thread.id]: thread }));
    setChats((current) => {
      const next = current.filter((candidate) => candidate.id !== thread.id);
      next.unshift(thread);
      return next;
    });
  }, []);

  const loadAllThreads = useCallback((botList: ClientBot[]) => {
    void Promise.all(botList.map((bot) => botsApi.threads(bot.id).catch(() => []))).then((lists) => {
      const all = lists.flat();
      setChats(all.sort((a, b) => b.updatedAt - a.updatedAt));
      setThreads((current) => {
        const next = { ...current };
        for (const thread of all) next[thread.id] = thread;
        return next;
      });
    }).catch(() => undefined);
  }, []);

  const openThreadForBot = useCallback((botId: string) => {
    void botsApi.threads(botId).then((list) => {
      const defaultThread = list.find((thread) => thread.id === botId) ?? list[0];
      if (defaultThread) {
        setActiveBotId(botId);
        setActiveThreadId(defaultThread.id);
        setTargets([botId]);
        mergeThread(defaultThread);
        setUnreadBotIds((current) => { const next = new Set(current); next.delete(botId); return next; });
      } else {
        // Fresh bot with no conversations yet: open (and thereby create) its default thread.
        void botsApi.thread(botId).then((thread) => {
          setActiveBotId(botId);
          setActiveThreadId(thread.id);
          setTargets([botId]);
          mergeThread(thread);
        }).catch(() => undefined);
      }
    }).catch(() => undefined);
  }, [mergeThread]);

  const openChat = useCallback((threadId: string) => {
    const known = threads[threadId];
    if (known) {
      setActiveThreadId(threadId);
      setActiveBotId(known.botId);
      setTargets([known.botId]);
      setUnreadBotIds((current) => { const next = new Set(current); next.delete(known.botId); return next; });
      return;
    }
    void botsApi.threadById(threadId).then((thread) => {
      mergeThread(thread);
      setActiveThreadId(thread.id);
      setActiveBotId(thread.botId);
      setTargets([thread.botId]);
      setUnreadBotIds((current) => { const next = new Set(current); next.delete(thread.botId); return next; });
    }).catch(() => undefined);
  }, [threads, mergeThread]);

  const newChat = useCallback(() => {
    void botsApi.createThread(activeBotId).then(({ thread }) => {
      mergeThread(thread);
      setActiveThreadId(thread.id);
      setTargets([activeBotId]);
      setActiveBotId(activeBotId);
    }).catch(() => undefined);
  }, [activeBotId, mergeThread]);

  const renameChat = useCallback((thread: ClientThread) => {
    const title = window.prompt("Rename conversation", thread.title);
    if (!title) return;
    void botsApi.renameThread(thread.id, title).then(({ thread: updated }) => mergeThread(updated)).catch(() => undefined);
  }, [mergeThread]);

  const deleteChat = useCallback((thread: ClientThread) => {
    if (!window.confirm(`Delete “${thread.title}”?`)) return;
    void botsApi.deleteThread(thread.id).then(() => {
      setChats((current) => current.filter((candidate) => candidate.id !== thread.id));
      setThreads((current) => { const next = { ...current }; delete next[thread.id]; return next; });
      if (activeThreadRef.current === thread.id) {
        openThreadForBot(thread.botId);
      }
    }).catch(() => undefined);
  }, [openThreadForBot]);

  const editBot = useCallback((bot: ClientBot) => {
    setEditingBotId(bot.id);
    setSettingsMode("edit");
  }, []);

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
          setBots((current) => current.map((bot) => (bot.id === event.botId ? { ...bot, status: event.status } : bot)));
          setTaskLabels((current) => (event.task ? { ...current, [event.botId]: event.task } : current));
          break;
        }
        case "run.started": {
          setLive((current) => ({ ...current, [event.botId]: { text: "", tools: [] } }));
          setBots((current) => current.map((bot) => (bot.id === event.botId ? { ...bot, status: "working" } : bot)));
          break;
        }
        case "assistant.delta": {
          setLive((current) => ({ ...current, [event.botId]: { text: `${current[event.botId]?.text ?? ""}${event.text}`, tools: current[event.botId]?.tools ?? [] } }));
          break;
        }
        case "assistant.complete": {
          setLive((current) => ({ ...current, [event.botId]: { text: event.content, tools: current[event.botId]?.tools ?? [] } }));
          break;
        }
        case "tool.started": {
          setLive((current) => ({ ...current, [event.botId]: { text: current[event.botId]?.text ?? "", tools: [...(current[event.botId]?.tools ?? []), { id: event.toolCallId, name: event.tool, status: "running", label: event.label, startedAt: Date.now() }] } }));
          break;
        }
        case "tool.completed": {
          setLive((current) => ({ ...current, [event.botId]: { text: current[event.botId]?.text ?? "", tools: patchToolCall(current[event.botId]?.tools ?? [], event.toolCallId, { status: "completed", result: event.result, finishedAt: Date.now() }) } }));
          break;
        }
        case "tool.failed": {
          setLive((current) => ({ ...current, [event.botId]: { text: current[event.botId]?.text ?? "", tools: patchToolCall(current[event.botId]?.tools ?? [], event.toolCallId, { status: "failed", error: event.error, finishedAt: Date.now() }) } }));
          break;
        }
        case "run.finished": {
          setLive((current) => { const next = { ...current }; delete next[event.botId]; return next; });
          // Mark the finished bot unread if the person isn't looking at it.
          if (event.botId !== activeBotRef.current) {
            setUnreadBotIds((current) => new Set(current).add(event.botId));
          }
          const tid = activeThreadRef.current;
          if (tid) {
            void botsApi.threadById(tid).then((thread) => mergeThread(thread)).catch(() => undefined);
          }
          void botsApi.state().then(applyState).catch(() => undefined);
          break;
        }
        case "assignment.created":
        case "assignment.updated": {
          void botsApi.state().then(applyState).catch(() => undefined);
          break;
        }
        case "approval.required": {
          setApprovals((current) => [...current, { id: event.requestId, botId: event.botId, toolName: event.tool, description: event.description, status: "pending", createdAt: Date.now() }]);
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
          setBrowsers((current) => current[event.botId] ? { ...current, [event.botId]: { ...current[event.botId], frameVersion: event.version } } : current);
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
  }, [applyState, refresh, mergeThread]);

  // Boot: load the team's chats, then open the Chief's default conversation.
  useEffect(() => {
    void botsApi.state().then((state) => {
      applyState(state);
      loadAllThreads(state.bots);
      const chief = state.bots.find((bot) => bot.chiefOfStaff) ?? state.bots[0];
      if (chief) openThreadForBot(chief.id);
    }).catch(() => undefined);
  }, [applyState, loadAllThreads, openThreadForBot]);

  const send = useCallback(async (text: string) => {
    setSending(true);
    try {
      let botId = activeBotRef.current;
      if (targets.length === 1) botId = targets[0];
      else if (targets.length > 1) botId = (bots.find((bot) => bot.chiefOfStaff)?.id ?? botId);
      const result = await botsApi.send(botId, text, activeThreadRef.current ?? undefined);
      if (!result.ok) { setNotice(result.error ?? "Could not start the run."); return; }
      setActiveBotId(botId);
      setLive((current) => ({ ...current, [botId]: { text: "", tools: [] } }));
      const tid = activeThreadRef.current;
      if (tid) void botsApi.threadById(tid).then((thread) => mergeThread(thread)).catch(() => undefined);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The message could not be sent.");
    } finally {
      setSending(false);
    }
  }, [targets, bots, mergeThread]);

  const stopBot = useCallback((botId: string) => { void botsApi.stop(botId); }, []);
  const resolveApproval = useCallback((requestId: string, accepted: boolean) => { void botsApi.resolveApproval(requestId, accepted).catch(() => undefined); }, []);

  const activeBot = bots.find((bot) => bot.id === activeBotId) ?? bots[0] ?? null;
  const thread = activeThreadId ? threads[activeThreadId] ?? null : null;
  const liveRun = activeBot ? live[activeBot.id] : null;
  const botApprovals = approvals.filter((approval) => approval.botId === activeBotId);
  const chatRows = useMemo(() => chats.map((chat) => ({ ...chat, bot: bots.find((bot) => bot.id === chat.botId) ?? null })).filter((chat) => chat.bot), [chats, bots]);

  if (bots.length === 0) {
    return <div className="clyra-bots-root clyra-chat-ui"><div className="clyra-bots-loading">Loading the team…</div></div>;
  }

  return (
    <div className={`clyra-bots-root clyra-chat-ui${sidebarOpen ? "" : " clyra-bots-root--rail"}`}>
      <BotsSidebar
        bots={bots}
        chats={chatRows as Array<ClientThread & { bot: ClientBot }>}
        activeChatId={activeThreadId}
        activeBotId={activeBotId}
        taskLabels={taskLabels}
        unreadBotIds={unreadBotIds}
        onSelectBot={openThreadForBot}
        onSelectChat={openChat}
        onNewChat={newChat}
        onCreateBot={() => { setEditingBotId(null); setSettingsMode("create"); }}
        onRenameChat={renameChat}
        onEditBot={editBot}
        onDeleteChat={deleteChat}
      />
      <main className="clyra-bots-main">
        <button
          type="button"
          className="clyra-bots-sidebar-toggle"
          onClick={() => setSidebarOpen((open) => !open)}
          aria-label={sidebarOpen ? "Collapse sidebar" : "Open sidebar"}
          title={sidebarOpen ? "Collapse sidebar" : "Open sidebar"}
        >
          <span aria-hidden><i /><i /><i /></span>
        </button>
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
            bots={bots}
            targets={targets}
            onTargetsChange={setTargets}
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
          bot={editingBotId ? (bots.find((bot) => bot.id === editingBotId) ?? null) : null}
          bots={bots}
          providers={providers}
          tools={tools}
          onClose={() => { setSettingsMode(null); setEditingBotId(null); }}
          onChanged={() => {
            refresh();
            void botsApi.state().then((state) => loadAllThreads(state.bots)).catch(() => undefined);
          }}
        />
      ) : null}
    </div>
  );
}
