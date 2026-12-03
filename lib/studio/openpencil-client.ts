/**
 * Clyra Studio — server-side client for the pinned OpenPencil web-canvas
 * daemon (`127.0.0.1:3100`). Mirrors the integration surface documented in
 * docs/openpencil-integration.md: whole-document REST sync, JSON-RPC MCP tool
 * dispatch and the raster/PDF export routes. Nothing here exposes provider
 * credentials; the daemon's model adapter points at Clyra's own localhost
 * API for generation.
 */

import type { PenDocument } from "./pen-format";

export function openPencilOrigin(): string {
  return String(
    process.env.OPENPENCIL_URL ||
      `http://127.0.0.1:${process.env.OPENPENCIL_PORT || "3100"}`,
  ).replace(/\/$/, "");
}

interface McpReply {
  jsonrpc: string;
  id: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

export class OpenPencilError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "OpenPencilError";
    this.status = status;
  }
}

let rpcCounter = 0;

/** One JSON-RPC MCP call against the live daemon document. */
export async function mcpCall(method: string, params: Record<string, unknown>, timeoutMs = 30_000): Promise<unknown> {
  rpcCounter += 1;
  const body = JSON.stringify({ jsonrpc: "2.0", id: rpcCounter, method, params });
  let response: Response;
  try {
    response = await fetch(`${openPencilOrigin()}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new OpenPencilError(
      error instanceof Error ? `The design canvas is unavailable: ${error.message}` : "The design canvas is unavailable",
    );
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) {
    throw new OpenPencilError(`The design canvas returned ${response.status}: ${text.slice(0, 200)}`, response.status);
  }
  let reply: McpReply;
  try {
    reply = JSON.parse(text) as McpReply;
  } catch {
    throw new OpenPencilError("The design canvas returned an invalid response");
  }
  if (reply.error) {
    throw new OpenPencilError(reply.error.message || "The design canvas rejected the operation");
  }
  return reply.result;
}

/** Unwrap an MCP `tools/call` result to the inner text payload (usually JSON). */
export function mcpToolText(result: unknown): string {
  const value = result as { content?: Array<{ type?: string; text?: string }> };
  const text = Array.isArray(value?.content) ? value.content.map((item) => item.text ?? "").join("") : "";
  return text.trim();
}

export async function mcpTool<T = Record<string, unknown>>(
  name: string,
  args: Record<string, unknown>,
  timeoutMs?: number,
): Promise<T | null> {
  const result = await mcpCall("tools/call", { name, arguments: args }, timeoutMs);
  const text = mcpToolText(result);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return { raw: text } as unknown as T;
  }
}

export interface OpenPencilDocumentSync {
  document: PenDocument;
  version: number;
}

export async function fetchDocument(timeoutMs = 20_000): Promise<OpenPencilDocumentSync> {
  let response: Response;
  try {
    response = await fetch(`${openPencilOrigin()}/api/mcp/document`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new OpenPencilError(
      error instanceof Error ? `The design canvas is unavailable: ${error.message}` : "The design canvas is unavailable",
    );
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) throw new OpenPencilError(`The design canvas returned ${response.status}`, response.status);
  try {
    const parsed = JSON.parse(text) as OpenPencilDocumentSync;
    if (!parsed || typeof parsed.version !== "number" || !parsed.document) {
      throw new OpenPencilError("The design canvas returned an incomplete document");
    }
    return parsed;
  } catch (error) {
    if (error instanceof OpenPencilError) throw error;
    throw new OpenPencilError("The design canvas returned an invalid document");
  }
}

export async function replaceDocument(document: PenDocument, timeoutMs = 30_000): Promise<{ version: number }> {
  let response: Response;
  try {
    response = await fetch(`${openPencilOrigin()}/api/mcp/document`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ document }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new OpenPencilError(
      error instanceof Error ? `The design canvas is unavailable: ${error.message}` : "The design canvas is unavailable",
    );
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) throw new OpenPencilError(`The design canvas rejected the document: ${text.slice(0, 200)}`, response.status);
  try {
    return JSON.parse(text) as { version: number };
  } catch {
    throw new OpenPencilError("The design canvas returned an invalid response");
  }
}

export async function fetchVersion(timeoutMs = 8_000): Promise<number> {
  try {
    const response = await fetch(`${openPencilOrigin()}/api/mcp/version`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return -1;
    const parsed = (await response.json()) as { version?: number };
    return typeof parsed.version === "number" ? parsed.version : -1;
  } catch {
    return -1;
  }
}

export async function isCanvasReady(timeoutMs = 2_500): Promise<boolean> {
  try {
    const response = await fetch(`${openPencilOrigin()}/api/mcp/server`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return false;
    const parsed = (await response.json()) as { running?: boolean };
    return parsed.running === true;
  } catch {
    return false;
  }
}

export interface RasterExport {
  fileName: string;
  mime: string;
  dataBase64: string;
}

export interface PdfExport {
  fileName: string;
  mime: string;
  dataBase64: string;
}

/**
 * Render a document (optionally a specific page) to PNG/JPEG/WebP bytes via
 * the daemon's export route. The `document` override renders the provided
 * snapshot without touching the live canvas.
 */
export async function exportRaster(input: {
  document?: PenDocument;
  format: "png" | "jpeg" | "webp";
  scale?: number;
  activePageIndex?: number;
  timeoutMs?: number;
}): Promise<Buffer> {
  const body: Record<string, unknown> = {
    format: input.format,
    scale: input.scale ?? 1,
  };
  if (input.document) body.document = input.document;
  if (typeof input.activePageIndex === "number") body.activePageIndex = input.activePageIndex;
  let response: Response;
  try {
    response = await fetch(`${openPencilOrigin()}/api/export/raster`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(input.timeoutMs ?? 60_000),
    });
  } catch (error) {
    throw new OpenPencilError(
      error instanceof Error ? `Export failed: ${error.message}` : "Export failed",
    );
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) throw new OpenPencilError(`Export failed: ${text.slice(0, 200)}`, response.status);
  try {
    const parsed = JSON.parse(text) as RasterExport;
    if (!parsed?.dataBase64) throw new Error("empty export");
    return Buffer.from(parsed.dataBase64, "base64");
  } catch (error) {
    throw new OpenPencilError(`Export failed: ${error instanceof Error ? error.message : "invalid response"}`);
  }
}

export async function exportPdf(input: { document?: PenDocument; activePageIndex?: number; timeoutMs?: number }): Promise<Buffer> {
  const body: Record<string, unknown> = {};
  if (input.document) body.document = input.document;
  if (typeof input.activePageIndex === "number") body.activePageIndex = input.activePageIndex;
  let response: Response;
  try {
    response = await fetch(`${openPencilOrigin()}/api/export/pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(input.timeoutMs ?? 90_000),
    });
  } catch (error) {
    throw new OpenPencilError(
      error instanceof Error ? `Export failed: ${error.message}` : "Export failed",
    );
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) throw new OpenPencilError(`Export failed: ${text.slice(0, 200)}`, response.status);
  try {
    const parsed = JSON.parse(text) as PdfExport;
    if (!parsed?.dataBase64) throw new Error("empty export");
    return Buffer.from(parsed.dataBase64, "base64");
  } catch (error) {
    throw new OpenPencilError(`Export failed: ${error instanceof Error ? error.message : "invalid response"}`);
  }
}

/**
 * Stream a design turn through the daemon's agent endpoint (`/api/ai/standard`),
 * re-emitting upstream SSE events to the client. The daemon classifies the
 * intent and either answers in chat, modifies the live document, or runs the
 * full orchestrator pipeline — always against real canvas operations.
 */
export async function streamAiTurn(input: {
  prompt: string;
  model?: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  document?: PenDocument;
  selectedIds?: string[];
  activePageId?: string;
  agentTeamSize?: number;
  maxOutputTokens?: number;
  effort?: "light" | "medium" | "high";
  onEvent: (event: Record<string, unknown>) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<void> {
  // Compose a manual composite signal: Node's AbortSignal.any rejects the
  // timeout() signals produced by this build ("signals cannot be converted to
  // sequence"), so forward aborts from both sources onto one controller.
  const composite = new AbortController();
  const timer = setTimeout(() => composite.abort(), input.timeoutMs ?? 240_000);
  const onOuterAbort = () => composite.abort();
  input.signal?.addEventListener("abort", onOuterAbort, { once: true });
  if (input.signal?.aborted) composite.abort();
  const upstream = await fetch(`${openPencilOrigin()}/api/ai/standard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: input.model ?? String(process.env.OPENPENCIL_MODEL || "deepseek-v4-flash"),
      skills: [],
      user: input.prompt,
      max_output_tokens: input.maxOutputTokens ?? 8_192,
      thinking: "disabled",
      effort: input.effort ?? "medium",
      history: Array.isArray(input.history) ? input.history.slice(-12) : [],
      ...(input.document ? { document: input.document } : {}),
      ...(Array.isArray(input.selectedIds) && input.selectedIds.length ? { selectedIds: input.selectedIds } : {}),
      ...(input.activePageId ? { activePageId: input.activePageId } : {}),
      ...(input.agentTeamSize ? { agent_team_size: Math.min(6, Math.max(1, input.agentTeamSize)) } : {}),
    }),
    signal: composite.signal,
  });
  clearTimeout(timer);
  input.signal?.removeEventListener("abort", onOuterAbort);
  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "The design canvas returned an error");
    throw new OpenPencilError(`Design generation failed: ${detail.slice(0, 300)}`, upstream.status);
  }
  const reader = (upstream.body as ReadableStream<Uint8Array>).getReader();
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
        input.onEvent(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        // Ignore partial/invalid SSE frames — the stream continues.
      }
    }
  }
}
