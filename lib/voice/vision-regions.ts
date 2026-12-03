export type VoiceVisionRegion = {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
};

/** Parse and validate normalized object boxes returned by the vision model. */
export function parseVoiceVisionRegions(value: unknown): VoiceVisionRegion[] {
  const raw = String(value || "").trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let parsed: { regions?: unknown[] };
  try {
    parsed = JSON.parse(raw.slice(start, end + 1)) as { regions?: unknown[] };
  } catch {
    return [];
  }
  return (Array.isArray(parsed.regions) ? parsed.regions : []).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const x = Number(row.x), y = Number(row.y), width = Number(row.width), height = Number(row.height);
    const confidence = Number(row.confidence);
    const label = String(row.label || "").trim().slice(0, 48);
    if (!label || ![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1.02 || y + height > 1.02) return [];
    return [{ label, x, y, width, height, confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0.5 }];
  }).slice(0, 5);
}
