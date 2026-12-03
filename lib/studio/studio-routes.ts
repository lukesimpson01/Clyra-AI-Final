/**
 * Clyra Studio — HTTP routes.
 *
 * Registered from server.ts alongside the other first-party apps. Every AI
 * path either runs through the OpenPencil agent pipeline (whose model adapter
 * points back at Clyra's metered /api/openpencil/v1/chat/completions) or calls
 * the shared provider router with explicit usage recording. No provider
 * credentials are exposed to the browser.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Application, Request, Response } from "express";
import { clyraDataPath } from "../runtime-paths";
import {
  buildCreatePrompt,
  buildEditPrompt,
  buildResizePrompt,
  buildVariationPrompt,
  applyBrandKit,
  reviewDocument,
  resizeArtboard,
} from "./studio-ai";
import {
  createAsset,
  createProject,
  deleteAsset,
  deleteBrandKit,
  deleteProject,
  duplicateProject,
  getAssetFile,
  getProject,
  listAssets,
  listBrandKits,
  listProjects,
  readThumbnail,
  renameProject,
  saveBrandKit,
  saveDocument,
  writeThumbnail,
  type StudioBrandKit,
  type StudioProjectMeta,
} from "./studio-store";
import {
  exportPdf,
  exportRaster,
  fetchDocument,
  fetchVersion,
  isCanvasReady,
  mcpCall,
  mcpToolText,
  OpenPencilError,
  openPencilOrigin,
  replaceDocument,
  streamAiTurn,
} from "./openpencil-client";
import {
  blankDocument,
  cloneDocument,
  documentSize,
  FORMAT_PRESETS,
  formatPreset,
  isPenDocument,
  type PenDocument,
} from "./pen-format";
import { buildTemplateDocument, templateCatalog, TEMPLATE_CATEGORIES } from "./templates";
import { getQuotaStatus } from "../billing/quota-engine";

export type StudioUsageRecorder = (payload: unknown, feature: string, model?: string) => void;

interface StudioRouteDeps {
  recordUsage: StudioUsageRecorder;
}

const thumbRoot = () => clyraDataPath("studio", "thumbs");
const templateThumbFile = (id: string) => path.join(thumbRoot(), `template-${id}.png`);

function wrap(handler: (req: Request, res: Response) => Promise<unknown> | unknown) {
  return (req: Request, res: Response) => {
    void Promise.resolve()
      .then(() => handler(req, res))
      .then((value) => {
        if (res.headersSent) return;
        if (value === undefined) {
          res.json({ ok: true });
        } else {
          res.json(value);
        }
      })
      .catch((error) => {
        if (res.headersSent) {
          res.end();
          return;
        }
        const status = error instanceof OpenPencilError && error.status ? error.status : 500;
        const message = error instanceof Error ? error.message : "Something went wrong";
        if (status === 400) res.status(400).json({ ok: false, error: message });
        else if (status === 503 || message.includes("unavailable")) res.status(503).json({ ok: false, error: message });
        else res.status(500).json({ ok: false, error: message });
      });
  };
}

function clampSize(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 8 || parsed > 10_000) return fallback;
  return Math.round(parsed);
}

/** True when a document is the untouched OpenPencil boot starter. */
function isCanvasStarterDocument(document: PenDocument): boolean {
  if (document.name !== undefined && document.name !== null) return false;
  if ((document.pages ?? []).length > 0) return false;
  const frames = document.children.filter((node) => node.type === "frame");
  if (frames.length !== 1) return false;
  const frame = frames[0];
  return frame.width === 1200 && frame.height === 800 && (frame.children ?? []).length === 0;
}

async function readStoredDocument(id: string): Promise<PenDocument | null> {
  const project = await getProject(id);
  return project?.document ?? null;
}

/** Render a document snapshot to a cached PNG (template or project thumb). */
async function renderThumbnailPng(document: PenDocument, file: string, width = 480): Promise<Buffer | null> {
  try {
    const { width: docWidth } = documentSize(document);
    const scale = Math.max(0.2, Math.min(1, width / Math.max(1, docWidth)));
    const png = await exportRaster({ document, format: "png", scale });
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, png);
    return png;
  } catch {
    return null;
  }
}

export function registerStudioRoutes(app: Application, deps: StudioRouteDeps) {
  const { recordUsage } = deps;

  /* ---------------- health & canvas ---------------- */

  app.get("/api/studio/health", wrap(async () => {
    const ready = await isCanvasReady();
    return { ok: true, editorUrl: openPencilOrigin(), editorReady: ready };
  }));

  app.get("/api/studio/canvas-state", wrap(async () => {
    const [version, sync] = await Promise.all([fetchVersion(), fetchDocument()]);
    return { version, selection: [], activePageId: null, document: sync.document };
  }));

  /* ---------------- projects ---------------- */

  app.get("/api/studio/projects", wrap(async () => ({ projects: await listProjects() })));

  app.post("/api/studio/projects", wrap(async (req) => {
    const format = typeof req.body?.format === "string" ? req.body.format : "custom";
    const preset = formatPreset(format);
    let document: PenDocument | undefined;
    const templateId = typeof req.body?.templateId === "string" ? req.body.templateId : undefined;
    if (templateId) {
      const built = buildTemplateDocument(templateId);
      if (!built) throw new Error(`Unknown template: ${templateId}`);
      document = built;
    } else if (req.body?.document && isPenDocument(req.body.document)) {
      document = req.body.document as PenDocument;
    } else if (format !== "custom") {
      document = blankDocument(preset.width, preset.height, typeof req.body?.name === "string" ? req.body.name : "Untitled design");
    } else {
      document = blankDocument(
        clampSize(req.body?.width, 1200),
        clampSize(req.body?.height, 800),
        typeof req.body?.name === "string" ? req.body.name : "Untitled design",
      );
    }
    const project = await createProject({
      name: typeof req.body?.name === "string" ? req.body.name : templateId ? undefined : "Untitled design",
      format,
      width: documentSize(document).width,
      height: documentSize(document).height,
      templateId,
      document,
      source: templateId ? "template" : "blank",
    });
    void renderThumbnailPng(document, path.join(clyraDataPath("studio", "projects", project.id, "thumbnail.png"))).then((png) => {
      if (png) void writeThumbnail(project.id, png);
    });
    return { project };
  }));

  app.get("/api/studio/projects/:id", wrap(async (req) => {
    const project = await getProject(String(req.params.id));
    if (!project) throw new Error("That project does not exist.");
    return { project };
  }));

  app.put("/api/studio/projects/:id", wrap(async (req) => {
    const name = typeof req.body?.name === "string" ? req.body.name : undefined;
    if (!name) throw new Error("A name is required.");
    const project = await renameProject(String(req.params.id), name);
    if (!project) throw new Error("That project does not exist.");
    return { project };
  }));

  app.post("/api/studio/projects/:id/document", wrap(async (req) => {
    const document = req.body?.document;
    if (!isPenDocument(document)) throw new Error("A valid document is required.");
    // The OpenPencil web shell replaces the daemon document with its untouched
    // starter (one empty "n10" 1200×800 frame, no name) right after the editor
    // boots. Never let that clobber a saved project.
    if (isCanvasStarterDocument(document)) {
      const meta = await getProject(String(req.params.id));
      return { ok: true, skipped: true, project: meta };
    }
    const meta = await saveDocument(String(req.params.id), document);
    if (!meta) throw new Error("That project does not exist.");
    return { project: meta };
  }));

  /** Push a project's stored document onto the live canvas (open/restore). */
  app.post("/api/studio/projects/:id/open", wrap(async (req) => {
    const projectId = String(req.params.id);
    const project = await getProject(projectId);
    if (!project) throw new Error("That project does not exist.");
    let pushed = false;
    if (await isCanvasReady() && project.document) {
      try {
        await replaceDocument(project.document);
        pushed = true;
      } catch {
        pushed = false;
      }
    }
    return { ok: true, pushed, document: project.document, project: projectId };
  }));

  app.post("/api/studio/projects/:id/duplicate", wrap(async (req) => {
    const project = await duplicateProject(String(req.params.id));
    if (!project) throw new Error("That project does not exist.");
    return { project };
  }));

  app.delete("/api/studio/projects/:id", wrap(async (req) => {
    await deleteProject(String(req.params.id));
    return { ok: true };
  }));

  app.get("/api/studio/projects/:id/thumbnail", async (req, res) => {
    try {
      const projectId = String(req.params.id);
      let png = await readThumbnail(projectId);
      if (!png) {
        const project = await getProject(projectId);
        if (project?.document) {
          png = await renderThumbnailPng(project.document, path.join(clyraDataPath("studio", "projects", projectId, "thumbnail.png")));
          if (png) await writeThumbnail(projectId, png);
        }
      }
      if (!png) {
        res.status(404).json({ ok: false, error: "No preview yet" });
        return;
      }
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "no-cache");
      res.send(png);
    } catch {
      res.status(404).json({ ok: false, error: "No preview yet" });
    }
  });

  app.post("/api/studio/projects/:id/thumbnail", wrap(async (req) => {
    const project = await getProject(String(req.params.id));
    if (!project?.document) throw new Error("That project does not exist.");
    const png = await renderThumbnailPng(project.document, path.join(clyraDataPath("studio", "projects", project.id, "thumbnail.png")));
    if (!png) throw new Error("A preview could not be rendered yet.");
    await writeThumbnail(project.id, png);
    return { ok: true };
  }));

  /* ---------------- templates ---------------- */

  app.get("/api/studio/templates", wrap(async () => ({
    categories: [...TEMPLATE_CATEGORIES],
    formats: FORMAT_PRESETS,
    templates: templateCatalog(),
  })));

  app.get("/api/studio/templates/:id/thumbnail", async (req, res) => {
    const id = String(req.params.id);
    if (!/^[a-z0-9-]+$/i.test(id)) {
      res.status(404).json({ ok: false, error: "No preview" });
      return;
    }
    try {
      const file = templateThumbFile(id);
      try {
        const png = await readFile(file);
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.send(png);
        return;
      } catch {
        // Render on first request and cache.
      }
      const document = buildTemplateDocument(id);
      if (!document) {
        res.status(404).json({ ok: false, error: "Unknown template" });
        return;
      }
      const png = await renderThumbnailPng(document, file);
      if (!png) {
        res.status(404).json({ ok: false, error: "No preview available yet" });
        return;
      }
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.send(png);
    } catch {
      res.status(404).json({ ok: false, error: "No preview available yet" });
    }
  });

  app.post("/api/studio/projects/:id/template", wrap(async (req) => {
    const templateId = typeof req.body?.templateId === "string" ? req.body.templateId : undefined;
    const document = templateId ? buildTemplateDocument(templateId) : null;
    if (!document) throw new Error("Unknown template.");
    const meta = await saveDocument(String(req.params.id), document);
    if (!meta) throw new Error("That project does not exist.");
    // Push the template to the live canvas so it is immediately editable.
    if (await isCanvasReady()) {
      await replaceDocument(document);
    }
    return { project: meta };
  }));

  /* ---------------- canvas operations ---------------- */

  app.post("/api/studio/projects/:id/mcp", wrap(async (req) => {
    const tool = typeof req.body?.tool === "string" ? req.body.tool : "";
    const args = req.body?.arguments && typeof req.body.arguments === "object" ? req.body.arguments : {};
    if (!tool) throw new Error("A tool name is required.");
    if (tool.length > 64 || Object.keys(args).length > 24) throw new Error("Invalid tool request.");
    const result = await mcpCall("tools/call", { name: tool, arguments: args });
    const version = await fetchVersion();
    return { ok: true, result, version };
  }));

  app.get("/api/studio/projects/:id/version", wrap(async () => {
    const version = await fetchVersion();
    return { version };
  }));

  /* ---------------- exports ---------------- */

  app.post("/api/studio/projects/:id/export", wrap(async (req) => {
    const format = String(req.body?.format ?? "png");
    if (!["png", "jpeg", "webp", "pdf"].includes(format)) throw new Error("Unsupported format.");
    const scale = format === "pdf" ? 1 : clampSize(req.body?.scale ?? 1, 1) / 100;
    const pageIndex = typeof req.body?.pageIndex === "number" ? Math.max(0, req.body.pageIndex) : undefined;
    const project = await getProject(String(req.params.id));
    if (!project) throw new Error("That project does not exist.");
    const document = project.document ?? (await fetchDocument().then((sync) => sync.document).catch(() => null));
    if (!document) throw new Error("This project has no document yet.");
    const bytes = format === "pdf"
      ? await exportPdf({ document, activePageIndex: pageIndex })
      : await exportRaster({ document, format, scale: Math.max(0.1, Math.min(4, scale)), activePageIndex: pageIndex });
    const base = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "design";
    const fileName = `${base}${typeof pageIndex === "number" ? `-page-${pageIndex + 1}` : ""}.${format === "jpeg" ? "jpg" : format}`;
    const downloadId = `export-${randomBytes(6).toString("hex")}`;
    const dir = clyraDataPath("studio", "exports");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, downloadId), bytes);
    return { ok: true, downloadUrl: `/api/studio/exports/${downloadId}?name=${encodeURIComponent(fileName)}`, fileName, bytes: bytes.length };
  }));

  app.get("/api/studio/exports/:id", async (req, res) => {
    const id = String(req.params.id);
    if (!/^export-[a-z0-9]+$/i.test(id)) {
      res.status(404).end();
      return;
    }
    const file = path.join(clyraDataPath("studio", "exports"), id);
    try {
      await stat(file);
      const name = typeof req.query.name === "string" && req.query.name.length < 120 ? req.query.name : "export.png";
      res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/"/g, "")}"`);
      res.setHeader("Content-Type", name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".jpg") ? "image/jpeg" : name.endsWith(".webp") ? "image/webp" : "image/png");
      res.sendFile(file, () => {
        // Best-effort cleanup after the client downloads the file.
        void rm(file, { force: true }).catch(() => undefined);
      });
    } catch {
      res.status(404).end();
    }
  });

  /* ---------------- AI ---------------- */

  app.post("/api/studio/ai/generate", async (req, res) => {
    const prompt = String(req.body?.prompt ?? "").trim();
    if (!prompt) {
      res.status(400).json({ ok: false, error: "Describe what you would like to create." });
      return;
    }
    try {
      const quota = await getQuotaStatus();
      if (quota.state === "exceeded") {
        res.status(402).json({ ok: false, error: "AI usage limit reached for this billing period." });
        return;
      }
    } catch {
      // Quota service unavailable — proceed; the provider call itself is still metered.
    }
    const format = String(req.body?.format ?? "custom");
    const preset = formatPreset(format);
    const width = clampSize(req.body?.width, preset.width);
    const height = clampSize(req.body?.height, preset.height);
    const projectId = typeof req.body?.projectId === "string" ? req.body.projectId : undefined;

    // Point the canvas at a clean, correctly-sized document before generation.
    if (await isCanvasReady()) {
      const existing = projectId ? await readStoredDocument(projectId) : null;
      const starter = existing ?? blankDocument(width, height);
      try {
        await replaceDocument(starter);
      } catch {
        // The agent can still work against whatever the canvas holds.
      }
    }
    const fullPrompt = buildCreatePrompt(prompt, preset.label, width, height);
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    const send = (event: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    try {
      await streamAiTurn({
        prompt: fullPrompt,
        history: Array.isArray(req.body?.history) ? (req.body.history as Array<{ role: "user" | "assistant"; content: string }>).slice(-12) : [],
        onEvent: (event) => send(event),
        signal: req.signal ?? undefined,
      });
      let document: PenDocument | null = null;
      try {
        document = (await fetchDocument()).document;
      } catch {
        // Autosave best-effort — generation succeeded even if the fetch failed.
      }
      if (document && projectId) {
        await saveDocument(projectId, document);
        void renderThumbnailPng(document, path.join(clyraDataPath("studio", "projects", projectId, "thumbnail.png"))).then((png) => {
          if (png) void writeThumbnail(projectId, png);
        });
      }
      send({ done: true, saved: Boolean(document && projectId) });
    } catch (error) {
      send({ error: error instanceof Error ? error.message : "Design generation failed" });
    }
    res.end();
  });

  app.post("/api/studio/projects/:id/ai/edit", async (req, res) => {
    const prompt = String(req.body?.prompt ?? "").trim();
    if (!prompt) {
      res.status(400).json({ ok: false, error: "Describe the change you would like." });
      return;
    }
    try {
      const quota = await getQuotaStatus();
      if (quota.state === "exceeded") {
        res.status(402).json({ ok: false, error: "AI usage limit reached for this billing period." });
        return;
      }
    } catch {
      // Proceed; provider calls remain metered.
    }
    const projectId = String(req.params.id);
    const stored = await readStoredDocument(projectId);
    const selection = Array.isArray(req.body?.selectedIds) ? (req.body.selectedIds as string[]).filter((id) => typeof id === "string").slice(0, 12) : [];
    const activePageId = typeof req.body?.activePageId === "string" ? req.body.activePageId : undefined;

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    const send = (event: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    try {
      await streamAiTurn({
        prompt: buildEditPrompt(prompt),
        history: Array.isArray(req.body?.history) ? (req.body.history as Array<{ role: "user" | "assistant"; content: string }>).slice(-12) : [],
        document: stored ?? undefined,
        selectedIds: selection,
        activePageId,
        onEvent: (event) => send(event),
        signal: req.signal ?? undefined,
      });
      let document: PenDocument | null = null;
      try {
        document = (await fetchDocument()).document;
      } catch {
        // Best-effort save.
      }
      if (document) {
        await saveDocument(projectId, document);
        void renderThumbnailPng(document, path.join(clyraDataPath("studio", "projects", projectId, "thumbnail.png"))).then((png) => {
          if (png) void writeThumbnail(projectId, png);
        });
      }
      send({ done: true, saved: Boolean(document) });
    } catch (error) {
      send({ error: error instanceof Error ? error.message : "The change could not be applied" });
    }
    res.end();
  });

  app.post("/api/studio/projects/:id/ai/variations", wrap(async (req) => {
    const count = Math.max(1, Math.min(4, Number(req.body?.count) || 3));
    const projectId = String(req.params.id);
    const stored = await readStoredDocument(projectId);
    if (!stored) throw new Error("That project has no document yet.");
    const direction = typeof req.body?.direction === "string" && req.body.direction.trim() ? req.body.direction : "Explore distinct compositions: change the layout, the emphasis and the colour relationships between versions.";
    const prompts = Array.from({ length: count }, (_unused, index) =>
      buildVariationPrompt(`${direction} Variation ${index + 1} of ${count}.`),
    );
    return { prompts, note: "Each variation runs as its own design turn against the live canvas; the panel streams them one at a time." };
  }));

  app.post("/api/studio/projects/:id/ai/resize", wrap(async (req) => {
    const width = clampSize(req.body?.width, 1080);
    const height = clampSize(req.body?.height, 1350);
    const format = typeof req.body?.format === "string" ? req.body.format : "custom";
    const projectId = String(req.params.id);
    const stored = await readStoredDocument(projectId);
    if (!stored) throw new Error("That project has no document yet.");
    // Deterministic fallback: resize the artboard. The AI edit route can then
    // recompose the content on top of the resized canvas.
    const resized = resizeArtboard(stored, width, height);
    await saveDocument(projectId, resized);
    if (await isCanvasReady()) await replaceDocument(resized);
    const preset = formatPreset(format);
    return {
      ok: true,
      project: await renameProject(projectId, (await getProject(projectId))?.name ?? ""),
      label: preset.label,
      width,
      height,
      prompt: buildResizePrompt(preset.label, width, height),
    };
  }));

  app.post("/api/studio/projects/:id/ai/review", wrap(async (req) => {
    const projectId = String(req.params.id);
    const project = await getProject(projectId);
    if (!project?.document) throw new Error("That project has no document yet.");
    const issues = await reviewDocument(project.document, { recordUsage });
    return { issues };
  }));

  /* ---------------- brand kits ---------------- */

  app.get("/api/studio/brand-kits", wrap(async () => ({ kits: await listBrandKits() })));

  app.post("/api/studio/brand-kits", wrap(async (req) => {
    const kit = await saveBrandKit({
      name: typeof req.body?.name === "string" ? req.body.name : "",
      colors: normalizeKitColors(req.body?.colors),
      fonts: normalizeKitFonts(req.body?.fonts),
      logoText: typeof req.body?.logoText === "string" ? req.body.logoText : undefined,
      note: typeof req.body?.note === "string" ? req.body.note : undefined,
    });
    return { kit };
  }));

  app.put("/api/studio/brand-kits/:id", wrap(async (req) => {
    const kit = await saveBrandKit({
      id: String(req.params.id),
      name: typeof req.body?.name === "string" ? req.body.name : "",
      colors: normalizeKitColors(req.body?.colors),
      fonts: normalizeKitFonts(req.body?.fonts),
      logoText: typeof req.body?.logoText === "string" ? req.body.logoText : undefined,
      note: typeof req.body?.note === "string" ? req.body.note : undefined,
    });
    return { kit };
  }));

  app.delete("/api/studio/brand-kits/:id", wrap(async (req) => {
    const ok = await deleteBrandKit(String(req.params.id));
    if (!ok) throw new Error("That brand kit does not exist.");
    return { ok: true };
  }));

  app.post("/api/studio/projects/:id/apply-brand", wrap(async (req) => {
    const projectId = String(req.params.id);
    const kitId = typeof req.body?.kitId === "string" ? req.body.kitId : undefined;
    const kits = await listBrandKits();
    const kit: StudioBrandKit | undefined = kitId
      ? kits.find((candidate) => candidate.id === kitId)
      : typeof req.body?.kit === "object" && req.body.kit ? (req.body.kit as StudioBrandKit) : undefined;
    if (!kit) throw new Error("Choose a brand kit to apply.");
    const project = await getProject(projectId);
    if (!project?.document) throw new Error("That project has no document yet.");
    const branded = applyBrandKit(project.document, kit);
    await saveDocument(projectId, branded);
    if (await isCanvasReady()) await replaceDocument(branded);
    void renderThumbnailPng(branded, path.join(clyraDataPath("studio", "projects", projectId, "thumbnail.png"))).then((png) => {
      if (png) void writeThumbnail(projectId, png);
    });
    return { ok: true, project: await getProject(projectId) };
  }));

  /* ---------------- uploads & assets ---------------- */

  app.get("/api/studio/uploads", wrap(async () => ({ assets: await listAssets() })));

  app.post("/api/studio/uploads", wrap(async (req) => {
    const base64 = typeof req.body?.dataBase64 === "string" ? req.body.dataBase64 : "";
    const name = typeof req.body?.name === "string" ? req.body.name.slice(0, 120) : "image";
    const mime = typeof req.body?.mime === "string" ? req.body.mime : undefined;
    if (!base64) throw new Error("Choose an image to upload.");
    const match = /^data:([\w./+-]+);base64,(.+)$/s.exec(base64);
    const resolvedMime = match ? match[1] : mime;
    const allowed = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];
    if (!resolvedMime || !allowed.includes(resolvedMime)) throw new Error("Supported formats: PNG, JPEG, WebP, GIF and SVG.");
    const bytes = match ? match[2] : base64;
    if (bytes.length > 24_000_000) throw new Error("Images larger than ~18 MB cannot be uploaded yet.");
    const buffer = Buffer.from(bytes, "base64");
    if (buffer.length > 18_000_000) throw new Error("Images larger than ~18 MB cannot be uploaded yet.");
    const asset = await createAsset({ name, mime: resolvedMime, buffer });
    return { asset, url: `/api/studio/assets/${asset.id}` };
  }));

  app.get("/api/studio/assets/:id", async (req, res) => {
    const found = await getAssetFile(String(req.params.id));
    if (!found) {
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", found.meta.mime);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.sendFile(found.file);
  });

  app.delete("/api/studio/uploads/:id", wrap(async (req) => {
    const ok = await deleteAsset(String(req.params.id));
    if (!ok) throw new Error("That upload does not exist.");
    return { ok: true };
  }));

  app.post("/api/studio/projects/:id/add-asset", wrap(async (req) => {
    const assetId = typeof req.body?.assetId === "string" ? req.body.assetId : "";
    const found = await getAssetFile(assetId);
    if (!found) throw new Error("That upload does not exist.");
    const width = clampSize(req.body?.width, 400);
    const height = clampSize(req.body?.height, 400);
    const x = clampSize(req.body?.x, 0);
    const y = clampSize(req.body?.y, 0);
    const result = await mcpCall("tools/call", {
      name: "insert_node",
      arguments: {
        kind: "rectangle",
        name: found.meta.name,
        x: String(x),
        y: String(y),
        width: String(width),
        height: String(height),
        data: {
          fill: [{ type: "image", url: `/api/studio/assets/${assetId}`, mode: "fit" }],
        },
      },
    });
    const text = mcpToolText(result);
    const projectId = String(req.params.id);
    try {
      const document = (await fetchDocument()).document;
      await saveDocument(projectId, document);
    } catch {
      // The insert still happened on the canvas; the next autosave catches it.
    }
    return { ok: true, inserted: text ? true : undefined };
  }));
}

function normalizeKitColors(colors: unknown): { primary: string; secondary: string; background: string; text: string; accent?: string } {
  const value = (colors ?? {}) as Record<string, unknown>;
  const hex = (raw: unknown, fallback: string) => (typeof raw === "string" && /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.test(raw.trim()) ? raw.trim() : fallback);
  return {
    primary: hex(value.primary, "#1E6FFF"),
    secondary: hex(value.secondary, "#0F1220"),
    background: hex(value.background, "#FFFFFF"),
    text: hex(value.text, "#1C1C1E"),
    ...(typeof value.accent === "string" && /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.test(value.accent.trim()) ? { accent: value.accent.trim() } : {}),
  };
}

function normalizeKitFonts(fonts: unknown): { headings: string; body: string } {
  const value = (fonts ?? {}) as Record<string, unknown>;
  const allowed = ["Inter", "Poppins", "Roboto", "Montserrat", "Open Sans", "Lato", "Raleway", "DM Sans", "Playfair Display", "Nunito", "Source Sans 3"];
  const pick = (raw: unknown, fallback: string) => (typeof raw === "string" && allowed.includes(raw) ? raw : fallback);
  return { headings: pick(value.headings, "Inter"), body: pick(value.body, "Inter") };
}

export { cloneDocument };
