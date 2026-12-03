import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  Check,
  Download,
  Layers,
  LoaderCircle,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  Shapes,
  Sparkles,
  Upload,
} from "lucide-react";
import { studioApi } from "../../lib/studio/client";
import type {
  StudioBrandKit,
  StudioFormatPreset,
  StudioPageRef,
  StudioProjectMeta,
  StudioTemplateMeta,
} from "../../lib/studio/types";
import { parsePagesFromDocument } from "./studio-utils";
import { StudioAiPanel } from "./StudioAiPanel";
import { StudioPagesPanel } from "./StudioPagesPanel";
import { StudioTemplatesPanel } from "./StudioTemplatesPanel";
import { StudioUploadsPanel } from "./StudioUploadsPanel";
import { StudioBrandPanel } from "./StudioBrandPanel";
import { StudioExportDialog } from "./StudioExportDialog";

type RailSection = "templates" | "uploads" | "brand" | "pages" | null;

interface StudioEditorProps {
  project: StudioProjectMeta;
  initialAiPrompt: string | null;
  templates: StudioTemplateMeta[];
  formats: StudioFormatPreset[];
  brandKits: StudioBrandKit[];
  onBrandKitsChanged: () => void;
  onBack: () => void;
  onSaved: (project: StudioProjectMeta) => void;
  onProjectChanged: (project: StudioProjectMeta) => void;
}

interface HealthState {
  status: "checking" | "ready" | "offline";
  editorUrl: string;
  message?: string;
}

const POLL_MS = 2_500;
const SAVE_DEBOUNCE_MS = 1_400;

/** The untouched OpenPencil boot document: one empty 1200×800 frame, no name. */
function isStarterLike(document: unknown): boolean {
  if (!document || typeof document !== "object") return false;
  const doc = document as { name?: unknown; pages?: unknown[]; children?: unknown[] };
  if (doc.name !== undefined && doc.name !== null) return false;
  if ((doc.pages ?? []).length > 0) return false;
  const children = doc.children ?? [];
  if (children.length !== 1) return false;
  const frame = children[0] as { type?: unknown; width?: unknown; height?: unknown; children?: unknown[] } | null;
  if (!frame || frame.type !== "frame") return false;
  return frame.width === 1200 && frame.height === 800 && (frame.children ?? []).length === 0;
}

export function StudioEditor(props: StudioEditorProps) {
  const {
    project,
    initialAiPrompt,
    templates,
    formats,
    brandKits,
    onBrandKitsChanged,
    onBack,
    onSaved,
    onProjectChanged,
  } = props;
  const reduceMotion = useReducedMotion();
  const [title, setTitle] = useState(project.name);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty" | "error">("saved");
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [health, setHealth] = useState<HealthState>({ status: "checking", editorUrl: "http://127.0.0.1:3100" });
  const [section, setSection] = useState<RailSection>(null);
  const [aiOpen, setAiOpen] = useState(true);
  const [pages, setPages] = useState<StudioPageRef[]>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [pushingDocument, setPushingDocument] = useState(false);
  const [documentPushed, setDocumentPushed] = useState(false);

  const knownVersionRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const documentRef = useRef<unknown>(null);
  const canvasBusyRef = useRef(false);
  const titleRef = useRef(title);
  titleRef.current = title;

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3_200);
  }, []);

  const checkHealth = useCallback(async () => {
    setHealth((current) => (current.status === "ready" ? current : { ...current, status: "checking" }));
    try {
      const data = await studioApi.health();
      if (!data.ok || !data.editorReady) {
        throw new Error("The design canvas is still starting");
      }
      setHealth({ status: "ready", editorUrl: data.editorUrl });
    } catch (error) {
      setHealth({
        status: "offline",
        editorUrl: "http://127.0.0.1:3100",
        message: error instanceof Error ? error.message : "The design canvas is unavailable",
      });
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    const timer = window.setInterval(() => {
      void checkHealth();
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [checkHealth]);

  // Push the project document onto the live canvas once the OpenPencil shell
  // has actually loaded. Pushing on iframe load (plus a settle delay) matters:
  // the web shell replaces the daemon document with its blank starter right
  // after boot, so anything pushed earlier would be overwritten.
  const [iframeLoaded, setIframeLoaded] = useState(false);
  useEffect(() => {
    if (health.status !== "ready" || !iframeLoaded || documentPushed) return;
    setDocumentPushed(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        setPushingDocument(true);
        try {
          const data = (await fetch(`/api/studio/projects/${encodeURIComponent(project.id)}/open`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
          }).then((response) => (response.ok ? response.json() : null))) as { ok?: boolean; document?: unknown } | null;
          if (data?.document !== undefined) {
            documentRef.current = data.document;
            knownVersionRef.current = null;
            setPages(parsePagesFromDocument(data.document));
          }
        } catch {
          // The canvas keeps whatever it holds; autosave continues below.
        } finally {
          setPushingDocument(false);
        }
      })();
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [health.status, iframeLoaded]);

  // Live canvas version polling + autosave.
  const repushCountRef = useRef(0);
  useEffect(() => {
    if (health.status !== "ready") return;
    let cancelled = false;
    const tick = async () => {
      if (cancelled || canvasBusyRef.current) return;
      try {
        const state = await studioApi.canvasState();
        if (cancelled) return;
        // The OpenPencil shell may replace the canvas with its blank starter
        // after boot or reload. If our project document has been pushed and
        // the canvas reverted to that starter, push the project back (bounded).
        if (isStarterLike(state.document) && documentRef.current !== null && !isStarterLike(documentRef.current) && repushCountRef.current < 4) {
          repushCountRef.current += 1;
          await fetch(`/api/studio/projects/${encodeURIComponent(project.id)}/open`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
          }).catch(() => undefined);
          knownVersionRef.current = null;
          return;
        }
        if (knownVersionRef.current !== null && state.version === knownVersionRef.current) return;
        knownVersionRef.current = state.version;
        documentRef.current = state.document;
        setPages(parsePagesFromDocument(state.document));
        setSaveState("dirty");
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(async () => {
          if (cancelled) return;
          setSaveState("saving");
          try {
            const meta = await studioApi.saveDocument(project.id, documentRef.current);
            if (!cancelled) {
              setSaveState("saved");
              setLastSavedAt(Date.now());
              onSaved(meta.project);
            }
          } catch {
            if (!cancelled) setSaveState("error");
          }
        }, SAVE_DEBOUNCE_MS);
      } catch {
        // Canvas briefly unreachable — the next tick retries.
      }
    };
    const timer = window.setInterval(() => void tick(), POLL_MS);
    void tick();
    return () => {
      cancelled = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      window.clearInterval(timer);
    };
  }, [health.status, onSaved, project.id]);

  // Flush any pending save when the tab is going away.
  useEffect(() => {
    const flush = () => {
      if (documentRef.current && saveState === "dirty") {
        navigator.sendBeacon?.(
          `/api/studio/projects/${encodeURIComponent(project.id)}/document`,
          new Blob([JSON.stringify({ document: documentRef.current })], { type: "application/json" }),
        );
      }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [project.id, saveState]);

  const commitTitle = useCallback(async () => {
    const clean = title.trim();
    if (!clean || clean === project.name) {
      setTitle(project.name);
      return;
    }
    try {
      const data = await studioApi.renameProject(project.id, clean);
      onProjectChanged(data.project);
      setTitle(data.project.name);
    } catch {
      setTitle(project.name);
      showToast("The name could not be saved.");
    }
  }, [project.id, project.name, title, onProjectChanged, showToast]);

  const runMcp = useCallback(
    async (tool: string, args: Record<string, unknown> = {}) => {
      canvasBusyRef.current = true;
      try {
        await studioApi.mcpTool(project.id, tool, args);
        knownVersionRef.current = null; // force the next poll to pick up the change
      } finally {
        window.setTimeout(() => {
          canvasBusyRef.current = false;
        }, 350);
      }
    },
    [project.id],
  );

  const undo = useCallback(() => void runMcp("undo"), [runMcp]);
  const redo = useCallback(() => void runMcp("redo"), [runMcp]);

  const setZoomLevel = useCallback(
    async (next: number) => {
      const target = Math.max(25, Math.min(400, Math.round(next)));
      setZoom(target);
      await runMcp("set_viewport", { pan_x: "0", pan_y: "0", zoom_percent: String(target) });
    },
    [runMcp],
  );

  const readZoom = useCallback(async () => {
    try {
      const result = await studioApi.mcpTool(project.id, "get_viewport");
      const text =
        result?.result &&
        typeof result.result === "object" &&
        "content" in (result.result as Record<string, unknown>) &&
        Array.isArray((result.result as { content?: Array<{ text?: string }> }).content)
          ? ((result.result as { content: Array<{ text?: string }> }).content.map((item) => item.text ?? "").join(""))
          : "";
      if (text) {
        const parsed = JSON.parse(text) as { zoom_percent?: number | string };
        const value = Number(parsed.zoom_percent);
        if (Number.isFinite(value) && value > 0) setZoom(Math.round(value));
      }
    } catch {
      // Zoom read is cosmetic.
    }
  }, [project.id]);

  useEffect(() => {
    if (health.status === "ready") void readZoom();
  }, [health.status, readZoom]);

  const refreshPages = useCallback(() => {
    if (documentRef.current) setPages(parsePagesFromDocument(documentRef.current));
  }, []);

  const setActivePage = useCallback(
    async (index: number) => {
      setActivePageIndex(index);
      await runMcp("set_active_page", { index: String(index) });
    },
    [runMcp],
  );

  // Keyboard shortcuts that only apply when focus is outside the canvas iframe.
  const iframeFocused = useCallback(() => {
    const active = document.activeElement;
    return active instanceof HTMLIFrameElement && active.classList.contains("studio-canvas-iframe");
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (iframeFocused()) return;
      const mod = event.metaKey || event.ctrlKey;
      const target = event.target as HTMLElement | null;
      if (target && target.closest("input, textarea, select, [contenteditable='true']")) return;
      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        return;
      }
      if (mod && !event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
        return;
      }
      if (mod && event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && event.key.toLowerCase() === "d") {
        event.preventDefault();
        void runMcp("duplicate_selected");
        return;
      }
      if (mod && event.key === "0") {
        event.preventDefault();
        void setZoomLevel(100);
        return;
      }
      if (mod && (event.key === "=" || event.key === "+")) {
        event.preventDefault();
        void setZoomLevel((zoom ?? 100) + 10);
        return;
      }
      if (mod && event.key === "-") {
        event.preventDefault();
        void setZoomLevel((zoom ?? 100) - 10);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        void runMcp("delete_selected");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [iframeFocused, redo, runMcp, setZoomLevel, undo, zoom]);

  const saveLabel = useMemo(() => {
    if (saveState === "saving") return "Saving…";
    if (saveState === "error") return "Save failed";
    if (saveState === "dirty") return "Unsaved changes";
    if (lastSavedAt) return "Saved";
    return "Saved";
  }, [lastSavedAt, saveState]);

  const railButtons: Array<{ id: RailSection; label: string; icon: typeof Layers }> = [
    { id: "templates", label: "Templates", icon: Shapes },
    { id: "uploads", label: "Uploads", icon: Upload },
    { id: "brand", label: "Brand kit", icon: Palette },
    { id: "pages", label: "Pages", icon: Layers },
  ];

  return (
    <>
      <div className="studio-editor">
        <header className="studio-editor__topbar">
          <button type="button" className="studio-icon-btn" onClick={onBack} aria-label="Back to projects">
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
          </button>
          <div className="studio-editor__topbar-divider" />
          <input
            className="studio-editor__title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => void commitTitle()}
            onKeyDown={(event) => {
              if (event.key === "Enter") (event.target as HTMLInputElement).blur();
              if (event.key === "Escape") {
                setTitle(project.name);
                (event.target as HTMLInputElement).blur();
              }
            }}
            aria-label="Design name"
            spellCheck={false}
          />
          <span className={`studio-editor__save ${saveState === "dirty" || saveState === "saving" ? "is-dirty" : ""}`}>
            {saveState === "saved" ? <span className="inline-flex items-center gap-1"><Check className="h-3 w-3" />{saveLabel}</span> : saveLabel}
          </span>
          <div className="studio-editor__spacer" />
          <div className="studio-editor__zoom">
            <button type="button" className="studio-icon-btn" onClick={undo} aria-label="Undo" title="Undo (⌘Z)">
              <UndoIcon />
            </button>
            <button type="button" className="studio-icon-btn" onClick={redo} aria-label="Redo" title="Redo (⇧⌘Z)">
              <RedoIcon />
            </button>
            <div className="studio-editor__topbar-divider" />
            <button type="button" className="studio-icon-btn" onClick={() => void setZoomLevel((zoom ?? 100) - 10)} aria-label="Zoom out">
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              className="studio-editor__zoom-value"
              onClick={() => void setZoomLevel(100)}
              aria-label="Reset zoom"
              title="Reset zoom (⌘0)"
            >
              {zoom ? `${zoom}%` : "100%"}
            </button>
            <button type="button" className="studio-icon-btn" onClick={() => void setZoomLevel((zoom ?? 100) + 10)} aria-label="Zoom in">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="studio-editor__topbar-divider" />
          <button
            type="button"
            className={`studio-icon-btn ${aiOpen ? "is-active" : ""}`}
            onClick={() => setAiOpen((open) => !open)}
            aria-label="Toggle AI assistant"
            aria-pressed={aiOpen}
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <button type="button" className="studio-btn studio-btn--primary" onClick={() => setExportOpen(true)}>
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
        </header>

        <div className="studio-editor__body">
          <nav className="studio-editor__rail" aria-label="Studio tools">
            {railButtons.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`studio-rail-btn ${section === id ? "is-active" : ""}`}
                onClick={() => setSection((current) => (current === id ? null : id))}
                aria-label={label}
                aria-pressed={section === id}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                <span className="studio-tooltip" aria-hidden="true">{label}</span>
              </button>
            ))}
          </nav>

          <AnimatePresence>
            {section ? (
              <motion.aside
                key="panel"
                className="studio-editor__panel"
                initial={reduceMotion ? false : { x: -12, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { x: -8, opacity: 0 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
              >
                {section === "templates" ? (
                  <StudioTemplatesPanel
                    templates={templates}
                    project={project}
                    onApplied={(name) => showToast(`Applied “${name}” to the canvas`)}
                  />
                ) : null}
                {section === "uploads" ? <StudioUploadsPanel projectId={project.id} onToast={showToast} /> : null}
                {section === "brand" ? (
                  <StudioBrandPanel
                    projectId={project.id}
                    kits={brandKits}
                    onKitsChanged={onBrandKitsChanged}
                    onToast={showToast}
                  />
                ) : null}
                {section === "pages" ? (
                  <StudioPagesPanel
                    projectId={project.id}
                    pages={pages}
                    activeIndex={activePageIndex}
                    onActivate={setActivePage}
                    onChanged={() => {
                      refreshPages();
                      knownVersionRef.current = null;
                    }}
                    onToast={showToast}
                  />
                ) : null}
              </motion.aside>
            ) : null}
          </AnimatePresence>

          <div className="studio-editor__canvas">
            {health.status === "ready" ? (
              <iframe
                title="Clyra Studio design canvas"
                className="studio-canvas-iframe"
                src={health.editorUrl}
                allow="clipboard-read; clipboard-write; fullscreen"
                onLoad={() => {
                  setIframeLoaded(true);
                  // An iframe reload means the shell replaced the document with
                  // its starter again — allow a fresh project push.
                  setDocumentPushed(false);
                }}
              />
            ) : (
              <div className="studio-canvas-status">
                <div className="studio-canvas-status__card">
                  <div className="mx-auto grid h-11 w-11 place-items-center rounded-xl border border-[var(--clyra-border,rgba(0,0,0,0.07))] bg-[var(--clyra-surface,#fff)]">
                    {health.status === "checking" ? (
                      <LoaderCircle className="h-5 w-5 animate-spin text-[var(--clyra-accent,#0052fb)]" />
                    ) : (
                      <RefreshCw className="h-5 w-5 text-[var(--clyra-text-tertiary,#929292)]" />
                    )}
                  </div>
                  <h2>{health.status === "checking" ? "Starting the design canvas" : "Design canvas is offline"}</h2>
                  <p>
                    {health.message ??
                      "Clyra Studio runs on the local OpenPencil canvas. Start it with npm run dev:openpencil to keep designing."}
                  </p>
                  {health.status === "offline" ? (
                    <button type="button" className="studio-btn studio-btn--primary" style={{ marginTop: 12 }} onClick={() => void checkHealth()}>
                      Check again
                    </button>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          <AnimatePresence>
            {aiOpen ? (
              <motion.aside
                key="ai"
                className="studio-editor__right"
                initial={reduceMotion ? false : { x: 12, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { x: 10, opacity: 0 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
              >
                <StudioAiPanel
                  projectId={project.id}
                  initialPrompt={initialAiPrompt}
                  healthReady={health.status === "ready"}
                  onClose={() => setAiOpen(false)}
                  onToast={showToast}
                />
              </motion.aside>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {exportOpen ? (
          <StudioExportDialog
            project={project}
            pages={pages}
            onClose={() => setExportOpen(false)}
            onToast={showToast}
            reduceMotion={reduceMotion}
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {toast ? (
          <motion.div
            className="studio-toast"
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            transition={{ duration: 0.16 }}
            role="status"
          >
            {toast}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function UndoIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 5.5h7a3 3 0 0 1 0 6H6" />
      <path d="M6.5 2.5 3.5 5.5l3 3" />
    </svg>
  );
}

function RedoIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.5 5.5h-7a3 3 0 0 0 0 6H10" />
      <path d="M9.5 2.5l3 3-3 3" />
    </svg>
  );
}
