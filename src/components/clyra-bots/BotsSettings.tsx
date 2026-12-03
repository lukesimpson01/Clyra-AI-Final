import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { AI_DURATION, AI_EASE } from "../chat/assistant/motion";
import { botsApi } from "./api";
import type { BotTint, BotsStatePayload, ClientBot, ClientProvider, ClientToolDef } from "./types";

const TINTS: Array<{ id: BotTint; label: string }> = [
  { id: "slate", label: "Slate" },
  { id: "blue", label: "Blue" },
  { id: "green", label: "Green" },
  { id: "amber", label: "Amber" },
  { id: "violet", label: "Violet" },
];

const TOOL_CHOICES = [
  { id: "chat", label: "Chat" },
  { id: "browser", label: "Browser" },
  { id: "vibe", label: "Vibe Coder" },
  { id: "study", label: "Study" },
  { id: "notes", label: "Notes" },
  { id: "maps", label: "Maps" },
  { id: "spotify", label: "Music" },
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

function ProviderForm({ existing, builtin, onDone }: {
  existing: ClientProvider | null;
  builtin: ClientProvider | null;
  onDone: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl ?? "");
  const [modelId, setModelId] = useState(existing?.modelId ?? "");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<{ ok: boolean; models?: string[]; streaming?: boolean; toolCalls?: boolean; error?: string } | null>(null);

  const runTest = async () => {
    setBusy(true);
    setTest(null);
    try {
      const result = await botsApi.testProvider({ baseUrl, ...(apiKey ? { apiKey } : {}) });
      setTest(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test failed.");
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await botsApi.saveProvider({
        ...(existing ? { id: existing.id } : {}),
        name,
        baseUrl,
        modelId,
        ...(apiKey ? { apiKey } : {}),
        enabled: true,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="clyra-bots-form">
      <h3>{existing ? "Edit provider" : "Add your own model API"}</h3>
      {builtin ? (
        <p className="clyra-bots-form__note">
          The built-in provider (<strong>{builtin.name}</strong>, {builtin.modelId}) uses Clyra's existing model
          configuration. Add a custom OpenAI-compatible endpoint below to use your own key.
        </p>
      ) : null}
      <Field label="Provider name">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="My model API" />
      </Field>
      <Field label="API base URL" hint="OpenAI-compatible endpoint, e.g. https://api.example.com/v1">
        <input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" />
      </Field>
      <Field label="Model ID" hint="One model from this provider's catalogue, or any ID it accepts">
        <input value={modelId} onChange={(event) => setModelId(event.target.value)} placeholder="e.g. my-model-name" />
      </Field>
      <Field
        label={existing?.hasKey ? "API key (stored — enter a new one to replace)" : "API key"}
        hint="Stored server-side and encrypted at rest. It is never shown again or sent to the browser."
      >
        <input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={existing?.hasKey ? "••••••••••••" : "sk-…"} autoComplete="off" />
      </Field>
      {test ? (
        <div className={`clyra-bots-form__test${test.ok ? " is-ok" : " is-bad"}`} role="status">
          {test.ok ? (
            <>
              <Check aria-hidden /> Connected{test.toolCalls ? " · tool calling verified" : " · no tool calling detected"}
              {test.streaming !== undefined ? (test.streaming ? " · streaming ok" : " · no streaming") : ""}
              {test.models?.length ? <span className="clyra-bots-form__models">{test.models.slice(0, 5).join(", ")}{test.models.length > 5 ? "…" : ""}</span> : null}
            </>
          ) : (
            <>{test.error ?? "The endpoint could not be reached."}</>
          )}
        </div>
      ) : null}
      {error ? <p className="clyra-bots-form__error" role="alert">{error}</p> : null}
      <div className="clyra-bots-form__actions">
        <button type="button" onClick={() => void runTest()} disabled={busy || !baseUrl}>
          {busy ? "Testing…" : "Test connection"}
        </button>
        <button type="button" className="is-primary" onClick={() => void save()} disabled={busy || !baseUrl}>
          {existing ? "Save changes" : "Add provider"}
        </button>
      </div>
    </div>
  );
}

function BotForm({ bot, providers, tools, onDone }: {
  bot: ClientBot | null;
  providers: BotsStatePayload["providers"];
  tools: ClientToolDef[];
  onDone: () => void;
}) {
  const [name, setName] = useState(bot?.name ?? "");
  const [role, setRole] = useState(bot?.role ?? "");
  const [description, setDescription] = useState(bot?.description ?? "");
  const [instructions, setInstructions] = useState(bot?.instructions ?? "");
  const [providerId, setProviderId] = useState(bot?.providerId ?? "clyra-default");
  const [modelId, setModelId] = useState(bot?.modelId ?? "");
  const [homeTool, setHomeTool] = useState(bot?.homeTool ?? "chat");
  const [tint, setTint] = useState<BotTint>(bot?.tint ?? "slate");
  const [memory, setMemory] = useState(bot?.memory ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isChief = Boolean(bot?.chiefOfStaff);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload: Partial<ClientBot> = {
        name, role, description, instructions, providerId, modelId, homeTool, tint, memory,
      };
      if (bot) await botsApi.updateBot(bot.id, payload);
      else await botsApi.createBot(payload);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the bot.");
    } finally {
      setBusy(false);
    }
  };

  const customProviders = providers.custom;

  return (
    <div className="clyra-bots-form">
      <h3>{bot ? `Edit ${bot.name}` : "Create a bot"}</h3>
      <div className="clyra-bots-form__grid">
        <Field label="Name">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Researcher" />
        </Field>
        <Field label="Role">
          <input value={role} onChange={(event) => setRole(event.target.value)} placeholder="Research Specialist" />
        </Field>
      </div>
      <Field label="Description" hint="One line shown in the roster">
        <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Research, competitor analysis, information gathering" />
      </Field>
      <Field label="Instructions" hint="How this bot works, thinks and reports. This is its real system prompt.">
        <textarea rows={5} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="You are Researcher. Gather sources, compare…" />
      </Field>
      <div className="clyra-bots-form__grid">
        <Field label="Model provider">
          <select value={providerId} onChange={(event) => setProviderId(event.target.value)}>
            {providers.builtin ? <option value={providers.builtin.id}>{providers.builtin.name}</option> : null}
            {customProviders.map((provider) => (
              <option key={provider.id} value={provider.id}>{provider.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Model ID" hint="Blank uses the provider default">
          <input value={modelId} onChange={(event) => setModelId(event.target.value)} placeholder="(provider default)" />
        </Field>
      </div>
      <div className="clyra-bots-form__grid">
        <Field label="Opens into" hint="Which Clyra tool its browser session starts in">
          <select value={homeTool} onChange={(event) => setHomeTool(event.target.value)}>
            {TOOL_CHOICES.map((tool) => <option key={tool.id} value={tool.id}>{tool.label}</option>)}
          </select>
        </Field>
        <Field label="Identity tint">
          <select value={tint} onChange={(event) => setTint(event.target.value as BotTint)}>
            {TINTS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Long-term memory" hint="Durable notes this bot carries between conversations">
        <textarea rows={3} value={memory} onChange={(event) => setMemory(event.target.value)} placeholder="Preferences, lessons, things this bot should always remember…" />
      </Field>
      {!isChief ? (
        <div className="clyra-bots-form__tools">
          <span className="clyra-bots-field__label">Clyra tools</span>
          <p className="clyra-bots-form__note">
            This bot has access to the full live Clyra tool catalogue ({tools.length} tools available today). Safe tools
            run automatically; privileged actions pause for your approval in the conversation.
          </p>
        </div>
      ) : (
        <p className="clyra-bots-form__note">
          Chief coordinates the team: it can delegate, consult specialists, check assignments and request rework — on
          top of the full Clyra tool catalogue.
        </p>
      )}
      {error ? <p className="clyra-bots-form__error" role="alert">{error}</p> : null}
      <div className="clyra-bots-form__actions">
        <button type="button" className="is-primary" onClick={() => void save()} disabled={busy || !name.trim()}>
          {bot ? "Save changes" : "Create bot"}
        </button>
      </div>
    </div>
  );
}

export function BotsSettings({ mode, bots, providers, tools, onClose, onChanged }: {
  mode: "providers" | "bots" | "create" | "edit";
  bots: ClientBot[];
  providers: BotsStatePayload["providers"];
  tools: ClientToolDef[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [view, setView] = useState<"providers" | "bots" | "create" | "edit">(mode);
  const [editingProvider, setEditingProvider] = useState<ClientProvider | null>(null);
  const [editingBot, setEditingBot] = useState<ClientBot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const openEditor = (event: Event) => {
      const botId = String((event as CustomEvent).detail || "");
      const bot = bots.find((candidate) => candidate.id === botId);
      if (bot) {
        setEditingBot(bot);
        setView("edit");
      }
    };
    window.addEventListener("clyra-bots-edit", openEditor);
    return () => window.removeEventListener("clyra-bots-edit", openEditor);
  }, [bots]);

  useEffect(() => {
    setView(mode);
    if (mode === "create") setEditingBot(null);
  }, [mode]);

  const finish = () => {
    onChanged();
    onClose();
  };

  const removeBot = async (bot: ClientBot) => {
    if (!window.confirm(`Remove ${bot.name}? Their conversation history is deleted too.`)) return;
    setError(null);
    try {
      await botsApi.deleteBot(bot.id);
      finish();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the bot.");
    }
  };

  const removeProvider = async (provider: ClientProvider) => {
    if (!window.confirm(`Remove the provider “${provider.name}”? Bots using it move back to the built-in provider.`)) return;
    setError(null);
    try {
      await botsApi.deleteProvider(provider.id);
      finish();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the provider.");
    }
  };

  return (
    <motion.div
      className="clyra-bots-settings"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: AI_DURATION.response, ease: AI_EASE }}
      role="dialog"
      aria-modal="true"
      aria-label="Clyra Bots settings"
      onClick={onClose}
    >
      <motion.div
        className="clyra-bots-settings__panel"
        initial={{ y: 18, opacity: 0, scale: 0.985 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 12, opacity: 0 }}
        transition={{ duration: AI_DURATION.response, ease: AI_EASE }}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="clyra-bots-settings__head">
          <h2>Clyra Bots</h2>
          <button type="button" className="clyra-bots-settings__close" onClick={onClose} aria-label="Close settings">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="clyra-bots-settings__tabs" role="tablist" aria-label="Settings sections">
          <button type="button" role="tab" aria-selected={view === "providers"} className={view === "providers" ? "is-active" : ""} onClick={() => { setView("providers"); setEditingProvider(null); }}>
            Providers
          </button>
          <button type="button" role="tab" aria-selected={view === "bots" || view === "create" || view === "edit"} className={view === "bots" || view === "create" || view === "edit" ? "is-active" : ""} onClick={() => { setView("bots"); setEditingBot(null); }}>
            Bots
          </button>
        </div>

        <div className="clyra-bots-settings__body">
          {view === "providers" ? (
            editingProvider ? (
              <ProviderForm existing={editingProvider} builtin={providers.builtin} onDone={() => { finish(); }} />
            ) : (
              <div className="clyra-bots-settings__list">
                {providers.builtin ? (
                  <div className="clyra-bots-settings__row">
                    <span className="clyra-bots-settings__row-body">
                      <strong>{providers.builtin.name}</strong>
                      <small>{providers.builtin.modelId} · Clyra's own configuration (no key needed)</small>
                    </span>
                    <span className="clyra-bots-settings__badge">Built in</span>
                  </div>
                ) : (
                  <p className="clyra-bots-settings__note">
                    No built-in model is configured. Add your own OpenAI-compatible endpoint below.
                  </p>
                )}
                {providers.custom.map((provider) => (
                  <div className="clyra-bots-settings__row" key={provider.id}>
                    <span className="clyra-bots-settings__row-body">
                      <strong>{provider.name}</strong>
                      <small>{provider.baseUrl} · {provider.modelId || "default model"}{provider.hasKey ? "" : " · no key stored"}</small>
                    </span>
                    <span className="clyra-bots-settings__actions">
                      <button type="button" onClick={() => setEditingProvider(provider)} aria-label={`Edit ${provider.name}`}><Pencil className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => void removeProvider(provider)} aria-label={`Remove ${provider.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                    </span>
                  </div>
                ))}
                <button type="button" className="clyra-bots-settings__add" onClick={() => setEditingProvider({ id: "", name: "", baseUrl: "", modelId: "", hasKey: false, protocol: "openai-compatible", enabled: true })}>
                  <Plus className="h-3.5 w-3.5" /> Add provider
                </button>
              </div>
            )
          ) : null}

          {view === "bots" ? (
            <div className="clyra-bots-settings__list">
              {bots.map((bot) => (
                <div className="clyra-bots-settings__row" key={bot.id}>
                  <span className={`clyra-bots-mono clyra-bots-mono--${bot.tint}`} aria-hidden>{bot.name.charAt(0).toUpperCase()}</span>
                  <span className="clyra-bots-settings__row-body">
                    <strong>{bot.name}{bot.chiefOfStaff && bot.name !== "Chief" ? " · Chief" : ""}</strong>
                    <small>{bot.role}{bot.homeTool ? ` · opens into ${bot.homeTool}` : ""}</small>
                  </span>
                  <span className="clyra-bots-settings__actions">
                    <button type="button" onClick={() => { setEditingBot(bot); setView("edit"); }} aria-label={`Edit ${bot.name}`}><Pencil className="h-3.5 w-3.5" /></button>
                    {!bot.chiefOfStaff ? (
                      <button type="button" onClick={() => void removeBot(bot)} aria-label={`Remove ${bot.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                    ) : null}
                  </span>
                </div>
              ))}
              <button type="button" className="clyra-bots-settings__add" onClick={() => { setEditingBot(null); setView("create"); }}>
                <Plus className="h-3.5 w-3.5" /> Create bot
              </button>
            </div>
          ) : null}

          {view === "create" || view === "edit" ? (
            <BotForm
              bot={editingBot}
              providers={providers}
              tools={tools}
              onDone={() => {
                setEditingBot(null);
                setView("bots");
                finish();
              }}
            />
          ) : null}
        </div>

        {error ? <p className="clyra-bots-settings__error" role="alert">{error}</p> : null}
      </motion.div>
    </motion.div>
  );
}
