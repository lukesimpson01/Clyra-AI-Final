/** Shared Studio types for the browser client. */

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

export interface StudioTemplateMeta {
  id: string;
  name: string;
  description: string;
  category: string;
  format: string;
  width: number;
  height: number;
  tags: string[];
}

export interface StudioFormatPreset {
  id: string;
  label: string;
  description: string;
  width: number;
  height: number;
  unit: "px";
}

export interface StudioAsset {
  id: string;
  name: string;
  mime: string;
  bytes: number;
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

export interface StudioPageRef {
  id: string;
  name: string;
}

export interface StudioReviewIssue {
  severity: "high" | "medium" | "low";
  area: string;
  message: string;
}

export interface StudioAiMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  status?: "running" | "done" | "error";
}

export interface StudioCanvasState {
  version: number;
  document: unknown;
  pages: StudioPageRef[];
}

export const STUDIO_FONT_CHOICES = [
  "Inter",
  "Poppins",
  "Roboto",
  "Montserrat",
  "Open Sans",
  "Lato",
  "Raleway",
  "DM Sans",
  "Playfair Display",
  "Nunito",
  "Source Sans 3",
] as const;
