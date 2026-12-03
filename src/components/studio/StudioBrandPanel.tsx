import { useCallback, useState } from "react";
import { Check, Palette, Plus, Trash2, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { studioApi } from "../../lib/studio/client";
import { STUDIO_FONT_CHOICES, type StudioBrandKit } from "../../lib/studio/types";

interface StudioBrandPanelProps {
  projectId: string;
  kits: StudioBrandKit[];
  onKitsChanged: () => void;
  onToast: (message: string) => void;
}

interface KitDraft {
  id?: string;
  name: string;
  colors: { primary: string; secondary: string; background: string; text: string; accent: string };
  fonts: { headings: string; body: string };
  logoText: string;
}

const emptyDraft = (): KitDraft => ({
  name: "",
  colors: { primary: "#1E6FFF", secondary: "#0F1220", background: "#FFFFFF", text: "#1C1C1E", accent: "#1E6FFF" },
  fonts: { headings: "Inter", body: "Inter" },
  logoText: "",
});

export function StudioBrandPanel({ projectId, kits, onKitsChanged, onToast }: StudioBrandPanelProps) {
  const reduceMotion = useReducedMotion();
  const [draft, setDraft] = useState<KitDraft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const applyKit = useCallback(
    async (kit: StudioBrandKit) => {
      if (busy) return;
      setBusy(kit.id);
      try {
        await studioApi.applyBrand(projectId, kit.id);
        onToast(`Applied “${kit.name}” to the design.`);
      } catch (error) {
        onToast(error instanceof Error ? error.message : "The brand kit could not be applied.");
      } finally {
        setBusy(null);
      }
    },
    [busy, onToast, projectId],
  );

  const deleteKit = useCallback(
    async (kit: StudioBrandKit) => {
      if (busy) return;
      setBusy(kit.id);
      try {
        await studioApi.deleteBrandKit(kit.id);
        onKitsChanged();
      } catch {
        onToast("The brand kit could not be removed.");
      } finally {
        setBusy(null);
      }
    },
    [busy, onKitsChanged, onToast],
  );

  const saveDraft = async () => {
    if (!draft || saving) return;
    if (!draft.name.trim()) {
      onToast("Give the brand kit a name.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: draft.name,
        colors: draft.colors,
        fonts: draft.fonts,
        logoText: draft.logoText || undefined,
      };
      if (draft.id) await studioApi.updateBrandKit({ ...payload, id: draft.id });
      else await studioApi.saveBrandKit(payload);
      setDraft(null);
      onKitsChanged();
      onToast("Brand kit saved.");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "The brand kit could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const editKit = (kit: StudioBrandKit) => {
    setDraft({
      id: kit.id,
      name: kit.name,
      colors: { ...kit.colors, accent: kit.colors.accent ?? kit.colors.primary },
      fonts: kit.fonts,
      logoText: kit.logoText ?? "",
    });
  };

  return (
    <>
      <div className="studio-panel__head">
        <h2>Brand kit</h2>
        <button type="button" className="studio-icon-btn" onClick={() => setDraft(emptyDraft())} aria-label="New brand kit">
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="studio-panel__body">
        <p className="mb-3 text-[11.5px] leading-relaxed text-[var(--clyra-text-tertiary,#929292)]">
          Apply a kit to recolour and re-type any design while keeping its composition.
        </p>
        {kits.length === 0 && !draft ? (
          <div className="studio-empty" style={{ padding: 28 }}>
            <Palette className="h-5 w-5" />
            <span>No brand kits yet.</span>
            <button type="button" className="studio-btn" onClick={() => setDraft(emptyDraft())}>
              <Plus className="h-3.5 w-3.5" />
              Create one
            </button>
          </div>
        ) : (
          kits.map((kit) => (
            <div key={kit.id} className="studio-brand-kit">
              <div className="studio-brand-kit__head">
                <span className="studio-brand-kit__name" title={kit.name}>
                  {kit.name}
                </span>
                <span className="flex items-center gap-0.5">
                  <button type="button" className="studio-icon-btn" onClick={() => editKit(kit)} aria-label={`Edit ${kit.name}`}>
                    <span className="text-[10.5px] font-semibold">Aa</span>
                  </button>
                  <button type="button" className="studio-icon-btn" onClick={() => void deleteKit(kit)} aria-label={`Delete ${kit.name}`} disabled={busy !== null}>
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              </div>
              <div className="studio-brand-kit__swatches">
                {[kit.colors.primary, kit.colors.secondary, kit.colors.background, kit.colors.text].map((color, index) => (
                  <span key={index} className="studio-brand-kit__swatch" style={{ background: color }} title={color} />
                ))}
              </div>
              <div className="studio-brand-kit__actions">
                <button type="button" className="studio-btn" onClick={() => void applyKit(kit)} disabled={busy !== null}>
                  {busy === kit.id ? (
                    <span className="h-3 w-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  Apply to design
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <AnimatePresence>
        {draft ? (
          <div className="studio-dialog">
            <motion.div
              className="studio-scrim"
              onClick={() => setDraft(null)}
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              aria-hidden="true"
            />
            <motion.div
              className="studio-dialog__card"
              role="dialog"
              aria-modal="true"
              aria-label="Brand kit"
              initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.99 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="studio-dialog__head">
                <h2>{draft.id ? "Edit brand kit" : "New brand kit"}</h2>
                <button type="button" className="studio-icon-btn" onClick={() => setDraft(null)} aria-label="Close">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="studio-field">
                <label htmlFor="kit-name">Name</label>
                <input
                  id="kit-name"
                  className="studio-input"
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder="My brand"
                  maxLength={80}
                />
              </div>
              <div className="studio-field">
                <label>Colours</label>
                {(
                  [
                    ["primary", "Primary"],
                    ["secondary", "Secondary"],
                    ["background", "Background"],
                    ["text", "Text"],
                    ["accent", "Accent"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="studio-color-row">
                    <input
                      type="color"
                      value={normaliseHex(draft.colors[key])}
                      onChange={(event) =>
                        setDraft({ ...draft, colors: { ...draft.colors, [key]: event.target.value } })
                      }
                      aria-label={`${label} colour`}
                    />
                    <label>{label}</label>
                  </div>
                ))}
              </div>
              <div className="studio-field">
                <label>Typography</label>
                <div className="flex flex-col gap-2">
                  <select
                    className="studio-select"
                    value={draft.fonts.headings}
                    onChange={(event) => setDraft({ ...draft, fonts: { ...draft.fonts, headings: event.target.value } })}
                    aria-label="Heading font"
                  >
                    {STUDIO_FONT_CHOICES.map((font) => (
                      <option key={font} value={font}>
                        {font}
                      </option>
                    ))}
                  </select>
                  <select
                    className="studio-select"
                    value={draft.fonts.body}
                    onChange={(event) => setDraft({ ...draft, fonts: { ...draft.fonts, body: event.target.value } })}
                    aria-label="Body font"
                  >
                    {STUDIO_FONT_CHOICES.map((font) => (
                      <option key={font} value={font}>
                        {font}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="studio-field">
                <label htmlFor="kit-logo">Logo text (optional)</label>
                <input
                  id="kit-logo"
                  className="studio-input"
                  value={draft.logoText}
                  onChange={(event) => setDraft({ ...draft, logoText: event.target.value })}
                  placeholder="Clyra"
                  maxLength={60}
                />
              </div>
              <div className="studio-dialog__actions">
                <button type="button" className="studio-btn" onClick={() => setDraft(null)}>
                  Cancel
                </button>
                <button type="button" className="studio-btn studio-btn--primary" onClick={() => void saveDraft()} disabled={saving}>
                  {saving ? "Saving…" : "Save kit"}
                </button>
              </div>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function normaliseHex(hex: string): string {
  const cleaned = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(cleaned)) return `#${cleaned}`;
  if (/^[0-9a-f]{3}$/i.test(cleaned)) return `#${cleaned.split("").map((c) => c + c).join("")}`;
  return "#1E6FFF";
}
