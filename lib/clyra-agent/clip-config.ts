export type ClipCaptionConfig = {
  mode: "word" | "lines";
  font?: string;
  weight: number;
  italic: boolean;
  upper: boolean;
  fill: string;
  active: string;
  stroke: string;
  strokeW: number;
  animation: string;
  sizePct: number;
  yPct: number;
};

export type ClipMissionConfig = {
  clip_count: number;
  clip_duration: number;
  aspect_ratio: "9:16" | "1:1" | "16:9";
  moment_type: string;
  captions_enabled: boolean;
  subtitle_style: "word" | "clean" | "karaoke";
  moment_request?: string;
  source_start_seconds?: number;
  source_duration_seconds?: number;
  position?: "top" | "center" | "bottom";
  caption?: ClipCaptionConfig;
};

const FONT_NAMES = ["Impact","Arial","Inter","Sora","Manrope","DM Sans","Roboto","Lora","Playfair Display","Source Serif 4","Montserrat","Poppins","Bebas Neue","Anton","Oswald","Archivo Black","Outfit","League Spartan","Rajdhani","Barlow Condensed","Teko","Orbitron","Share Tech Mono","Space Grotesk","Caveat","Pacifico"] as const;
const COLORS: Record<string, string> = {
  white: "#FFFFFF", yellow: "#F2D31A", gold: "#F2D31A", black: "#000000",
  red: "#E0222A", orange: "#FF8A00", blue: "#1D5CFF", cyan: "#22E5E5",
  green: "#A6F24A", pink: "#FB73D4", purple: "#8B5CF6",
};

function timecodeSeconds(value: string): number | null {
  const parts = value.split(":").map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function parseDuration(prompt: string): number {
  const minutes = prompt.match(/\b(\d{1,2})[-\s]*(?:minutes?|mins?)\b/i);
  if (minutes) return Math.min(90, Math.max(15, Number(minutes[1]) * 60));
  const seconds = prompt.match(/\b(\d{1,3})[-\s]*(?:seconds?|secs?)\b/i);
  if (seconds) return Math.min(90, Math.max(15, Number(seconds[1])));
  return 45;
}

function parseMomentRange(prompt: string, duration: number) {
  const time = "(?:\\d{1,2}:)?\\d{1,2}:\\d{2}";
  const range = prompt.match(new RegExp("\\b(?:from|between)\\s+(" + time + ")\\s+(?:to|and|[-–])\\s+(" + time + ")\\b", "i"));
  if (range) {
    const start = timecodeSeconds(range[1]);
    const end = timecodeSeconds(range[2]);
    if (start !== null && end !== null && end > start) return { source_start_seconds: start, source_duration_seconds: end - start };
  }
  const single = prompt.match(new RegExp("\\b(?:at|around|near)\\s+(" + time + ")\\b", "i"));
  if (single) {
    const start = timecodeSeconds(single[1]);
    if (start !== null) return { source_start_seconds: start, source_duration_seconds: duration };
  }
  return {};
}

function parseMomentRequest(prompt: string): string | undefined {
  if (/\b(?:at|around|near)\s+(?:\d{1,2}:)?\d{1,2}:\d{2}\b/i.test(prompt)) return undefined;
  const match = prompt.match(/\b(?:the\s+)?(?:moment|part|section|scene)\s+(?:(?:where|when|about|in which)\s+)?(.+?)(?=$|[.!?])/i);
  if (match?.[1]) return match[1].trim().slice(0, 240);
  const when = prompt.match(/\b(?:when|where)\s+(?:he|she|they|the creator|the host|someone|it)\s+(.+?)(?=$|[.!?])/i);
  if (when?.[1]) return when[1].trim().slice(0, 240);
  return undefined;
}

function parseCaption(prompt: string): ClipCaptionConfig | undefined {
  const lower = prompt.toLowerCase();
  const font = FONT_NAMES.find((name) => lower.includes(name.toLowerCase()));
  const wantsCaptionStyle = Boolean(font || /\b(?:karaoke|word[- ]by[- ]word|line captions?|phrase captions?|subtitle style|caption style|captions? (?:at|on the) (?:top|middle|center|bottom)|big subtitles?|small subtitles?|bold captions?|italic captions?|pop animation|fade animation|slide up|slide down|zoom animation|yellow captions?|red captions?|blue captions?|green captions?|white captions?|yellow words?|red words?|blue words?|green words?|white words?)\b/i.test(prompt));
  if (!wantsCaptionStyle) return undefined;

  const fillName = Object.keys(COLORS).find((name) => new RegExp("\\b" + name + "\\s+(?:text|captions?|subtitles?)\\b", "i").test(prompt));
  const highlightName = Object.keys(COLORS).find((name) => new RegExp("\\b" + name + "\\s+(?:words?|highlight|highlighting)\\b", "i").test(prompt));
  const outlineName = Object.keys(COLORS).find((name) => new RegExp("\\b" + name + "\\s+(?:outline|stroke)\\b", "i").test(prompt));
  const fill = fillName ? COLORS[fillName] : "#FFFFFF";
  const yPct = /\btop\b/i.test(prompt) ? 22 : /\b(?:middle|center|centre)\b/i.test(prompt) ? 50 : 72;
  const sizePct = /\b(?:small|smaller|tiny)\s+(?:captions?|subtitles?|text)\b/i.test(prompt) ? 5.5 : /\b(?:big|large|larger|huge)\s+(?:captions?|subtitles?|text)\b/i.test(prompt) ? 9 : 7.4;
  const animation = ["pop", "fade", "slide up", "slide down", "zoom", "rise", "blur in", "spin in"].find((name) => lower.includes(name + " animation") || lower.includes("animate " + name)) || "none";
  const mode = /\b(?:lines|line captions?|phrase captions?)\b/i.test(prompt) ? "lines" : "word";
  return {
    mode,
    ...(font ? { font } : {}),
    weight: /\b(?:thin|light)\s+(?:font|text|captions?)\b/i.test(prompt) ? 500 : 800,
    italic: /\bitalic\b/i.test(prompt),
    upper: /\b(?:all caps|uppercase)\b/i.test(prompt),
    fill,
    active: highlightName ? COLORS[highlightName] : fillName ? fill : "#F2D31A",
    stroke: outlineName ? COLORS[outlineName] : "#000000",
    strokeW: outlineName || /\boutline\b/i.test(prompt) ? 0.09 : 0.06,
    animation,
    sizePct,
    yPct,
  };
}

/** Translate natural-language clipping preferences into the real Clipper pipeline's supported config. */
export function clipConfigFromPrompt(prompt: string): ClipMissionConfig {
  const text = String(prompt || "").trim();
  const clipCount = text.match(/\b(\d{1,2})\s+(?:[\w-]+\s+){0,3}(?:clips?|shorts?)\b/i);
  const duration = parseDuration(text);
  const aspect_ratio = /\b(?:square|1:1)\b/i.test(text) ? "1:1" : /\b(?:horizontal|landscape|16:9)\b/i.test(text) ? "16:9" : "9:16";
  const moment_type = /\b(?:funny|comedy|humorous)\b/i.test(text) ? "funny"
    : /\b(?:dramatic|high[- ]stakes|intense)\b/i.test(text) ? "dramatic"
      : /\b(?:educational|tutorial|teaching|explainer)\b/i.test(text) ? "educational"
        : /\b(?:viral|best moments?|highlights?)\b/i.test(text) ? "viral"
          : parseMomentRequest(text) || "viral";
  const captions_enabled = !/\b(?:no|without|disable|turn off)\s+(?:the\s+)?(?:captions?|subtitles?)\b/i.test(text);
  const subtitle_style = /\bkaraoke\b/i.test(text) ? "karaoke" : /\bclean\s+(?:captions?|subtitles?)\b/i.test(text) ? "clean" : "word";
  const momentRequest = parseMomentRequest(text);
  const caption = parseCaption(text);
  const range = parseMomentRange(text, duration);
  return {
    clip_count: clipCount ? Math.min(6, Math.max(1, Number(clipCount[1]))) : 3,
    clip_duration: duration,
    aspect_ratio,
    moment_type,
    captions_enabled,
    subtitle_style,
    ...(momentRequest ? { moment_request: momentRequest } : {}),
    ...range,
    ...(caption ? { caption, position: caption.yPct <= 30 ? "top" : caption.yPct <= 60 ? "center" : "bottom" } : {}),
  };
}

export function clipSearchQuery(objective: string) {
  const cleaned = objective
    .replace(/^\s*(?:please\s+)?(?:clip|make|create)\s+(?:me\s+)?/i, "")
    .replace(/\b(?:the\s+)?(?:latest|newest|most recent)\s+(?:youtube\s+)?(?:video|upload)\b/gi, " ")
    .replace(/\b\d{1,2}\s+(?:(?:vertical|horizontal|square|portrait|landscape)\s+)?(?:\d{1,3}[-\s]*(?:seconds?|secs?|minutes?|mins?)\s+)?(?:clips?|shorts?)\b/gi, " ")
    .replace(/\b(?:from|between|at|around|near)\s+\d{1,2}(?::\d{2}){1,2}(?:\s+(?:to|and|[-–])\s+\d{1,2}(?::\d{2}){1,2})?/gi, " ")
    .replace(/\b(?:find|focus on|use|clip)\s+(?:the\s+)?(?:moment|part|section|scene)\s+(?:where|when|about|at)\s+.+$/i, " ")
    .replace(/\b(?:when|where)\s+(?:he|she|they|the creator|the host|someone|it)\s+.+$/i, " ")
    .replace(/\b(?:use|with)\s+(?:[\w#\x27-]+\s+){0,5}(?:font|captions?|subtitles?|words?|outline|animation)\b.*$/i, " ")
    .replace(/\b(?:video|upload|youtube|on|from|into|the|and|please|for me|part|moment|section|scene|where|when|about|use|with|vertical|horizontal|square|portrait|landscape|karaoke|yellow|white|black|red|blue|green|captions?|subtitles?|font|style|animation|outline|pop|fade|Sora|Impact|Poppins|Montserrat|Bebas|Anton|Oswald|Inter)\b/gi, " ")
    .replace(/[“”"?!.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || objective.trim();
}
