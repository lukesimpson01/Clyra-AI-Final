/** Share camera/screen stills only when a user explicitly asks about the view. */
export function asksToInspectSharedView(text: string): boolean {
  const q = text.toLowerCase().replace(/[?!.]+$/g, "").trim();
  return [
    "what can you see", "what do you see", "what are you seeing",
    "what is on my screen", "what's on my screen", "what is on the screen",
    "what's on the screen", "what is in my camera", "what is in the camera",
    "what am i looking at", "what am i showing you", "what are we looking at",
    "describe this", "describe the view", "describe the screen", "describe the camera",
    "look at this", "look at my screen", "look at the screen", "look at the camera",
    "read this", "read the screen", "read the text", "read the sign",
    "can you see this", "can you see my", "can you see the",
    "what is this", "what's this", "what is in front of me",
  ].some((phrase) => q.includes(phrase));
}

/**
 * Which view the person is asking Clyra to use: "screen", "camera", or "off" (stop looking). Null when it is neither. Used by the
 * voice call so Clyra switches between plain talking, the screen and the camera by itself, as the conversation needs.
 */
export function detectMediaIntent(text: string): "screen" | "camera" | "off" | null {
  const q = text.toLowerCase().replace(/[?!.]+$/g, "").trim();
  if (/\b(stop|turn off|end|quit)\b[^.?!]{0,24}\b(sharing|screen share|camera|looking|watching)\b/.test(q)) return "off";
  if (/\b(look at|see|check|watch|share|show|read)\b[^.?!]{0,30}\b(my screen|the screen|my display|my desktop|my monitor|what i(?:'|’)?m doing|this page|this window|this tab)\b/.test(q) || /\b(can you see|do you see) (?:my|the) screen\b|\bwhere (?:is|are|do i)\b[^.?!]{0,40}\b(on (?:my|the) screen|click|find)\b|\b(screen share|share (?:my )?screen)\b/.test(q)) return "screen";
  if (/\b(look at me|see me|use (?:the |my )?camera|turn on (?:the |my )?camera|my camera|on camera)\b|\b(show|showing) you (?:this|something|my)\b|\bwhat am i holding\b|\bwhat(?:'|’)?s in my hand\b|\bhold(?:ing)? up\b/.test(q)) return "camera";
  return null;
}

/** A question about where something is, or how to do it on the shared screen: Clyra answers and points at it. */
export function asksWhereOnScreen(text: string): boolean {
  return /\b(where(?:'|’)?s|where is|where are|where do i|which (?:button|one|icon|tab|menu)|point (?:to|at)|show me where|show me how|how do i|how to|click|highlight|find (?:the|my))\b/i.test(text);
}

const SOCIAL_ONLY = /^(?:hi|hello|hey|thanks|thank you|thx|okay|ok|cool|nice|great|good|yes|yeah|yep|no|nope|sure|bye|goodbye|never ?mind|go on|continue|stop|pause|resume|wait|hold on|please|sorry|right|alright|got it|i see|hmm+|mm+|uh huh)[.!?, ]*$/i;
const ABOUT_THE_VIEW = /\b(?:this|that|these|those|here|there|screen|camera|page|window|tab|app|code|error|bug|message|email|document|photo|picture|image|see|seeing|look|looks|looking|show|showing|read|reading|says?|written|text|which|where|wrong|fix|broken|issue|problem|mean|means|translate|describe|identify|spot|colou?r|wearing|holding|doing|ripe)\b/i;

/**
 * While the camera or screen is live, does this turn actually concern what is on it? A hello, a thank-you or a general
 * question needs no picture, and sending one anyway is what quietly burns vision credits. Anything that points at the
 * view, asks how or why about something, or asks to read, find or fix, does.
 */
export function turnNeedsView(text: string): boolean {
  const q = text.trim();
  if (!q || SOCIAL_ONLY.test(q)) return false;
  if (asksToInspectSharedView(q) || asksWhereOnScreen(q)) return true;
  return ABOUT_THE_VIEW.test(q);
}

/** Questions about change over time (watch me, am I doing this right, what just happened) get a few frames, not one. */
export function asksAboutMotion(text: string): boolean {
  return /\b(?:watch|keep an eye|follow along|as i|while i|am i doing|doing (?:this|it) (?:right|correctly|well)|my (?:form|technique|posture|movement|swing|grip)|how(?:'s| is) my|what(?:'s| is) happening|what just (?:happened|changed|did)|going on|just (?:did|happened|changed)|moving|moves?|animation|loading|flicker(?:ing)?|scrolling)\b/i.test(text);
}

/**
 * Which view does the question itself ask for? Strong textual hints win first ("this error" → screen, "is this ripe" → camera).
 * When the question only vaguely points at the view ("what can you see", "look at this") it defaults to the view that is
 * already live — the camera when the camera is on, otherwise the screen — so the answer uses what Clyra is already
 * showing instead of reaching for a new picker. Null when nothing is shared and nothing is asked.
 */
export function impliedView(text: string, activeMedia: "screen" | "camera" | null = null): "screen" | "camera" | null {
  const q = text.toLowerCase();
  if (/\b(?:this|that|the|my) (?:error|exception|stack ?trace|warning|popup|pop-up|dialog|bug|code|function|page|website|tab|window|email|spreadsheet|sheet|slide|document|file|form|menu|setting|screen|app|terminal|console|log)\b|\bwhat(?:'|’)?s wrong (?:here|with this)\b|\bwhat does this (?:say|mean|error)\b|\bwhy (?:is|does|won(?:'|’)t) (?:this|it) (?:not )?(?:work|show|load|crash|fail)/.test(q)) return "screen";
  if (/\bhow do i look\b|\bwhat(?:'|’)?s (?:this|that) (?:plant|bug|insect|food|fruit|bottle|label|product|object|thing|part|tool|cable|plug|connector|ingredient)\b|\bis (?:this|it) (?:ripe|fresh|safe|expired|real|fake|broken|damaged)\b|\b(?:read|translate) (?:this|the) (?:label|sign|menu|box|packet|receipt|book|note)\b|\bmy (?:outfit|hand|face|skin|posture|handwriting|drawing|desk|room)\b/.test(q)) return "camera";
  if (activeMedia && asksToInspectSharedView(text)) return activeMedia;
  return null;
}
