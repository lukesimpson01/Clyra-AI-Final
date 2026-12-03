/**
 * Clyra Studio — OpenPencil (.pen) document helpers.
 *
 * The pinned OpenPencil web-canvas daemon owns the live document; Studio
 * persists snapshots of it. These helpers build, validate and inspect those
 * documents without depending on the Rust engine.
 */

export interface PenSolidFill { type: "solid"; color: string; opacity?: number }
export interface PenImageFill { type: "image"; url: string; mode?: "fill" | "fit" | "crop" | "tile" | "stretch"; opacity?: number }
export type PenFill = PenSolidFill | PenImageFill | Record<string, unknown>;

export interface PenNodeBase {
  id: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number | string;
  height?: number | string;
  rotation?: number;
  opacity?: number | string;
  visible?: boolean;
  locked?: boolean;
  cornerRadius?: number;
  stroke?: unknown;
  effects?: unknown[];
  layout?: "horizontal" | "vertical" | "none";
  gap?: number;
  padding?: unknown;
  [key: string]: unknown;
}

export interface PenTextNode extends PenNodeBase {
  type: "text";
  content: string | unknown[];
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number | string;
  letterSpacing?: number;
  lineHeight?: number;
  textAlign?: "left" | "center" | "right" | "justify";
  textAlignVertical?: "top" | "middle" | "bottom";
  fill?: PenFill[];
}

export interface PenFrameNode extends PenNodeBase {
  type: "frame";
  children?: PenNode[];
  layoutMode?: "row" | "column";
  justifyContent?: string;
  alignItems?: string;
}

export interface PenRectNode extends PenNodeBase {
  type: "rectangle";
  fill?: PenFill[];
}

export interface PenGroupNode extends PenNodeBase {
  type: "group";
  children?: PenNode[];
}

export interface PenEllipseNode extends PenNodeBase {
  type: "ellipse";
  fill?: PenFill[];
}

export type PenNode = PenTextNode | PenFrameNode | PenRectNode | PenGroupNode | PenEllipseNode | (PenNodeBase & { type: string });

export interface PenPage {
  id: string;
  name: string;
  children: PenNode[];
}

export interface PenDocument {
  version: string;
  name?: string;
  themes?: Record<string, string[]>;
  variables?: Record<string, { type: string; value: unknown }>;
  pages?: PenPage[];
  children: PenNode[];
  [key: string]: unknown;
}

export interface StudioFormatPreset {
  id: string;
  label: string;
  description: string;
  width: number;
  height: number;
  unit: "px";
}

/** Canonical quick-creation formats surfaced in the Studio home screen. */
export const FORMAT_PRESETS: StudioFormatPreset[] = [
  { id: "instagram-post", label: "Instagram Post", description: "Square feed post", width: 1080, height: 1080, unit: "px" },
  { id: "instagram-story", label: "Instagram Story", description: "Full-screen vertical story", width: 1080, height: 1920, unit: "px" },
  { id: "instagram-portrait", label: "Instagram Portrait", description: "4:5 feed or carousel slide", width: 1080, height: 1350, unit: "px" },
  { id: "presentation", label: "Presentation", description: "16:9 slide deck", width: 1920, height: 1080, unit: "px" },
  { id: "youtube-thumbnail", label: "YouTube Thumbnail", description: "16:9 video cover", width: 1280, height: 720, unit: "px" },
  { id: "poster", label: "Poster", description: "Large portrait poster", width: 1414, height: 2000, unit: "px" },
  { id: "document", label: "Document", description: "A4 page at 96 dpi", width: 794, height: 1123, unit: "px" },
  { id: "flyer", label: "Flyer", description: "A5 flyer at 96 dpi", width: 559, height: 794, unit: "px" },
  { id: "business-card", label: "Business Card", description: "Standard card, both sides", width: 1050, height: 600, unit: "px" },
  { id: "custom", label: "Custom Size", description: "Choose your own dimensions", width: 1200, height: 800, unit: "px" },
];

export function formatPreset(id: string): StudioFormatPreset {
  return FORMAT_PRESETS.find((preset) => preset.id === id) ?? FORMAT_PRESETS[0];
}

let nodeCounter = 0;
function nextId(): string {
  nodeCounter += 1;
  return `n${nodeCounter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function resetNodeCounter(seed = 0): void {
  nodeCounter = seed;
}

/** A blank single-page document with one artboard frame of the given size. */
export function blankDocument(width: number, height: number, name = "Untitled design"): PenDocument {
  resetNodeCounter(10);
  const frameId = nextId();
  return {
    version: "0.8.0",
    name,
    children: [
      {
        type: "frame",
        id: frameId,
        name: "Page 1",
        x: 0,
        y: 0,
        width,
        height,
        fill: [{ type: "solid", color: "#FFFFFF" }],
        children: [],
      },
    ],
  };
}

/** Append a blank page (with a fresh artboard frame) to a multi-page doc. */
export function appendBlankPage(doc: PenDocument, width: number, height: number, pageName?: string): PenPage {
  const frameId = nextId();
  const count = (doc.pages?.length ?? 0) + 1;
  const page: PenPage = {
    id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: pageName ?? `Page ${count}`,
    children: [
      {
        type: "frame",
        id: frameId,
        name: pageName ?? `Page ${count}`,
        x: 0,
        y: 0,
        width,
        height,
        fill: [{ type: "solid", color: "#FFFFFF" }],
        children: [],
      },
    ],
  };
  doc.pages = [...(doc.pages ?? []), page];
  return page;
}

/** True when the value looks like a loadable PenDocument. */
export function isPenDocument(value: unknown): value is PenDocument {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.version === "string" && Array.isArray(candidate.children);
}

/** The size of the first artboard frame, falling back to the first page. */
export function documentSize(doc: PenDocument): { width: number; height: number } {
  const probe = (node: PenNode): { width: number; height: number } | null => {
    if (node.type === "frame" && typeof node.width === "number" && typeof node.height === "number" && node.width > 0) {
      return { width: node.width, height: node.height };
    }
    const children = (node as { children?: PenNode[] }).children;
    if (Array.isArray(children)) {
      for (const child of children) {
        const found = probe(child);
        if (found) return found;
      }
    }
    return null;
  };
  for (const node of doc.children) {
    const found = probe(node);
    if (found) return found;
  }
  const pages = doc.pages ?? [];
  for (const page of pages) {
    for (const node of page.children) {
      const found = probe(node);
      if (found) return found;
    }
  }
  return { width: 1200, height: 800 };
}

export function pageNames(doc: PenDocument): Array<{ id: string; name: string }> {
  const pages = doc.pages ?? [];
  if (pages.length === 0) {
    const rootFrames = doc.children.filter((node) => node.type === "frame");
    if (rootFrames.length === 0) return [{ id: "", name: "Page 1" }];
    return rootFrames.map((frame, index) => ({ id: String(frame.id), name: String(frame.name ?? `Page ${index + 1}`) }));
  }
  return pages.map((page) => ({ id: page.id, name: page.name }));
}

export function clonePenNode<T extends PenNode>(node: T): T {
  return JSON.parse(JSON.stringify(node)) as T;
}

export function cloneDocument(doc: PenDocument): PenDocument {
  return JSON.parse(JSON.stringify(doc)) as PenDocument;
}

/** Walk every node (including page children) with a visitor. */
export function walkNodes(doc: PenDocument, visit: (node: PenNode) => void): void {
  const walk = (nodes: PenNode[]) => {
    for (const node of nodes) {
      visit(node);
      const children = (node as { children?: PenNode[] }).children;
      if (Array.isArray(children)) walk(children);
    }
  };
  walk(doc.children);
  for (const page of doc.pages ?? []) walk(page.children);
}
