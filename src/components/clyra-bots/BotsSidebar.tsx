import { useMemo, useState } from "react";
import { MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { BotBloub } from "./BotBloub";
import type { ClientBot, ClientThread } from "./types";

const STATUS_TEXT: Record<string, string> = {
  available: "Available",
  working: "Working",
  waiting: "Waiting",
  needs_approval: "Needs your input",
  completed: "Completed",
  failed: "Failed",
  offline: "Offline",
};

/** A lightweight hover menu (rename / edit / delete) for a chat row. */
function RowMenu({ onRename, onEdit, onDelete }: {
  onRename: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="clyra-bots-rowmenu" onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className="clyra-bots-rowmenu__trigger"
        aria-label="More actions"
        onClick={(event) => { event.stopPropagation(); setOpen((value) => !value); }}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open ? (
        <div className="clyra-bots-rowmenu__pop" role="menu">
          <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setOpen(false); onRename(); }}>
            <Pencil className="h-3.5 w-3.5" /> Rename
          </button>
          <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setOpen(false); onEdit(); }}>
            <Pencil className="h-3.5 w-3.5" /> Edit bot
          </button>
          <button type="button" role="menuitem" className="is-danger" onClick={(event) => { event.stopPropagation(); setOpen(false); onDelete(); }}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function BotsSidebar({ bots, chats, activeChatId, activeBotId, taskLabels, unreadBotIds, onSelectBot, onSelectChat, onNewChat, onCreateBot, onRenameChat, onEditBot, onDeleteChat }: {
  bots: ClientBot[];
  chats: Array<ClientThread & { bot: ClientBot }>;
  activeChatId: string | null;
  activeBotId: string | null;
  taskLabels: Record<string, string>;
  unreadBotIds: Set<string>;
  onSelectBot: (botId: string) => void;
  onSelectChat: (threadId: string) => void;
  onNewChat: () => void;
  onCreateBot: () => void;
  onRenameChat: (thread: ClientThread) => void;
  onEditBot: (bot: ClientBot) => void;
  onDeleteChat: (thread: ClientThread) => void;
}) {
  const [query, setQuery] = useState("");
  const chief = bots.find((bot) => bot.chiefOfStaff);
  const team = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rest = bots.filter((bot) => bot !== chief);
    if (!needle) return rest;
    return rest.filter((bot) => bot.name.toLowerCase().includes(needle) || bot.role.toLowerCase().includes(needle));
  }, [bots, chief, query]);
  const filteredChats = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return chats;
    return chats.filter((chat) => chat.title.toLowerCase().includes(needle) || chat.bot.name.toLowerCase().includes(needle));
  }, [chats, query]);

  const statusOf = (bot: ClientBot) => bot.status ?? "available";

  return (
    <aside className="clyra-bots-sidebar" aria-label="Team roster">
      <div className="clyra-bots-sidebar__head">
        <span className="clyra-bots-sidebar__title">Clyra Bots</span>
        <button type="button" className="clyra-bots-iconbtn clyra-bots-iconbtn--primary" onClick={onNewChat} title="New chat" aria-label="New chat">
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <div className="clyra-bots-sidebar__search">
        <Search className="h-3.5 w-3.5" aria-hidden />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search" />
      </div>

      <nav className="clyra-bots-sidebar__list" aria-label="Bots and chats">
        <div className="clyra-bots-sidebar__section">Your team</div>

        {chief ? (
          <button
            type="button"
            className={`clyra-bots-bot-row clyra-bots-bot-row--group${activeBotId === chief.id ? " is-active" : ""}`}
            onClick={() => onSelectBot(chief.id)}
            aria-current={activeBotId === chief.id ? "true" : undefined}
          >
            <span className="clyra-bots-bloubstack" aria-hidden>
              {bots.map((bot) => <BotBloub key={bot.id} color={bot.color} size={20} />)}
            </span>
            <span className="clyra-bots-bot-row__body">
              <span className="clyra-bots-bot-row__name">Team</span>
              <span className="clyra-bots-bot-row__role">Everyone</span>
            </span>
            <StatusDot status={statusOf(chief)} />
          </button>
        ) : null}

        {team.map((bot) => {
          const unread = unreadBotIds.has(bot.id);
          const needsInput = bot.status === "needs_approval";
          return (
            <button
              key={bot.id}
              type="button"
              className={`clyra-bots-bot-row${activeBotId === bot.id ? " is-active" : ""}`}
              onClick={() => onSelectBot(bot.id)}
              aria-current={activeBotId === bot.id ? "true" : undefined}
            >
              <BotBloub color={bot.color} size={28} thinking={bot.status === "working"} />
              <span className="clyra-bots-bot-row__body">
                <span className="clyra-bots-bot-row__name">{bot.name}</span>
                <span className="clyra-bots-bot-row__role">
                  {taskLabels[bot.id] && (bot.status === "working" || bot.status === "waiting")
                    ? taskLabels[bot.id].slice(0, 40)
                    : bot.role}
                </span>
              </span>
              <span className={`clyra-bots-dot${unread ? " is-unread" : ""}${needsInput ? " is-input" : ""}`} aria-label={STATUS_TEXT[statusOf(bot)]} />
            </button>
          );
        })}

        <div className="clyra-bots-sidebar__section">Chats</div>
        {filteredChats.length === 0 ? (
          <p className="clyra-bots-sidebar__empty">No chats yet.</p>
        ) : (
          filteredChats.map((chat) => (
            <div
              key={chat.id}
              role="button"
              tabIndex={0}
              className={`clyra-bots-chat-row${activeChatId === chat.id ? " is-active" : ""}`}
              onClick={() => onSelectChat(chat.id)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelectChat(chat.id); } }}
              aria-current={activeChatId === chat.id ? "true" : undefined}
            >
              <BotBloub color={chat.bot.color} size={26} />
              <span className="clyra-bots-chat-row__body">
                <span className="clyra-bots-chat-row__title">{chat.title || "New conversation"}</span>
                <span className="clyra-bots-chat-row__meta">{chat.bot.name}</span>
              </span>
              <RowMenu
                onRename={() => onRenameChat(chat)}
                onEdit={() => onEditBot(chat.bot)}
                onDelete={() => onDeleteChat(chat)}
              />
            </div>
          ))
        )}

        <button type="button" className="clyra-bots-sidebar__create" onClick={onCreateBot}>
          <Plus className="h-3.5 w-3.5" aria-hidden /> Create bot
        </button>
      </nav>
    </aside>
  );
}

function StatusDot({ status }: { status: string }) {
  const className = `clyra-bots-status clyra-bots-status--${status}`;
  return <span className={className} aria-label={STATUS_TEXT[status] ?? status} />;
}
