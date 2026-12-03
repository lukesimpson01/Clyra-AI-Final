import { useMemo, useState } from "react";
import { Plus, Search, Settings2, Square } from "lucide-react";
import type { ClientBot } from "./types";

const STATUS_TEXT: Record<string, string> = {
  available: "Available",
  working: "Working",
  waiting: "Waiting",
  needs_approval: "Needs approval",
  completed: "Completed",
  failed: "Failed",
  offline: "Offline",
};

function Monogram({ name, tint }: { name: string; tint: ClientBot["tint"] }) {
  const letter = (name || "?").trim().charAt(0).toUpperCase() || "?";
  return <span className={`clyra-bots-mono clyra-bots-mono--${tint}`} aria-hidden>{letter}</span>;
}

export function BotsSidebar({ bots, activeBotId, taskLabels, onSelect, onCreate, onSettings, onStopTeam }: {
  bots: ClientBot[];
  activeBotId: string;
  taskLabels: Record<string, string>;
  onSelect: (botId: string) => void;
  onCreate: () => void;
  onSettings: () => void;
  onStopTeam: () => void;
}) {
  const [query, setQuery] = useState("");
  const chief = bots.find((bot) => bot.chiefOfStaff);
  const team = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rest = bots.filter((bot) => bot !== chief);
    if (!needle) return rest;
    return rest.filter((bot) =>
      bot.name.toLowerCase().includes(needle) || bot.role.toLowerCase().includes(needle),
    );
  }, [bots, chief, query]);
  const anyoneBusy = bots.some((bot) => bot.status === "working" || bot.status === "waiting" || bot.status === "needs_approval");

  return (
    <aside className="clyra-bots-sidebar" aria-label="Team roster">
      <div className="clyra-bots-sidebar__head">
        <span className="clyra-bots-sidebar__title">Clyra Bots</span>
        <div className="clyra-bots-sidebar__actions">
          {anyoneBusy ? (
            <button type="button" className="clyra-bots-iconbtn" onClick={onStopTeam} title="Stop the whole team" aria-label="Stop the whole team">
              <Square className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button type="button" className="clyra-bots-iconbtn" onClick={onSettings} title="Team settings" aria-label="Team settings">
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="clyra-bots-sidebar__search">
        <Search className="h-3.5 w-3.5" aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search bots"
          aria-label="Search bots"
        />
      </div>

      <nav className="clyra-bots-sidebar__list" aria-label="Bots">
        {chief ? (
          <button
            type="button"
            className={`clyra-bots-bot-row${activeBotId === chief.id ? " is-active" : ""}`}
            onClick={() => onSelect(chief.id)}
            aria-current={activeBotId === chief.id ? "true" : undefined}
          >
            <Monogram name={chief.name} tint={chief.tint} />
            <span className="clyra-bots-bot-row__body">
              <span className="clyra-bots-bot-row__name">{chief.name}</span>
              <span className="clyra-bots-bot-row__role">{chief.role}</span>
            </span>
            <span className={`clyra-bots-status clyra-bots-status--${chief.status ?? "available"}`} aria-label={STATUS_TEXT[chief.status ?? "available"]} />
          </button>
        ) : null}

        <div className="clyra-bots-sidebar__section">Your team</div>
        {team.length === 0 ? (
          <p className="clyra-bots-sidebar__empty">No bots match “{query}”.</p>
        ) : (
          team.map((bot) => (
            <button
              key={bot.id}
              type="button"
              className={`clyra-bots-bot-row${activeBotId === bot.id ? " is-active" : ""}`}
              onClick={() => onSelect(bot.id)}
              aria-current={activeBotId === bot.id ? "true" : undefined}
            >
              <Monogram name={bot.name} tint={bot.tint} />
              <span className="clyra-bots-bot-row__body">
                <span className="clyra-bots-bot-row__name">{bot.name}</span>
                <span className="clyra-bots-bot-row__role">
                  {taskLabels[bot.id] && (bot.status === "working" || bot.status === "waiting" || bot.status === "needs_approval")
                    ? taskLabels[bot.id].slice(0, 44)
                    : bot.role}
                </span>
              </span>
              <span className={`clyra-bots-status clyra-bots-status--${bot.status ?? "available"}`} aria-label={STATUS_TEXT[bot.status ?? "available"]} />
            </button>
          ))
        )}

        <button type="button" className="clyra-bots-sidebar__create" onClick={onCreate}>
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Create bot
        </button>
      </nav>
    </aside>
  );
}
