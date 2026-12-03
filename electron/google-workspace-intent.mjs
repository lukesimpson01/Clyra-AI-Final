const EMAIL_ACTION_BOUNDARY = /\s+(?:and\s+(?:make|create|write|draft|prepare|compile|summari[sz]e|turn|put together|save|file|build|analyse|analyze)|then\s+(?:make|create|write|draft|prepare|compile|summari[sz]e)|for\s+(?:my|the)\s+(?:financial|finance|report|client|project|business|work|last|past|previous)|in\s+(?:the\s+)?(?:last|past|previous)|to\s+(?:make|create|write|prepare)|about|regarding|with|that|sent)\b/i;

const safePhrase = (value, max = 120) => String(value || "")
  .replace(/[\r\n"]/g, " ")
  .replace(/[^\p{L}\p{N}@._+' -]/gu, " ")
  .replace(/\s+/g, " ")
  .trim()
  .slice(0, max);

export function isEmailBackedNotesRequest(prompt = "") {
  const value = String(prompt || "").trim();
  return /\b(?:make|create|write|draft|prepare|put|turn|compile|build|summari[sz]e|analyse|analyze|look through|look at)\b/i.test(value)
    && /\b(?:notes?|note page|clyra notes)\b/i.test(value)
    && /\b(?:emails?|gmail|inbox|mailbox|messages? from)\b/i.test(value);
}

/** Builds a scoped Gmail query from the request without sending mailbox data to web search. */
export function gmailQueryForPrompt(prompt = "") {
  const value = String(prompt || "").replace(/^\/(?:gmail|mail)\s*/i, "").trim();
  const terms = [];

  if (/\bunread\b/i.test(value)) terms.push("is:unread");
  const dayCount = value.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+days?\b/i)?.[1];
  if (dayCount) terms.push(`newer_than:${Math.max(1, Math.min(365, Number(dayCount) || 14))}d`);
  else if (/\b(?:today|this morning|this afternoon)\b/i.test(value)) terms.push("newer_than:1d");
  else if (/\bthis week\b/i.test(value)) terms.push("newer_than:7d");
  else if (/\b(?:last|latest|recent|newest)\b/i.test(value)) terms.push("newer_than:14d");

  const extractClause = (match) => {
    if (!match?.[1]) return "";
    const clause = match[1];
    const boundary = clause.search(EMAIL_ACTION_BOUNDARY);
    const punctuation = clause.search(/[?.!,]/);
    const ends = [boundary, punctuation].filter((index) => index >= 0);
    return clause.slice(0, ends.length ? Math.min(...ends) : clause.length).trim();
  };
  const from = extractClause(value.match(/\bfrom\s+(.+)$/i));
  const about = extractClause(value.match(/\b(?:about|regarding|subject(?:\s+of)?)\s+(.+)$/i));

  if (from) {
    const sender = safePhrase(from);
    if (sender) terms.push(sender.includes("@") ? `from:${sender}` : `from:("${sender}")`);
  }
  if (about) {
    const topic = safePhrase(about);
    if (topic) terms.push(`"${topic}"`);
  }

  if (!from && !about && /\b(?:all|every)\b[\s\S]{0,20}\b(?:emails?|messages?|mail)\b/i.test(value)) {
    terms.push("in:anywhere", "-in:spam", "-in:trash");
  }
  return terms.join(" ") || "newer_than:14d";
}

const THEME_MATCHERS = [
  { key: "finance", weight: 4, words: ["finance", "financial", "finances", "accounting", "accounts", "budget", "tax", "invoice", "billing"] },
  { key: "client", weight: 3, words: ["client", "clients", "customer", "customers", "crm"] },
  { key: "project", weight: 3, words: ["project", "projects", "roadmap", "development"] },
  { key: "marketing", weight: 3, words: ["marketing", "social", "campaign", "content", "creator"] },
  { key: "report", weight: 1, words: ["report", "reports", "brief", "analysis"] },
];

const STOP_WORDS = new Set(["a", "an", "and", "are", "at", "for", "from", "in", "into", "make", "me", "my", "note", "notes", "of", "on", "the", "to", "use", "with", "email", "emails", "gmail", "inbox", "financial", "report"]);

function containsWord(text, word) {
  return (String(text).match(/[\p{L}\p{N}]+/gu) || []).includes(String(word).toLowerCase());
}

/** Selects only a real, unlocked folder with a unique strongest semantic match. */
export function findMatchingNotesFolder(pages, prompt = "") {
  if (!Array.isArray(pages)) return null;
  const request = String(prompt || "").toLowerCase();
  const themes = THEME_MATCHERS.filter((theme) => theme.words.some((word) => containsWord(request, word)));
  const requestWords = request.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2 && !STOP_WORDS.has(word));
  const candidates = pages.filter((page) => {
    const kind = String(page?.kind || "").toLowerCase();
    return page && kind === "folder" && typeof page.id === "string" && page.id
      && !page.trashed_at && !page.trashedAt && !page.locked && !page.lock_has_password;
  }).map((folder) => {
    const title = String(folder.title || "").toLowerCase();
    let score = 0;
    for (const theme of themes) {
      if (theme.words.some((word) => containsWord(title, word))) score += theme.weight;
    }
    for (const word of requestWords) if (containsWord(title, word)) score += 1;
    return { folder, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);

  if (!candidates.length || (candidates[1] && candidates[1].score === candidates[0].score)) return null;
  return { id: candidates[0].folder.id, title: String(candidates[0].folder.title || "Untitled folder") };
}
