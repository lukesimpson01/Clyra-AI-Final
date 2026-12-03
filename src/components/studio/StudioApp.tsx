import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import "./studio.css";
import { StudioHome } from "./StudioHome";
import { StudioEditor } from "./StudioEditor";
import { studioApi, type StudioCatalog } from "../../lib/studio/client";
import type { StudioBrandKit, StudioProjectMeta, StudioTemplateMeta } from "../../lib/studio/types";

export interface StudioEntry {
  projectId?: string;
  aiPrompt?: string;
}

export function StudioApp({ entry, onExit }: { entry?: StudioEntry; onExit: () => void }) {
  const reduceMotion = useReducedMotion();
  const [projects, setProjects] = useState<StudioProjectMeta[]>([]);
  const [catalog, setCatalog] = useState<StudioCatalog | null>(null);
  const [brandKits, setBrandKits] = useState<StudioBrandKit[]>([]);
  const [activeProject, setActiveProject] = useState<StudioProjectMeta | null>(null);
  const [initialAiPrompt, setInitialAiPrompt] = useState<string | null>(entry?.aiPrompt ?? null);
  const initialProjectRef = useRef<string | null>(entry?.projectId ?? null);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(true);

  const refreshProjects = useCallback(async () => {
    try {
      const data = await studioApi.listProjects();
      setProjects(data.projects);
    } catch {
      // The home screen renders its own empty state when listing fails.
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  const refreshBrandKits = useCallback(async () => {
    try {
      const data = await studioApi.listBrandKits();
      setBrandKits(data.kits);
    } catch {
      // Brand kits are optional; the panel shows a retry action.
    }
  }, []);

  useEffect(() => {
    void refreshProjects();
    void refreshBrandKits();
    void studioApi
      .catalog()
      .then(setCatalog)
      .catch(() => undefined)
      .finally(() => setCatalogLoading(false));
  }, [refreshBrandKits, refreshProjects]);

  // Reopen the project the user was last working in (or a requested one).
  useEffect(() => {
    if (initialProjectRef.current) {
      const id = initialProjectRef.current;
      initialProjectRef.current = null;
      void studioApi
        .getProject(id)
        .then((data) => {
          if (data?.project) setActiveProject(data.project);
        })
        .catch(() => undefined);
    }
  }, [projects]);

  const openProject = useCallback(
    async (project: StudioProjectMeta, aiPrompt?: string) => {
      setInitialAiPrompt(aiPrompt ?? null);
      try {
        const data = await studioApi.getProject(project.id);
        if (data?.project) {
          setActiveProject(data.project);
          return;
        }
      } catch {
        // Fall back to the list metadata so the editor can still open.
      }
      setActiveProject(project);
    },
    [],
  );

  const createAndOpen = useCallback(
    async (input: { name?: string; format?: string; width?: number; height?: number; templateId?: string }) => {
      const data = await studioApi.createProject(input);
      await refreshProjects();
      setActiveProject(data.project);
      return data.project;
    },
    [refreshProjects],
  );

  const createFromPrompt = useCallback(
    async (prompt: string, format: string) => {
      const project = await createAndOpen({ name: prompt.slice(0, 60), format });
      setInitialAiPrompt(prompt);
      return project;
    },
    [createAndOpen],
  );

  const handleSaved = useCallback(
    (project: StudioProjectMeta) => {
      setActiveProject((current) => (current && current.id === project.id ? { ...current, ...project } : current));
      void refreshProjects();
    },
    [refreshProjects],
  );

  const handleProjectChanged = useCallback((project: StudioProjectMeta) => {
    setActiveProject((current) => (current && current.id === project.id ? { ...current, ...project } : current));
  }, []);

  return (
    <motion.div
      className="studio-app"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      aria-label="Clyra Studio"
    >
      <AnimatePresence mode="wait" initial={false}>
        {activeProject ? (
          <motion.div
            key={`editor-${activeProject.id}`}
            className="studio-app"
            style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
          >
            <StudioEditor
              project={activeProject}
              initialAiPrompt={initialAiPrompt}
              templates={catalog?.templates ?? []}
              formats={catalog?.formats ?? []}
              brandKits={brandKits}
              onBrandKitsChanged={refreshBrandKits}
              onBack={onExit}
              onSaved={handleSaved}
              onProjectChanged={handleProjectChanged}
            />
          </motion.div>
        ) : (
          <motion.div
            key="home"
            className="studio-app"
            style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
          >
            <StudioHome
              projects={projects}
              templates={catalog?.templates ?? []}
              formats={catalog?.formats ?? []}
              loading={projectsLoading || catalogLoading}
              onExit={onExit}
              onOpenProject={openProject}
              onCreate={createAndOpen}
              onCreateFromPrompt={createFromPrompt}
              onRefreshProjects={refreshProjects}
              onRename={async (id, name) => {
                await studioApi.renameProject(id, name);
                await refreshProjects();
              }}
              onDuplicate={async (id) => {
                await studioApi.duplicateProject(id);
                await refreshProjects();
              }}
              onDelete={async (id) => {
                await studioApi.deleteProject(id);
                await refreshProjects();
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export type { StudioTemplateMeta };
