import { useEffect, useMemo, useState } from "react";
import { VoiceCallScreen, type AgentSurface, type AgentTask, type VoiceCallScreenCall, type VoiceCallState } from "../../components/voice/VoiceCallScreen";

/**
 * Dev-only: the real voice-call screen driven by hand-built call state, so every state and takeover panel can be seen
 * without a microphone. Open /__dev/voice-call?scene=email (listening, thinking, speaking, browser, email, clipper,
 * credits, error). Nothing here talks to a server.
 */
const EMAILS = [
  { id: "1", senderName: "Sam Rivera", subject: "Q3 plan — can you review before Friday?", snippet: "Hi Luke, I've attached the draft plan. Could you review the budget section and let me know by Friday?", isUnread: true, receivedAt: new Date(Date.now() - 40 * 60_000).toUTCString() },
  { id: "2", senderName: "Priya Shah", subject: "Design review moved to 3pm", snippet: "Heads up, the design review is now at 3pm in the large room.", isUnread: true, receivedAt: new Date(Date.now() - 3 * 3600_000).toUTCString() },
  { id: "3", senderName: "Stripe", subject: "Your October invoice", snippet: "Your invoice for October is ready to view.", isUnread: false, receivedAt: new Date(Date.now() - 30 * 3600_000).toUTCString() },
];

const SCENES = ["ready", "listening", "thinking", "speaking", "browser", "email", "clipper", "credits", "error"] as const;
type Scene = (typeof SCENES)[number];

export default function VoiceCallHarness() {
  const initial = (new URLSearchParams(window.location.search).get("scene") as Scene) || "ready";
  const [scene, setScene] = useState<Scene>(SCENES.includes(initial) ? initial : "ready");
  const [expanded, setExpanded] = useState(false);
  const [shown, setShown] = useState(true);
  // The app's boot cover is dismissed by the real App; this page has none, so remove it.
  useEffect(() => { document.getElementById("clyra-preboot-surface")?.remove(); }, []);

  const call = useMemo<VoiceCallScreenCall>(() => {
    const state: VoiceCallState = scene === "listening" ? "listening" : scene === "thinking" ? "thinking" : scene === "speaking" ? "responding"
      : scene === "browser" ? "acting_browser" : scene === "email" || scene === "clipper" ? "acting_clyra" : scene === "error" ? "error" : "ready";
    let activeTask: AgentTask | undefined;
    let activeSurface: AgentSurface | undefined;
    if (shown && scene === "browser") {
      activeTask = { id: "b", kind: "browser", status: "running", label: "Reading sources", canPause: true, canStop: true, steps: [
        { id: "1", label: "Searching for agent frameworks", status: "complete" }, { id: "2", label: "Reading documentation", status: "active" }, { id: "3", label: "Comparing findings", status: "pending" }] };
      activeSurface = { id: "b", kind: "browser", title: "Web research", subtitle: "Best agent frameworks", expanded };
    } else if (shown && scene === "email") {
      activeTask = { id: "e", kind: "integration", status: "complete", label: "Emails ready" };
      activeSurface = { id: "e", kind: "email", title: "Gmail", subtitle: "Unread this week", expanded, content: { ok: true, text: "Found 3", gmailResults: { emails: EMAILS } } };
    } else if (shown && scene === "clipper") {
      activeTask = { id: "c", kind: "clyra", status: "running", label: "Finding the best moments", canStop: true, steps: [
        { id: "1", label: "Downloading the video", status: "complete" }, { id: "2", label: "Transcribing", status: "complete" }, { id: "3", label: "Finding the best moments", status: "active" }, { id: "4", label: "Cutting clips", status: "pending" }] };
      activeSurface = { id: "c", kind: "clipper", title: "Auto clipper", subtitle: "youtube.com", expanded };
    }
    return {
      active: true, state, status: state, muted: false, resting: false, composerOpen: false, micLevel: scene === "listening" ? 0.5 : 0, botLevel: scene === "speaking" ? 0.6 : 0,
      partialTranscript: scene === "listening" ? "can you check my emails" : "", committedTranscript: scene === "thinking" ? "what's on my calendar today" : "",
      responseText: scene === "speaking" ? "You've got a design review at three, and Sam emailed about the Q3 plan." : "",
      elapsedSeconds: 74, error: scene === "error" ? "I lost the speech connection. End the call and try again." : null,
      creditsExhausted: scene === "credits", recoverFromCredits: () => setScene("ready"),
      lowPowerMode: false, activeTask, activeSurface,
      endCall: () => undefined, toggleMute: () => undefined, sendText: () => undefined, openComposer: () => undefined, closeComposer: () => undefined,
      pauseTask: () => undefined, resumeTask: () => undefined, takeControl: () => undefined, stopTask: () => setShown(false),
      confirmApproval: () => undefined, rejectApproval: () => undefined, toggleSurfaceExpanded: () => setExpanded((value) => !value),
    };
  }, [scene, expanded, shown]);

  return (
    <div className="clyra-voice-call-host" data-presented="true">
      <VoiceCallScreen call={call} testMode />
      <div style={{ position: "fixed", left: 12, bottom: 12, zIndex: 80, display: "flex", gap: 6, flexWrap: "wrap", maxWidth: 520 }}>
        {SCENES.map((name) => (
          <button key={name} type="button" onClick={() => { setShown(true); setExpanded(false); setScene(name); }}
            style={{ font: "12px system-ui", padding: "4px 9px", borderRadius: 8, border: "1px solid #ddd", background: scene === name ? "#15171c" : "#fff", color: scene === name ? "#fff" : "#15171c" }}>{name}</button>
        ))}
        <button type="button" onClick={() => setShown((value) => !value)} style={{ font: "12px system-ui", padding: "4px 9px", borderRadius: 8, border: "1px solid #ddd", background: "#fff" }}>{shown ? "hide panel" : "show panel"}</button>
      </div>
    </div>
  );
}
