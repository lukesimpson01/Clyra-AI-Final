/** Small shared helpers for Studio UI components. */

export function formatDimensionLabel(width: number, height: number): string {
  return `${Math.round(width)} × ${Math.round(height)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function parsePagesFromDocument(document: unknown): Array<{ id: string; name: string }> {
  if (!document || typeof document !== "object") return [];
  const doc = document as { pages?: Array<{ id?: string; name?: string }>; children?: unknown[] };
  if (Array.isArray(doc.pages) && doc.pages.length > 0) {
    return doc.pages
      .filter((page) => page && typeof page.id === "string")
      .map((page, index) => ({ id: String(page.id), name: typeof page.name === "string" && page.name ? page.name : `Page ${index + 1}` }));
  }
  return [{ id: "", name: "Page 1" }];
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
