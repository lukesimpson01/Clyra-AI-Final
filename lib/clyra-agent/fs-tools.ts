/**
 * Real, jailed local filesystem tools for the Mission Runtime / Hermes tool
 * catalog. The path-resolution logic below is ported from the (removed)
 * `lib/bots/host-files.ts` — it is the one audited route to the signed-in
 * user's files: everything is resolved against and confined to the user's
 * home directory, never an operating-system root such as /etc or /System.
 */
import { homedir } from "node:os";
import { realpathSync, constants as fsConstants } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Json, ToolExecutionContext, ToolResult } from "./core";

export class FileAccessViolationError extends Error {
  constructor(message: string, public readonly path: string) {
    super(message);
  }
}

const MAX_READ_BYTES = 750_000;
const MAX_LIST_ENTRIES = 500;

function realpathIfPossible(target: string): string {
  let current = path.normalize(target);
  const tail: string[] = [];
  for (let depth = 0; depth < 64; depth += 1) {
    try {
      return path.join(realpathSync(current), ...tail);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.normalize(target);
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
  return path.normalize(target);
}

export function userFilesRoot() {
  return realpathIfPossible(homedir());
}

/** Resolve a caller-supplied path against the user's home directory and
 * reject anything that would escape it (`..`, an absolute OS path outside
 * the root, or a null byte). */
export function resolveInUserFiles(candidate: string): string {
  const root = userFilesRoot();
  const raw = String(candidate ?? "").trim();
  if (raw.includes("\0")) throw new FileAccessViolationError("Path contains a null byte.", raw);

  const expanded = raw === "~" ? root : raw.startsWith("~/") ? path.join(root, raw.slice(2)) : raw;
  const joined = !expanded
    ? root
    : path.isAbsolute(expanded)
      ? path.normalize(expanded)
      : path.resolve(root, expanded);
  const resolved = realpathIfPossible(joined);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new FileAccessViolationError("That path is outside the signed-in user's files.", raw);
  }
  return resolved;
}

function violation(error: unknown): ToolResult | null {
  if (error instanceof FileAccessViolationError) {
    return { ok: false, error: { code: "PERMISSION_REQUIRED", message: error.message } };
  }
  return null;
}

export async function filesList(args: Json): Promise<ToolResult> {
  const input = args as { path?: string };
  try {
    const target = resolveInUserFiles(input.path || "~");
    const stat = await fs.stat(target);
    if (!stat.isDirectory()) {
      return { ok: false, error: { code: "INVALID_ARGUMENTS", message: "That path is not a directory." } };
    }
    const names = (await fs.readdir(target)).slice(0, MAX_LIST_ENTRIES);
    const entries = await Promise.all(names.map(async (name) => {
      const entryPath = path.join(target, name);
      try {
        const entryStat = await fs.stat(entryPath);
        return { name, type: entryStat.isDirectory() ? "dir" : "file", size: entryStat.size, modifiedAt: entryStat.mtimeMs };
      } catch {
        return { name, type: "unknown", size: 0, modifiedAt: 0 };
      }
    }));
    return {
      ok: true,
      data: { path: target, entries: entries as unknown as Json },
      evidence: [{ kind: "record", value: target }],
    };
  } catch (error) {
    return violation(error) || { ok: false, error: { code: "FILE_NOT_FOUND", message: error instanceof Error ? error.message : "The directory could not be listed." } };
  }
}

const FILE_SCAN_IGNORED = new Set([
  "node_modules", ".git", ".ssh", ".gnupg", ".aws", ".azure", ".config", ".cache",
  ".npm", ".rustup", ".cargo", ".local", ".Trash", "Caches", "Saved Application State",
  "Containers", "Application Support", ".clyra", "dist", "build", ".next", "coverage",
]);
const SECRET_FILE_NAME = /^(?:\.env(?:\..*)?|credentials(?:\..*)?|secrets?(?:\..*)?|id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx|sqlite|db|wallet))$/i;
const MAX_SCAN_FILES = 30_000;

async function scanUserFiles(options: { query?: string; limit?: number; days?: number }) {
  const root = userFilesRoot();
  const query = String(options.query || "").trim().toLowerCase();
  const limit = Math.max(1, Math.min(50, Math.floor(options.limit || 30)));
  const cutoff = options.days && options.days > 0 ? Date.now() - Math.min(3650, options.days) * 86_400_000 : 0;
  const found: Array<{ path: string; name: string; size: number; modifiedAt: number; type: "file" }> = [];
  let scanned = 0;
  let truncated = false;
  async function walk(dir: string, depth: number) {
    if (depth > 8 || scanned >= MAX_SCAN_FILES || found.length >= limit * 4) { truncated = true; return; }
    let entries: import("node:fs").Dirent[];
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (scanned >= MAX_SCAN_FILES || found.length >= limit * 4) { truncated = true; return; }
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (FILE_SCAN_IGNORED.has(entry.name)) continue;
        await walk(path.join(dir, entry.name), depth + 1);
        continue;
      }
      if (!entry.isFile() || SECRET_FILE_NAME.test(entry.name)) continue;
      scanned += 1;
      const absolute = path.join(dir, entry.name);
      try {
        const stat = await fs.stat(absolute);
        if (cutoff && stat.mtimeMs < cutoff) continue;
        const relative = path.relative(root, absolute).replace(/\\/g, "/");
        if (query && !relative.toLowerCase().includes(query)) continue;
        found.push({ path: relative, name: entry.name, size: stat.size, modifiedAt: stat.mtimeMs, type: "file" });
      } catch { /* file disappeared during scan */ }
    }
  }
  await walk(root, 0);
  found.sort((a, b) => b.modifiedAt - a.modifiedAt);
  return { entries: found.slice(0, limit), scanned, truncated };
}

/** Search file and folder names in the user's home directory without reading file contents. */
export async function filesSearch(args: Json): Promise<ToolResult> {
  const query = String((args as { query?: string }).query || "").trim();
  if (query.length < 2) return { ok: false, error: { code: "INVALID_ARGUMENTS", message: "Enter at least two characters to search file names." } };
  const result = await scanUserFiles({ query, limit: 30 });
  return {
    ok: true,
    data: {
      query,
      entries: result.entries as unknown as Json[],
      firstPath: result.entries[0]?.path || "",
      firstName: result.entries[0]?.name || "",
      firstModifiedAt: result.entries[0] ? new Date(result.entries[0].modifiedAt).toISOString() : "",
      scanned: result.scanned,
      truncated: result.truncated,
    },
    evidence: result.entries.map((entry) => ({ kind: "file" as const, value: entry.path })),
  };
}

/** Find recently edited user files by modification time; metadata only, no content is read. */
export async function filesRecent(args: Json): Promise<ToolResult> {
  const input = args as { limit?: number; days?: number };
  const result = await scanUserFiles({ limit: input.limit, days: input.days });
  return {
    ok: true,
    data: {
      entries: result.entries as unknown as Json[],
      firstPath: result.entries[0]?.path || "",
      firstName: result.entries[0]?.name || "",
      firstModifiedAt: result.entries[0] ? new Date(result.entries[0].modifiedAt).toISOString() : "",
      scanned: result.scanned,
      truncated: result.truncated,
    },
    evidence: result.entries.map((entry) => ({ kind: "file" as const, value: entry.path })),
  };
}

export async function filesRead(args: Json): Promise<ToolResult> {
  const input = args as { path?: string };
  try {
    const target = resolveInUserFiles(String(input.path || ""));
    const stat = await fs.stat(target);
    if (!stat.isFile()) return { ok: false, error: { code: "INVALID_ARGUMENTS", message: "That path is not a file." } };
    const truncated = stat.size > MAX_READ_BYTES;
    const handle = await fs.open(target, "r");
    let content: string;
    try {
      const buffer = Buffer.alloc(Math.min(stat.size, MAX_READ_BYTES));
      await handle.read(buffer, 0, buffer.length, 0);
      content = buffer.toString("utf8");
    } finally {
      await handle.close();
    }
    return {
      ok: true,
      data: { path: target, content, size: stat.size, truncated },
      evidence: [{ kind: "file", value: target }],
    };
  } catch (error) {
    return violation(error) || { ok: false, error: { code: "FILE_NOT_FOUND", message: error instanceof Error ? error.message : "The file could not be read." } };
  }
}

export async function filesWrite(args: Json): Promise<ToolResult> {
  const input = args as { path?: string; content?: string; mode?: "overwrite" | "append" };
  try {
    const target = resolveInUserFiles(String(input.path || ""));
    await fs.mkdir(path.dirname(target), { recursive: true });
    const content = String(input.content ?? "");
    if (input.mode === "append") await fs.appendFile(target, content, "utf8");
    else await fs.writeFile(target, content, "utf8");
    const stat = await fs.stat(target);
    return {
      ok: true,
      data: { path: target, bytesWritten: stat.size },
      evidence: [{ kind: "file", value: target }],
    };
  } catch (error) {
    return violation(error) || { ok: false, error: { code: "TOOL_CRASH", message: error instanceof Error ? error.message : "The file could not be written." } };
  }
}

export async function filesMove(args: Json): Promise<ToolResult> {
  const input = args as { from?: string; to?: string };
  try {
    const from = resolveInUserFiles(String(input.from || ""));
    // The destination need not exist yet, so resolve its parent directory
    // and rejoin the basename rather than resolving the (possibly missing)
    // target itself.
    const toRaw = String(input.to || "");
    const toParent = resolveInUserFiles(path.dirname(toRaw) || "~");
    const to = path.join(toParent, path.basename(toRaw));
    await fs.rename(from, to);
    return { ok: true, data: { from, to }, evidence: [{ kind: "file", value: to }] };
  } catch (error) {
    return violation(error) || { ok: false, error: { code: "TOOL_CRASH", message: error instanceof Error ? error.message : "The file could not be moved." } };
  }
}

export async function filesDelete(args: Json): Promise<ToolResult> {
  const input = args as { path?: string };
  try {
    const target = resolveInUserFiles(String(input.path || ""));
    if (target === userFilesRoot()) {
      return { ok: false, error: { code: "PERMISSION_REQUIRED", message: "Clyra will not delete the entire home directory." } };
    }
    const stat = await fs.stat(target);
    if (stat.isDirectory()) await fs.rm(target, { recursive: true });
    else await fs.unlink(target);
    return { ok: true, data: { path: target, deleted: true }, evidence: [{ kind: "record", value: target }] };
  } catch (error) {
    return violation(error) || { ok: false, error: { code: "FILE_NOT_FOUND", message: error instanceof Error ? error.message : "The file could not be deleted." } };
  }
}

/** Used by ServerMissionService's verifier: confirms the evidence path still
 * (or no longer, for a delete) exists on disk rather than trusting the
 * adapter's own return value. */
export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export type { ToolExecutionContext };
