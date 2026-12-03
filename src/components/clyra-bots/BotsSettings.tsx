import { useState } from "react";
import { motion } from "motion/react";
import { X } from "lucide-react";
import { AI_DURATION, AI_EASE } from "../chat/assistant/motion";
import { botsApi } from "./api";
import { BotBloub } from "./BotBloub";
import type { BotsStatePayload, ClientBot, ClientToolDef } from "./types";

const BLOUB_COLORS = [
  "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#ef4444",
  "#64748b", "#06b6d4", "#ec4899", "#8b5cf6", "#14b8a6",
];

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="clyra-bots-field">
      <span className="clyra-bots-field__label">{label}</span>
      {children}
      {hint ? <span className="clyra-bots-field__hint">{hint}</span> : null}
    </label>
  );
}

export function BotsSettings({ mode, bot, bots, providers, tools, onClose, onChanged }: {
  mode: "create" | "edit";
  bot: ClientBot | null;
  bots: ClientBot[];
  providers: BotsStatePayload["providers"];
  tools: ClientToolDef[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState(bot?.name ?? "");
  const [persona, setPersona] = useState(bot?.instructions ?? "");
  const [color, setColor] = useState(bot?.color ?? "#3b82f6");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (bot) {
        await botsApi.updateBot(bot.id, { name, instructions: persona, color });
      } else {
        await botsApi.createBot({ name, instructions: persona, color, role: name, description: persona.slice(0, 80) });
      }
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div className="clyra-bots-settings" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: AI_DURATION.response, ease: AI_EASE }} role="dialog" aria-modal="true" aria-label={bot ? "Edit bot" : "Create a bot"} onClick={onClose}>
      <motion.div className="clyra-bots-settings__panel clyra-bots-create" initial={{ y: 18, opacity: 0, scale: 0.985 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 12, opacity: 0 }} transition={{ duration: AI_DURATION.response, ease: AI_EASE }} onClick={(event) => event.stopPropagation()}>
        <header className="clyra-bots-settings__head">
          <h2>{bot ? `Edit ${bot.name}` : "Create a bot"}</h2>
          <button type="button" className="clyra-bots-settings__close" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </header>

        <div className="clyra-bots-settings__body">
          <div className="clyra-bots-create__preview">
            <BotBloub color={color} size={64} background="#ffffff" />
            <span className="clyra-bots-namepill">{name || "New bot"}</span>
          </div>

          <div className="clyra-bots-form">
            <Field label="Name">
              <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Researcher" autoFocus />
            </Field>
            <Field label="Persona & task" hint="Who this bot is and what it does — this is its real prompt.">
              <textarea rows={5} value={persona} onChange={(event) => setPersona(event.target.value)} placeholder="You are a researcher. Gather sources, compare…" />
            </Field>
            <Field label="Bloub colour">
              <div className="clyra-bots-swatches" role="radiogroup" aria-label="Bloub colour">
                {BLOUB_COLORS.map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    role="radio"
                    aria-checked={color === candidate}
                    className={`clyra-bots-swatch${color === candidate ? " is-active" : ""}`}
                    style={{ background: candidate }}
                    onClick={() => setColor(candidate)}
                    aria-label={candidate}
                  />
                ))}
              </div>
            </Field>
            {error ? <p className="clyra-bots-form__error" role="alert">{error}</p> : null}
            <div className="clyra-bots-form__actions">
              <button type="button" className="is-primary" onClick={() => void save()} disabled={busy || !name.trim()}>
                {bot ? "Save" : "Create bot"}
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
