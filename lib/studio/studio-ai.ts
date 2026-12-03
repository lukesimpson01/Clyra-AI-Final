/**
 * Clyra Studio — AI orchestration helpers.
 *
 * Design generation and editing run through the OpenPencil agent pipeline
 * (streamed canvas operations — see openpencil-client). This module adds the
 * structured, metered features that work on document snapshots: design review,
 * brand-kit application and smart resizing plans.
 */

import { chatComplete } from "../ai/provider-router";
import { cloneDocument, walkNodes, type PenDocument, type PenFill, type PenNode } from "./pen-format";
import type { StudioBrandKit } from "./studio-store";

/* ---------------- prompt building ---------------- */

export function buildCreatePrompt(prompt: string, formatLabel: string, width: number, height: number): string {
  return [
    `Create a complete ${formatLabel} design (${width}×${height}px) inside the active canvas.`,
    "Design direction: premium, minimal and calm — generous whitespace, a deliberate typographic hierarchy, one restrained accent colour, hairline dividers instead of heavy borders, and no decorative noise.",
    "Build the design with real canvas elements (frames, text, rectangles, gradients). Use Inter for body text and a serif display face like Playfair Display only where editorial character helps. Keep text contrast high and sizes readable at the target dimensions.",
    "Lay everything out on the current artboard, aligned to a consistent margin grid, and finish with a quick self-check: text must not overlap, nothing may clip the canvas edge.",
    "The user's request:",
    prompt,
  ].join("\n\n");
}

export function buildEditPrompt(prompt: string): string {
  return [
    "Refine the active design according to the request below. Preserve the existing composition unless the request explicitly asks to replace it — make targeted changes to the current elements.",
    "Keep the same design language: premium, minimal, calm, consistent spacing and typography.",
    "The user's request:",
    prompt,
  ].join("\n\n");
}

export function buildVariationPrompt(direction: string): string {
  return [
    `Create a new, genuinely different visual direction for this design, placed on the current page. ${direction}`,
    "Change the composition and hierarchy meaningfully — do not just swap the accent colour. Keep the same message and content, the same premium minimal quality, and the same canvas size.",
  ].join("\n\n");
}

export function buildResizePrompt(targetLabel: string, width: number, height: number): string {
  return [
    `Adapt this design to a ${targetLabel} canvas (${width}×${height}px).`,
    "Recompose the layout intelligently for the new aspect ratio: move, scale and reflow elements instead of simply stretching them. Preserve the visual identity, hierarchy and content.",
  ].join("\n\n");
}

/* ---------------- design review ---------------- */

export interface StudioReviewIssue {
  severity: "high" | "medium" | "low";
  area: string;
  message: string;
  fix?: { kind: "set_text" | "set_fill" | "set_font_size" | "align" | "nudge"; target: string; note: string };
}

const REVIEW_SYSTEM = `You review a visual design described as a structured tree of canvas nodes. Respond with JSON only: {"issues":[{"severity":"high|medium|low","area":"short label","message":"one concise sentence"}]}.
Check: text readability and contrast, alignment, inconsistent spacing, typography hierarchy, missing content, clipping, element overlap, poor visual balance.
Be honest and specific. Report at most 8 issues, ordered by severity. If the design is clean, return an empty array.`;

function summarizeDocument(doc: PenDocument): string {
  const lines: string[] = [];
  walkNodes(doc, (node) => {
    const frame = node.width ?? "?";
    const box = `${node.x ?? 0},${node.y ?? 0} ${frame}×${node.height ?? "?"}`;
    if (node.type === "text") {
      const content = Array.isArray(node.content) ? node.content.map((s) => String((s as { text?: unknown }).text ?? s)).join("") : String(node.content ?? "");
      lines.push(`text "${content.slice(0, 90)}" @${box} size=${node.fontSize ?? "?"} weight=${node.fontWeight ?? "?"} color=${colorOf(node)}`);
    } else {
      const fill = node.fill && Array.isArray(node.fill) && node.fill.length ? colorOf(node) : "none";
      lines.push(`${node.type} ${node.name ?? ""} @${box} fill=${fill}${node.type === "frame" || node.type === "group" ? ` children=${(node.children ?? []).length}` : ""}`);
    }
  });
  return lines.join("\n");
}

function colorOf(node: PenNode): string {
  const fill = node.fill as PenFill[] | undefined;
  const first = Array.isArray(fill) ? fill[0] : undefined;
  if (first && typeof first === "object" && first.type === "solid") return String(first.color ?? "?");
  if (first && typeof first === "object" && first.type === "image") return "image";
  return "?";
}

export interface ReviewOptions {
  recordUsage: (payload: unknown, feature: string, fallbackModel?: string) => void;
  model?: string;
}

export async function reviewDocument(doc: PenDocument, options: ReviewOptions): Promise<StudioReviewIssue[]> {
  const summary = summarizeDocument(doc);
  const result = await chatComplete({
    capability: "fast-text",
    messages: [
      { role: "system", content: REVIEW_SYSTEM },
      {
        role: "user",
        content: `Review this ${doc.children.length > 0 ? "single-page" : "multi-page"} design.\n\n${summary}\n\nReturn the issues JSON.`,
      },
    ],
    temperature: 0.2,
    maxTokens: 1_200,
    responseFormat: "json_object",
    timeoutMs: 60_000,
  });
  if (result.usage) options.recordUsage(result.usage, "studio-review", result.model);
  try {
    const parsed = JSON.parse(result.text) as { issues?: Array<{ severity?: string; area?: string; message?: string }> };
    if (!Array.isArray(parsed.issues)) return [];
    return parsed.issues
      .filter((issue) => issue && typeof issue.message === "string")
      .map((issue) => ({
        severity: issue.severity === "high" || issue.severity === "medium" ? issue.severity : "low",
        area: typeof issue.area === "string" ? issue.area.slice(0, 40) : "Design",
        message: issue.message!.slice(0, 240),
      }));
  } catch {
    return [];
  }
}

/* ---------------- brand application ---------------- */

interface Rgb { r: number; g: number; b: number }

function hexToRgb(hex: string): Rgb | null {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!match) return null;
  let value = match[1];
  if (value.length === 3) value = value.split("").map((c) => c + c).join("");
  const parsed = Number.parseInt(value, 16);
  return { r: (parsed >> 16) & 255, g: (parsed >> 8) & 255, b: parsed & 255 };
}

function distance(a: Rgb, b: Rgb): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function isNearWhite(rgb: Rgb): boolean {
  return rgb.r > 235 && rgb.g > 235 && rgb.b > 235;
}

function isNearBlack(rgb: Rgb): boolean {
  return rgb.r < 40 && rgb.g < 40 && rgb.b < 40;
}

/**
 * Apply a brand kit to a document snapshot: remap the dominant palette to the
 * kit's colours (background/primary/secondary/text), register matching colour
 * variables, and switch heading/body fonts. Returns a new document — the
 * caller decides whether to push it to the canvas.
 */
export function applyBrandKit(doc: PenDocument, kit: StudioBrandKit): PenDocument {
  const next = cloneDocument(doc);
  const kitPrimary = hexToRgb(kit.colors.primary) ?? { r: 30, g: 111, b: 255 };
  const kitSecondary = hexToRgb(kit.colors.secondary) ?? kitPrimary;
  const kitBackground = hexToRgb(kit.colors.background) ?? { r: 250, g: 249, b: 247 };
  const kitText = hexToRgb(kit.colors.text) ?? { r: 28, g: 28, b: 30 };
  const accent = hexToRgb(kit.colors.accent ?? kit.colors.primary);

  // Count the palette actually in use, ignoring near-whites and near-blacks.
  const counts = new Map<string, { count: number; rgb: Rgb }>();
  walkNodes(next, (node) => {
    const fills = node.fill as PenFill[] | undefined;
    if (!Array.isArray(fills)) return;
    for (const fill of fills) {
      if (!fill || typeof fill !== "object" || fill.type !== "solid") continue;
      const hex = String(fill.color ?? "");
      const rgb = hexToRgb(hex);
      if (!rgb || isNearWhite(rgb) || isNearBlack(rgb)) continue;
      const entry = counts.get(hex) ?? { count: 0, rgb };
      entry.count += 1;
      counts.set(hex, entry);
    }
  });
  const ranked = [...counts.entries()].sort((a, b) => b[1].count - a[1].count);
  const primaryHex = ranked[0]?.[0];
  const secondaryHex = ranked[1]?.[0];

  // Font roles: the largest text size becomes "headings", everything else "body".
  let headingSize = Number.NEGATIVE_INFINITY;
  walkNodes(next, (node) => {
    if (node.type === "text" && typeof node.fontSize === "number" && node.fontSize > headingSize) {
      headingSize = node.fontSize;
    }
  });

  walkNodes(next, (node) => {
    const fills = node.fill as PenFill[] | undefined;
    if (Array.isArray(fills)) {
      for (const fill of fills) {
        if (!fill || typeof fill !== "object" || fill.type !== "solid") continue;
        const hex = String(fill.color ?? "");
        const rgb = hexToRgb(hex);
        if (!rgb) continue;
        if (isNearWhite(rgb)) fill.color = kit.colors.background;
        else if (isNearBlack(rgb)) fill.color = kit.colors.text;
        else if (primaryHex && hex.toLowerCase() === primaryHex.toLowerCase()) fill.color = kit.colors.primary;
        else if (secondaryHex && hex.toLowerCase() === secondaryHex.toLowerCase()) fill.color = kit.colors.secondary;
      }
    }
    if (node.type === "text") {
      const size = typeof node.fontSize === "number" ? node.fontSize : 0;
      node.fontFamily = size >= headingSize - 1 ? kit.fonts.headings : kit.fonts.body;
    }
  });

  // Register the kit as the document's colour variables so later edits and the
  // engine's variable system stay consistent with the applied identity.
  next.variables = {
    ...(next.variables ?? {}),
    "brand-primary": { type: "color", value: kit.colors.primary },
    "brand-secondary": { type: "color", value: kit.colors.secondary },
    "brand-background": { type: "color", value: kit.colors.background },
    "brand-text": { type: "color", value: kit.colors.text },
    ...(accent ? { "brand-accent": { type: "color", value: kit.colors.accent ?? kit.colors.primary } } : {}),
  };
  next.name = next.name ?? kit.name;
  return next;
}

/* ---------------- format adaptation plan ---------------- */

export function resizeArtboard(doc: PenDocument, width: number, height: number): PenDocument {
  const next = cloneDocument(doc);
  const resizeFrames = (nodes: PenNode[], isRoot: boolean) => {
    for (const node of nodes) {
      if (node.type === "frame" && isRoot && typeof node.width === "number" && typeof node.height === "number") {
        node.width = width;
        node.height = height;
      }
      const children = (node as { children?: PenNode[] }).children;
      if (Array.isArray(children)) resizeFrames(children, false);
    }
  };
  resizeFrames(next.children, true);
  for (const page of next.pages ?? []) resizeFrames(page.children, true);
  return next;
}
