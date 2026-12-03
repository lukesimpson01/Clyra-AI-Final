/** What the call says when something it tried does not work. Spoken aloud, so never a raw provider message or key name. */

export function clipperFailureMessage(raw: string): { message: string; credits: boolean } {
  if (/credit|balance|\b402\b/i.test(raw)) return { message: "Clyra is out of AI credits.", credits: true };
  if (/unable to download|nodename|not known|could not resolve|timed? ?out|network|connection/i.test(raw)) {
    return { message: "I couldn't download that video. Check the link and your connection, then try again.", credits: false };
  }
  if (/private video|sign in|age[- ]restricted|video unavailable|not available in your/i.test(raw)) {
    return { message: "That video isn't available to download.", credits: false };
  }
  return { message: "The clipper couldn't finish that video.", credits: false };
}

export function visionFailureReason(raw: string): string {
  if (!raw || /failed to fetch|networkerror|load failed/i.test(raw)) return "Clyra's server wasn't reachable, please try again.";
  if (/not configured|api[_ ]?key|unauthori[sz]ed|\b401\b|\b403\b/i.test(raw)) return "vision isn't set up on this device yet.";
  if (/rate.?limit|\b429\b/i.test(raw)) return "the vision service is busy right now. Give it a moment.";
  return "that didn't work this time. Please try again.";
}
