import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowUpRight,
  CreditCard,
  FileText,
  Image as ImageIcon,
  Instagram,
  LayoutGrid,
  MonitorPlay,
  Palette,
  PenTool,
  Plus,
  Presentation,
  Search,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react";
import type { StudioFormatPreset, StudioProjectMeta, StudioTemplateMeta } from "../../lib/studio/types";
import { formatDimensionLabel } from "./studio-utils";

interface StudioHomeProps {
  projects: StudioProjectMeta[];
  templates: StudioTemplateMeta[];
  formats: StudioFormatPreset[];
  loading: boolean;
  onExit: () => void;
  onOpenProject: (project: StudioProjectMeta) => void;
  onCreate: (input: { name?: string; format?: string; width?: number; height?: number; templateId?: string }) => Promise<unknown>;
  onCreateFromPrompt: (prompt: string, format: string) => Promise<unknown>;
  onRefreshProjects: () => void;
  onRename: (id: string, name: string) => Promise<void>;
  onDuplicate: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const FORMAT_ICONS: Record<string, typeof Instagram> = {
  "instagram-post": Instagram,
  "instagram-story": Instagram,
  "instagram-portrait": Instagram,
  presentation: Presentation,
  "youtube-thumbnail": MonitorPlay,
  poster: ImageIcon,
  document: FileText,
  flyer: StickyNote,
  "business-card": CreditCard,
  custom: LayoutGrid,
};

export function StudioHome(props: StudioHomeProps) {
  const {
    projects,
    templates,
    formats,
    loading,
    onExit,
    onOpenProject,
    onCreate,
    onCreateFromPrompt,
    onRename,
    onDuplicate,
    onDelete,
  } = props;
  const reduceMotion = useReducedMotion();
  const [prompt, setPrompt] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("All");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  const presetById = useMemo(() => new Map(formats.map((format) => [format.id, format])), [formats]);

  const categories = useMemo(() => {
    const seen = new Set(templates.map((template) => template.category));
    return ["All", ...Array.from(seen)];
  }, [templates]);

  const visibleTemplates = useMemo(() => {
    const query = search.trim().toLowerCase();
    return templates.filter((template) => {
      const matchesCategory = category === "All" || template.category === category;
      const matchesQuery =
        !query ||
        template.name.toLowerCase().includes(query) ||
        template.description.toLowerCase().includes(query) ||
        template.tags.some((tag) => tag.includes(query));
      return matchesCategory && matchesQuery;
    });
  }, [templates, category, search]);

  const visibleProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return projects;
    return projects.filter((project) => project.name.toLowerCase().includes(query));
  }, [projects, search]);

  const runCreate = async (action: () => Promise<unknown>) => {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      await action();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "That could not be created.");
    } finally {
      setCreating(false);
    }
  };

  const submitPrompt = () => {
    const clean = prompt.trim();
    if (!clean || creating) return;
    void runCreate(() => onCreateFromPrompt(clean, "instagram-post"));
  };

  const useTemplate = (template: StudioTemplateMeta) => {
    if (creating) return;
    void runCreate(() => onCreate({ name: template.name, templateId: template.id }));
  };

  const quickFormat = (format: StudioFormatPreset) => {
    if (creating) return;
    void runCreate(() => onCreate({ format: format.id, name: `${format.label} design` }));
  };

  const startRename = (project: StudioProjectMeta) => {
    setRenaming(project.id);
    setRenameValue(project.name);
    window.requestAnimationFrame(() => renameInputRef.current?.select());
  };

  const commitRename = async (id: string) => {
    const name = renameValue.trim();
    setRenaming(null);
    if (name) {
      try {
        await onRename(id, name);
      } catch {
        // The card keeps its previous name.
      }
    }
  };

  return (
    <>
      <div className="studio-home">
        <div className="studio-home__inner">
          <header className="studio-home__header">
            <div className="studio-home__brand">
              <span className="studio-mark">
                <PenTool className="h-3.5 w-3.5" strokeWidth={2.2} />
              </span>
              Creative Studio
            </div>
            <div className="studio-home__search">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search templates and projects"
                aria-label="Search templates and projects"
              />
              {search ? (
                <button type="button" aria-label="Clear search" onClick={() => setSearch("")} className="flex items-center">
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <button type="button" className="studio-btn" onClick={onExit}>
              Close
            </button>
            <button
              type="button"
              className="studio-btn studio-btn--primary"
              onClick={() => setPickerOpen(true)}
              disabled={creating}
            >
              <Plus className="h-3.5 w-3.5" />
              New design
            </button>
          </header>

          <section className="studio-home__hero">
            <h1>Make something brilliant.</h1>
            <p>Describe an idea and Clyra designs it on a real canvas — or start from a template.</p>
            <div className="studio-home__prompt">
              <Sparkles className="spark h-4.5 w-4.5" strokeWidth={1.8} />
              <input
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    submitPrompt();
                  }
                }}
                placeholder="Describe what you'd like to create…"
                aria-label="Describe what you'd like to create"
                disabled={creating}
              />
              <button
                type="button"
                className="studio-home__prompt-submit"
                onClick={submitPrompt}
                disabled={!prompt.trim() || creating}
                aria-label="Create with AI"
              >
                {creating ? (
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-white/40 border-t-white" />
                ) : (
                  <ArrowUpRight className="h-4 w-4" strokeWidth={2.2} />
                )}
              </button>
            </div>
            {createError ? <p className="mt-3 text-[12px] text-[var(--clyra-danger,#c0392b)]">{createError}</p> : null}
          </section>

          <section aria-label="Quick formats">
            <div className="flex items-center gap-3">
              <span className="studio-section-label">Start from a format</span>
              <span className="h-px flex-1 bg-[var(--clyra-border,rgba(0,0,0,0.07))]" />
            </div>
            <div className="studio-home__formats">
              {formats.length === 0
                ? null
                : formats.map((format) => {
                    const Icon = FORMAT_ICONS[format.id] ?? LayoutGrid;
                    return (
                      <button
                        key={format.id}
                        type="button"
                        className="studio-format-chip"
                        onClick={() => (format.id === "custom" ? setPickerOpen(true) : quickFormat(format))}
                        disabled={creating}
                      >
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
                        {format.label}
                      </button>
                    );
                  })}
            </div>
          </section>

          <section className="studio-home__section" aria-label="Templates">
            <div className="studio-home__section-head">
              <h2>Templates</h2>
              <span className="text-[11px] text-[var(--clyra-text-tertiary,#929292)]">
                {templates.length} designs, all fully editable
              </span>
            </div>
            <div className="studio-tabs" role="tablist" aria-label="Template categories">
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={category === item}
                  className={category === item ? "is-active" : ""}
                  onClick={() => setCategory(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            {visibleTemplates.length === 0 ? (
              <div className="studio-empty">
                <Palette className="h-5 w-5" />
                <span>{loading ? "Loading templates…" : "No templates match this search."}</span>
              </div>
            ) : (
              <div className="studio-grid">
                {visibleTemplates.map((template) => (
                  <button key={template.id} type="button" className="studio-card" onClick={() => useTemplate(template)} disabled={creating}>
                    <div className="studio-thumb studio-card__thumb studio-card__thumb--wide">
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
                        <LayoutGrid className="h-5 w-5" />
                      </span>
                    </div>
                    <div className="studio-card__title">
                      <span>{template.name}</span>
                      <ArrowUpRight className="h-3 w-3 shrink-0 text-[var(--clyra-text-tertiary,#929292)]" />
                    </div>
                    <div className="studio-card__meta">
                      {template.category} · {template.width}×{template.height}
                    </div>
                    <div className="studio-card__desc">{template.description}</div>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="studio-home__section" aria-label="Recent projects">
            <div className="studio-home__section-head">
              <h2>Recent projects</h2>
            </div>
            {visibleProjects.length === 0 ? (
              <div className="studio-empty">
                <ImageIcon className="h-5 w-5" />
                <span>{loading ? "Loading projects…" : "No designs yet — describe something above, or pick a template."}</span>
              </div>
            ) : (
              <div className="studio-grid">
                {visibleProjects.map((project) => {
                  const preset = presetById.get(project.format);
                  return (
                    <div key={project.id} className="studio-card">
                      <button
                        type="button"
                        className="block w-full text-left"
                        onClick={() => onOpenProject(project)}
                        aria-label={`Open ${project.name}`}
                      >
                        <div className="studio-thumb studio-card__thumb studio-card__thumb--wide">
                          {project.hasThumbnail ? (
                            <img
                              src={`/api/studio/projects/${project.id}/thumbnail`}
                              alt=""
                              loading="lazy"
                              onError={(event) => {
                                (event.currentTarget as HTMLImageElement).style.display = "none";
                              }}
                            />
                          ) : null}
                          <span
                            className="studio-thumb--placeholder"
                            aria-hidden="true"
                            style={{ position: "absolute", inset: 0, zIndex: -1 }}
                          >
                            <ImageIcon className="h-5 w-5" />
                          </span>
                        </div>
                      </button>
                      <div className="studio-card__title">
                        {renaming === project.id ? (
                          <input
                            ref={renameInputRef}
                            className="studio-input"
                            style={{ height: 26, fontSize: 12 }}
                            value={renameValue}
                            onChange={(event) => setRenameValue(event.target.value)}
                            onBlur={() => void commitRename(project.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") void commitRename(project.id);
                              if (event.key === "Escape") setRenaming(null);
                            }}
                            aria-label="Project name"
                          />
                        ) : (
                          <button type="button" onClick={() => onOpenProject(project)} className="min-w-0 text-left">
                            <span>{project.name}</span>
                          </button>
                        )}
                      </div>
                      <div className="studio-card__meta">
                        {preset?.label ?? "Custom"} · {formatDimensionLabel(project.width, project.height)} · updated{" "}
                        {new Date(project.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </div>
                      <div className="studio-card__actions" onClick={(event) => event.stopPropagation()}>
                        <button type="button" className="studio-btn" onClick={() => onOpenProject(project)}>
                          Open
                        </button>
                        <button type="button" className="studio-btn" onClick={() => startRename(project)}>
                          Rename
                        </button>
                        <button
                          type="button"
                          className="studio-btn"
                          onClick={() => {
                            void onDuplicate(project.id).catch(() => undefined);
                          }}
                        >
                          Duplicate
                        </button>
                        <button
                          type="button"
                          className="studio-btn"
                          style={{ marginLeft: "auto", color: "var(--clyra-danger,#c0392b)" }}
                          onClick={() => {
                            void onDelete(project.id).catch(() => undefined);
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      <AnimatePresence>
        {pickerOpen ? (
          <CreateDialog
            formats={formats}
            busy={creating}
            error={createError}
            onClose={() => {
              setPickerOpen(false);
              setCreateError(null);
            }}
            onCreate={async (input) => {
              await runCreate(() => onCreate(input));
              setPickerOpen(false);
            }}
            reduceMotion={reduceMotion}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}

function CreateDialog({
  formats,
  busy,
  error,
  onClose,
  onCreate,
  reduceMotion,
}: {
  formats: StudioFormatPreset[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onCreate: (input: { name?: string; format?: string; width?: number; height?: number }) => Promise<unknown>;
  reduceMotion: boolean | null;
}) {
  const [selected, setSelected] = useState<string>("instagram-post");
  const [customWidth, setCustomWidth] = useState(1200);
  const [customHeight, setCustomHeight] = useState(800);
  const isCustom = selected === "custom";

  const submit = () => {
    const width = Math.max(8, Math.min(10000, Math.round(customWidth || 0)));
    const height = Math.max(8, Math.min(10000, Math.round(customHeight || 0)));
    void onCreate({
      format: selected,
      width: isCustom ? width : undefined,
      height: isCustom ? height : undefined,
    });
  };

  return (
    <motion.div
      className="studio-dialog"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0 }}
      transition={{ duration: 0.14 }}
    >
      <motion.div
        className="studio-scrim"
        onClick={onClose}
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        aria-hidden="true"
      />
      <motion.div
        className="studio-dialog__card"
        role="dialog"
        aria-modal="true"
        aria-label="Create a design"
        initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.99 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="studio-dialog__head">
          <h2>Create a design</h2>
          <button type="button" className="studio-icon-btn" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="studio-format-picker">
          {formats.map((format) => (
            <button
              key={format.id}
              type="button"
              className={`studio-format-option ${selected === format.id ? "is-selected" : ""}`}
              onClick={() => setSelected(format.id)}
            >
              <b>{format.label}</b>
              <small>
                {format.id === "custom" ? "Choose your own size" : `${format.width}×${format.height} px`}
              </small>
            </button>
          ))}
        </div>
        {isCustom ? (
          <div className="studio-size-inputs">
            <input
              type="number"
              className="studio-input"
              value={customWidth}
              min={8}
              max={10000}
              onChange={(event) => setCustomWidth(Number(event.target.value))}
              aria-label="Width in pixels"
            />
            <span>×</span>
            <input
              type="number"
              className="studio-input"
              value={customHeight}
              min={8}
              max={10000}
              onChange={(event) => setCustomHeight(Number(event.target.value))}
              aria-label="Height in pixels"
            />
          </div>
        ) : null}
        {error ? <p className="mt-3 text-[12px] text-[var(--clyra-danger,#c0392b)]">{error}</p> : null}
        <div className="studio-dialog__actions">
          <button type="button" className="studio-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="studio-btn studio-btn--primary" onClick={submit} disabled={busy}>
            {busy ? "Creating…" : "Create design"}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
