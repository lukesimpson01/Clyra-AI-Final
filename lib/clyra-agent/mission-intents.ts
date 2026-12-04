/**
 * Shared intent helpers for the server mission planner.
 *
 * These functions are deliberately pure: chat, voice, and automation tests
 * can agree on the same compound-task interpretation without duplicating
 * heuristics in each surface.
 */

export function wantsFileTimeline(prompt: string): boolean {
  return /\b(?:file|files|folder|folders|workspace|project|recent|recently|edited|modified|changed|history|timeline|report|what happened|last done|last updated)\b/i.test(prompt)
    || wantsActivityReport(prompt);
}
export function wantsEmailNotesArtifact(prompt: string): boolean {
  const mentionsEmail = /\b(?:email|emails|gmail|inbox|mailbox)\b/i.test(prompt);
  const mentionsArtifact = /\b(?:notes?|report|brief|dossier|summary|summaries|comparison)\b/i.test(prompt);
  const asksToCreate = /\b(?:make|create|write|save|compile|prepare|turn|put|organise|organize)\b/i.test(prompt);
  return mentionsEmail && mentionsArtifact && asksToCreate;
}

/** Prefer an explicit sender address/name; otherwise retain a meaningful Gmail query. */
export function gmailQueryFromPrompt(prompt: string): string {
  const address = prompt.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  if (address) return `from:${address}`;

  const sender = prompt.match(
    /\bfrom\s+(?:the\s+)?(?:person\s+)?["“]?([^\n,.;!?]{2,90}?)(?=\s+\b(?:and|then|so|make|create|write|save|compile|prepare|summari[sz]e|notes?|report|brief|for|about|into)\b|[,.;!?]|$)/i,
  )?.[1]?.trim().replace(/["”]$/g, "").trim();
  if (sender && !/^(?:a specific person|someone|somebody|a person)$/i.test(sender)) {
    return `from:(${sender})`;
  }

  const cleaned = prompt
    .replace(/\b(?:look at|check|search|find|read|review|summari[sz]e|make|create|write|save|compile|prepare|my|the|all|emails?|gmail|inbox|notes?|report|brief|financial|finance|for|about|on|them|me|please)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned ? `newer_than:1y ${cleaned.slice(0, 180)}` : "newer_than:1y";
}

/** A folder hint only; the Notes adapter must still find a real folder before moving the page. */
export function notesFolderHint(prompt: string): string {
  if (/\b(?:financial|finance|accounting|invoice|budget|investment|cash ?flow|revenue|expense)\b/i.test(prompt)) return "Finance";
  if (/\b(?:client|customer|work|business|company|meeting|proposal|contract)\b/i.test(prompt)) return "Work";
  if (/\b(?:project|repository|codebase|development|software)\b/i.test(prompt)) return "Projects";
  if (/\b(?:study|school|exam|assignment|course|university|class)\b/i.test(prompt)) return "Study";
  if (/\b(?:travel|trip|holiday|booking|itinerary)\b/i.test(prompt)) return "Travel";
  return "Research";
}

export function wantsActivityReport(prompt: string): boolean {
  if (/^\s*(?:explain|define|describe)\b/i.test(prompt)) return false;
  if (/\bwhat\s+is\s+(?:a|an)\s+(?:progress|activity|status)\s+report\b/i.test(prompt)) return false;
  return /\b(?:what happened|what(?:'s| is) happening|recent activity|activity report|progress report|status report|what have you done|what did (?:you|i) do|report on (?:my|the) activity|show (?:my|the) activity)\b/i.test(prompt);
}

/** Detect an explicit sequence of actions that benefits from one persisted
 * plan, dependency graph and verification loop. Explanations stay conversational. */
export function wantsCompoundMission(prompt: string): boolean {
  const text = String(prompt || "").trim();
  if (!text || text.length > 8_000) return false;
  if (/^(?:explain|define|describe|what is|what are|why does|why is|how does|how do|what happens when|tell me how)\b/i.test(text)) return false;
  const actions = text.match(/\b(?:find|search|research|review|read|compare|analyse|analyze|summarise|summarize|create|make|write|save|draft|send|publish|post|share|upload|download|clip|edit|update|move|organise|organize|schedule|build|deploy|export|import|verify|check)\b/gi) || [];
  if (actions.length < 2) return false;
  const explicitSequence = /\b(?:and then|then|after that|afterwards|once|before|after|based on that|using (?:the|those|these|that)|and (?:find|search|research|review|read|compare|analyse|analyze|summari[sz]e|create|make|write|save|draft|send|publish|post|share|upload|download|clip|edit|update|move|schedule|build|deploy|export|import|verify|check))\b/i.test(text);
  if (!explicitSequence) return false;
  return /\b(?:please|can you|could you|would you|i need you to|i want you to|help me|make|create|find|search|research|clip|build|edit|update|organise|organize|take care of|handle)\b/i.test(text);
}
