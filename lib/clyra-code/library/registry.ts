/**
 * The Clyra Code source-library catalogue.
 *
 * A record is deliberately not a promise that its upstream application runs in
 * Clyra.  The curated inventory is a set of public starting points; a record
 * becomes verified only after the host resolves its exact revision and Clyra
 * inspects the checkout.  Keeping that distinction in the data model prevents
 * a card, a screenshot, or a comparison label from becoming a fake claim.
 */

import { LANDING_PAGE_SOURCES } from "./landing-pages";
import { LANDING_PAGE_SECTION_CAPTURES } from "./landing-page-section-captures";
import { APP_SOURCE_SCREENSHOTS } from "./upstream-app-screenshots";

export type TemplateMode = "full-app" | "framework" | "engine" | "integration" | "reference-only";
export type TemplateStatus = "unverified" | "runnable-now" | "requires-setup" | "integration-sdk" | "reference-only" | "unavailable";
export type TemplateImportMode = "clean-derived-project" | "integrate-existing-project" | "isolated-sandbox" | "dependency-source";

export type SourceScreenshot = {
  url: string;
  alt: string;
  capturedAt: string;
  provenance: string;
};

export type TemplateManifest = {
  id: string;
  name: string;
  alternativeTo: string[];
  description: string;
  category: string;
  /** Optional facet for the Landing Pages category, e.g. SaaS & AI or Restaurants. */
  landingPageType?: string;
  /** Public demo provided by the upstream author; opening it never installs scripts. */
  livePreviewUrl?: string;
  repositoryUrl: string;
  defaultBranch: string | null;
  pinnedCommit: string | null;
  licenseSpdxOrReview: string;
  attribution: string;
  mode: TemplateMode;
  stack: string[];
  supportedTargets: string[];
  requiresBackend: boolean;
  requiresNativeBuild: boolean;
  requiredSecrets: string[];
  estimatedBuildFootprint: string;
  buildCommands: string[];
  devCommand: string | null;
  testCommands: string[];
  port: number | null;
  healthcheck: string | null;
  capabilitiesVerified: string[];
  capabilitiesPlanned: string[];
  sourceScreenshots: SourceScreenshot[];
  captureProvenance: string | null;
  compatibility: string[];
  deployModes: string[];
  lastVerifiedAt: string | null;
  status: TemplateStatus;
  warnings: string[];
  templateAdapterVersion: string;
};

type Seed = readonly [
  id: string,
  name: string,
  alternatives: string,
  category: string,
  repository: string,
  description: string,
  mode: TemplateMode,
  targets: string,
  license: string,
  warning?: string,
];

/** The full curated inventory, kept for when the library is rebuilt. Not served for now. */
export const FULL_SEEDS: readonly Seed[] = [
  ["chopify", "Chopify", "OpusClip, Vizard", "Video & Shorts", "mehbul/chopify", "AI clip selection, scoring and captions.", "integration", "CLI, web", "MIT"],
  ["cutawan", "Cutawan", "OpusClip, Klap", "Video & Shorts", "JeremySNR/cutawan", "Podcast clipping and active-speaker reframing.", "reference-only", "desktop", "MIT", "Desktop workflow; do not present it as a browser import."],
  ["clipmint", "ClipMint", "OpusClip, Klap", "Video & Shorts", "kleZ799/clipmint", "Local shorts generation and captions.", "reference-only", "desktop, CLI", "MIT", "Native dependencies need inspection before use."],
  ["purffle-shorts", "PurffleShorts", "Crayo, OpusClip", "Video & Shorts", "Chamanrajragu/purffle-shorts", "Chat and Reddit story video pipeline.", "full-app", "web, Python", "MIT", "Requires a Python runtime and media tooling."],
  ["lossless-cut", "LosslessCut", "CapCut", "Video & Shorts", "mifi/lossless-cut", "Lossless cut, trim and media handling.", "reference-only", "desktop", "GPL-2.0", "Copyleft desktop reference; never merge into a proprietary web project automatically."],
  ["olive", "Olive", "Premiere Pro, CapCut", "Video & Shorts", "olive-editor/olive", "Timeline-based non-linear editing.", "reference-only", "desktop", "GPL-3.0", "Copyleft desktop reference; native build required."],
  ["openshot", "OpenShot", "CapCut, iMovie", "Video & Shorts", "OpenShot/openshot-qt", "Video editing with transitions and effects.", "reference-only", "desktop, Python", "License review", "Native desktop reference; license must be reviewed in its checkout."],
  ["kdenlive", "Kdenlive", "Premiere Pro, CapCut", "Video & Shorts", "KDE/kdenlive", "Multi-track video editing.", "reference-only", "desktop", "GPL-3.0", "Copyleft desktop reference; native build required."],
  ["remotion", "Remotion", "Creatomate, video SaaS", "Video & Shorts", "remotion-dev/remotion", "React video compositions and rendering.", "framework", "web, Node", "License review"],
  ["cal-ai", "Cal AI", "Cal AI", "Nutrition", "agentprojects/cal-ai", "Offline food-photo classification and nutrition data.", "full-app", "desktop, web", "MIT", "Food estimates need review; model and data provenance matter."],
  ["stable-diffusion-webui", "Stable Diffusion WebUI", "Midjourney, Leonardo AI", "AI Images", "AUTOMATIC1111/stable-diffusion-webui", "Stable Diffusion image-generation UI.", "full-app", "Python, web", "AGPL-3.0", "Copyleft service; GPU, model and deployment costs apply."],
  ["invoke-ai", "InvokeAI", "Midjourney, Leonardo AI", "AI Images", "invoke-ai/InvokeAI", "Image workflows and asset gallery.", "full-app", "Python, web", "Apache-2.0", "GPU and model requirements must be checked."],
  ["rembg", "rembg", "remove.bg", "AI Images", "danielgatis/rembg", "Local image background-removal library.", "integration", "Python", "MIT"],
  ["tldraw", "tldraw", "Miro, FigJam", "Design", "tldraw/tldraw", "Canvas SDK with shapes and collaboration foundations.", "integration", "web", "License review"],
  ["excalidraw", "Excalidraw", "Miro, FigJam", "Design", "excalidraw/excalidraw", "Infinite whiteboard and diagram editor.", "full-app", "web", "MIT"],
  ["penpot", "Penpot", "Figma", "Design", "penpot/penpot", "Vector and design-system editor.", "full-app", "web, backend", "MPL-2.0", "Full-stack deployment required."],
  ["grapesjs", "GrapesJS", "Webflow, Framer", "Design", "GrapesJS/grapesjs", "Drag-and-drop web-page editor SDK.", "framework", "web", "License review"],
  ["appflowy", "AppFlowy", "Notion", "Knowledge", "AppFlowy-IO/AppFlowy", "Docs, tasks, databases and workspace.", "reference-only", "desktop, mobile", "AGPL-3.0", "Copyleft multi-platform application."],
  ["affine", "AFFiNE", "Notion, Miro", "Knowledge", "toeverything/AFFiNE", "Connected documents and whiteboards.", "full-app", "web, desktop", "License review", "Full application; confirm upstream licensing before distribution."],
  ["logseq", "Logseq", "Obsidian, Notion", "Knowledge", "logseq/logseq", "Graph knowledge base and backlinks.", "reference-only", "desktop", "AGPL-3.0", "Copyleft multi-platform application."],
  ["outline", "Outline", "Notion, Confluence", "Knowledge", "outline/outline", "Collaborative knowledge base.", "full-app", "web, backend", "License review", "Requires services and credentials."],
  ["docmost", "Docmost", "Notion, Confluence", "Knowledge", "docmost/docmost", "Team wiki with realtime editing.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and database required."],
  ["plane", "Plane", "Linear, Jira", "Projects", "makeplane/plane", "Issue tracking, cycles and projects.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and database required."],
  ["wekan", "Wekan", "Trello", "Projects", "wekan/wekan", "Kanban boards and tasks.", "full-app", "web, backend", "MIT"],
  ["vikunja", "Vikunja", "Todoist", "Projects", "go-vikunja/vikunja", "Task management and recurring work.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and database required."],
  ["mattermost", "Mattermost", "Slack", "Messaging", "mattermost/mattermost", "Team channels, messages and integrations.", "full-app", "web, backend", "License review", "Requires server services and license review."],
  ["rocketchat", "Rocket.Chat", "Slack, Teams", "Messaging", "RocketChat/Rocket.Chat", "Channel messaging and realtime chat.", "full-app", "web, backend", "License review", "Requires server services and license review."],
  ["zulip", "Zulip", "Slack", "Messaging", "zulip/zulip", "Threaded chat and teams.", "full-app", "web, backend", "Apache-2.0"],
  ["cap", "Cap", "Loom", "Screen Capture", "CapSoftware/Cap", "Record, share and annotate screens.", "reference-only", "desktop, backend", "License review", "Desktop capture needs native permissions."],
  ["heyform", "HeyForm", "Typeform, Tally", "Forms", "heyform/heyform", "Conversational forms and submissions.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and database required."],
  ["formbricks", "Formbricks", "Typeform, Qualtrics", "Forms", "formbricks/formbricks", "Surveys, forms and feedback.", "full-app", "web, backend", "License review", "Requires service setup and license review."],
  ["nocodb", "NocoDB", "Airtable", "Databases", "nocodb/nocodb", "Spreadsheet-style database.", "full-app", "web, backend", "License review", "Requires database and license review."],
  ["baserow", "Baserow", "Airtable", "Databases", "baserow/baserow", "No-code database and app builder.", "full-app", "web, backend", "License review", "Requires database and license review."],
  ["appsmith", "Appsmith", "Retool", "Internal Tools", "appsmithorg/appsmith", "Drag-and-drop internal dashboards.", "full-app", "web, backend", "Apache-2.0"],
  ["budibase", "Budibase", "Retool, Bubble", "Internal Tools", "Budibase/budibase", "Internal applications and automations.", "full-app", "web, backend", "License review", "Requires services and license review."],
  ["tooljet", "ToolJet", "Retool", "Internal Tools", "ToolJet/ToolJet", "Builder for connected admin tools.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and database required."],
  ["activepieces", "Activepieces", "Zapier, Make", "Automation", "activepieces/activepieces", "AI and integration workflows.", "full-app", "web, backend", "License review", "Requires services and license review."],
  ["n8n", "n8n", "Zapier, Make", "Automation", "n8n-io/n8n", "Node-based workflow automation.", "full-app", "web, backend", "Fair-code review", "Commercial and distribution terms need review."],
  ["windmill", "Windmill", "Zapier, Retool", "Automation", "windmill-labs/windmill", "Scripts, workflows and apps.", "full-app", "web, backend", "License review", "Requires services and license review."],
  ["open-webui", "Open WebUI", "ChatGPT", "AI Assistant", "open-webui/open-webui", "Chat interface with tools and files.", "full-app", "web, backend", "License review", "Model-provider configuration is required."],
  ["openhands", "OpenHands", "Codex, Devin, OpenCode", "Code Agents", "OpenHands/OpenHands", "Agentic software development workspace with a welcome composer, conversations and tools.", "full-app", "web, backend", "License review", "Requires agent server, LLM settings and a development environment. Source checkout is not a ready-to-run hosted service."],
  ["continue", "Continue", "Cursor, Codex", "Code Agents", "continuedev/continue", "Codebase-aware coding-agent extension and CLI.", "integration", "IDE, CLI", "Apache-2.0"],
  ["cline", "Cline", "Cursor, Codex", "Code Agents", "cline/cline", "Agentic code editing and command execution.", "integration", "IDE", "Apache-2.0", "Needs explicit command and provider approval."],
  ["medusa", "Medusa", "Shopify", "Commerce", "medusajs/medusa", "Commerce backend, carts and orders.", "full-app", "backend", "License review", "Backend service; pair with an original storefront."],
  ["saleor", "Saleor", "Shopify", "Commerce", "saleor/saleor", "Headless ecommerce storefront API.", "full-app", "backend", "BSD-3-Clause", "Backend service and database required."],
  ["lago", "Lago", "Stripe Billing, Chargebee", "Billing", "getlago/lago", "Subscriptions and usage metering.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; billing integration requires review."],
  ["chatwoot", "Chatwoot", "Intercom, Zendesk", "Support", "chatwoot/chatwoot", "Support inbox, chat and tickets.", "full-app", "web, backend", "License review", "Requires service setup and license review."],
  ["twenty", "Twenty", "HubSpot, Salesforce", "CRM", "twentyhq/twenty", "CRM objects and sales workspace.", "full-app", "web, backend", "License review", "Requires services and license review."],
  ["mautic", "Mautic", "HubSpot, Mailchimp", "Email Marketing", "mautic/mautic", "Marketing campaign automation.", "full-app", "web, backend", "License review", "Requires mail infrastructure and license review."],
  ["listmonk", "listmonk", "Mailchimp, ConvertKit", "Email Marketing", "knadh/listmonk", "Self-hosted mailing lists and campaigns.", "full-app", "backend", "AGPL-3.0", "Copyleft service; mail infrastructure required."],
  ["plunk", "Plunk", "Resend, Mailchimp", "Email Marketing", "useplunk/plunk", "Email platform, campaigns and API.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; mail infrastructure required."],
  ["plausible", "Plausible", "Google Analytics", "Analytics", "plausible/analytics", "Privacy-conscious web analytics.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and database required."],
  ["umami", "Umami", "Google Analytics, Fathom", "Analytics", "umami-software/umami", "Traffic and funnel event analytics.", "full-app", "web, backend", "MIT"],
  ["matomo", "Matomo", "Google Analytics", "Analytics", "matomo-org/matomo", "Web analytics and reports.", "full-app", "web, backend", "GPL-3.0", "Copyleft service; server and database required."],
  ["dub", "Dub", "Bitly", "Link Management", "dubinc/dub", "Short URLs and link attribution.", "full-app", "web, backend", "License review", "Requires services and license review."],
  ["linkstack", "LinkStack", "Linktree", "Creator Pages", "LinkStackOrg/LinkStack", "Profile mini-sites and link pages.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server required."],
  ["immich", "Immich", "Google Photos", "Photos", "immich-app/immich", "Photo and video backup and gallery.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; storage and background jobs required."],
  ["nextcloud", "Nextcloud", "Dropbox, Google Drive", "Storage", "nextcloud/server", "Files, sharing and collaboration.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and storage required."],
  ["jitsi", "Jitsi Meet", "Zoom, Meet", "Video Calls", "jitsi/jitsi-meet", "Video meeting room.", "full-app", "web, backend", "Apache-2.0", "Realtime media infrastructure required."],
  ["dify", "Dify", "CustomGPT, Botpress", "AI Workflows", "langgenius/dify", "RAG and agentic chatbot builder.", "full-app", "web, backend", "License review", "Model providers and services required."],
  ["langflow", "Langflow", "Flowise, Botpress", "AI Workflows", "langflow-ai/langflow", "Visual model and tool workflows.", "full-app", "web, Python", "MIT", "Python runtime and model-provider setup required."],
  ["whisper-cpp", "whisper.cpp", "WhisperFlow, Otter", "Speech", "ggml-org/whisper.cpp", "Local speech-recognition engine.", "engine", "native, CLI", "MIT", "Native compilation and model files required."],
  ["freecad", "FreeCAD", "Shapr3D, Fusion", "CAD", "FreeCAD/FreeCAD", "Parametric CAD modeler.", "reference-only", "desktop", "LGPL-2.1", "Native desktop reference; do not present as a web component."],
  ["maplibre", "MapLibre GL JS", "Google Maps, Mapbox", "Maps", "maplibre/maplibre-gl-js", "Web map rendering and vector tiles.", "framework", "web", "License review", "Tiles, geocoding and attribution remain separate concerns."],
  ["openstatus", "OpenStatus", "Better Stack, UptimeRobot", "Monitoring", "openstatusHQ/openstatus", "Uptime monitoring and public status pages.", "full-app", "web, backend", "AGPL-3.0", "Copyleft service; server and monitoring providers required."],
  ["money-printer-turbo", "MoneyPrinterTurbo", "Crayo, InVideo", "Video & Shorts", "harry0703/MoneyPrinterTurbo", "Prompt-to-faceless-shorts generation.", "full-app", "Python", "MIT", "Media and provider dependencies require inspection."],
  ["shortgpt", "ShortGPT", "Crayo, InVideo", "Video & Shorts", "RayVentura/ShortGPT", "Experimental short-form-video automation.", "framework", "Python", "MIT", "Experimental source; verify current maintenance before use."],
  ["novel", "Novel", "Notion AI", "Knowledge", "steven-tey/novel", "Rich-text editor and AI authoring.", "framework", "web", "Apache-2.0"],
  ["cal-diy", "Cal.com DIY", "Calendly", "Scheduling", "calcom/cal.diy", "Appointment booking and scheduling infrastructure.", "full-app", "web, backend", "MIT", "Requires services and calendar integrations."],
  // Distinct, source-only additions to the Clyra Code catalogue (2026-11-11).
  ["facilmap", "FacilMap", "Google Maps, My Maps", "Maps", "FacilMap/facilmap", "Collaborative map projects with searchable places, routes and markers.", "full-app", "web, backend", "AGPL-3.0", "A separate map application, not a drop-in MapLibre replacement; full server and OSM services are required."],
  ["photon-self-hosted", "Photon", "Google Maps Places, address search", "Maps Services", "komoot/photon", "Self-hostable OpenStreetMap geocoder and autocomplete search service.", "engine", "backend, JVM, CLI", "Apache-2.0", "Requires running the service and provisioning an OSM search index; public Photon is not an unlimited Clyra backend."],
  ["valhalla", "Valhalla", "Google Maps Directions, routing APIs", "Maps Services", "valhalla/valhalla", "Self-hostable OpenStreetMap turn-by-turn routing engine.", "engine", "native, backend, CLI", "License review", "Requires OSM extracts, preprocessed routing tiles and substantial local or server resources; this does not provide a keyless hosted routing API."],
  ["browseros", "BrowserOS", "Perplexity Comet, ChatGPT Atlas", "AI Browsers", "browseros-ai/BrowserOS", "Chromium-based agentic AI browser with page context and browsing automation.", "reference-only", "desktop", "AGPL-3.0", "Large Chromium source/build; browser and agent dependencies need inspection. Reference checkout only, not an embedded browser."],
  ["doory", "Doory", "Canva", "Graphic Design", "shaongitbd/doory", "Visual graphics and template-based design editor.", "full-app", "web, backend", "AAL / attribution review", "Attribution Assurance License has specific requirements; review licence, notices and downstream dependencies before commercial integration."],
  ["karakeep", "Karakeep", "Pocket, Raindrop.io, MyMind", "Bookmarks", "karakeep-app/karakeep", "Bookmark and document collection with full-text search and AI-assisted tagging.", "full-app", "web, backend", "AGPL-3.0", "Self-hosting and optional AI features require service configuration; review AGPL obligations."],
  ["actual-budget", "Actual Budget", "YNAB", "Finance", "actualbudget/actual", "Local-first personal budgeting with transaction tracking and reports.", "full-app", "web, backend", "License review", "Review sync server configuration and financial data-handling requirements before deployment."],
  ["bolt-diy", "Bolt DIY", "Bolt.new, Lovable.dev", "AI App Builders", "stackblitz-labs/bolt.diy", "Prompt-driven full-stack web app generation with interactive code and previews.", "full-app", "web, backend", "MIT / dependencies review", "Commercial WebContainer and model-provider terms may apply; source checkout alone is not a working AI app builder."],
  ["coolify", "Coolify", "Vercel, Heroku, Railway", "Deployment", "coollabsio/coolify", "Self-hosted application deployment, projects and server management.", "full-app", "web, backend", "Apache-2.0", "Requires Docker, infrastructure administration and secure network configuration; never execute deployment scripts during template import."],
  ["pocketbase", "PocketBase", "Firebase, Supabase", "Backend Services", "pocketbase/pocketbase", "Single-binary backend with database, authentication, files and realtime APIs.", "full-app", "backend, CLI", "MIT", "Backend service; authentication, migrations and deployment remain the imported project's responsibility."],
  ["cryptpad", "CryptPad", "Google Docs, Google Workspace", "Office Suites", "cryptpad/cryptpad", "Collaborative privacy-focused documents, spreadsheets and shared workspaces.", "full-app", "web, backend", "License review", "Requires collaboration server setup and review of upstream licences and dependencies."],
  ["jellyfin", "Jellyfin", "Plex", "Media Servers", "jellyfin/jellyfin", "Self-hosted video and music streaming library server.", "full-app", "backend", "License review", "Media server and optional clients are separate projects; use only media for which distribution or access is authorised."],
  ["navidrome", "Navidrome", "Plexamp, personal music streaming", "Media Servers", "navidrome/navidrome", "Self-hosted music player and streaming service for a personal audio library.", "full-app", "backend, CLI", "License review", "Does not provide Spotify's music catalogue; user supplies their own authorised audio files."],
  ["libretranslate", "LibreTranslate", "Google Translate, DeepL", "Translation", "LibreTranslate/LibreTranslate", "Self-hosted text translation API and web interface.", "full-app", "web, Python", "License review", "Offline translation requires language models and CPU/RAM capacity; hosted public endpoints can enforce limits or keys."],
  ["gitea", "Gitea", "GitHub, GitLab", "Git Hosting", "go-gitea/gitea", "Self-hosted Git repositories, pull requests, issues and team access.", "full-app", "web, backend", "MIT", "Requires repository storage, admin configuration and security maintenance; not a plug-in for GitHub authentication."],
];

/**
 * Source-authorised visual previews surfaced in public upstream READMEs.
 * They illustrate the upstream software; they do not mean Clyra has built,
 * run or verified the corresponding template, and they are not Clyra captures.
 * Leave entries empty where a suitable demonstrable preview is unavailable.
 */
const UPSTREAM_README_PREVIEWS: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  openhands: [
    ["https://www.openhands.dev/assets/agent-canvas/01-home-conversations.png", "OpenHands Agent Canvas welcome screen with New Chat and main composer"],
    ["https://www.openhands.dev/assets/agent-canvas/02-conversation-chat.png", "OpenHands conversation workspace with the chat composer and agent activity"],
    ["https://www.openhands.dev/assets/agent-canvas/06-automations-list.png", "OpenHands automations dashboard"],
    ["https://www.openhands.dev/assets/agent-canvas/07-automation-detail.png", "OpenHands automation detail and activity"],
    ["https://www.openhands.dev/assets/agent-canvas/08-skills.png", "OpenHands Skills browser and catalogue"],
    ["https://www.openhands.dev/assets/agent-canvas/09-mcp.png", "OpenHands MCP connections and integrations"],
  ],
  excalidraw: [
    ["https://excalidraw.nyc3.cdn.digitaloceanspaces.com/github%2Fproduct_showcase.png", "Excalidraw product canvas showcase from its upstream README"],
  ],
  "actual-budget": [
    ["https://raw.githubusercontent.com/actualbudget/actual/master/demo.png", "Actual Budget dashboard preview from its upstream README"],
  ],
  "open-webui": [
    ["https://cdn.openwebui.com/open-webui-demo.gif", "Open WebUI interface demonstration from its upstream README"],
  ],
  appflowy: [
    ["https://github.com/user-attachments/assets/1c12d629-40a0-4f35-9451-97498cf31a25", "AppFlowy Kanban board for to-dos"],
    ["https://github.com/user-attachments/assets/0cff82d3-3e40-4057-a5fa-b2e9be8dd863", "AppFlowy databases for tasks and projects"],
    ["https://github.com/user-attachments/assets/388224f4-0792-4e75-96d1-f1c671b298a3", "AppFlowy database row and comments"],
    ["https://github.com/user-attachments/assets/ae0cadf2-bb6f-496e-8f84-4916dce1fa62", "AppFlowy notes and report documents"],
    ["https://github.com/user-attachments/assets/619ea154-f714-4859-ad28-4f0bdf5028f7", "AppFlowy team wiki with AI assistance"],
    ["https://github.com/user-attachments/assets/5841c491-b564-4a26-b9b6-191def430911", "AppFlowy mobile workspace and summaries"],
    ["https://github.com/user-attachments/assets/c2ba6bb8-746c-4743-9393-d008a669be95", "AppFlowy mobile collaboration properties"],
    ["https://github.com/user-attachments/assets/e83dd1a3-4975-4d0e-91a1-9eb6e0d248cd", "AppFlowy mobile document blocks"],
  ],
  n8n: [
    ["https://raw.githubusercontent.com/n8n-io/n8n/master/assets/n8n-screenshot-readme.png", "n8n visual workflow automation editor"],
  ],
  penpot: [
    ["https://github.com/user-attachments/assets/cce75ad6-f783-473f-8803-da9eb8255fef", "Penpot design system interface"],
    ["https://github.com/user-attachments/assets/0abc02f0-625c-45ab-ad81-4927bec7a055", "Penpot workspace hub"],
  ],
  chatwoot: [
    ["https://raw.githubusercontent.com/chatwoot/chatwoot/develop/.github/screenshots/dashboard.png", "Chatwoot customer support dashboard"],
    ["https://raw.githubusercontent.com/chatwoot/chatwoot/develop/.github/screenshots/header.png", "Chatwoot support interface overview"],
  ],
};

function upstreamReadmePreviews(id: string, repositoryUrl: string): SourceScreenshot[] {
  return (UPSTREAM_README_PREVIEWS[id] ?? []).map(([url, alt]) => ({
    url,
    alt,
    // Upstream documentation does not state the original capture date.
    capturedAt: "",
    provenance: "Upstream project README or official documentation (" + repositoryUrl + "); source image selected as of 2026-11-12. Not a screenshot of a running Clyra template.",
  }));
}

function split(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function stackFor(mode: TemplateMode, targets: string[]) {
  if (mode === "engine") return ["native source", ...targets];
  if (mode === "framework" || mode === "integration") return ["library / SDK", ...targets];
  return targets;
}

function seededStatus(mode: TemplateMode): TemplateStatus {
  if (mode === "reference-only") return "reference-only";
  if (mode === "framework" || mode === "engine" || mode === "integration") return "integration-sdk";
  return "unverified";
}

/** Model credentials belong to a project/provider, never to Clyra's host environment. */
const MODEL_PROVIDER_SEEDS = new Set([
  "librechat", "vercel-chatbot", "perplexica", "openhands", "bolt-diy", "supoclip", "opencluely", "openfilm",
  "dyad", "opencode", "onlook", "open-webui", "dify", "openclaw", "sillytavern", "browser-use", "stagehand",
  "litellm", "open-interpreter", "mem0", "letta", "khoj", "ragflow", "natively", "meetily",
]);

function manifestFromSeed(seed: Seed): TemplateManifest {
  const [id, name, alternatives, category, repository, description, mode, rawTargets, license, warning] = seed;
  const supportedTargets = split(rawTargets);
  const needsServer = supportedTargets.some((target) => /backend|Python/i.test(target));
  const needsNative = supportedTargets.some((target) => /desktop|native|CLI/i.test(target));
  return {
    id,
    name,
    alternativeTo: split(alternatives),
    description,
    category,
    repositoryUrl: `https://github.com/${repository}`,
    defaultBranch: null,
    pinnedCommit: null,
    licenseSpdxOrReview: license,
    attribution: `Source repository: ${repository}. Clyra does not claim affiliation with ${name} or its comparison products.`,
    mode,
    stack: stackFor(mode, supportedTargets),
    supportedTargets,
    requiresBackend: needsServer,
    requiresNativeBuild: needsNative,
    // Exact env names must be confirmed against the imported checkout.
    requiredSecrets: MODEL_PROVIDER_SEEDS.has(id) ? ["Model provider credential (if AI features are enabled; verify upstream configuration)"] : [],
    estimatedBuildFootprint: "Not measured — inspect a pinned checkout before installing dependencies.",
    buildCommands: [],
    devCommand: null,
    testCommands: [],
    port: null,
    healthcheck: null,
    capabilitiesVerified: [],
    capabilitiesPlanned: [description],
    sourceScreenshots: upstreamReadmePreviews(id, `https://github.com/${repository}`),
    captureProvenance: null,
    compatibility: [
      "Source is not copied into a project automatically.",
      "Clyra resolves the revision and scans manifest files before any install script can run.",
      "A human must review license obligations and compatibility before integration.",
    ],
    deployModes: needsServer ? ["Connected provider required", "Local sandbox"] : ["Static host after build verification", "Local sandbox"],
    lastVerifiedAt: null,
    status: seededStatus(mode),
    warnings: [
      "Repository revision, dependency tree and license file have not been verified in this Clyra installation.",
      ...(warning ? [warning] : []),
    ],
    templateAdapterVersion: "catalog-v1",
  };
}

/* The 40 starter templates, each a public GitHub repository verified to exist. Clone happens on "Get". */
const seeds: readonly Seed[] = [
  // Clyra open-source catalogue (2026-11-26): vibe-coder tools, agents, creator studio, voice, games and maps. Listed first on purpose.
  // Licences are read from GitHub; "License review" means GitHub could not name one. None of these are claimed to run until a checkout is inspected.
  ["dyad", "Dyad", "Lovable, Bolt, v0", "Vibe Coding & App Builders", "dyad-sh/dyad", "Local AI app builder that edits real project files on your machine.", "full-app", "desktop, Electron, TypeScript", "License review", "Licence is not auto-detected; review it. Needs Node and your own model provider key."],
  ["opencode", "OpenCode", "Claude Code, Codex, Cursor", "Vibe Coding & App Builders", "anomalyco/opencode", "Coding agent for the terminal and desktop with a local server API.", "full-app", "CLI, TypeScript, Bun", "MIT", "Needs Bun and a model provider. Run agent commands inside a sandbox."],
  ["onlook", "Onlook", "Webflow, Framer, Lovable", "Vibe Coding & App Builders", "onlook-dev/onlook", "Visual editor for React and Tailwind apps with AI edits.", "full-app", "TypeScript, Next.js, React", "Apache-2.0", "Needs Node, a React project and a model provider key."],
  ["open-webui", "Open WebUI", "ChatGPT, Grok", "AI Chats & Agents", "open-webui/open-webui", "Self-hosted multi-model chat with tools, knowledge bases and saved conversations.", "full-app", "Svelte, Python, Docker", "License review", "Custom licence with a branding clause — review before redistributing. Needs Docker or Python and a model provider."],
  ["dify", "Dify", "CustomGPT, Botpress", "AI Chats & Agents", "langgenius/dify", "Workflow builder for agents, RAG apps and datasets.", "full-app", "Python, TypeScript, Docker, Postgres", "License review", "Modified Apache-2.0 terms — review. Needs Docker Compose, Postgres, Redis and a model provider."],
  ["openclaw", "OpenClaw", "Personal AI assistants", "AI Chats & Agents", "openclaw/openclaw", "Personal assistant with skills, scheduled tasks and messaging channels.", "full-app", "TypeScript, Node", "MIT", "Needs channel credentials and a model provider. Read its security guidance before connecting accounts."],
  ["sillytavern", "SillyTavern", "Character.AI", "AI Chats & Agents", "SillyTavern/SillyTavern", "Character cards, lorebooks, group chats and roleplay prompt building.", "full-app", "JavaScript, Node", "AGPL-3.0", "AGPL licence. Adopt its character concepts rather than embedding its frontend."],
  ["browser-use", "Browser Use", "Operator, Comet", "Agent Tooling", "browser-use/browser-use", "Autonomous browser agent that navigates, clicks, types and reads pages.", "integration", "Python, Playwright", "MIT", "Needs a browser runtime and a model provider. Confirm before it submits forms."],
  ["stagehand", "Stagehand", "Browserbase", "Agent Tooling", "browserbase/stagehand", "Natural-language browser actions on top of Playwright.", "integration", "TypeScript, Node, Playwright", "MIT", "Needs a model provider; Browserbase cloud is optional."],
  ["playwright", "Playwright", "Puppeteer, Selenium", "Agent Tooling", "microsoft/playwright", "Reliable browser control, screenshots and page inspection.", "framework", "TypeScript, Node", "Apache-2.0"],
  ["mcp-typescript-sdk", "MCP TypeScript SDK", "Tool protocols", "Agent Tooling", "modelcontextprotocol/typescript-sdk", "Expose tools to agents and connect external MCP servers.", "integration", "TypeScript, Node", "License review", "Licence is not auto-detected; review it."],
  ["litellm", "LiteLLM", "OpenRouter", "Agent Tooling", "BerriAI/litellm", "OpenAI-compatible model gateway with routing, budgets and usage tracking.", "integration", "Python", "License review", "Licence is not auto-detected; review it (it may include separately licensed enterprise code)."],
  ["composio", "Composio", "Zapier, Make", "Agent Tooling", "ComposioHQ/composio", "Connect agents to Gmail, Calendar, GitHub, Slack and other services.", "integration", "TypeScript, Python", "MIT", "Needs provider OAuth credentials. Check hosted versus self-hosted availability."],
  ["n8n", "n8n", "Zapier, Make", "Agent Tooling", "n8n-io/n8n", "Triggers, schedules, webhooks and multi-step workflows.", "full-app", "TypeScript, Node", "License review", "Sustainable Use Licence: source-available, not OSI open source. Review before commercial use."],
  ["open-interpreter", "Open Interpreter", "Computer use agents", "Agent Tooling", "OpenInterpreter/open-interpreter", "Natural-language control of your terminal and computer.", "full-app", "CLI", "Apache-2.0", "Runs commands on your machine. Use a sandbox and approve every risky action."],
  ["mem0", "Mem0", "ChatGPT memory", "Memory, RAG & Search", "mem0ai/mem0", "Long-term memory layer: extract, store, retrieve and update memories.", "integration", "Python, TypeScript", "Apache-2.0", "Needs a vector store and an embedding provider. Pinned memories stay authoritative in Clyra."],
  ["letta", "Letta", "MemGPT", "Memory, RAG & Search", "letta-ai/letta", "Stateful agents with persistent memory and a model-agnostic runtime.", "full-app", "Python, Postgres", "Apache-2.0", "Needs a persistent database and a model provider."],
  ["khoj", "Khoj", "Rewind, Notion AI", "Memory, RAG & Search", "khoj-ai/khoj", "AI second brain: search your documents and run scheduled research.", "full-app", "Python, Docker, Postgres", "AGPL-3.0", "AGPL licence. Needs a database, embeddings and a model provider."],
  ["ragflow", "RAGFlow", "NotebookLM", "Memory, RAG & Search", "infiniflow/ragflow", "Document understanding, retrieval and cited answers.", "full-app", "Go, Python, Docker", "Apache-2.0", "Needs Docker, an Elasticsearch-compatible store and an embedding model."],
  ["searxng", "SearXNG", "Perplexity search, Google", "Memory, RAG & Search", "searxng/searxng", "Privacy-respecting metasearch engine with a JSON search API.", "full-app", "Python", "AGPL-3.0", "AGPL licence. Upstream engines can rate-limit; Clyra summarises the results with citations."],
  ["screenpipe", "Screenpipe", "Rewind, Windows Recall", "Meetings & Screen Context", "screenpipe/screenpipe", "Searchable screen and audio history to give agents context.", "reference-only", "desktop, Rust", "License review", "Source-available under a commercial licence, not OSI open source. Capture must be explicit, visible, pausable and deletable."],
  ["natively", "Natively", "Cluely, Otter", "Meetings & Screen Context", "Natively-AI-assistant/natively-cluely-ai-assistant", "Meeting transcription, notes and a live assistant with local retrieval.", "reference-only", "desktop, Electron", "License review", "Licence is not auto-detected; review it. Use it openly and with everyone's consent."],
  ["meetily", "Meetily", "Otter, Fireflies", "Meetings & Screen Context", "Zackriya-Solutions/meetily", "Local meeting capture, transcript, summaries and action items.", "reference-only", "desktop, Rust", "MIT", "Needs microphone and system-audio permission plus a speech model. Record only with consent."],
  ["game-forge", "Game Forge", "Roblox, Unity", "Games & 3D", "npmiaman/game-forge", "AI-first game starter kit with Phaser and Three.js templates and headless playtesting.", "full-app", "TypeScript, Node, Phaser, Three.js", "MIT", "Very small project; confirm it runs before relying on it. Includes Neon Swarm, Block Racer, Hollow House and Sunset District."],
  ["claude-of-duty", "Claude of Duty", "Call of Duty", "Games & 3D", "mshumer/Claude-of-Duty", "3D first-person shooter in Three.js with procedural art and audio, built from one prompt.", "full-app", "JavaScript, Three.js, Node", "MIT"],
  ["ashlands", "Ashlands", "Skyrim", "Games & 3D", "addable-labs/ashlands", "3D action RPG with quests, spells and dialogue, written by an AI coding agent.", "full-app", "TypeScript, Three.js", "MIT", "Very small project; confirm it runs before relying on it."],
  ["three-quake", "three-quake", "Quake", "Games & 3D", "mrdoob/three-quake", "Quake ported to the browser with Three.js.", "full-app", "JavaScript, Three.js, Deno", "GPL-2.0", "GPL-2.0 code. Original Quake game data is not included and stays under its own rights; never ship it without permission."],
  ["biomes", "Biomes", "Minecraft, Roblox", "Games & 3D", "ill-inc/biomes-game", "Open-source browser sandbox MMO with crafting and multiplayer.", "full-app", "TypeScript, Node, Yarn", "MIT", "A reference world, not AI-generated. Needs server and database setup."],
  ["phaser", "Phaser", "Unity 2D", "Games & 3D", "phaserjs/phaser", "2D browser game engine for arcade, platformer and puzzle games.", "framework", "JavaScript, browser", "MIT"],
  ["threejs", "Three.js", "Unity, Unreal", "Games & 3D", "mrdoob/three.js", "3D engine for browser games, worlds and interactive scenes.", "framework", "JavaScript, WebGL", "MIT"],
  ["react-three-fiber", "React Three Fiber", "Unity, Unreal", "Games & 3D", "pmndrs/react-three-fiber", "React renderer for Three.js scenes and games.", "framework", "TypeScript, React, Three.js", "MIT"],
  ["playcanvas", "PlayCanvas", "Unity", "Games & 3D", "playcanvas/engine", "Browser 3D game engine for interactive web experiences.", "framework", "JavaScript, WebGL", "MIT"],
  ["babylonjs", "Babylon.js", "Unity, Unreal", "Games & 3D", "BabylonJS/Babylon.js", "3D web engine with physics, materials, animation and XR.", "framework", "TypeScript, WebGL", "Apache-2.0"],
  ["godot", "Godot", "Unity, Unreal", "Games & 3D", "godotengine/godot", "Full 2D and 3D game engine with a scene editor and exporters.", "engine", "C++, desktop", "MIT", "Native engine; build or download its editor separately."],
  ["bevy", "Bevy", "Unity, Unreal", "Games & 3D", "bevyengine/bevy", "Rust game engine with an ECS architecture for 2D and 3D.", "engine", "Rust", "MIT or Apache-2.0", "Needs the Rust toolchain."],
  ["awesome-ai-built-games", "Awesome AI-Built Games", "Game directories", "Games & 3D", "lappemic/awesome-ai-built-games", "Directory of games built by AI agents. A list, not an engine.", "reference-only", "Markdown", "CC0-1.0", "A directory of links; not every linked game's source is public."],
  ["opencut-classic", "OpenCut Classic", "CapCut", "Design, Video & Creative", "OpenCut-app/opencut-classic", "The previous, usable OpenCut browser video editor.", "full-app", "TypeScript, Next.js", "MIT", "Archived upstream: a reference or prototype, not a maintained base. Current OpenCut is being rewritten."],
  ["shotcut", "Shotcut", "Premiere Pro, CapCut", "Design, Video & Creative", "mltframework/shotcut", "Cross-platform multi-track editor with filters and transitions.", "reference-only", "desktop, C++, Qt", "GPL-3.0", "Large native desktop app. Copyleft GPL-3.0; not a browser component."],
  ["openshot", "OpenShot", "iMovie, CapCut", "Design, Video & Creative", "OpenShot/openshot-qt", "Beginner-friendly timeline editor with titles and transitions.", "reference-only", "desktop, Python, Qt", "License review", "Native desktop reference; review its licence in the checkout."],
  ["lossless-cut", "LosslessCut", "CapCut trimming", "Design, Video & Creative", "mifi/lossless-cut", "Fast cut, trim and merge without re-encoding.", "reference-only", "desktop, Electron, FFmpeg", "GPL-2.0", "Copyleft desktop app; never merge into a proprietary project automatically."],
  ["remotion", "Remotion", "Creatomate, InVideo", "Design, Video & Creative", "remotion-dev/remotion", "React video compositions with captions and batch rendering.", "framework", "TypeScript, React, FFmpeg", "License review", "Company licence applies above a size threshold — review its commercial terms."],
  ["motion-canvas", "Motion Canvas", "After Effects explainers", "Design, Video & Creative", "motion-canvas/motion-canvas", "Code-driven animation, diagrams and kinetic typography.", "framework", "TypeScript, Node", "MIT"],
  ["hyperframes", "HyperFrames", "Remotion, CapCut", "Design, Video & Creative", "heygen-com/hyperframes", "Create and edit video from HTML and CSS, driven by agents.", "framework", "TypeScript, Node, FFmpeg", "Apache-2.0", "Needs a browser renderer and FFmpeg. Moved from the hyperframes-org URL to HeyGen."],
  ["obs-studio", "OBS Studio", "Loom, Streamlabs", "Design, Video & Creative", "obsproject/obs-studio", "Screen recording, streaming and scene control over WebSocket.", "reference-only", "desktop, C, Qt", "GPL-2.0", "Native desktop app; capture needs OS permissions."],
  ["comfyui", "ComfyUI", "Midjourney, Runway", "Design, Video & Creative", "Comfy-Org/ComfyUI", "Node-based image and video generation workflows with an HTTP API.", "full-app", "Python, PyTorch", "GPL-3.0", "GPU strongly recommended. Model weights carry their own licences."],
  ["invokeai", "InvokeAI", "Midjourney, Leonardo AI", "Design, Video & Creative", "invoke-ai/InvokeAI", "Image generation, inpainting and canvas studio.", "full-app", "Python, PyTorch, TypeScript", "Apache-2.0", "GPU and model weights required; weights have separate licences."],
  ["blender", "Blender", "Cinema 4D, Maya", "Design, Video & Creative", "blender/blender", "3D creation, animation, compositing and video editing with a Python API.", "reference-only", "desktop, C++, Python", "GPL-3.0-or-later", "Native desktop app; build from source or use the official binary."],
  ["whisper", "Whisper", "Otter, Rev", "Voice, Audio & Music", "openai/whisper", "Speech-to-text for transcripts, subtitles and searchable audio.", "engine", "Python, PyTorch, FFmpeg", "MIT", "Model weights download separately; a GPU is optional."],
  ["whisperx", "WhisperX", "Descript captions", "Voice, Audio & Music", "m-bain/whisperX", "Word-level timestamps and speaker labels for captions.", "engine", "Python, PyTorch", "BSD-2-Clause", "Speaker labels need gated diarization model access."],
  ["kokoro", "Kokoro", "ElevenLabs", "Voice, Audio & Music", "hexgrad/kokoro", "Lightweight, natural text-to-speech.", "engine", "Python", "Apache-2.0", "Check voice and model licences. Upstream last pushed in August 2025."],
  ["kokoro-fastapi", "Kokoro-FastAPI", "OpenAI TTS", "Voice, Audio & Music", "remsky/Kokoro-FastAPI", "OpenAI-compatible local speech API built on Kokoro.", "full-app", "Python, Docker", "Apache-2.0", "Needs Docker or Python and model weights."],
  ["chatterbox", "Chatterbox", "ElevenLabs", "Voice, Audio & Music", "resemble-ai/chatterbox", "Expressive text-to-speech and voice cloning.", "engine", "Python, PyTorch", "MIT", "Get consent before cloning any voice. Check the model licence."],
  ["fish-speech", "Fish Speech", "ElevenLabs", "Voice, Audio & Music", "fishaudio/fish-speech", "Expressive speech generation.", "engine", "Python, PyTorch, GPU", "License review", "The Fish Audio Community Licence restricts commercial use; obtain a suitable licence first."],
  ["piper", "Piper", "Offline TTS", "Voice, Audio & Music", "rhasspy/piper", "Fast local text-to-speech for low-resource devices.", "engine", "C++, ONNX", "MIT", "Upstream repository is archived. Each voice has its own licence."],
  ["ace-step", "ACE-Step", "Suno, Udio", "Voice, Audio & Music", "ace-step/ACE-Step", "Generate songs and instrumentals from prompts and lyrics.", "engine", "Python, PyTorch, GPU", "Apache-2.0", "Code is Apache-2.0; verify model and asset terms. A capable GPU is advised."],
  ["audiocraft", "AudioCraft", "Suno, Udio", "Voice, Audio & Music", "facebookresearch/audiocraft", "MusicGen music and audio generation.", "engine", "Python, PyTorch, GPU", "MIT", "Code is MIT; model weights have separate terms."],
  ["rvc", "RVC", "Voice changers", "Voice, Audio & Music", "RVC-Project/Retrieval-based-Voice-Conversion-WebUI", "Retrieval-based voice conversion.", "full-app", "Python, PyTorch", "MIT", "Use only voices you have consent and rights to."],
  ["livekit", "LiveKit", "Zoom SDK, Vapi", "Voice, Audio & Music", "livekit/livekit", "Realtime voice and video infrastructure for AI voice agents.", "framework", "Go, WebRTC", "Apache-2.0", "Needs a LiveKit server or cloud, STUN/TURN and speech services."],
  ["pipecat", "Pipecat", "Vapi", "Voice, Audio & Music", "pipecat-ai/pipecat", "Realtime voice pipelines: speech-to-text, LLM and text-to-speech with interruptions.", "framework", "Python", "BSD-2-Clause", "Needs a transport and speech services."],
  ["affine", "AFFiNE", "Notion, Miro", "Productivity & Collaboration", "toeverything/AFFiNE", "Documents, whiteboards and project boards in one workspace.", "full-app", "TypeScript, Node", "License review", "Mixed licence — review before distributing."],
  ["zotero", "Zotero", "Mendeley", "Productivity & Collaboration", "zotero/zotero", "Reference manager with a Web API for libraries, PDFs and citations.", "reference-only", "desktop, JavaScript", "AGPL-3.0", "AGPL licence. Cloud library access needs a Zotero API key."],
  ["openalex", "OpenAlex", "Google Scholar", "Productivity & Collaboration", "ourresearch/openalex-guts", "Scholarly works, authors and citations. Use the web API; this repository holds the project's internals.", "reference-only", "Python", "MIT", "This repository is not an API client. Use the documented API at docs.openalex.org."],
  ["maplibre", "MapLibre GL JS", "Mapbox, Google Maps", "Maps & Navigation", "maplibre/maplibre-gl-js", "Open-source vector map renderer for the web.", "framework", "TypeScript", "BSD-3-Clause", "Needs a tile and style source."],
  ["nominatim", "Nominatim", "Google Geocoding", "Maps & Navigation", "osm-search/Nominatim", "OpenStreetMap geocoding and address search.", "engine", "Python, PostgreSQL, PostGIS", "GPL-3.0", "Self-hosting needs OSM data. The public instance has a strict usage policy."],
  ["osrm", "OSRM", "Google Directions", "Maps & Navigation", "Project-OSRM/osrm-backend", "Fast route engine for OpenStreetMap road networks.", "engine", "C++", "BSD-2-Clause", "Needs road-network extracts and a routing server."],
  ["openstreetmap", "OpenStreetMap", "Google Maps data", "Maps & Navigation", "openstreetmap/openstreetmap-website", "The OpenStreetMap website and editing API.", "reference-only", "Ruby, Rails, Postgres", "GPL-2.0", "Respect attribution and usage policies."],
  ["postiz", "Postiz", "Buffer, Hootsuite", "Creator Business", "gitroomhq/postiz-app", "Create, schedule and analyse social posts across channels.", "full-app", "TypeScript, Next.js, Postgres, Redis", "AGPL-3.0", "AGPL licence. Needs each platform's OAuth credentials."],
  ["listmonk", "listmonk", "Mailchimp, ConvertKit", "Creator Business", "knadh/listmonk", "Newsletter lists, campaigns and subscriber management.", "full-app", "Go, Postgres", "AGPL-3.0", "AGPL licence. Needs an SMTP provider."],
  ["openbb", "OpenBB", "Bloomberg Terminal", "Creator Business", "OpenBB-finance/OpenBB", "Financial data and research workspace. Not investment advice.", "full-app", "Python", "License review", "Many datasets need provider API keys."],
  ["librechat", "LibreChat", "ChatGPT", "AI Chats & Agents", "danny-avila/LibreChat", "Multi-provider AI chat with agents, files and plugins.", "full-app", "TypeScript, Node, MongoDB", "MIT", "Needs MongoDB and your own model API keys."],
  ["vercel-chatbot", "Vercel AI Chatbot", "Claude", "AI Chats & Agents", "vercel/chatbot", "Next.js chat app built on the Vercel AI SDK.", "full-app", "TypeScript, Next.js, Postgres", "License review", "Needs a Postgres database and AI provider keys. Licence is not auto-detected; review it."],
  ["perplexica", "Perplexica", "Perplexity", "AI Chats & Agents", "ItzCrazyKns/Perplexica", "AI answer engine that searches the web and cites sources.", "full-app", "TypeScript, Next.js, SearxNG", "MIT", "Needs a SearxNG instance and a model provider. The repository has been renamed upstream (Vane)."],
  ["openhands", "OpenHands", "Codex, Cursor", "Vibe Coding & App Builders", "OpenHands/OpenHands", "Autonomous software-development agent with a web UI.", "full-app", "TypeScript, Python, Docker", "MIT", "Needs Docker and a model API key; very large repository."],
  ["bolt-diy", "bolt.diy", "Lovable, Bolt", "Vibe Coding & App Builders", "stackblitz-labs/bolt.diy", "Prompt, run, edit and deploy full-stack apps in the browser.", "full-app", "TypeScript, Remix, Node", "MIT", "Needs your own model provider keys."],
  ["code-server", "code-server", "VS Code", "Developer Tools", "coder/code-server", "VS Code running on a server, used from the browser.", "full-app", "TypeScript, Node", "MIT", "Needs a built VS Code toolchain; heavy to build locally."],
  ["gitea", "Gitea", "GitHub", "Developer Tools", "go-gitea/gitea", "Self-hosted Git service with issues and pull requests.", "full-app", "Go, Node", "MIT", "Needs Go and Node to build."],
  ["hoppscotch", "Hoppscotch", "Postman", "Developer Tools", "hoppscotch/hoppscotch", "Open-source API development and testing workspace.", "full-app", "TypeScript, Vue, Postgres", "MIT", "Self-hosting needs a Postgres database."],
  ["nocodb", "NocoDB", "Airtable", "Developer Tools", "nocodb/nocodb", "Turn any database into a spreadsheet interface.", "full-app", "TypeScript, Vue, Node", "License review", "Licence is custom / mixed — review before distributing. Very large repository."],
  ["uptime-kuma", "Uptime Kuma", "Uptime monitoring", "Developer Tools", "louislam/uptime-kuma", "Self-hosted uptime and status monitoring.", "full-app", "JavaScript, Vue, Node, SQLite", "MIT", "Runs with Node; no external services needed."],
  ["appflowy", "AppFlowy", "Notion", "Productivity & Collaboration", "AppFlowy-IO/AppFlowy", "Docs, databases and projects in one workspace.", "full-app", "Dart, Flutter, Rust", "AGPL-3.0", "AGPL licence. Needs Flutter and Rust toolchains."],
  ["plane", "Plane", "Linear", "Productivity & Collaboration", "makeplane/plane", "Issue tracking, cycles and project planning.", "full-app", "TypeScript, Next.js, Python, Postgres", "AGPL-3.0", "AGPL licence. Needs Postgres, Redis and Docker."],
  ["wekan", "WeKan", "Trello", "Productivity & Collaboration", "wekan/wekan", "Open-source kanban boards.", "full-app", "JavaScript, Meteor, MongoDB", "MIT", "Needs MongoDB and Meteor."],
  ["onlyoffice", "ONLYOFFICE Docs", "Google Docs, Office", "Productivity & Collaboration", "ONLYOFFICE/DocumentServer", "Online document, spreadsheet and presentation editors.", "full-app", "Shell, Docker", "AGPL-3.0", "AGPL licence. Distributed as a server image; the repository is mostly packaging."],
  ["cal-diy", "Cal.com", "Calendly", "Productivity & Collaboration", "calcom/cal.com", "Scheduling and booking infrastructure.", "full-app", "TypeScript, Next.js, Postgres", "MIT", "Needs Postgres and calendar integrations. The repository is now cal.diy upstream."],
  ["penpot", "Penpot", "Figma", "Design, Video & Creative", "penpot/penpot", "Open-source design and prototyping platform.", "full-app", "Clojure, ClojureScript, Postgres", "MPL-2.0", "MPL-2.0. Full-stack deployment (Docker) required."],
  ["hycanvas", "HyCanvas", "Canva", "Design, Video & Creative", "hyscaler/HyCanvas", "Browser-based graphic design editor.", "full-app", "TypeScript, React", "AGPL-3.0", "AGPL licence. A small project; confirm it runs before relying on it."],
  ["minipaint", "miniPaint", "Photoshop", "Design, Video & Creative", "viliusle/miniPaint", "Online image editor with layers and filters.", "full-app", "JavaScript", "License review", "Licence is not auto-detected; review it. Runs as a static site."],
  ["opencut", "OpenCut", "CapCut", "Design, Video & Creative", "OpenCut-app/OpenCut", "Browser video editor with a timeline.", "full-app", "TypeScript, Next.js", "MIT", "Needs Node and a database for accounts."],
  ["cap", "Cap", "Loom", "Design, Video & Creative", "CapSoftware/Cap", "Screen recording and sharing.", "full-app", "Rust, Tauri, TypeScript", "License review", "Mixed licence (AGPL and MIT parts) — review. Desktop capture needs native permissions."],
  ["medusa", "Medusa", "Shopify backend", "Business & SaaS", "medusajs/medusa", "Commerce modules and an admin for custom storefronts.", "full-app", "TypeScript, Node, Postgres", "License review", "Licence is not auto-detected; review it. Needs Postgres and Redis."],
  ["twenty", "Twenty CRM", "HubSpot, Salesforce", "Business & SaaS", "twentyhq/twenty", "Open-source CRM.", "full-app", "TypeScript, React, NestJS, Postgres", "License review", "Mixed licence (AGPL and commercial) — review. Needs Postgres and Redis. Very large repository."],
  ["chatwoot", "Chatwoot", "Intercom", "Business & SaaS", "chatwoot/chatwoot", "Customer messaging and support inbox.", "full-app", "Ruby, Rails, Vue, Postgres", "License review", "Mixed licence (MIT plus enterprise parts) — review. Needs Postgres and Redis."],
  ["invoiceninja", "Invoice Ninja", "Invoicing, accounting", "Business & SaaS", "invoiceninja/invoiceninja", "Invoices, quotes and payments.", "full-app", "PHP, Laravel, MySQL", "License review", "Source-available licence — review the terms. Needs PHP and MySQL."],
  ["formbricks", "Formbricks", "Typeform", "Business & SaaS", "formbricks/formbricks", "Surveys and in-product feedback.", "full-app", "TypeScript, Next.js, Postgres", "License review", "Mixed licence (AGPL plus enterprise parts) — review. Needs Postgres."],
  ["stoat", "Stoat", "Discord", "Social & Entertainment", "stoatchat/stoatchat", "Open-source chat platform (formerly Revolt).", "full-app", "Rust, MongoDB", "License review", "Licence is not auto-detected; review it. Needs MongoDB and Redis."],
  ["pixelfed", "Pixelfed", "Instagram", "Social & Entertainment", "pixelfed/pixelfed", "Federated photo sharing.", "full-app", "PHP, Laravel, MySQL", "AGPL-3.0", "AGPL licence. Needs PHP, a database and Redis."],
  ["peertube", "PeerTube", "YouTube", "Social & Entertainment", "Chocobozzz/PeerTube", "Federated video hosting and streaming.", "full-app", "TypeScript, Node, Postgres, FFmpeg", "AGPL-3.0", "AGPL licence. Needs Postgres, Redis and FFmpeg."],
  ["mastodon", "Mastodon", "Twitter / X", "Social & Entertainment", "mastodon/mastodon", "Federated social network.", "full-app", "Ruby, Rails, Postgres", "AGPL-3.0", "AGPL licence. Needs Postgres, Redis and Ruby."],
  ["navidrome", "Navidrome", "Spotify", "Social & Entertainment", "navidrome/navidrome", "Self-hosted music streaming server.", "full-app", "Go, React", "GPL-3.0", "GPL-3.0 licence. Needs Go and Node to build, and a music library."],
  ["saas-starter", "Next.js SaaS Starter", "SaaS website", "Websites & Publishing", "nextjs/saas-starter", "Landing page, pricing, auth and a dashboard.", "full-app", "TypeScript, Next.js, Postgres", "MIT", "Needs Postgres and Stripe keys for payments."],
  ["astrofy", "Astrofy", "Portfolio website", "Websites & Publishing", "manuelernestog/astrofy", "Portfolio and blog template.", "full-app", "Astro, Tailwind", "MIT", "Static site; no external services."],
  ["medusa-dtc", "Medusa DTC Starter", "Ecommerce storefront", "Websites & Publishing", "medusajs/dtc-starter", "Next.js storefront for a Medusa backend.", "full-app", "TypeScript, Next.js", "MIT", "Needs a running Medusa backend."],
  ["ghost", "Ghost", "Blog and newsletter", "Websites & Publishing", "TryGhost/Ghost", "Publishing platform with memberships and newsletters.", "full-app", "TypeScript, Node, MySQL", "MIT", "Needs Node and MySQL; email needs a provider."],
  ["docusaurus", "Docusaurus", "Documentation website", "Websites & Publishing", "facebook/docusaurus", "Documentation site generator.", "full-app", "TypeScript, React", "MIT", "Cloning gives the framework monorepo, not a starter site; very large."],
  ["activepieces", "Activepieces", "Zapier", "Automation & Data", "activepieces/activepieces", "Workflow automation with AI and integrations.", "full-app", "TypeScript, Angular, NestJS, Postgres", "License review", "Mixed licence (MIT plus enterprise parts) — review. Needs Postgres and Redis."],
  ["umami", "Umami", "Google Analytics", "Automation & Data", "umami-software/umami", "Privacy-focused web analytics.", "full-app", "TypeScript, Next.js, Postgres", "MIT", "Needs Postgres."],
  ["actual", "Actual Budget", "Personal finance", "Automation & Data", "actualbudget/actual", "Local-first personal finance manager.", "full-app", "TypeScript, Node", "MIT", "Runs with Node; no external services."],
  ["metabase", "Metabase", "Business intelligence", "Automation & Data", "metabase/metabase", "Dashboards and analytics on your databases.", "full-app", "Clojure, TypeScript", "License review", "Mixed licence (AGPL plus commercial) — review. Needs a JDK; very large repository."],
  ["excalidraw", "Excalidraw", "Miro", "Automation & Data", "excalidraw/excalidraw", "Virtual whiteboard for sketching diagrams.", "full-app", "TypeScript, React", "MIT", "Runs with Node; no external services."],
  // Distinct source-only additions; do not confuse a source checkout with a verified runnable app.
  ["facilmap", "FacilMap", "Google Maps, My Maps", "Maps & Navigation", "FacilMap/facilmap", "Collaborative maps with routes, places and markers.", "full-app", "web, backend", "AGPL-3.0", "Separate full-stack map app; requires hosting and OSM data/services."],
  ["photon-selfhost", "Photon", "Google Maps Places, address search", "Maps & Navigation", "komoot/photon", "Self-hostable OSM address search and autocomplete service.", "engine", "Java, backend", "Apache-2.0", "Requires a Photon server and populated OSM search index; the public Photon service is not an unlimited commercial backend."],
  ["valhalla-router", "Valhalla", "Google Maps Directions", "Maps & Navigation", "valhalla/valhalla", "OpenStreetMap routing and turn-by-turn directions engine.", "engine", "C++, backend", "License review", "Self-hosting requires routing tiles built from OSM extracts and substantial setup; not a free hosted routing endpoint."],
  ["supoclip", "SupoClip", "OpusClip, Klap", "Design, Video & Creative", "FujiwaraChoki/supoclip", "AI video highlights, subtitle generation and clip editing.", "reference-only", "web, Python", "AGPL-3.0", "Reference alternative to Clyra's existing clipper; separate AI and media-service configuration required. Review copyleft terms."],
  ["browseros", "BrowserOS", "Perplexity Comet, ChatGPT Atlas", "AI Chats & Agents", "browseros-ai/BrowserOS", "Chromium-based AI browser with page context and agent workflows.", "reference-only", "desktop, Chromium", "AGPL-3.0", "Large native browser build. Source reference only; do not treat as a drop-in embedded browser or a verified runnable template."],
  ["karakeep", "Karakeep", "Pocket, Raindrop, MyMind", "Productivity & Collaboration", "karakeep-app/karakeep", "Saved pages, bookmarks, full-text search and AI-assisted tagging.", "full-app", "web, backend", "AGPL-3.0", "Requires deployment and optional AI service; review licences before commercial redistribution."],
  ["coolify", "Coolify", "Vercel, Heroku, Railway", "Developer Tools", "coollabsio/coolify", "Self-hosted deployments, applications, databases and servers.", "full-app", "web, backend, Docker", "Apache-2.0", "Infrastructure admin application; must not run privileged install scripts on import. Needs Docker/server access."],
  ["appwrite", "Appwrite", "Firebase, Supabase", "Developer Tools", "appwrite/appwrite", "Self-hosted authentication, databases, storage, functions and realtime APIs.", "full-app", "PHP, Docker, backend", "BSD-3-Clause", "Full-stack backend; Docker and several services required. Clone for review only until a real deployment is verified."],
  ["jellyfin", "Jellyfin", "Plex", "Social & Entertainment", "jellyfin/jellyfin", "Self-hosted personal movie and music streaming library.", "full-app", "backend, .NET", "GPL-2.0", "Requires own media library, server and clients; review permissions and upstream copyleft notices."],
  ["libretranslate", "LibreTranslate", "Google Translate, DeepL", "Automation & Data", "LibreTranslate/LibreTranslate", "Self-hosted language translation API and web UI.", "full-app", "Python, backend", "AGPL-3.0", "Local language models require downloads and resources; public hosted endpoints may require credentials or impose limits."],
  // Featured source projects: validated upstream GitHub repos; not claimed as runnable apps.
  ["opencluely", "OpenCluely", "Cluely", "Meetings & Screen Context", "TechyCSR/OpenCluely", "Open-source desktop screen-context assistant with an overlay and optional model integration.", "reference-only", "desktop, Electron, React", "Apache-2.0", "Native desktop build and external AI provider setup required. Check platform and assessment rules; source checkout is not a runnable in-app template."],
  ["openfilm", "OpenFilm", "Adobe Premiere Pro, After Effects", "Design, Video & Creative", "openfilm/openfilm", "AI-assisted video authoring and timeline editing with OpenFilm Studio.", "full-app", "TypeScript, Node, pnpm, FFmpeg, desktop", "MIT", "Clyra Editor separately integrates OpenFilm; this is an independent source checkout. Requires Node 22, pnpm, FFmpeg and browser runtime. Optional generated media services require separate credentials."],
  ["svgedit", "SVGEdit", "Adobe Illustrator", "Design, Video & Creative", "SVG-Edit/svgedit", "Browser-based SVG vector drawing and illustration editor.", "full-app", "JavaScript, browser, npm", "MIT", "SVG-first vector editor, not a full Illustrator clone. Requires source build and browser verification."],
  ["kdenlive", "Kdenlive", "Adobe Premiere Pro", "Design, Video & Creative", "KDE/kdenlive", "Native multitrack video editor with effects and transitions.", "reference-only", "desktop, C++, Qt", "GPL-3.0", "Large native desktop application. Copyleft GPL-3.0; do not automatically bundle with proprietary Clyra or present as a browser template."],
  ["natron", "Natron", "Adobe After Effects, Nuke", "Design, Video & Creative", "NatronGitHub/Natron", "Node-based VFX compositor for shots and motion-graphics workflows.", "reference-only", "desktop, C++, Qt", "GPL-2.0", "Native desktop compositor, not a complete After Effects clone. Build requirements and copyleft GPL terms must be reviewed."],
  ["krita", "Krita", "Adobe Photoshop, Procreate", "Design, Video & Creative", "KDE/krita", "Desktop digital painting and illustration studio with layers and brushes.", "reference-only", "desktop, C++, Qt", "GPL-3.0", "Native desktop illustration app rather than a drop-in Photoshop or browser editor. Requires extensive build tooling; GPL licence review required."],
  // Individually cloneable, framework-free landing pages from the MIT-stated uiuxlabz collection.
  // Images are author-provided screenshots, not evidence of local build or runtime verification.
  ...LANDING_PAGE_SOURCES.map((item) => [
    item.id, item.title, "", "Landing Pages", item.repository,
    item.description, "full-app", "HTML, CSS, JavaScript",
    "MIT (README)", "The upstream README states MIT, but third-party photographs, fonts, logos and commercial redistribution must be reviewed independently.",
  ] as const),

];

/* Real captures, taken by cloning, installing and running each app locally (see provenance). Only apps that were actually run have any. */
const CAPTURED: Record<string, Array<[file: string, alt: string]>> = {
  astrofy: [["astrofy-1.jpg", "Astrofy home page"], ["astrofy-2.jpg", "Astrofy project list"], ["astrofy-3.jpg", "Astrofy blog"]],
  minipaint: [["minipaint-1.jpg", "miniPaint editor with tools, layers and colour panels"]],
  "uptime-kuma": [["uptime-kuma-1.jpg", "Uptime Kuma first-run setup (database choice)"]],
};

function withCaptures(manifest: TemplateManifest): TemplateManifest {
  const landing = LANDING_PAGE_SOURCES.find((item) => item.id === manifest.id);
  if (landing) {
    return {
      ...manifest,
      landingPageType: landing.kind,
      livePreviewUrl: landing.previewUrl,
      // screenshot.png lives in this template's own upstream GitHub repo.
      // Images were downloaded, decoded and resized by the separate capture
      // workflow, and are stored locally. Clyra did not execute this source.
      sourceScreenshots: [
        // Never move or overwrite the original author-supplied cover.
        {
          url: `/library-shots/${landing.id}.jpg`,
          alt: `${landing.title} — original upstream homepage screenshot`,
          capturedAt: "2026-11-11",
          provenance: `Author-provided screenshot.png from ${landing.repository}; downloaded and resized on 2026-11-11. Not a Clyra local build or runtime test.`,
        },
        // Add only genuinely different sections from a real browser run of
        // the author's public site. Existing multi-image galleries elsewhere
        // in the catalogue are preserved without replacement.
        ...(LANDING_PAGE_SECTION_CAPTURES[landing.id] ?? []).map((shot) => ({
          url: `/library-shots/${shot.file}`,
          alt: shot.alt,
          capturedAt: "2026-11-12",
          provenance: `Real Chromium screenshot of a different content section at ${shot.pageUrl}. Not a Clyra-local template build.`,
        })),
      ],
      captureProvenance: `Original homepage preview from ${landing.repository}, followed by real different-section Chromium captures of the public demo. No local build of the template is implied.`,
    };
  }
  const previous = CAPTURED[manifest.id] ?? [];
  // README images are author-authored source evidence, but banners, social
  // OpenGraph thumbnails, avatars and logos are not useful UI screenshots.
  // Preserve every originally captured image before adding any new views.
  const supplemental = (APP_SOURCE_SCREENSHOTS[manifest.id] ?? []).filter((shot) =>
    !/(?:opengraph|og-image|social[_-]?preview|banner\.|hero-nodes|landing-cover|github-cover|avatar|header(?:-dark)?\.png|excalidraw_github_cover|product_showcase|account-avatar)/i.test(shot.origin)
    && manifest.id !== "peertube");
  if (!previous.length && !supplemental.length) return manifest;
  const oldCaptures = previous.map(([file, alt]) => ({
    url: `/library-shots/${file}`, alt, capturedAt: "2026-11-10",
    provenance: "Captured by Clyra from a local run of the unmodified upstream source.",
  }));
  const newCaptures = supplemental.map((shot) => ({
    url: `/library-shots/${shot.file}`, alt: shot.alt,
    capturedAt: "2026-11-12",
    provenance: `Genuine published screenshot or demonstration frame from upstream: ${shot.origin}. Not proof of a Clyra local build.`,
  }));
  return {
    ...manifest,
    sourceScreenshots: [...oldCaptures, ...newCaptures],
    captureProvenance: previous.length
      ? "Original local-run captures are shown first. Further images come from upstream source documentation or demos."
      : "These are screenshots or demonstration frames published by the upstream project, not a Clyra-local execution.",
  };
}

export const TEMPLATE_LIBRARY: readonly TemplateManifest[] = Object.freeze(seeds.map(manifestFromSeed).map(withCaptures));

export function getTemplateManifest(id: string): TemplateManifest | null {
  return TEMPLATE_LIBRARY.find((entry) => entry.id === id) ?? null;
}

export type TemplateSearch = {
  query?: string;
  category?: string;
  status?: TemplateStatus;
  mode?: TemplateMode;
};

export function searchTemplateLibrary(search: TemplateSearch = {}): TemplateManifest[] {
  const query = search.query?.trim().toLocaleLowerCase() ?? "";
  return TEMPLATE_LIBRARY.filter((entry) => {
    if (search.category && entry.category !== search.category) return false;
    if (search.status && entry.status !== search.status) return false;
    if (search.mode && entry.mode !== search.mode) return false;
    if (!query) return true;
    return [entry.name, entry.category, entry.description, ...entry.alternativeTo, ...entry.stack]
      .join(" ")
      .toLocaleLowerCase()
      .includes(query);
  });
}

/** Catalogue categories lead the sidebar and Discover shelves, in this order; every other category follows alphabetically. */
export const PRIORITY_CATEGORIES: readonly string[] = [
  "Vibe Coding & App Builders",
  "AI Chats & Agents",
  "Agent Tooling",
  "Memory, RAG & Search",
  "Meetings & Screen Context",
  "Games & 3D",
  "Design, Video & Creative",
  "Voice, Audio & Music",
  "Productivity & Collaboration",
  "Maps & Navigation",
  "Creator Business",
];

export function templateLibraryCategories(): string[] {
  const present = new Set(TEMPLATE_LIBRARY.map((entry) => entry.category));
  const leading = PRIORITY_CATEGORIES.filter((name) => present.has(name));
  const rest = [...present].filter((name) => !leading.includes(name)).sort((a, b) => a.localeCompare(b));
  return [...leading, ...rest];
}

export function isTemplateImportMode(value: unknown): value is TemplateImportMode {
  return value === "clean-derived-project" || value === "integrate-existing-project" || value === "isolated-sandbox" || value === "dependency-source";
}
