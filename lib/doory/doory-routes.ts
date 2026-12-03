/**
 * Clyra Studio (Doory) — serves the built Doory design editor and a small
 * local API surface.
 *
 * Doory is an open-source Canva alternative (github.com/shaongitbd/doory,
 * Attribution Assurance License). Clyra embeds its frontend as the "Creative
 * Studio" launcher app and runs it in Doory's guest mode: designs live in the
 * browser, no account, no login. The only server surface the guest editor
 * needs is the template catalogue and a couple of bootstrap endpoints, which
 * are served here from the static build + template fixtures — no Django,
 * no database, no credentials.
 *
 * The upstream attribution notice (the AAL's condition) stays in the app's
 * own footer; this module only re-serves upstream assets, it does not rebrand
 * them further.
 */

import path from "node:path";
import { readFile } from "node:fs/promises";
import type { Application, Express } from "express";

const DOORY_DIST = path.resolve(process.cwd(), "apps/doory/dist");
const DOORY_TEMPLATES = path.resolve(process.cwd(), "apps/doory/templates");

interface TemplateManifestEntry {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  description: string;
  preset: string;
  is_featured?: boolean;
  fonts: string[];
}

interface TemplateManifest {
  version: number;
  templates: TemplateManifestEntry[];
}

const CATEGORY_NAMES: Record<string, string> = {
  "social-media": "Social media",
  presentations: "Presentations",
  posters: "Posters",
  flyers: "Flyers",
  invitations: "Invitations",
  resumes: "Résumés",
  youtube: "YouTube",
  business: "Business",
};

interface DooryDocument {
  schemaVersion?: number;
  width: number;
  height: number;
  unit?: string;
  pages?: unknown[];
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

let manifest: TemplateManifest | null = null;
let templateDocuments = new Map<string, DooryDocument>();

async function loadManifest(): Promise<TemplateManifest> {
  if (manifest) return manifest;
  const raw = await readFile(path.join(DOORY_TEMPLATES, "manifest.json"), "utf8");
  manifest = JSON.parse(raw) as TemplateManifest;
  return manifest;
}

async function loadTemplateDocument(slug: string): Promise<DooryDocument | null> {
  const cached = templateDocuments.get(slug);
  if (cached) return cached;
  try {
    const raw = await readFile(path.join(DOORY_TEMPLATES, `${slug}.json`), "utf8");
    const doc = JSON.parse(raw) as DooryDocument;
    templateDocuments.set(slug, doc);
    return doc;
  } catch {
    return null;
  }
}

function orientation(width: number, height: number): "landscape" | "portrait" | "square" {
  if (width === height) return "square";
  return width > height ? "landscape" : "portrait";
}

async function buildTemplateSummary(entry: TemplateManifestEntry) {
  const doc = await loadTemplateDocument(entry.slug);
  const width = doc?.width ?? 0;
  const height = doc?.height ?? 0;
  const categorySlug = entry.category;
  return {
    id: entry.slug,
    slug: entry.slug,
    title: entry.title,
    category: categorySlug
      ? { id: categorySlug, slug: categorySlug, name: CATEGORY_NAMES[categorySlug] ?? categorySlug }
      : null,
    tags: entry.tags,
    width,
    height,
    orientation: orientation(width, height),
    preset: entry.preset,
    page_count: doc?.pages?.length ?? 1,
    thumbnail_url: `/studio/templates/thumbs/${entry.slug}.webp`,
    is_featured: Boolean(entry.is_featured),
    use_count: 0,
    created_at: new Date(0).toISOString(),
  };
}

export function registerDooryRoutes(app: Application, express: Express) {
  /* ---- mock API (the guest editor only needs these) ---- */

  app.get("/api/v1/config/", (_req, res) => {
    res.json({
      google_client_id: "",
      features: {
        stock_photos: false,
        server_pdf: false,
        google_login: false,
        email_verification: false,
        background_removal: false,
        image_optimize: null,
      },
      limits: { max_upload_bytes: 10 * 1024 * 1024, max_pages: 100, max_document_bytes: 12 * 1024 * 1024 },
      assets: { background_removal_model: null },
    });
  });

  app.get("/api/v1/auth/me/", (_req, res) => {
    res.json({ user: null });
  });

  app.get("/api/v1/auth/csrf/", (_req, res) => {
    res.json({});
  });

  app.get("/api/v1/template-categories/", async (_req, res) => {
    try {
      const data = await loadManifest();
      const counts = new Map<string, number>();
      for (const template of data.templates) {
        counts.set(template.category, (counts.get(template.category) ?? 0) + 1);
      }
      const categories = [...counts.entries()].map(([slug, count], index) => ({
        id: slug,
        slug,
        name: CATEGORY_NAMES[slug] ?? slug,
        icon: "",
        template_count: count,
        sort_order: index,
      }));
      res.json(categories);
    } catch {
      res.json([]);
    }
  });

  app.get("/api/v1/templates/", async (_req, res) => {
    try {
      const data = await loadManifest();
      const results = await Promise.all(data.templates.map(buildTemplateSummary));
      res.json({ count: results.length, next: null, previous: null, results });
    } catch {
      res.json({ count: 0, next: null, previous: null, results: [] });
    }
  });

  app.get("/api/v1/templates/:slug/", async (req, res) => {
    try {
      const data = await loadManifest();
      const entry = data.templates.find((template) => template.slug === req.params.slug);
      if (!entry) {
        res.status(404).json({ error: { code: "not_found", message: "Template not found" } });
        return;
      }
      const summary = await buildTemplateSummary(entry);
      const document = await loadTemplateDocument(entry.slug);
      res.json({ ...summary, description: entry.description, document: document ?? { width: 0, height: 0, pages: [] } });
    } catch {
      res.status(500).json({ error: { code: "server_error", message: "Templates are unavailable" } });
    }
  });

  /* ---- static template media (thumbnails + photos referenced by templates) ---- */

  app.use("/studio/templates/thumbs", express.static(path.join(DOORY_TEMPLATES, "thumbs")));
  app.use("/studio/templates/photos", express.static(path.join(DOORY_TEMPLATES, "photos")));
  app.use("/studio", express.static(DOORY_DIST));

  // SPA fallback: any unknown /studio path serves the editor shell so
  // client-side routing (create, templates, local designs) works on reload.
  app.get("/studio/*", (_req, res) => {
    res.sendFile(path.join(DOORY_DIST, "index.html"));
  });
}
