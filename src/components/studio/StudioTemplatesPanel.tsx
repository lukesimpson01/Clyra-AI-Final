import { useMemo, useState } from "react";
import { ArrowUpRight, LayoutGrid, Search } from "lucide-react";
import { studioApi } from "../../lib/studio/client";
import type { StudioProjectMeta, StudioTemplateMeta } from "../../lib/studio/types";

interface StudioTemplatesPanelProps {
  templates: StudioTemplateMeta[];
  project: StudioProjectMeta;
  onApplied: (templateName: string) => void;
}

export function StudioTemplatesPanel({ templates, project, onApplied }: StudioTemplatesPanelProps) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<StudioTemplateMeta | null>(null);

  const visible = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return templates;
    return templates.filter(
      (template) =>
        template.name.toLowerCase().includes(clean) ||
        template.category.toLowerCase().includes(clean) ||
        template.tags.some((tag) => tag.includes(clean)),
    );
  }, [templates, query]);

  const apply = async (template: StudioTemplateMeta) => {
    if (busy) return;
    setBusy(template.id);
    try {
      await studioApi.applyTemplate(project.id, template.id);
      onApplied(template.name);
      setConfirming(null);
    } catch (error) {
      onApplied(`Could not apply: ${error instanceof Error ? error.message : "unknown error"}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="studio-panel__head">
        <h2>Templates</h2>
      </div>
      <div className="studio-panel__body">
        <div className="flex items-center gap-2 rounded-lg border border-[var(--clyra-border,rgba(0,0,0,0.07))] bg-[var(--clyra-surface,#fff)] px-2.5" style={{ height: 32, marginBottom: 12 }}>
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--clyra-text-tertiary,#929292)]" />
          <input
            className="w-full border-0 bg-transparent text-[12px] outline-none placeholder:text-[var(--clyra-text-tertiary,#929292)]"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search templates"
            aria-label="Search templates"
          />
        </div>
        {visible.length === 0 ? (
          <p className="text-[12px] text-[var(--clyra-text-tertiary,#929292)]">No templates match this search.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {visible.slice(0, 24).map((template) => (
              <button
                key={template.id}
                type="button"
                className="group flex items-start gap-3 rounded-[10px] border border-[var(--clyra-border,rgba(0,0,0,0.07))] bg-[var(--clyra-surface,#fff)] p-2 text-left transition-colors hover:border-[var(--clyra-border-strong,rgba(0,0,0,0.1))]"
                onClick={() => setConfirming(template)}
                disabled={busy !== null}
              >
                <span className="studio-thumb" style={{ width: 56, height: 56, flexShrink: 0, borderRadius: 8 }}>
                  <img
                    src={`/api/studio/templates/${template.id}/thumbnail`}
                    alt=""
                    loading="lazy"
                    onError={(event) => {
                      (event.currentTarget as HTMLImageElement).style.display = "none";
                    }}
                  />
                  <span
                    className="studio-thumb--placeholder"
                    aria-hidden="true"
                    style={{ position: "absolute", inset: 0, zIndex: -1 }}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold">{template.name}</span>
                  <span className="mt-0.5 block text-[10.5px] text-[var(--clyra-text-tertiary,#929292)]">
                    {template.category} · {template.width}×{template.height}
                  </span>
                  <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[var(--clyra-accent,#0052fb)] opacity-0 transition-opacity group-hover:opacity-100">
                    Use template <ArrowUpRight className="h-3 w-3" />
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {confirming ? (
        <div className="studio-dialog">
          <div className="studio-scrim" onClick={() => setConfirming(null)} />
          <div className="studio-dialog__card" role="alertdialog" aria-modal="true" aria-label="Apply template">
            <div className="studio-dialog__head">
              <h2>Apply “{confirming.name}”?</h2>
            </div>
            <p className="text-[12.5px] leading-relaxed text-[var(--clyra-text-secondary,#666)]">
              This replaces the current canvas with the template. Your last saved design stays available through undo and autosave, but this
              change cannot be reverted after you keep editing.
            </p>
            <div className="studio-dialog__actions">
              <button type="button" className="studio-btn" onClick={() => setConfirming(null)}>
                Cancel
              </button>
              <button type="button" className="studio-btn studio-btn--primary" onClick={() => void apply(confirming)} disabled={busy !== null}>
                {busy === confirming.id ? "Applying…" : "Replace canvas"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
