/** Typed fetch client for the Clyra Studio API. */

import type {
  StudioAsset,
  StudioBrandKit,
  StudioFormatPreset,
  StudioProjectMeta,
  StudioReviewIssue,
  StudioTemplateMeta,
} from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return payload as T;
}

export interface StudioCatalog {
  categories: string[];
  formats: StudioFormatPreset[];
  templates: StudioTemplateMeta[];
}

export interface StudioProjectWithDoc {
  project: StudioProjectMeta & { document: unknown | null };
}

export const studioApi = {
  health: () =>
    request<{ ok: boolean; editorUrl: string; editorReady: boolean }>("/api/studio/health"),

  catalog: () => request<StudioCatalog>("/api/studio/templates"),

  listProjects: () => request<{ projects: StudioProjectMeta[] }>("/api/studio/projects"),

  createProject: (input: {
    name?: string;
    format?: string;
    width?: number;
    height?: number;
    templateId?: string;
  }) =>
    request<{ project: StudioProjectMeta }>("/api/studio/projects", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getProject: (id: string) => request<StudioProjectWithDoc>(`/api/studio/projects/${encodeURIComponent(id)}`),

  renameProject: (id: string, name: string) =>
    request<{ project: StudioProjectMeta }>(`/api/studio/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ name }),
    }),

  saveDocument: (id: string, document: unknown) =>
    request<{ project: StudioProjectMeta }>(`/api/studio/projects/${encodeURIComponent(id)}/document`, {
      method: "POST",
      body: JSON.stringify({ document }),
    }),

  duplicateProject: (id: string) =>
    request<{ project: StudioProjectMeta }>(`/api/studio/projects/${encodeURIComponent(id)}/duplicate`, {
      method: "POST",
    }),

  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/studio/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),

  canvasVersion: (id: string) =>
    request<{ version: number }>(`/api/studio/projects/${encodeURIComponent(id)}/version`),

  canvasState: () =>
    request<{ version: number; document: unknown }>("/api/studio/canvas-state"),

  mcpTool: (id: string, tool: string, args: Record<string, unknown> = {}) =>
    request<{ ok: boolean; result: unknown; version: number }>(
      `/api/studio/projects/${encodeURIComponent(id)}/mcp`,
      { method: "POST", body: JSON.stringify({ tool, arguments: args }) },
    ),

  applyTemplate: (id: string, templateId: string) =>
    request<{ project: StudioProjectMeta }>(`/api/studio/projects/${encodeURIComponent(id)}/template`, {
      method: "POST",
      body: JSON.stringify({ templateId }),
    }),

  exportProject: (id: string, input: { format: string; scale?: number; pageIndex?: number }) =>
    request<{ ok: boolean; downloadUrl: string; fileName: string; bytes: number }>(
      `/api/studio/projects/${encodeURIComponent(id)}/export`,
      { method: "POST", body: JSON.stringify(input) },
    ),

  applyBrand: (id: string, kitId: string) =>
    request<{ ok: boolean }>(`/api/studio/projects/${encodeURIComponent(id)}/apply-brand`, {
      method: "POST",
      body: JSON.stringify({ kitId }),
    }),

  listBrandKits: () => request<{ kits: StudioBrandKit[] }>("/api/studio/brand-kits"),

  saveBrandKit: (kit: Partial<StudioBrandKit>) =>
    request<{ kit: StudioBrandKit }>("/api/studio/brand-kits", {
      method: "POST",
      body: JSON.stringify(kit),
    }),

  updateBrandKit: (kit: Partial<StudioBrandKit> & { id: string }) =>
    request<{ kit: StudioBrandKit }>(`/api/studio/brand-kits/${encodeURIComponent(kit.id)}`, {
      method: "PUT",
      body: JSON.stringify(kit),
    }),

  deleteBrandKit: (id: string) =>
    request<{ ok: boolean }>(`/api/studio/brand-kits/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listUploads: () => request<{ assets: StudioAsset[] }>("/api/studio/uploads"),

  uploadAsset: (input: { name: string; mime: string; dataBase64: string }) =>
    request<{ asset: StudioAsset; url: string }>("/api/studio/uploads", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteUpload: (id: string) =>
    request<{ ok: boolean }>(`/api/studio/uploads/${encodeURIComponent(id)}`, { method: "DELETE" }),

  addAssetToDesign: (projectId: string, input: { assetId: string; width?: number; height?: number; x?: number; y?: number }) =>
    request<{ ok: boolean }>(`/api/studio/projects/${encodeURIComponent(projectId)}/add-asset`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  review: (id: string) =>
    request<{ issues: StudioReviewIssue[] }>(`/api/studio/projects/${encodeURIComponent(id)}/ai/review`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
};

export interface StudioAiStreamCallbacks {
  onEvent: (event: Record<string, unknown>) => void;
  signal?: AbortSignal;
}

export async function streamStudioAi(
  url: string,
  body: Record<string, unknown>,
  callbacks: StudioAiStreamCallbacks,
): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: callbacks.signal,
  });
  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    let message = `Generation failed (${response.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      // Keep the status-based message.
    }
    throw new Error(message);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      try {
        const event = JSON.parse(raw) as Record<string, unknown>;
        callbacks.onEvent(event);
        if (event.error) throw new Error(String(event.error));
      } catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }
    }
  }
}
