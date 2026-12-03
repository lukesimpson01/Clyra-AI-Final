/**
 * Clyra Studio — project, asset and brand-kit persistence.
 *
 * Local-first, matching the rest of Clyra: files under the Clyra data root
 * (`studio/`), never localStorage. Documents are saved as plain `.pen` JSON
 * snapshots so they remain fully portable to the OpenPencil editor.
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { clyraDataPath } from "../runtime-paths";
import { cloneDocument, documentSize, isPenDocument, type PenDocument } from "./pen-format";

export interface StudioProjectMeta {
  id: string;
  name: string;
  format: string;
  width: number;
  height: number;
  createdAt: string;
  updatedAt: string;
  source: "blank" | "template" | "ai";
  templateId?: string;
  hasThumbnail: boolean;
}

export interface StudioProject extends StudioProjectMeta {
  document: PenDocument | null;
}

export interface StudioAsset {
  id: string;
  name: string;
  mime: string;
  bytes: number;
  width?: number;
  height?: number;
  createdAt: string;
  kind: "image";
}

export interface StudioBrandKit {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  colors: { primary: string; secondary: string; background: string; text: string; accent?: string };
  fonts: { headings: string; body: string };
  logoText?: string;
  note?: string;
}

const studioRoot = () => clyraDataPath("studio");
const projectsRoot = () => clyraDataPath("studio", "projects");
const assetsRoot = () => clyraDataPath("studio", "assets");
const brandKitsFile = () => clyraDataPath("studio", "brand-kits.json");

export function safeProjectId(id: string): string {
  return /^[a-z0-9][a-z0-9-]{0,80}$/i.test(id) ? id : `project-${createHash("sha1").update(id).digest("hex").slice(0, 12)}`;
}

function projectDir(id: string): string {
  return path.join(projectsRoot(), safeProjectId(id));
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2), "utf8");
}

function slugifyName(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return slug || "design";
}

export async function createProject(input: {
  name?: string;
  format?: string;
  width?: number;
  height?: number;
  templateId?: string;
  document?: PenDocument;
  source?: StudioProjectMeta["source"];
}): Promise<StudioProject> {
  const name = String(input.name ?? "").trim() || "Untitled design";
  const id = `${slugifyName(name)}-${randomBytes(3).toString("hex")}`;
  const now = new Date().toISOString();
  const size = input.document && isPenDocument(input.document)
    ? documentSize(input.document)
    : { width: Number(input.width) || 1200, height: Number(input.height) || 800 };
  const meta: StudioProjectMeta = {
    id,
    name,
    format: String(input.format ?? "custom"),
    width: Math.round(size.width),
    height: Math.round(size.height),
    createdAt: now,
    updatedAt: now,
    source: input.source ?? (input.templateId ? "template" : "blank"),
    templateId: input.templateId,
    hasThumbnail: false,
  };
  await mkdir(projectDir(id), { recursive: true });
  await writeJson(path.join(projectDir(id), "metadata.json"), meta);
  if (input.document && isPenDocument(input.document)) {
    await writeJson(path.join(projectDir(id), "document.json"), input.document);
  }
  return { ...meta, document: input.document ?? null };
}

export async function listProjects(): Promise<StudioProjectMeta[]> {
  try {
    const entries = await readdir(projectsRoot(), { withFileTypes: true });
    const projects: StudioProjectMeta[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const meta = await readJson<StudioProjectMeta>(path.join(projectsRoot(), entry.name, "metadata.json"));
      if (meta && meta.id === entry.name) projects.push(meta);
    }
    return projects.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  } catch {
    return [];
  }
}

export async function getProject(id: string): Promise<StudioProject | null> {
  const meta = await readJson<StudioProjectMeta>(path.join(projectDir(id), "metadata.json"));
  if (!meta || meta.id !== safeProjectId(id)) return null;
  const document = await readJson<PenDocument>(path.join(projectDir(id), "document.json"));
  return { ...meta, document };
}

export async function renameProject(id: string, name: string): Promise<StudioProjectMeta | null> {
  const meta = await readJson<StudioProjectMeta>(path.join(projectDir(id), "metadata.json"));
  if (!meta) return null;
  const clean = name.trim().slice(0, 120) || "Untitled design";
  const next = { ...meta, name: clean, updatedAt: new Date().toISOString() };
  await writeJson(path.join(projectDir(id), "metadata.json"), next);
  return next;
}

export async function saveDocument(id: string, document: PenDocument): Promise<StudioProjectMeta | null> {
  const meta = await readJson<StudioProjectMeta>(path.join(projectDir(id), "metadata.json"));
  if (!meta || !isPenDocument(document)) return null;
  const size = documentSize(document);
  const next = { ...meta, updatedAt: new Date().toISOString(), width: Math.round(size.width), height: Math.round(size.height) };
  await writeJson(path.join(projectDir(id), "document.json"), document);
  await writeJson(path.join(projectDir(id), "metadata.json"), next);
  return next;
}

export async function duplicateProject(id: string): Promise<StudioProject | null> {
  const source = await getProject(id);
  if (!source) return null;
  const copy = await createProject({
    name: `${source.name} copy`,
    format: source.format,
    width: source.width,
    height: source.height,
    document: source.document ? cloneDocument(source.document) : undefined,
    source: source.source,
  });
  const thumb = await readThumbnail(id);
  if (thumb && copy) await writeThumbnail(copy.id, thumb);
  return copy;
}

export async function deleteProject(id: string): Promise<boolean> {
  try {
    await rm(projectDir(id), { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

export async function writeThumbnail(id: string, buffer: Buffer): Promise<void> {
  if (!buffer || buffer.length === 0) return;
  await writeFile(path.join(projectDir(id), "thumbnail.png"), buffer);
  const meta = await readJson<StudioProjectMeta>(path.join(projectDir(id), "metadata.json"));
  if (meta) await writeJson(path.join(projectDir(id), "metadata.json"), { ...meta, hasThumbnail: true });
}

export async function readThumbnail(id: string): Promise<Buffer | null> {
  try {
    const buffer = await readFile(path.join(projectDir(id), "thumbnail.png"));
    return buffer.length > 0 ? buffer : null;
  } catch {
    return null;
  }
}

/* ---------------- assets ---------------- */

export async function createAsset(input: { name: string; mime: string; buffer: Buffer }): Promise<StudioAsset> {
  const id = `${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
  const ext = input.mime === "image/jpeg" ? "jpg" : input.mime === "image/webp" ? "webp" : input.mime === "image/svg+xml" ? "svg" : "png";
  const dir = path.join(assetsRoot(), id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, `asset.${ext}`), input.buffer);
  const meta: StudioAsset = {
    id,
    name: input.name.slice(0, 120),
    mime: input.mime,
    bytes: input.buffer.length,
    createdAt: new Date().toISOString(),
    kind: "image",
  };
  await writeJson(path.join(dir, "meta.json"), meta);
  return meta;
}

export async function listAssets(): Promise<StudioAsset[]> {
  try {
    const entries = await readdir(assetsRoot(), { withFileTypes: true });
    const assets: StudioAsset[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const meta = await readJson<StudioAsset>(path.join(assetsRoot(), entry.name, "meta.json"));
      if (meta) assets.push(meta);
    }
    return assets.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
}

export async function getAssetFile(id: string): Promise<{ file: string; meta: StudioAsset } | null> {
  if (!/^[a-z0-9-]+$/i.test(id)) return null;
  const dir = path.join(assetsRoot(), id);
  const meta = await readJson<StudioAsset>(path.join(dir, "meta.json"));
  if (!meta) return null;
  const ext = meta.mime === "image/jpeg" ? "jpg" : meta.mime === "image/webp" ? "webp" : meta.mime === "image/svg+xml" ? "svg" : "png";
  try {
    const file = path.join(dir, `asset.${ext}`);
    await stat(file);
    return { file, meta };
  } catch {
    return null;
  }
}

export async function deleteAsset(id: string): Promise<boolean> {
  if (!/^[a-z0-9-]+$/i.test(id)) return false;
  try {
    await rm(path.join(assetsRoot(), id), { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

/* ---------------- brand kits ---------------- */

export async function listBrandKits(): Promise<StudioBrandKit[]> {
  const kits = await readJson<StudioBrandKit[]>(brandKitsFile());
  if (!Array.isArray(kits)) return [];
  return kits.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export async function saveBrandKit(input: Omit<StudioBrandKit, "id" | "createdAt" | "updatedAt"> & { id?: string }): Promise<StudioBrandKit> {
  const kits = await listBrandKits();
  const now = new Date().toISOString();
  if (input.id) {
    const existing = kits.find((kit) => kit.id === input.id);
    if (!existing) throw new Error("That brand kit does not exist.");
    const next: StudioBrandKit = { ...existing, ...input, id: existing.id, updatedAt: now };
    await writeJson(brandKitsFile(), kits.map((kit) => (kit.id === next.id ? next : kit)));
    return next;
  }
  const kit: StudioBrandKit = {
    id: `kit-${randomBytes(4).toString("hex")}`,
    name: input.name.trim().slice(0, 80) || "Untitled brand",
    colors: input.colors,
    fonts: input.fonts,
    logoText: input.logoText?.slice(0, 60),
    note: input.note?.slice(0, 300),
    createdAt: now,
    updatedAt: now,
  };
  await writeJson(brandKitsFile(), [...kits, kit]);
  return kit;
}

export async function deleteBrandKit(id: string): Promise<boolean> {
  const kits = await listBrandKits();
  const next = kits.filter((kit) => kit.id !== id);
  if (next.length === kits.length) return false;
  await writeJson(brandKitsFile(), next);
  return true;
}
