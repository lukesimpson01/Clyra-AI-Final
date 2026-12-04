import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bot as BotIcon, Plus, Search, Send, Users, X, ChevronDown, ChevronRight, Check, Clock3, Loader2, Folder, MessageCircle, Sparkles } from "lucide-react";

type BotStatus = "idle" | "thinking" | "browsing" | "coding" | "waiting" | "needs_approval" | "done" | "error";
type CoworkBot = {
  id: string; name: string; slug: string; role: string; instructions: string; avatar: string;
  permissions: { granted: string[]; approvals?: Record<string, string>; canMessage?: "all" | "none" | string[] };
  status: BotStatus; statusDetail: string; lastActiveAt: string | null;
};
type CoworkConversation = {
  id: string; title: string; botIds: string[]; isGroup: boolean; createdAt: string;
  updatedAt: string; lastMessage: string; lastMessageAt: string | null; unread: number;
};
type CoworkMessage = {
  id: string; author: "user" | "bot" | "system"; botId: string | null; botName: string | null;
  text: string; at: string; addressed: string[];
};
type CoworkTask = {
  id: string; botId: string; conversationId: string; title: string; objective: string; state: string;
  currentStep: string; error: string | null; pendingAction?: { capability: string; action?: string; input: Record<string, unknown> } | null;
  events: Array<{ id: string; at: string; kind: string; label: string; detail?: string; state?: string }>;
};

type ApiResult<T> = { ok?: boolean; error?: string } & T;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const payload = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !payload) throw new Error(payload?.error || `Request failed (${response.status})`);
  return payload;
}

function shortTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const delta = Math.max(0, Date.now() - date.getTime());
  const mins = Math.floor(delta / 60_000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h`;
  return `${Math.floor(mins / 1440)}d`;
}

function statusLabel(status: BotStatus) {
  switch (status) {
    case "thinking": return "Thinking";
    case "browsing": return "Browsing";
    case "coding": return "Coding";
    case "waiting": return "Waiting";
    case "needs_approval": return "Needs approval";
    case "done": return "Ready";
    case "error": return "Needs attention";
    default: return "Available";
  }
}

function taskStatusLabel(state: string) {
  switch (state) {
    case "running": return "Working";
    case "awaiting_approval": return "Needs approval";
    case "paused": return "Paused";
    case "blocked": return "Blocked";
    case "completed": return "Completed";
    case "failed": return "Failed";
    case "cancelled": return "Stopped";
    default: return "Queued";
  }
}

export default function BotsWorkspace({ initialConversationId = null }: { initialConversationId?: string | null }) {
  const [bots, setBots] = useState<CoworkBot[]>([]);
  const [conversations, setConversations] = useState<CoworkConversation[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(initialConversationId);
  const [messages, setMessages] = useState<CoworkMessage[]>([]);
  const [tasks, setTasks] = useState<CoworkTask[]>([]);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCreateBot, setShowCreateBot] = useState(false);
  const [showNewConversation, setShowNewConversation] = useState(false);
  const [taskPanelOpen, setTaskPanelOpen] = useState(false);
  const [botName, setBotName] = useState("");
  const [botRole, setBotRole] = useState("Assistant");
  const [botInstructions, setBotInstructions] = useState("");
  const [newThreadBotIds, setNewThreadBotIds] = useState<string[]>([]);
  const [newThreadTitle, setNewThreadTitle] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  const selectedConversation = conversations.find((item) => item.id === selectedConversationId) ?? null;
  const selectedBots = useMemo(() => bots.filter((bot) => selectedConversation?.botIds.includes(bot.id)), [bots, selectedConversation]);
  const filteredConversations = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return conversations;
    return conversations.filter((item) => item.title.toLowerCase().includes(query) || item.lastMessage.toLowerCase().includes(query));
  }, [conversations, search]);
  const activeTasks = tasks.filter((task) => !["completed", "failed", "cancelled"].includes(task.state));
  const completedTasks = tasks.filter((task) => ["completed", "failed", "cancelled"].includes(task.state));

  const refreshIndex = useCallback(async () => {
    const [botPayload, conversationPayload] = await Promise.all([
      request<ApiResult<{ bots: CoworkBot[] }>>("/api/bots"),
      request<ApiResult<{ conversations: CoworkConversation[] }>>("/api/cowork/conversations"),
    ]);
    setBots(botPayload.bots || []);
    setConversations(conversationPayload.conversations || []);
    return { bots: botPayload.bots || [], conversations: conversationPayload.conversations || [] };
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setSelectedConversationId(id);
    setError(null);
    try {
      const [thread, taskPayload] = await Promise.all([
        request<ApiResult<{ conversation: CoworkConversation; messages: CoworkMessage[]; participants: CoworkBot[] }>>(`/api/cowork/conversations/${encodeURIComponent(id)}`),
        request<ApiResult<{ tasks: CoworkTask[] }>>(`/api/cowork/tasks?conversationId=${encodeURIComponent(id)}`),
      ]);
      setMessages(thread.messages || []);
      setTasks(taskPayload.tasks || []);
      setConversations((current) => [thread.conversation, ...current.filter((item) => item.id !== id)]);
      if (thread.participants?.length) {
        setBots((current) => thread.participants.reduce((list, bot) => list.some((item) => item.id === bot.id) ? list : [...list, bot], current));
      }
      window.requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't open this bot conversation.");
    }
  }, []);

  const createConversation = useCallback(async (botIds: string[], title?: string) => {
    if (!botIds.length) return;
    const selected = bots.filter((bot) => botIds.includes(bot.id));
    const group = selected.length > 1;
    const name = title?.trim() || (group ? selected.map((bot) => bot.name).join(" + ") : selected[0]?.name || "Bot chat");
    const payload = await request<ApiResult<{ conversation: CoworkConversation }>>("/api/cowork/conversations", {
      method: "POST",
      body: JSON.stringify({ botIds, title: name, isGroup: group }),
    });
    await refreshIndex();
    setShowNewConversation(false);
    setNewThreadBotIds([]);
    setNewThreadTitle("");
    await openConversation(payload.conversation.id);
    return payload.conversation;
  }, [bots, openConversation, refreshIndex]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await refreshIndex();
      if (!selectedConversationId && result.conversations.length) {
        await openConversation(result.conversations[0]!.id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Bots couldn't load.");
    } finally {
      setLoading(false);
    }
  }, [openConversation, refreshIndex, selectedConversationId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (initialConversationId) void openConversation(initialConversationId);
  }, [initialConversationId, openConversation]);

  useEffect(() => {
    const handleTarget = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId?: string; botIds?: string[]; title?: string }>).detail;
      if (!detail) return;
      if (detail.conversationId) {
        void openConversation(detail.conversationId);
      } else if (detail.botIds?.length) {
        void createConversation(detail.botIds, detail.title).catch((cause) => setError(cause instanceof Error ? cause.message : "Couldn't open bot conversation."));
      }
    };
    window.addEventListener("clyra:open-bot-conversation", handleTarget as EventListener);
    return () => window.removeEventListener("clyra:open-bot-conversation", handleTarget as EventListener);
  }, [createConversation, openConversation]);

  useEffect(() => {
    if (!selectedConversationId || !activeTasks.length) return;
    const timer = window.setInterval(() => {
      void Promise.all([
        request<ApiResult<{ tasks: CoworkTask[] }>>(`/api/cowork/tasks?conversationId=${encodeURIComponent(selectedConversationId)}`),
        request<ApiResult<{ conversation: CoworkConversation; messages: CoworkMessage[] }>>(`/api/cowork/conversations/${encodeURIComponent(selectedConversationId)}`),
      ]).then(([taskPayload, thread]) => {
        setTasks(taskPayload.tasks || []);
        setMessages(thread.messages || []);
      }).catch(() => undefined);
    }, 2200);
    return () => window.clearInterval(timer);
  }, [activeTasks.length, selectedConversationId]);

  useEffect(() => {
    if (!selectedConversationId) return;
    window.requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }));
  }, [messages.length, selectedConversationId]);

  const sendMessage = async () => {
    const text = draft.trim();
    if (!text || !selectedConversationId || sending) return;
    setSending(true);
    setError(null);
    setDraft("");
    const optimistic: CoworkMessage = {
      id: `optimistic-${Date.now()}`, author: "user", botId: null, botName: null, text, at: new Date().toISOString(), addressed: selectedConversation?.botIds || [],
    };
    setMessages((current) => [...current, optimistic]);
    try {
      const payload = await request<ApiResult<{ messages: CoworkMessage[]; tasks: CoworkTask[] }>>(`/api/cowork/conversations/${encodeURIComponent(selectedConversationId)}/messages`, {
        method: "POST", body: JSON.stringify({ text }),
      });
      setMessages(payload.messages || []);
      setTasks(payload.tasks || []);
      await refreshIndex();
    } catch (cause) {
      setMessages((current) => current.filter((message) => message.id !== optimistic.id));
      setDraft(text);
      setError(cause instanceof Error ? cause.message : "The bot couldn't reply.");
    } finally {
      setSending(false);
    }
  };

  const createBot = async () => {
    if (!botName.trim() || !botRole.trim()) return;
    setError(null);
    try {
      const payload = await request<ApiResult<{ bot: CoworkBot }>>("/api/bots", {
        method: "POST",
        body: JSON.stringify({ name: botName.trim(), role: botRole.trim(), instructions: botInstructions.trim(), avatar: "🤖" }),
      });
      setBots((current) => [payload.bot, ...current.filter((item) => item.id !== payload.bot.id)]);
      setBotName("");
      setBotRole("Assistant");
      setBotInstructions("");
      setShowCreateBot(false);
      setNewThreadBotIds([payload.bot.id]);
      setShowNewConversation(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't create that bot.");
    }
  };

  const taskOperation = async (taskId: string, operation: "approve" | "reject" | "pause" | "resume" | "stop" | "retry") => {
    try {
      await request(`/api/cowork/tasks/${encodeURIComponent(taskId)}/${operation}`, { method: "POST", body: "{}" });
      if (selectedConversationId) {
        const payload = await request<ApiResult<{ tasks: CoworkTask[] }>>(`/api/cowork/tasks?conversationId=${encodeURIComponent(selectedConversationId)}`);
        setTasks(payload.tasks || []);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That task action failed.");
    }
  };

  const botForId = (id: string) => bots.find((bot) => bot.id === id);
  const isUser = (message: CoworkMessage) => message.author === "user";
  const isSystem = (message: CoworkMessage) => message.author === "system";

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-[#FCFCFD] text-[#15171C]">
      <div className="flex h-[58px] shrink-0 items-center justify-between border-b border-black/[0.055] px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-[11px] bg-[#F1F3F6] text-[#353942]"><BotIcon size={17} strokeWidth={1.8} /></div>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold tracking-[-0.02em]">Bots</div>
            <div className="text-[10.5px] text-[#858A93]">Your Clyra team · shared conversations and task history</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setShowNewConversation(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-[#5B6069] transition hover:bg-black/[0.045]"><Users size={14} /> Group chat</button>
          <button onClick={() => setShowCreateBot(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#1E6FFF] px-3 text-[11px] font-medium text-white transition hover:bg-[#0B59E8]"><Plus size={14} /> New bot</button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[258px] shrink-0 flex-col border-r border-black/[0.055] bg-[#FAFAFB]">
          <div className="px-3 pb-2 pt-4">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9A9EA6]" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a conversation" className="h-8 w-full rounded-[9px] border-0 bg-[#F0F1F3] pl-8 pr-3 text-[11px] text-[#252830] outline-none placeholder:text-[#9A9EA6] focus:ring-1 focus:ring-[#1E6FFF]/30" />
            </div>
          </div>
          <div className="flex items-center justify-between px-4 pb-2 pt-3">
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-[#9297A0]">Your bots</span>
            <span className="text-[10px] tabular-nums text-[#A2A6AE]">{bots.length}</span>
          </div>
          <div className="space-y-0.5 px-2">
            {bots.map((bot) => (
              <button key={bot.id} onClick={() => void createConversation([bot.id])} className="group flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition hover:bg-black/[0.04]">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white text-[15px] shadow-[inset_0_0_0_1px_rgba(0,0,0,.055)]">{bot.avatar}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-medium text-[#30343C]">{bot.name}</span>
                  <span className="block truncate text-[10px] text-[#9297A0]">{bot.role}</span>
                </span>
                <span className={`h-1.5 w-1.5 rounded-full ${bot.status === "error" ? "bg-[#CC5B52]" : bot.status === "thinking" || bot.status === "coding" || bot.status === "browsing" ? "bg-[#1E6FFF]" : "bg-[#43A47B]"}`} />
              </button>
            ))}
            {!bots.length && !loading ? <div className="px-3 py-5 text-[11px] text-[#9297A0]">Your bots will appear here.</div> : null}
          </div>
          <div className="mx-4 my-3 h-px bg-black/[0.055]" />
          <div className="flex items-center justify-between px-4 pb-2">
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-[#9297A0]">Conversations</span>
            <button onClick={() => setShowNewConversation(true)} className="rounded-md p-1 text-[#90959D] transition hover:bg-black/[0.05] hover:text-[#3B4048]" aria-label="New bot conversation"><Plus size={13} /></button>
          </div>
          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
            {filteredConversations.map((thread) => (
              <button key={thread.id} onClick={() => void openConversation(thread.id)} className={`flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left transition ${thread.id === selectedConversationId ? "bg-white shadow-[inset_0_0_0_1px_rgba(16,18,24,.07)]" : "hover:bg-black/[0.035]"}`}>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-[#F0F2F5] text-[#626873]">{thread.isGroup ? <Users size={13} /> : <MessageCircle size={13} />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-medium text-[#333740]">{thread.title}</span>
                  <span className="block truncate text-[9.5px] text-[#9297A0]">{thread.lastMessage || "No messages yet"}</span>
                </span>
                <span className="shrink-0 text-[9px] text-[#A2A6AE]">{shortTime(thread.lastMessageAt)}</span>
              </button>
            ))}
            {!filteredConversations.length && !loading ? <div className="px-3 py-4 text-[10.5px] text-[#9A9EA6]">No conversations yet.</div> : null}
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col bg-[#FCFCFD]">
          {selectedConversation ? (
            <>
              <div className="flex h-[58px] shrink-0 items-center justify-between border-b border-black/[0.055] px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex -space-x-2">
                    {selectedBots.slice(0, 3).map((bot) => <span key={bot.id} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#FCFCFD] bg-white text-[14px] shadow-[0_0_0_1px_rgba(0,0,0,.05)]">{bot.avatar}</span>)}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold tracking-[-0.015em]">{selectedConversation.title}</div>
                    <div className="truncate text-[10px] text-[#9297A0]">{selectedConversation.isGroup ? `Group · ${selectedBots.map((bot) => bot.name).join(", ")}` : selectedBots[0]?.role || "Bot conversation"}</div>
                  </div>
                </div>
                <button onClick={() => setTaskPanelOpen((open) => !open)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[10.5px] text-[#68707A] transition hover:bg-black/[0.04]"><Clock3 size={13} /> {tasks.length} tasks <ChevronDown size={12} className={taskPanelOpen ? "rotate-180 transition" : "transition"} /></button>
              </div>

              <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                <div className="mx-auto flex max-w-[820px] flex-col gap-4">
                  {messages.map((message) => (
                    <div key={message.id} className={`flex ${isUser(message) ? "justify-end" : "justify-start"}`}>
                      {isSystem(message) ? (
                        <div className="w-full py-1 text-center text-[10px] text-[#A0A4AB]">{message.text}</div>
                      ) : isUser(message) ? (
                        <div className="max-w-[78%] rounded-[17px] rounded-br-[6px] bg-[#EDF3FF] px-4 py-3 text-[12px] leading-[1.65] text-[#273447] whitespace-pre-wrap">{message.text}</div>
                      ) : (
                        <div className="flex max-w-[84%] items-start gap-2.5">
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-white text-[14px] shadow-[inset_0_0_0_1px_rgba(0,0,0,.055)]">{botForId(message.botId || "")?.avatar || "🤖"}</span>
                          <div className="min-w-0">
                            <div className="mb-1 text-[10px] font-semibold text-[#666C76]">{message.botName || botForId(message.botId || "")?.name || "Bot"} <span className="ml-1 font-normal text-[#A1A5AC]">{shortTime(message.at)}</span></div>
                            <div className="whitespace-pre-wrap text-[12px] leading-[1.72] text-[#343943]">{message.text}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {sending ? <div className="flex items-center gap-2 py-1 text-[10.5px] text-[#9297A0]"><Loader2 size={13} className="animate-spin" /> Clyra's bots are responding…</div> : null}
                  {!messages.length ? <div className="py-12 text-center text-[11px] text-[#9CA1A9]">Send a task or question to start this conversation.</div> : null}
                </div>
              </div>

              <AnimatePresence initial={false}>
                {taskPanelOpen ? (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="max-h-[220px] shrink-0 overflow-y-auto border-t border-black/[0.055] bg-[#FAFAFB] px-6 py-3">
                    <div className="mx-auto max-w-[820px] space-y-2">
                      {[...activeTasks, ...completedTasks].map((task) => (
                        <div key={task.id} className="rounded-[10px] bg-white px-3 py-2 shadow-[inset_0_0_0_1px_rgba(0,0,0,.055)]">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate text-[10.5px] font-medium text-[#414650]">{task.title}</span>
                            <span className="text-[9px] text-[#9398A1]">{taskStatusLabel(task.state)}</span>
                          </div>
                          <div className="mt-1 truncate text-[9.5px] text-[#9297A0]">{task.currentStep}</div>
                          {task.error ? <div className="mt-1 text-[9.5px] text-[#BD514B]">{task.error}</div> : null}
                          {task.state === "awaiting_approval" ? (
                            <div className="mt-2 flex gap-1.5">
                              <button onClick={() => void taskOperation(task.id, "approve")} className="rounded-full bg-[#1E6FFF] px-2.5 py-1 text-[9.5px] font-medium text-white">Approve</button>
                              <button onClick={() => void taskOperation(task.id, "reject")} className="rounded-full px-2.5 py-1 text-[9.5px] font-medium text-[#737984] hover:bg-black/[0.04]">Reject</button>
                            </div>
                          ) : null}
                          {["paused", "failed", "blocked"].includes(task.state) ? <button onClick={() => void taskOperation(task.id, task.state === "paused" ? "resume" : "retry")} className="mt-2 rounded-full px-2.5 py-1 text-[9.5px] font-medium text-[#1E6FFF] hover:bg-[#1E6FFF]/[0.06]">{task.state === "paused" ? "Resume task" : "Retry task"}</button> : null}
                          {["planned", "running"].includes(task.state) ? (
                            <div className="mt-2 flex gap-1">
                              <button onClick={() => void taskOperation(task.id, "pause")} className="rounded-full px-2.5 py-1 text-[9.5px] font-medium text-[#737984] hover:bg-black/[0.04]">Pause</button>
                              <button onClick={() => void taskOperation(task.id, "stop")} className="rounded-full px-2.5 py-1 text-[9.5px] font-medium text-[#B64D47] hover:bg-[#B64D47]/[0.06]">Stop</button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                      {!tasks.length ? <div className="text-[10px] text-[#9CA1A9]">Task history will appear here.</div> : null}
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <div className="shrink-0 border-t border-black/[0.055] px-6 py-4">
                <div className="mx-auto flex max-w-[820px] items-end gap-2 rounded-[19px] bg-white p-2.5 shadow-[0_1px_2px_rgba(16,18,24,.04),0_8px_24px_-18px_rgba(16,18,24,.2),inset_0_0_0_1px_rgba(16,18,24,.065)]">
                  <textarea ref={messageInputRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} rows={1} placeholder={`Message ${selectedConversation.title}`} className="max-h-28 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[12px] leading-[1.5] text-[#252A32] outline-none placeholder:text-[#A1A6AE]" />
                  <button onClick={() => void sendMessage()} disabled={!draft.trim() || sending} aria-label="Send message" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1E6FFF] text-white transition hover:bg-[#0B59E8] disabled:cursor-not-allowed disabled:opacity-35">{sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}</button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[16px] bg-[#F0F2F5] text-[#525863]"><BotIcon size={21} /></div>
              <div className="text-[15px] font-semibold tracking-[-0.025em] text-[#252A32]">A team that gets things done</div>
              <div className="mt-2 max-w-[340px] text-[11.5px] leading-[1.6] text-[#8B9099]">Message one bot or bring a few together. Their task activity and conversation history stay in sync here.</div>
              <button onClick={() => setShowNewConversation(true)} className="mt-5 inline-flex h-9 items-center gap-2 rounded-full bg-[#1E6FFF] px-4 text-[11px] font-medium text-white hover:bg-[#0B59E8]"><Plus size={14} /> Start a conversation</button>
            </div>
          )}
        </main>
      </div>

      {error ? <div className="absolute bottom-5 left-1/2 z-20 -translate-x-1/2 rounded-full bg-[#2A2D33] px-4 py-2 text-[10.5px] text-white shadow-lg">{error}</div> : null}
      <AnimatePresence>
        {showCreateBot || showNewConversation ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-30 flex items-center justify-center bg-black/20 p-6 backdrop-blur-[2px]">
            <motion.div initial={{ opacity: 0, y: 8, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 5, scale: 0.99 }} className="w-full max-w-[410px] rounded-[20px] bg-white p-5 shadow-[0_24px_70px_-20px_rgba(0,0,0,.3)]">
              <div className="flex items-center justify-between">
                <div className="text-[13px] font-semibold text-[#252A32]">{showCreateBot ? "Create a bot" : "New conversation"}</div>
                <button onClick={() => { setShowCreateBot(false); setShowNewConversation(false); }} className="rounded-full p-1.5 text-[#9297A0] hover:bg-black/[0.045]"><X size={15} /></button>
              </div>
              {showCreateBot ? (
                <div className="mt-4 space-y-3">
                  <label className="block text-[10px] font-medium text-[#737984]">Name<input value={botName} onChange={(event) => setBotName(event.target.value)} placeholder="e.g. Product Designer" className="mt-1.5 h-9 w-full rounded-[9px] bg-[#F3F4F6] px-3 text-[11px] text-[#252A32] outline-none focus:ring-1 focus:ring-[#1E6FFF]/35" /></label>
                  <label className="block text-[10px] font-medium text-[#737984]">Role<input value={botRole} onChange={(event) => setBotRole(event.target.value)} placeholder="e.g. UI designer" className="mt-1.5 h-9 w-full rounded-[9px] bg-[#F3F4F6] px-3 text-[11px] text-[#252A32] outline-none focus:ring-1 focus:ring-[#1E6FFF]/35" /></label>
                  <label className="block text-[10px] font-medium text-[#737984]">Instructions<textarea value={botInstructions} onChange={(event) => setBotInstructions(event.target.value)} rows={4} placeholder="Describe the bot's responsibilities…" className="mt-1.5 w-full resize-y rounded-[9px] bg-[#F3F4F6] px-3 py-2 text-[11px] leading-[1.5] text-[#252A32] outline-none focus:ring-1 focus:ring-[#1E6FFF]/35" /></label>
                  <div className="flex justify-end"><button onClick={() => void createBot()} disabled={!botName.trim() || !botRole.trim()} className="rounded-full bg-[#1E6FFF] px-4 py-2 text-[10.5px] font-medium text-white disabled:opacity-40">Create bot</button></div>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  <div className="text-[10px] text-[#8B9099]">Choose one bot for a direct thread, or several for a group.</div>
                  <div className="max-h-[240px] space-y-1 overflow-y-auto">
                    {bots.map((bot) => {
                      const active = newThreadBotIds.includes(bot.id);
                      return <button key={bot.id} onClick={() => setNewThreadBotIds((current) => active ? current.filter((id) => id !== bot.id) : [...current, bot.id])} className={`flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left ${active ? "bg-[#EDF3FF]" : "hover:bg-black/[0.035]"}`}><span className="text-[16px]">{bot.avatar}</span><span className="min-w-0 flex-1"><span className="block text-[11px] font-medium text-[#323740]">{bot.name}</span><span className="block text-[9.5px] text-[#989DA5]">{bot.role}</span></span>{active ? <Check size={14} className="text-[#1E6FFF]" /> : null}</button>;
                    })}
                  </div>
                  {newThreadBotIds.length > 1 ? <input value={newThreadTitle} onChange={(event) => setNewThreadTitle(event.target.value)} placeholder="Group name (optional)" className="h-9 w-full rounded-[9px] bg-[#F3F4F6] px-3 text-[11px] outline-none" /> : null}
                  <div className="flex justify-end"><button onClick={() => void createConversation(newThreadBotIds, newThreadTitle)} disabled={!newThreadBotIds.length} className="rounded-full bg-[#1E6FFF] px-4 py-2 text-[10.5px] font-medium text-white disabled:opacity-40">Open conversation</button></div>
                </div>
              )}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
