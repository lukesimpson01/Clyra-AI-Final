import { spawn } from "node:child_process";
import path from "node:path";
import { homedir } from "node:os";
import { mkdir } from "node:fs/promises";
import { clyraDataPath, clyraDataRoot, clyraResourcePath, clyraResourceRoot, clipperOutputDir } from "../runtime-paths";
import { inspectYoutube } from "../shorts/media";
import { importClipResult } from "../shorts/operations";
import type { ClipImportPayload } from "../shorts/operations";
import type { Json, ToolProgressUpdate, ToolResult } from "../clyra-agent/core";

type PipelineEvent = {
  type?: string;
  message?: string;
  result?: Record<string, unknown>;
  results?: Array<Record<string, unknown>>;
  output?: string;
};

function parseLine(line: string): PipelineEvent | null {
  try {
    const parsed = JSON.parse(line) as PipelineEvent;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Run Clyra's real, evidence-validated AI Clipper pipeline from a mission.
 * The process is cancellable with the mission, uses the same data/output
 * roots as the Clipper UI, and imports finished clips into the real Shorts
 * project library rather than returning pretend project IDs.
 */
export async function createClipsFromUrl(source: string, config: Record<string, unknown>, signal: AbortSignal, onProgress?: (update: ToolProgressUpdate) => void): Promise<ToolResult> {
  const inspection = await inspectYoutube(source);
  if (signal.aborted) return { ok: false, error: { code: "CANCELLED", message: "Clip creation was cancelled before rendering." } };

  const outputDir = clipperOutputDir();
  const tempDir = clyraDataPath("tmp");
  await Promise.all([mkdir(outputDir, { recursive: true }), mkdir(tempDir, { recursive: true })]);
  const script = clyraResourcePath("clipper-pipeline.py");
  const rawCaption = config.caption && typeof config.caption === "object" && !Array.isArray(config.caption)
    ? config.caption as Record<string, unknown>
    : null;
  const allowedFonts = ["Impact","Arial","Inter","Sora","Manrope","DM Sans","Roboto","Lora","Playfair Display","Source Serif 4","Montserrat","Poppins","Bebas Neue","Anton","Oswald","Archivo Black","Outfit","League Spartan","Rajdhani","Barlow Condensed","Teko","Orbitron","Share Tech Mono","Space Grotesk","Caveat","Pacifico"];
  const safeColor = (value: unknown, fallback: string) =>
    typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  const safeCaption = rawCaption ? {
    mode: rawCaption.mode === "lines" ? "lines" : "word",
    ...(allowedFonts.includes(String(rawCaption.font)) ? { font: String(rawCaption.font) } : {}),
    weight: Math.min(900, Math.max(400, Number(rawCaption.weight) || 800)),
    italic: rawCaption.italic === true,
    upper: rawCaption.upper === true,
    fill: safeColor(rawCaption.fill, "#FFFFFF"),
    active: safeColor(rawCaption.active, "#F2D31A"),
    stroke: safeColor(rawCaption.stroke, "#000000"),
    strokeW: Math.min(0.2, Math.max(0, Number(rawCaption.strokeW) || 0.06)),
    animation: ["none", "pop", "fade", "slide up", "slide down", "zoom", "rise", "blur in", "spin in", "glow"].includes(String(rawCaption.animation)) ? String(rawCaption.animation) : "none",
    sizePct: Math.min(14, Math.max(3, Number(rawCaption.sizePct) || 7.4)),
    yPct: Math.min(92, Math.max(8, Number(rawCaption.yPct) || 72)),
  } : undefined;
  const safeConfig = {
    clip_count: Math.min(6, Math.max(1, Number(config.clip_count) || 3)),
    clip_duration: Math.min(90, Math.max(15, Number(config.clip_duration) || 45)),
    aspect_ratio: ["9:16", "1:1", "16:9"].includes(String(config.aspect_ratio)) ? String(config.aspect_ratio) : "9:16",
    moment_type: String(config.moment_type || "viral").replace(/[^a-z0-9\s'-]/gi, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "viral",
    captions_enabled: config.captions_enabled !== false,
    subtitle_style: ["word", "clean", "karaoke"].includes(String(config.subtitle_style)) ? String(config.subtitle_style) : "word",
    ...(typeof config.moment_request === "string" ? { moment_request: config.moment_request.replace(/[\r\n]/g, " ").trim().slice(0, 240) } : {}),
    ...(Number.isFinite(Number(config.source_start_seconds)) && Number(config.source_start_seconds) >= 0 ? { source_start_seconds: Math.min(86_400, Number(config.source_start_seconds)) } : {}),
    ...(Number.isFinite(Number(config.source_duration_seconds)) && Number(config.source_duration_seconds) > 0 ? { source_duration_seconds: Math.min(3_600, Number(config.source_duration_seconds)) } : {}),
    ...(safeCaption ? { caption: safeCaption, position: ["top", "center", "bottom"].includes(String(config.position)) ? String(config.position) : "bottom" } : {}),
    render_quality: "premium",
  };

  const child = spawn(process.env.CLYRA_PYTHON || "python3", [script, inspection.url, JSON.stringify(safeConfig)], {
    cwd: clyraResourceRoot(),
    env: {
      ...process.env,
      PYTHONUNBUFFERED: "1",
      PATH: `${process.env.PATH || ""}${path.delimiter}${path.join(homedir(), "bin")}`,
      CLYRA_DATA_ROOT: clyraDataRoot(),
      CLYRA_OUTPUT_DIR: outputDir,
      CLYRA_TMP_DIR: tempDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const events: Array<{ type: string; message?: string }> = [];
  const results: Array<Record<string, unknown>> = [];
  let stdoutBuffer = "";
  let stderr = "";
  let settled = false;
  const outcome = await new Promise<{ code: number | null; error?: Error }>((resolve) => {
    const timer = setTimeout(() => child.kill("SIGTERM"), 12 * 60_000);
    const abort = () => child.kill("SIGTERM");
    signal.addEventListener("abort", abort, { once: true });
    const finish = (code: number | null, error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      resolve({ code, error });
    };
    child.stdout.on("data", (chunk) => {
      stdoutBuffer += String(chunk);
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        const event = parseLine(line.trim());
        if (!event) continue;
        events.push({ type: String(event.type || "progress"), message: typeof event.message === "string" ? event.message.slice(0, 240) : undefined });
        if (event.type === "progress" || event.type === "stage" || event.type === "status") {
          const value = Number((event as Record<string, unknown>).overall ?? (event as Record<string, unknown>).progress ?? (event as Record<string, unknown>).percent);
          onProgress?.({
            label: String((event as Record<string, unknown>).step || (event as Record<string, unknown>).stage || "Processing video"),
            detail: typeof event.message === "string" ? event.message.slice(0, 320) : undefined,
            value: Number.isFinite(value) ? value : undefined,
          });
        }
        if (event.type === "clip_result" && event.result && typeof event.result === "object") results.push(event.result);
        if (event.type === "complete" && Array.isArray(event.results)) {
          for (const item of event.results) if (item && typeof item === "object") results.push(item as Record<string, unknown>);
        }
        if (event.type === "error") stderr = String(event.message || stderr).slice(-8_000);
      }
    });
    child.stderr.on("data", (chunk) => { stderr = `${stderr}${String(chunk)}`.slice(-8_000); });
    child.once("error", (error) => finish(null, error));
    child.once("close", (code) => finish(code));
  });

  if (signal.aborted) return { ok: false, error: { code: "CANCELLED", message: "Clip creation was cancelled. Any completed source analysis remains available." } };
  if (outcome.error) return { ok: false, error: { code: "TOOL_CRASH", message: outcome.error.message, retryable: true } };
  if (outcome.code !== 0 || !results.length) {
    return { ok: false, error: { code: "BUILD_FAILED", message: stderr || "The AI Clipper did not produce a validated clip." } };
  }

  const projects = [];
  for (const raw of results.slice(0, 6)) {
    const output = String(raw.output || "");
    if (!output || !/^\.\/output\/[\w.-]+\.mp4$/i.test(output)) continue;
    const payload: ClipImportPayload = {
      output,
      title: String(raw.title || inspection.title),
      reason: String(raw.reason || ""),
      caption: String(raw.caption || ""),
      hashtags: String(raw.hashtags || ""),
      rank: Number(raw.rank) || projects.length + 1,
      score: Number.isFinite(Number(raw.score)) ? Number(raw.score) : null,
      scoreBreakdown: raw.score_breakdown as ClipImportPayload["scoreBreakdown"],
      sourceUrl: inspection.url,
      sourceTitle: inspection.title,
      sourceStart: String(raw.source_start || ""),
      sourceEnd: String(raw.source_end || ""),
      moment: String(raw.moment || raw.reason || ""),
      words: Array.isArray(raw.words) ? raw.words as ClipImportPayload["words"] : [],
      subtitlesBurned: Boolean(raw.subtitles_burned),
      aspect: safeConfig.aspect_ratio as ClipImportPayload["aspect"],
    };
    try {
      const project = await importClipResult(payload);
      projects.push({
        id: project.id,
        title: project.title,
        updatedAt: project.updatedAt,
        sourceStart: project.clip?.sourceStart || "",
        sourceEnd: project.clip?.sourceEnd || "",
        score: project.clip?.score ?? null,
        reason: project.clip?.reason || "",
        projectUrl: `/shorts?project=${encodeURIComponent(project.id)}`,
      });
    } catch {
      // A single stale/invalid export must not hide other validated clips.
    }
  }

  if (!projects.length) return { ok: false, error: { code: "VERIFICATION_FAILED", message: "The Clipper rendered output, but none of the outputs could be reopened as a Shorts project." } };
  return {
    ok: true,
    data: {
      source: { url: inspection.url, title: inspection.title, channel: inspection.channel, durationMs: inspection.durationMs, thumbnail: inspection.thumbnail },
      projects: projects as unknown as Json[],
      progress: events.slice(-24) as unknown as Json[],
      completed: projects.length,
    },
    evidence: projects.map((project) => ({ kind: "record" as const, value: String(project.id) })),
  };
}
