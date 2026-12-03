/**
 * Self-contained Clyra voice-call screen.
 *
 * This file is intentionally dependency-free from the rest of the codebase:
 * every type, helper, sub-component and math utility it needs is defined
 * inline below. The only imports are external npm packages (react,
 * framer-motion, lucide-react). VoiceCallHost renders <VoiceCallScreen /> and
 * drives it through the `call` prop, so this whole file can be blanked out and
 * replaced with your own implementation as long as you keep the named export
 * `VoiceCallScreen` and accept the `VoiceCallScreenProps` shape below.
 */
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from "framer-motion";
import { Camera, Monitor, ScanLine, ExternalLink, FileText, Globe2, Hand, Mail, Maximize2, MessageSquareText, Minimize2, Pause, Play, Square, PhoneOff, Scissors, AlertCircle } from "lucide-react";
import { VoiceMediaSurface, type VoiceMediaCapture } from "./VoiceMediaSurface";
import { CreditsNotice } from "../chat/CreditsNotice";
import { ShimmerText } from "../chat/assistant";
import { getElectronDesktop } from "../../lib/electron-runtime";
import { AgentCursor } from "../vibe-coder/preview/AgentCursor";
import "./voiceMotion.css";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type VoiceCallState =
  | "entering"
  | "idle"
  | "ready"
  | "listening"
  | "transcribing"
  | "thinking"
  | "responding"
  | "acting_browser"
  | "acting_computer"
  | "acting_clyra"
  | "awaiting_approval"
  | "user_takeover"
  | "paused"
  | "error"
  | "ending";

export type ApprovalRequest = {
  id: string;
  title: string;
  detail: string;
  confirmLabel?: string;
  payload?: unknown;
};

export type AgentPlanStep = {
  id: string;
  label: string;
  status: "pending" | "active" | "complete" | "blocked";
};

export type AgentTask = {
  id: string;
  label: string;
  detail?: string;
  kind: "browser" | "computer" | "integration" | "clyra";
  status: "running" | "paused" | "waiting" | "complete" | "failed";
  progress?: number;
  steps?: AgentPlanStep[];
  canTakeControl?: boolean;
  canPause?: boolean;
  canStop?: boolean;
};

export type AgentSurface = {
  id: string;
  kind: "browser" | "email" | "document" | "file" | "map" | "app" | "clipper";
  title: string;
  subtitle?: string;
  url?: string;
  preview?: string;
  content?: unknown;
  expanded?: boolean;
};

export type VoiceCallScreenCall = {
  active: boolean;
  state: VoiceCallState;
  status: VoiceCallState;
  muted: boolean;
  resting: boolean;
  composerOpen: boolean;
  micLevel: number;
  botLevel: number;
  partialTranscript: string;
  committedTranscript: string;
  responseText: string;
  elapsedSeconds: number;
  error: string | null;
  /** The model account has no credits left: the call shows the credits card instead of an error line. */
  creditsExhausted?: boolean;
  recoverFromCredits?: () => void;
  actionLabel?: string;
  activeTask?: AgentTask;
  activeSurface?: AgentSurface;
  requiresApproval?: ApprovalRequest;
  lowPowerMode: boolean;
  endCall: () => void | Promise<void>;
  toggleMute: () => void;
  sendText: (text: string) => void | Promise<void>;
  openComposer: () => void;
  closeComposer: () => void;
  pauseTask: () => void;
  resumeTask: () => void;
  takeControl: () => void;
  stopTask: () => void;
  confirmApproval: () => void;
  rejectApproval: () => void;
  toggleSurfaceExpanded: () => void;
  registerMediaCapture?: (capture: VoiceMediaCapture | null) => void;
};

export type VoiceCallScreenProps = {
  call: VoiceCallScreenCall;
  testMode: boolean;
  avatarColor?: string;
  onOpenSettings?: () => void;
  mediaMode?: "camera" | "screen" | null;
  onMediaModeChange?: (mode: "camera" | "screen" | null) => void;
  screenRequest?: Promise<MediaStream> | null;
};

/* ------------------------------------------------------------------ */
/* Math helpers (inlined from src/voice/bloub)                         */
/* ------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const r2 = (v: number) => Math.round(v * 100) / 100;

function loopNoise(t: number, period: number, seed = 0): number {
  const p = (t / period) * TAU;
  return (
    0.55 * Math.sin(p + seed) +
    0.3 * Math.sin(2 * p + seed * 1.7 + 1.1) +
    0.15 * Math.sin(3 * p + seed * 2.3 + 2.4)
  );
}

/** Capsule (stadium) centred on the origin: the exact shape of the bot's eyes. */
function capsulePath(w: number, h: number): string {
  const hw = Math.max(w, 0.01) / 2;
  const hh = Math.max(h, 0.01) / 2;
  const r = Math.min(hw, hh);
  return (
    `M${r2(-hw)} ${r2(-hh + r)}` +
    `A${r2(r)} ${r2(r)} 0 0 1 ${r2(-hw + r)} ${r2(-hh)}` +
    `L${r2(hw - r)} ${r2(-hh)}` +
    `A${r2(r)} ${r2(r)} 0 0 1 ${r2(hw)} ${r2(-hh + r)}` +
    `L${r2(hw)} ${r2(hh - r)}` +
    `A${r2(r)} ${r2(r)} 0 0 1 ${r2(hw - r)} ${r2(hh)}` +
    `L${r2(-hw + r)} ${r2(hh)}` +
    `A${r2(r)} ${r2(r)} 0 0 1 ${r2(-hw)} ${r2(hh - r)}Z`
  );
}

/** Shared-element orb anchor. The chat home orb writes its element to
 * `window.__clyraOrbAnchorEl` (see src/voice/orbAnchor.ts); we read it here so
 * the call's orb can fly out of / back into the same spot. With no anchor the
 * presence simply blooms in. */
function getOrbAnchorRect(): DOMRect | null {
  const el = (window as { __clyraOrbAnchorEl?: HTMLElement | null }).__clyraOrbAnchorEl;
  if (!el || !el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  return rect.width > 8 && rect.height > 8 ? rect : null;
}

/* ------------------------------------------------------------------ */
/* ClyraFace (inlined from src/voice/ClyraFace.tsx)                    */
/* ------------------------------------------------------------------ */

interface HomeFaceHandle {
  track: (nx: number, ny: number) => void;
  setLook: (mode: "forward" | "down") => void;
}

type Mood = "rest" | "muted" | "thinking" | "responding" | "acting" | "paused" | "takeover" | "typing";

interface EyeTarget {
  w: number;
  h: number;
  y: number;
  rotate: number;
}

const MOODS: Record<Mood, EyeTarget> = {
  rest: { w: 22, h: 50, y: -3, rotate: 0 },
  muted: { w: 27, h: 10, y: 8, rotate: 0 },
  thinking: { w: 17, h: 17, y: -11, rotate: 0 },
  responding: { w: 26, h: 27, y: -14, rotate: 0 },
  acting: { w: 22, h: 22, y: -5, rotate: 0 },
  paused: { w: 29, h: 25, y: 14, rotate: 0 },
  takeover: { w: 24, h: 24, y: -5, rotate: 0 },
  typing: { w: 20, h: 20, y: 14, rotate: 0 },
};

/** Where the eyes rest in each call state. The transcript and captions sit
 * below the face, so hearing states glance slightly down toward them;
 * thinking glances up and to the side (kept muted); a spoken reply looks
 * straight at the person. The ball itself never rotates. */
const GAZE_BIAS: Partial<Record<VoiceCallState, { x: number; y: number }>> = {
  listening: { x: 0, y: 15 },
  transcribing: { x: 0, y: 15 },
  thinking: { x: -11, y: -8 },
  responding: { x: 0, y: 0 },
};

/** Composer open: the text being typed sits below, so the eyes follow it a touch. */
const TYPING_GAZE = { x: 0, y: 11 };

const BALL_FILTER: Partial<Record<Mood, string>> = {
  muted: "saturate(0.3) brightness(1.08)",
  paused: "saturate(0.56) brightness(1.05)",
  takeover: "saturate(0.8) brightness(1.03)",
};

const EYE_GAP = 30;
const BLINK_DURATION_MS = 200;
const GAZE_RANGE_X = 22;
const GAZE_RANGE_Y = 16;
const GAZE_DOWN = 18;

function moodFor(state: VoiceCallState, muted: boolean, resting: boolean, typing: boolean): Mood {
  // Working states always win so the thinking dots show even while the
  // composer is open (e.g. right after sending a message).
  if (typing && state !== "thinking" && state !== "responding" && state !== "acting_browser" && state !== "acting_computer" && state !== "acting_clyra") return "typing";
  if (muted && (state === "ready" || state === "listening" || state === "transcribing" || state === "error" || state === "entering" || state === "awaiting_approval")) return "muted";
  if (state === "thinking") return "thinking";
  if (state === "responding") return "responding";
  if (state === "acting_browser" || state === "acting_computer" || state === "acting_clyra") return "acting";
  if (state === "user_takeover") return "takeover";
  if (state === "paused") return "paused";
  if (resting) return "rest";
  return "rest";
}

function dotPulse(t: number, index: number): number {
  const p = ((((t - index * 0.5) / 1.5) % 1) + 1) % 1;
  const k = p < 0.5 ? 0.5 - 0.5 * Math.cos(p * Math.PI * 2) : 0;
  return clamp(k * 2);
}

type FaceProps = {
  state: VoiceCallState;
  muted: boolean;
  resting?: boolean;
  typing?: boolean;
  lowPower?: boolean;
};

const ClyraFace = forwardRef<HomeFaceHandle, FaceProps>(function ClyraFace(
  { state, muted, resting = false, typing = false, lowPower = false },
  ref,
) {
  const ballRef = useRef<HTMLDivElement | null>(null);
  const eyeARef = useRef<SVGPathElement | null>(null);
  const eyeBRef = useRef<SVGPathElement | null>(null);
  const dotsRef = useRef<SVGGElement | null>(null);
  const dotRefs = useRef<(SVGCircleElement | null)[]>([]);
  const inputRef = useRef({ state, muted, resting, typing, lowPower });
  inputRef.current = { state, muted, resting, typing, lowPower };

  const gazeRef = useRef<{ mode: "forward" | "down" | "track"; nx: number; ny: number }>({
    mode: "forward",
    nx: 0,
    ny: 0,
  });
  const gazeCurRef = useRef({ x: 0, y: 0 });

  useImperativeHandle(ref, () => ({
    track: (nx, ny) => {
      gazeRef.current = { mode: "track", nx: clamp(nx, -1, 1), ny: clamp(ny, -1, 1) };
    },
    setLook: (mode) => {
      gazeRef.current = { mode, nx: 0, ny: 0 };
    },
  }), []);

  useEffect(() => {
    let raf = 0;
    let timer: number | undefined;
    let disposed = false;
    let last = performance.now();
    const cur: EyeTarget = { ...MOODS.rest };
    let nextBlinkAt = performance.now() + 2200 + Math.random() * 2200;
    let blinkStartedAt = -Infinity;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let lastPaint = 0;
    // Schedule low-power and hidden frames at their actual rate instead of
    // running a 60-fps callback that throws most of its work away.
    const schedule = () => {
      if (disposed) return;
      const interval = document.hidden ? 250 : inputRef.current.lowPower ? 34 : reducedMotion ? 78 : 0;
      if (interval) timer = window.setTimeout(() => {
        if (!disposed) raf = requestAnimationFrame(render);
      }, interval);
      else raf = requestAnimationFrame(render);
    };
    const render = (now: number) => {
      if (disposed) return;
      schedule();
      if (document.hidden) { last = now; return; }
      const frameInterval = inputRef.current.lowPower ? 42 : reducedMotion ? 85 : 0;
      if (now - lastPaint < frameInterval) return;
      lastPaint = now;
      const dt = Math.min(48, Math.max(8, now - last));
      last = now;

      const { state: s, muted: m, resting: r, typing: ty, lowPower: lp } = inputRef.current;
      const mood = moodFor(s, m, r, ty);
      const target = MOODS[mood];
      const rate = clamp((reducedMotion ? 1 : dt / 16.667) * 0.16);
      cur.w += (target.w - cur.w) * rate;
      cur.h += (target.h - cur.h) * rate;
      cur.y += (target.y - cur.y) * rate;
      cur.rotate += (target.rotate - cur.rotate) * rate;

      const gaze = gazeRef.current;
      let targetGx = 0;
      let targetGy = 0;
      if (gaze.mode === "track") {
        targetGx = gaze.nx * GAZE_RANGE_X;
        targetGy = gaze.ny * GAZE_RANGE_Y;
      } else if (gaze.mode === "down") {
        targetGy = GAZE_DOWN;
      } else {
        // Per-state gaze bias; while the composer is open the words sit below, so a
        // typing glance down wins over the idle centre unless the state says otherwise.
        const bias = GAZE_BIAS[s] ?? (ty ? TYPING_GAZE : { x: 0, y: 0 });
        targetGx = bias.x;
        targetGy = bias.y;
      }
      const gazeRate = clamp((reducedMotion ? 1 : dt / 16.667) * 0.22);
      gazeCurRef.current.x += (targetGx - gazeCurRef.current.x) * gazeRate;
      gazeCurRef.current.y += (targetGy - gazeCurRef.current.y) * gazeRate;

      const thinking = mood === "thinking";
      const blinkEligible = !reducedMotion && !thinking && mood !== "muted" && mood !== "paused";
      if (blinkEligible && now >= nextBlinkAt) {
        blinkStartedAt = now;
        nextBlinkAt = now + 2200 + Math.random() * 2200;
      }
      const blinkT = (now - blinkStartedAt) / BLINK_DURATION_MS;
      const blinkK = blinkT >= 0 && blinkT <= 1 ? Math.sin(blinkT * Math.PI) : 0;
      const blinkScale = 1 - blinkK * 0.94;

      const t = now / 1000;
      const driftX = reducedMotion || lp ? 0 : loopNoise(t, 7.9, 1.9) * 1.1;
      const driftY = reducedMotion || lp ? 0 : loopNoise(t, 5.3, 0.3) * 0.8;

      const h = Math.max(0.6, cur.h * blinkScale);
      const d = capsulePath(cur.w, h);
      const eyeOpacity = thinking ? 0 : 1;
      const gx = driftX + gazeCurRef.current.x;
      const gy = driftY + gazeCurRef.current.y;

      if (eyeARef.current) {
        eyeARef.current.setAttribute("d", d);
        eyeARef.current.setAttribute("opacity", String(eyeOpacity));
        eyeARef.current.setAttribute(
          "transform",
          `translate(${(-EYE_GAP + gx).toFixed(2)} ${(cur.y + gy).toFixed(2)}) rotate(${cur.rotate.toFixed(2)})`
        );
      }
      if (eyeBRef.current) {
        eyeBRef.current.setAttribute("d", d);
        eyeBRef.current.setAttribute("opacity", String(eyeOpacity));
        eyeBRef.current.setAttribute(
          "transform",
          `translate(${(EYE_GAP + gx).toFixed(2)} ${(cur.y + gy).toFixed(2)}) rotate(${(-cur.rotate).toFixed(2)})`
        );
      }

      if (dotsRef.current) {
        dotsRef.current.setAttribute("opacity", thinking ? "1" : "0");
      }
      if (thinking) {
        // The eyes are hidden while thinking, so the dot cluster carries the gaze:
        // the same muted up-and-sideways glance the eyes would have.
        const glanceX = GAZE_BIAS.thinking?.x ?? 0;
        const glanceY = GAZE_BIAS.thinking?.y ?? 0;
        const positions = [-EYE_GAP, 0, EYE_GAP];
        for (let i = 0; i < 3; i++) {
          const dot = dotRefs.current[i];
          if (!dot) continue;
          const k = dotPulse(t, i);
          dot.setAttribute("cx", String(positions[i]! + glanceX));
          dot.setAttribute("cy", String(-11 + glanceY));
          dot.setAttribute("r", (1.4 + 7.1 * k).toFixed(2));
        }
      }

      if (ballRef.current) {
        const filter = BALL_FILTER[mood] ?? (mood === "rest" && r ? "saturate(0.78) brightness(1.02)" : "");
        if (ballRef.current.style.filter !== filter) ballRef.current.style.filter = filter;
      }
    };

    raf = requestAnimationFrame(render);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  return (
    <div ref={ballRef} className="clyra-face-ball" aria-hidden="true">
      <div className="clyra-face-fluid">
        <span />
        <span />
        <span />
      </div>
      <div className="clyra-face-highlight" />
      <div className="clyra-face-shade" />
      <svg className="clyra-face-eyes" viewBox="-100 -100 200 200">
        <path ref={eyeARef} fill="#fff" d={capsulePath(22, 50)} />
        <path ref={eyeBRef} fill="#fff" d={capsulePath(22, 50)} />
        <g ref={dotsRef} opacity="0">
          {[0, 1, 2].map((i) => (
            <circle
              key={i}
              ref={(el) => {
                dotRefs.current[i] = el;
              }}
              cx={(i - 1) * EYE_GAP}
              cy={-11}
              r={0}
              fill="#fff"
            />
          ))}
        </g>
      </svg>
    </div>
  );
});

ClyraFace.displayName = "ClyraFace";

/* ------------------------------------------------------------------ */
/* VoicePresence (inlined from src/voice/VoicePresence.tsx)            */
/* ------------------------------------------------------------------ */

function VoicePresence({ state, micLevel, botLevel, muted, resting = false, typing = false, compact = false, lowPower = false }: {
  state: VoiceCallState;
  micLevel: number;
  botLevel: number;
  muted: boolean;
  resting?: boolean;
  typing?: boolean;
  compact?: boolean;
  lowPower?: boolean;
}) {
  // RMS drives the microphone ring; native synthesis events drive spoken pulses.
  const isListening = state === "listening" || state === "transcribing";
  const energy = isListening ? (muted ? 0 : micLevel) : botLevel * 0.68;
  return (
    <div
      className={`clyra-voice-presence${compact ? " clyra-voice-presence--compact" : ""}`}
      style={{
        "--voice-energy-opacity": String(energy * 0.55),
        "--voice-energy-scale": String(1.04 + energy * 0.075),
      } as React.CSSProperties}
      data-state={state}
      data-low-power={lowPower || undefined}
      role="img"
      aria-label={state === "responding" ? "Clyra is responding" : state === "thinking" ? "Clyra is thinking" : "Clyra voice presence"}
    >
      <ClyraFace state={state} muted={muted} resting={resting} typing={typing} lowPower={lowPower} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* VoiceComposer (inlined from src/voice/VoiceComposer.tsx)            */
/* ------------------------------------------------------------------ */

const E = [0.22, 1, 0.36, 1] as const;

function MicIcon({ muted }: { muted: boolean }) {
  return (
    <>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" data-ico="mic" style={{ position: "absolute", opacity: muted ? 0 : 1, transition: "opacity 140ms ease" }}>
        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" x2="12" y1="19" y2="22" />
      </svg>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" data-ico="mic" style={{ position: "absolute", opacity: muted ? 1 : 0, transition: "opacity 140ms ease" }}>
        <line x1="2" x2="22" y1="2" y2="22" />
        <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
        <path d="M5 10v2a7 7 0 0 0 12 5" />
        <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
        <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
        <line x1="12" x2="12" y1="19" y2="22" />
      </svg>
    </>
  );
}

function VoiceComposer({ open, muted, disabled, onOpen, onClose, onMute, onEnd, onSend, onActivity }: {
  open: boolean;
  muted: boolean;
  disabled?: boolean;
  onOpen: () => void;
  onClose: () => void;
  onMute: () => void;
  onEnd: () => void;
  onSend: (text: string) => void | Promise<void>;
  onActivity?: () => void;
}) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 220);
    return () => window.clearTimeout(t);
  }, [open]);

  const collapse = () => {
    setValue("");
    onClose();
  };

  const submit = () => {
    const text = value.trim();
    if (!text || disabled) return;
    setValue("");
    collapse();
    void onSend(text);
  };

  return (
    <motion.div className="clyra-voice-controls" aria-label="Voice call controls"
      initial={{ opacity: 0, y: 8, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.99 }}
      transition={{ duration: reduced ? 0.08 : 0.22, ease: E }}>
      <div className="clyra-voice-controls-v2">
        <div className="clyra-voice-side-control clyra-voice-side-control--mute" style={{ opacity: open ? 0 : 1, transform: open ? "translateX(14px) scale(.84)" : "none", pointerEvents: open ? "none" : "auto" }}>
          <button
            type="button"
            className={`clyra-voice-round-btn${muted ? " clyra-voice-round-btn--muted" : ""}`}
            aria-label={muted ? "Unmute microphone" : "Mute microphone"}
            aria-pressed={muted}
            title={muted ? "Unmute microphone" : "Mute microphone"}
            onClick={onMute}
            disabled={disabled}
            tabIndex={open ? -1 : 0}
          >
            <MicIcon muted={muted} />
          </button>
          <span className="clyra-voice-side-control__label">{muted ? "Muted" : "Mute"}</span>
        </div>

        <div className="clyra-voice-side-control clyra-voice-side-control--end" style={{ opacity: open ? 0 : 1, transform: open ? "scale(.84)" : "none", pointerEvents: open ? "none" : "auto" }}>
          <button type="button" className="clyra-voice-round-btn clyra-voice-round-btn--end" aria-label="End call" title="End call" onClick={onEnd} tabIndex={open ? -1 : 0}>
            <svg data-ico="x" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
          <span className="clyra-voice-side-control__label">End</span>
        </div>

        <div className="clyra-voice-type-label" style={{ opacity: open ? 0 : 1 }}>Type</div>

        <div className={`clyra-voice-morph ${open ? "clyra-voice-morph--open" : "clyra-voice-morph--closed"}`}>
          <button
            type="button"
            data-morph={open ? "open" : "closed"}
            className="clyra-voice-morph__btn"
            aria-label="Type a message"
            title="Type a message"
            aria-hidden={open}
            onClick={onOpen}
            tabIndex={open ? -1 : 0}
            style={{ cursor: open ? "default" : "pointer" }}
         >
            <span className="clyra-voice-morph__icon" style={{ opacity: open ? 0 : 1 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" data-ico="kb" style={{ display: "block" }}>
                <rect width="20" height="16" x="2" y="4" rx="2" />
                <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01" />
                <path d="M7 16h10" />
              </svg>
            </span>
          </button>
        </div>

        <AnimatePresence>
          {open ? (
            <motion.div
              className="clyra-voice-composer-v2"
              initial={{ opacity: 0, x: "-50%", scale: reduced ? 1 : 0.98 }}
              animate={{ opacity: 1, x: "-50%", scale: 1 }}
              exit={{ opacity: 0, x: "-50%", scale: reduced ? 1 : 0.98 }}
              transition={{ duration: reduced ? 0.08 : 0.24, ease: E }}
              onSubmit={(event) => { event.preventDefault(); submit(); }}
            >
              <button type="button" className="clyra-voice-composer-v2__close" aria-label="Close composer" title="Close" onClick={collapse}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
              <input
                ref={inputRef}
                value={value}
                onChange={(event) => { setValue(event.target.value); onActivity?.(); }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") { event.preventDefault(); collapse(); return; }
                  if (event.key === "Enter") { event.preventDefault(); submit(); }
                }}
                placeholder="Message Clyra…"
                aria-label="Message Clyra"
                autoComplete="off"
                className="clyra-voice-composer-v2__input"
                disabled={disabled}
              />
              <button
                type="button"
                className="clyra-voice-composer-v2__send"
                aria-label="Send"
                title="Send"
                disabled={!value.trim() || disabled}
                onClick={submit}
                data-ready={Boolean(value.trim())}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12 7-7 7 7" />
                  <path d="M12 19V5" />
                </svg>
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* VoiceControlBar (inlined from src/voice/VoiceControlBar.tsx)        */
/* ------------------------------------------------------------------ */

function VoiceControlBar({ state, task, onPause, onResume, onTakeControl, onStop, onChat }: {
  state: VoiceCallState;
  task: AgentTask;
  onPause: () => void;
  onResume: () => void;
  onTakeControl: () => void;
  onStop: () => void;
  onChat: () => void;
}) {
  const paused = state === "paused";
  const takeover = state === "user_takeover";
  return (
    <motion.div className="clyra-voice-agent-bar" aria-label="Agent controls" data-mode={state}
      initial={{ opacity: 0, y: 10, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 6, scale: 0.99 }}
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}>
      {task.canPause || takeover ? <button type="button" aria-label={takeover ? "Resume Clyra" : paused ? "Resume" : "Pause"} onClick={paused || takeover ? onResume : onPause}>
          {paused || takeover ? <Play size={16} /> : <Pause size={16} />}
          <span>{takeover ? "Resume Clyra" : paused ? "Resume" : "Pause"}</span>
        </button> : <span aria-hidden />}
      <p>{takeover ? "You’re controlling" : paused ? "Paused" : task.label}</p>
      <div>
        {task.canTakeControl && !takeover ? <button type="button" aria-label="Take Control" onClick={onTakeControl}><Hand size={16} /><span>Take Control</span></button> : null}
        <button type="button" aria-label="Chat" onClick={onChat}><MessageSquareText size={16} /><span>Chat</span></button>
        {task.canStop ? <button type="button" onClick={onStop} aria-label="Stop task"><Square size={14} fill="currentColor" /></button> : null}
      </div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* VoiceActivitySurface (inlined from src/voice/VoiceActivitySurface)  */
/* ------------------------------------------------------------------ */

function SurfaceIcon({ kind }: { kind: AgentSurface["kind"] }) {
  if (kind === "clipper") return <Scissors size={18} strokeWidth={1.7} />;
  if (kind === "email") return <Mail size={18} strokeWidth={1.7} />;
  if (kind === "document" || kind === "file") return <FileText size={18} strokeWidth={1.7} />;
  return <Globe2 size={18} strokeWidth={1.7} />;
}

function ResultContent({ content }: { content: unknown }) {
  if (!content) return null;
  if (typeof content === "string") return <p className="clyra-voice-activity__summary">{content}</p>;
  if (typeof content !== "object") return null;
  const record = content as Record<string, unknown>;
  const evidence = Array.isArray(record.evidence) ? record.evidence : [];
  const urls = Array.isArray((record.data as Record<string, unknown> | undefined)?.urls)
    ? ((record.data as Record<string, unknown>).urls as unknown[])
    : Array.isArray(record.urls)
      ? record.urls as unknown[]
      : [];
  const text = typeof record.text === "string" ? record.text : typeof record.detail === "string" ? record.detail : "";
  return (
    <div className="clyra-voice-activity__result">
      {text ? <p className="clyra-voice-activity__summary">{text}</p> : null}
      {[...urls, ...evidence.map((item) => typeof item === "object" && item ? (item as Record<string, unknown>).value : null)]
        .filter((item, index, values): item is string => typeof item === "string" && /^https?:\/\//.test(item) && values.indexOf(item) === index)
        .slice(0, 6)
        .map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer" className="clyra-voice-activity__link">
            <span>{new URL(url).hostname.replace(/^www\./, "")}</span><ExternalLink size={13} />
          </a>
        ))}
    </div>
  );
}


/** Reflect ONLY timestamped, observed browser input in the voice-call preview. */
function VoiceBrowserPreview({ preview, active }: { preview: string; active: boolean }) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  // The captured page may not match the window aspect ratio. Cursor
  // coordinates must follow the *painted image*, not its letterboxed element.
  const [size, setSize] = useState({ width: 0, height: 0, offsetX: 0, offsetY: 0 });
  const [pointer, setPointer] = useState<{
    x: number; y: number; kind?: string; at?: number;
  } | null>(null);
  const [viewport, setViewport] = useState({ width: 1440, height: 900 });
  const measurePreview = () => {
    const image = imageRef.current;
    if (!image) return;
    const width = image.clientWidth;
    const height = image.clientHeight;
    const naturalWidth = image.naturalWidth || 1440;
    const naturalHeight = image.naturalHeight || 900;
    const scale = Math.min(width / naturalWidth, height / naturalHeight);
    const paintedWidth = naturalWidth * scale;
    const paintedHeight = naturalHeight * scale;
    setSize({
      width: paintedWidth,
      height: paintedHeight,
      offsetX: (width - paintedWidth) / 2,
      offsetY: (height - paintedHeight) / 2,
    });
  };
  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const observer = new ResizeObserver(measurePreview);
    observer.observe(image);
    measurePreview();
    return () => observer.disconnect();
    // The preview URL changes when the actual browser screenshot updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);
  useEffect(() => {
    if (!active) { setPointer(null); return; }
    let mounted = true;
    const poll = async () => {
      try {
        const response = await fetch("/api/openbrowser/state", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json() as { state?: {
          cursor?: { x: number; y: number; kind?: string; at?: number };
          viewport?: { width: number; height: number };
        } };
        if (!mounted || !data.state) return;
        setPointer(data.state.cursor ?? null);
        if (data.state.viewport) setViewport(data.state.viewport);
      } catch { /* Do not animate a guessed position during reconnects. */ }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 400);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [active]);
  const fresh = pointer && Number.isFinite(pointer.x) && Number.isFinite(pointer.y) &&
    Date.now() - Number(pointer.at || 0) < 1500 &&
    pointer.x >= 0 && pointer.y >= 0 &&
    pointer.x <= viewport.width && pointer.y <= viewport.height;
  return (
    <div className="clyra-voice-browser-viewport relative overflow-hidden">
      <img ref={imageRef} src={preview} alt="Live browser page" className="clyra-voice-activity__preview" onLoad={measurePreview} />
      {active && fresh && pointer && size.width > 0 && size.height > 0 ? (
        <AgentCursor
          x={size.offsetX + pointer.x * size.width / Math.max(1, viewport.width)}
          y={size.offsetY + pointer.y * size.height / Math.max(1, viewport.height)}
          isClicking={pointer.kind === "click" || pointer.kind === "double_click" || pointer.kind === "right_click"}
          isActive
        />
      ) : null}
    </div>
  );
}

type EmailRow = { id: string; sender: string; subject: string; snippet: string; unread: boolean; when: string };

/** Pulls the real Gmail messages out of a Google Workspace result; nothing is invented when there are none. */
function emailRows(content: unknown): EmailRow[] {
  if (!content || typeof content !== "object") return [];
  const record = content as Record<string, unknown>;
  const results = record.gmailResults as { emails?: unknown } | undefined;
  const list = Array.isArray(results?.emails) ? results!.emails as Record<string, unknown>[] : [];
  return list.slice(0, 8).map((email) => {
    const received = String(email.receivedAt || "");
    const date = received ? new Date(received) : null;
    return {
      id: String(email.id || ""),
      sender: String(email.senderName || email.senderEmail || "Unknown sender"),
      subject: String(email.subject || "(No subject)"),
      snippet: String(email.snippet || "").replace(/\s+/g, " ").trim().slice(0, 140),
      unread: Boolean(email.isUnread),
      when: date && !Number.isNaN(date.getTime())
        ? (Date.now() - date.getTime() < 20 * 3600_000 ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : date.toLocaleDateString([], { month: "short", day: "numeric" }))
        : "",
    };
  }).filter((row) => row.id);
}

function EmailList({ rows }: { rows: EmailRow[] }) {
  return (
    <ul className="clyra-voice-mail" aria-label="Emails Clyra found">
      {rows.map((row, index) => (
        <li key={row.id} className="clyra-voice-mail__row" data-unread={row.unread} style={{ ["--i" as string]: index }}>
          <span className="clyra-voice-mail__dot" aria-hidden />
          <div className="clyra-voice-mail__text">
            <div className="clyra-voice-mail__top"><b>{row.sender}</b>{row.when ? <time>{row.when}</time> : null}</div>
            <p className="clyra-voice-mail__subject">{row.subject}</p>
            {row.snippet ? <p className="clyra-voice-mail__snippet">{row.snippet}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** What the person watches while Clyra works: a calm generation screen, never a live cursor typing into something. */
function GenerationScreen({ label, kind, steps }: { label: string; kind: AgentSurface["kind"]; steps?: AgentPlanStep[] }) {
  return (
    <div className="clyra-voice-gen" data-kind={kind}>
      <div className="clyra-voice-gen__mark" aria-hidden><SurfaceIcon kind={kind} /></div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p key={label} className="clyra-voice-gen__label" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2, ease: EASE }}>{label}</motion.p>
      </AnimatePresence>
      <div className="clyra-voice-gen__sweep" aria-hidden />
      {steps?.length ? (
        <ol className="clyra-voice-gen__steps">
          {steps.slice(0, 6).map((step) => <li key={step.id} data-status={step.status}><span aria-hidden /><p>{step.label}</p></li>)}
        </ol>
      ) : null}
    </div>
  );
}

function VoiceActivitySurface({ task, surface, controlling, failure, onToggleExpanded }: {
  task: AgentTask;
  /** Why the task stopped, shown in place of the generation screen. */
  failure?: string | null;
  surface?: AgentSurface;
  controlling: boolean;
  onToggleExpanded: () => void;
}) {
  const reduced = useReducedMotion();
  const resolved: AgentSurface = surface || {
    id: task.id,
    kind: task.kind === "browser" ? "browser" : "app",
    title: task.kind === "browser" ? "Web research" : "Clyra task",
    subtitle: task.detail,
  };
  const emails = useMemo(() => emailRows(resolved.content), [resolved.content]);
  const finished = task.status === "complete" || task.status === "failed";
  const hasResult = Boolean(resolved.content) && (finished || emails.length > 0);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!resolved.expanded) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onToggleExpanded();
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [resolved.expanded, onToggleExpanded]);
  // The panel opens the way a drawer does: its top edge stays put and the bottom edge slides down into place,
  // and leaves the same way in reverse. Height is the only property that moves.
  return (
    <motion.section
      initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0.4 }}
      animate={reduced ? { opacity: 1 } : { height: "auto", opacity: 1 }}
      exit={reduced ? { opacity: 0, transition: { duration: 0.08 } } : { height: 0, opacity: 0, transition: { height: { duration: 0.3, ease: EASE }, opacity: { duration: 0.2, delay: 0.04 } } }}
      transition={{ height: { duration: 0.3, ease: EASE }, opacity: { duration: 0.22, ease: "easeOut" } }}
      onAnimationComplete={() => setSettled(true)}
      className={`clyra-voice-activity${resolved.expanded ? " clyra-voice-activity--expanded" : ""}${controlling ? " clyra-voice-activity--controlled" : ""}`}
      data-surface-kind={resolved.kind}
      data-has-preview={Boolean(resolved.preview)}
      data-settled={settled}
      data-has-result={hasResult}
      aria-label={`${resolved.title} activity surface`}
    >
      <header className="clyra-voice-activity__header">
        <div className="clyra-voice-activity__identity"><SurfaceIcon kind={resolved.kind} /><div><h2>{resolved.title}</h2><p>{resolved.subtitle || task.label}</p></div></div>
        <button type="button" className="clyra-voice-activity__expand" aria-label={resolved.expanded ? "Shrink" : "Enlarge"} onClick={onToggleExpanded}>
          {resolved.expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      </header>
      <div className="clyra-voice-activity__body">
        {resolved.preview ? <VoiceBrowserPreview preview={resolved.preview} active={false} /> : null}
        {!resolved.preview && emails.length ? <EmailList rows={emails} /> : null}
        {!resolved.preview && !emails.length && task.status === "failed" ? (
          <div className="clyra-voice-gen" data-kind={resolved.kind} role="alert">
            <div className="clyra-voice-gen__mark clyra-voice-gen__mark--failed" aria-hidden><AlertCircle size={18} strokeWidth={1.7} /></div>
            <p className="clyra-voice-gen__label">{failure || "That didn't finish."}</p>
            <p className="clyra-voice-gen__hint">Nothing was lost. You can ask again, or tell me to try something different.</p>
          </div>
        ) : null}
        {!resolved.preview && !emails.length && task.status !== "failed" && !hasResult ? <GenerationScreen label={task.label} kind={resolved.kind} steps={task.steps} /> : null}
        {!resolved.preview && !emails.length && task.status !== "failed" && hasResult ? <ResultContent content={resolved.content} /> : null}
      </div>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/* VoiceCallScreen                                                     */
/* ------------------------------------------------------------------ */

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const activeState = (state: VoiceCallState) => state === "acting_browser" || state === "acting_computer" || state === "acting_clyra" || state === "paused" || state === "user_takeover";

function presenceScale(state: VoiceCallState): number {
  if (state === "thinking") return 0.985;
  if (state === "responding") return 1.008;
  if (state === "paused") return 0.97;
  if (state === "user_takeover") return 0.96;
  return 1;
}

const EASE = [0.22, 1, 0.36, 1] as const;

function groupMotion(phase: "entering" | "live" | "ending", delay: number, distance: number, reduced: boolean | null) {
  if (reduced) return { animate: { opacity: phase === "live" ? 1 : 0, y: 0 }, transition: { duration: 0.08 } };
  if (phase === "entering") return { animate: { opacity: 0, y: distance }, transition: { duration: 0 } };
  if (phase === "ending") return { animate: { opacity: 0, y: 0 }, transition: { duration: reduced ? 0.08 : 0.34, ease: [0.32, 0.72, 0, 1] as [number, number, number, number] } };
  return { animate: { opacity: 1, y: 0 }, transition: { duration: 0.32, delay, ease: EASE } };
}

function primaryLine(call: VoiceCallScreenCall): { kind: "muted" | "listening" | "thinking" | "ready" | "aux"; text: string } | null {
  if (call.muted && (call.state === "ready" || call.state === "listening" || call.state === "transcribing")) {
    return { kind: "muted", text: "Microphone off" };
  }
  if (call.state === "transcribing" && call.actionLabel === "Finishing your words") {
    return { kind: "aux", text: "Finishing your words…" };
  }
  if (call.state === "listening" || call.state === "transcribing") {
    return { kind: "listening", text: "Listening" };
  }
  if (call.state === "thinking") return { kind: "thinking", text: "Thinking" };
  if (call.state === "ready") {
    return { kind: "ready", text: call.resting ? "Resting — speak or type to wake" : "Speak when ready, or press type." };
  }
  if (call.actionLabel) return { kind: "aux", text: call.actionLabel };
  if (call.state === "entering") return { kind: "aux", text: "Connecting" };
  if (call.state === "ending") return { kind: "aux", text: "Ending call" };
  if (call.state === "paused") return { kind: "aux", text: "Paused" };
  if (call.state === "user_takeover") return { kind: "aux", text: "You’re controlling" };
  if (call.state === "awaiting_approval") return { kind: "aux", text: "Needs your approval" };
  if (call.state === "error") return { kind: "aux", text: "Call needs attention" };
  return null;
}

function ApprovalPanel({ approval, onConfirm, onCancel }: { approval: ApprovalRequest; onConfirm: () => void; onCancel: () => void }) {
  const [reviewing, setReviewing] = useState(false);
  useEffect(() => setReviewing(false), [approval.id]);
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="clyra-voice-approval" role="dialog" aria-modal="true" aria-labelledby="clyra-voice-approval-title">
      <h2 id="clyra-voice-approval-title">{approval.title}</h2>
      <p>{approval.detail}</p>
      <div>
        <button type="button" onClick={onCancel}>Cancel</button>
        {reviewing ? <button type="button" className="clyra-voice-approval__confirm" onClick={onConfirm}>{approval.confirmLabel || "Confirm"}</button> : <button type="button" onClick={() => setReviewing(true)}>Review</button>}
      </div>
    </motion.section>
  );
}

/* Samples the live frame behind the dock and publishes a glass tint + ink
 * colour as CSS variables, so the controls adapt to whatever they overlap. */
function useDockTint(ref: React.RefObject<HTMLElement | null>, mode: "camera" | "screen" | null, lowPower: boolean) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !mode) return;
    const canvas = document.createElement("canvas");
    canvas.width = 24; canvas.height = 8;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const cur = { r: 16, g: 20, b: 26 };
    let timer = 0;
    let disposed = false;
    const publish = () => {
      const luma = (0.2126 * cur.r + 0.7152 * cur.g + 0.0722 * cur.b) / 255;
      // Pull colour toward its luma so saturated scenes never give a garish dock.
      const g = luma * 255;
      const mix = (c: number) => Math.round(c * 0.62 + g * 0.38);
      const r = mix(cur.r), gr = mix(cur.g), b = mix(cur.b);
      const darkInk = luma > 0.56;
      const lift = darkInk ? 255 : 0;
      const k = darkInk ? 0.3 : 0.28;
      const c = (v: number) => Math.round(v * (1 - k) + lift * k);
      root.style.setProperty("--voice-dock-glass", `rgba(${c(r)}, ${c(gr)}, ${c(b)}, ${darkInk ? 0.5 : 0.46})`);
      root.style.setProperty("--voice-dock-edge", darkInk ? "rgba(255, 255, 255, 0.5)" : "rgba(255, 255, 255, 0.16)");
      root.style.setProperty("--voice-dock-ink", darkInk ? "rgb(22, 24, 28)" : "rgb(255, 255, 255)");
      root.dataset.dockTone = darkInk ? "light-scene" : "dark-scene";
    };
    const sample = () => {
      if (disposed) return;
      timer = window.setTimeout(sample, document.hidden ? 1200 : lowPower ? 800 : 380);
      if (document.hidden) return;
      const video = root.querySelector<HTMLVideoElement>(".clyra-voice-media__viewport video");
      const footer = root.querySelector<HTMLElement>(".clyra-voice-call__footer");
      let target = { r: 16, g: 20, b: 26 };
      if (video && footer && video.readyState >= 2 && video.videoWidth) {
        const vr = video.getBoundingClientRect();
        const fr = footer.getBoundingClientRect();
        const cover = getComputedStyle(video).objectFit === "cover";
        const sc = cover ? Math.max(vr.width / video.videoWidth, vr.height / video.videoHeight) : Math.min(vr.width / video.videoWidth, vr.height / video.videoHeight);
        const pw = video.videoWidth * sc, ph = video.videoHeight * sc;
        const px = vr.left + (vr.width - pw) / 2, py = vr.top + (vr.height - ph) / 2;
        const bx0 = fr.left + fr.width * 0.2, bx1 = fr.right - fr.width * 0.2;
        const by0 = fr.top - 18, by1 = fr.bottom + 18;
        const sx0 = Math.max(0, (bx0 - px) / sc), sx1 = Math.min(video.videoWidth, (bx1 - px) / sc);
        const sy0 = Math.max(0, (by0 - py) / sc), sy1 = Math.min(video.videoHeight, (by1 - py) / sc);
        if (sx1 - sx0 > 2 && sy1 - sy0 > 2) {
          try {
            ctx.drawImage(video, sx0, sy0, sx1 - sx0, sy1 - sy0, 0, 0, canvas.width, canvas.height);
            const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let r = 0, g = 0, b = 0;
            const n = d.length / 4;
            for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
            target = { r: r / n, g: g / n, b: b / n };
          } catch { /* keep the neutral fallback */ }
        }
      }
      cur.r += (target.r - cur.r) * 0.4; cur.g += (target.g - cur.g) * 0.4; cur.b += (target.b - cur.b) * 0.4;
      publish();
    };
    publish();
    sample();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      root.style.removeProperty("--voice-dock-glass");
      root.style.removeProperty("--voice-dock-edge");
      root.style.removeProperty("--voice-dock-ink");
      delete root.dataset.dockTone;
    };
  }, [ref, mode, lowPower]);
}

export function VoiceCallScreen({ call, mediaMode = null, onMediaModeChange, screenRequest }: VoiceCallScreenProps) {
  const reduced = useReducedMotion();
  const duration = useMemo(() => time(call.elapsedSeconds), [call.elapsedSeconds]);
  const hasActivity = Boolean(call.activeTask) || Boolean(mediaMode);
  const sectionRef = useRef<HTMLElement | null>(null);
  const [cameraFilter, setCameraFilter] = useState(false);
  useEffect(() => { if (mediaMode !== "camera") setCameraFilter(false); }, [mediaMode]);
  // Keep the immersive layout alive while the stage animates out so ending
  // camera/screen share dissolves instead of snapping into the flow layout.
  const [heldMode, setHeldMode] = useState<"camera" | "screen" | null>(mediaMode);
  useEffect(() => {
    if (mediaMode) { setHeldMode(mediaMode); return; }
    const t = window.setTimeout(() => setHeldMode(null), reduced ? 80 : 520);
    return () => window.clearTimeout(t);
  }, [mediaMode, reduced]);
  const shownMode = mediaMode ?? heldMode;
  useDockTint(sectionRef, mediaMode, call.lowPowerMode);
  const response = call.error || call.responseText;
  const [lastTypeAt, setLastTypeAt] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!call.composerOpen) return;
    setNow(Date.now());
    const interval = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, [call.composerOpen]);
  const typing = call.composerOpen && lastTypeAt > 0 && now - lastTypeAt < 2000;
  const line = (call.state === "ready" || call.state === "error") && response ? null : primaryLine(call);
  const kind = line?.kind ?? null;
  const listeningText = "Listening";
  const auxText = line && line.kind === "aux" ? line.text : "";
  const readyText = call.resting ? "Resting — speak or type to wake" : "Speak when ready, or press type.";
  const liveSubtitle = call.state === "transcribing"
    ? call.partialTranscript.trim()
    : call.state === "thinking"
      ? call.committedTranscript.trim()
      : "";

  const phase: "entering" | "live" | "ending" = call.state === "entering" ? "entering" : call.state === "ending" ? "ending" : "live";
  const modeStatus = {
    entering: "Connecting",
    idle: "Idle",
    ready: call.muted ? "Microphone off" : "Ready",
    listening: "Listening",
    transcribing: call.actionLabel === "Finishing your words" ? "Finishing" : "Transcribing",
    thinking: "Thinking",
    responding: "Speaking",
    acting_browser: "Browsing",
    acting_computer: "Using computer",
    acting_clyra: "Working",
    awaiting_approval: "Needs approval",
    user_takeover: "Your control",
    paused: "Paused",
    error: "Attention needed",
    ending: "Ending",
  }[call.state];

  const flyRef = useRef<HTMLDivElement | null>(null);
  const flight = useAnimationControls();
  // Mirror the call on the notch, and let the notch end or mute it.
  useEffect(() => {
    const bridge = getElectronDesktop()?.voiceApp;
    bridge?.setState({ active: call.active, state: modeStatus, muted: call.muted, media: mediaMode });
    return () => { if (!call.active) bridge?.setState({ active: false, state: "", muted: false, media: null }); };
  }, [call.active, modeStatus, call.muted, mediaMode]);
  // The screen unmounts the moment the call closes, so the last render still said "active": always tell the notch
  // the call is over when this screen goes away, or it would stay on "Ending" after a hang-up.
  useEffect(() => () => {
    const bridge = getElectronDesktop()?.voiceApp;
    bridge?.setState({ active: false, state: "", muted: false, media: null });
    bridge?.setScreenShare(false);
  }, []);
  useEffect(() => {
    if (!call.active) return;
    return getElectronDesktop()?.voiceApp?.onCommand((action, text) => {
      if (action === "end") void call.endCall();
      else if (action === "type" && text) call.sendText(text);
      else if (action === "togglemute") call.toggleMute();
      else if (action === "mute" && !call.muted) call.toggleMute();
      else if (action === "unmute" && call.muted) call.toggleMute();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.active, call.muted, mediaMode, onMediaModeChange]);
  // Sharing the screen: a soft rim around the display and a "Clyra can see your screen" pill with Stop, until it stops.
  useEffect(() => {
    const bridge = getElectronDesktop()?.voiceApp;
    bridge?.setScreenShare(mediaMode === "screen" && call.active);
    return () => bridge?.setScreenShare(false);
  }, [mediaMode, call.active]);
  useEffect(() => getElectronDesktop()?.voiceApp?.onScreenShareStop(() => onMediaModeChange?.(null)), [onMediaModeChange]);
  const homeRectRef = useRef<DOMRect | null>(null);
  const delta = () => {
    const from = homeRectRef.current;
    const el = flyRef.current;
    if (!from || !el) return null;
    let left = 0, top = 0;
    for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) { left += node.offsetLeft; top += node.offsetTop; }
    const width = el.offsetWidth || 1;
    const height = el.offsetHeight || 1;
    return {
      x: from.left + from.width / 2 - (left + width / 2),
      y: from.top + from.height / 2 - (top + height / 2),
      scale: Math.max(0.2, from.width / width),
    };
  };
  useLayoutEffect(() => {
    if (!call.active) { homeRectRef.current = null; return; }
    homeRectRef.current = getOrbAnchorRect();
    const d = delta();
    if (!d || reduced) {
      flight.set({ x: 0, y: 0, scale: reduced ? 1 : 0.86, opacity: reduced ? 1 : 0 });
      void flight.start({ x: 0, y: 0, scale: 1, opacity: 1, transition: { duration: reduced ? 0.1 : 0.7, ease: EASE } });
      return;
    }
    flight.set({ x: d.x, y: d.y, scale: d.scale, opacity: 1 });
    void flight.start({ x: 0, y: 0, scale: 1, opacity: 1, transition: { type: "spring", stiffness: 120, damping: 20, mass: 0.9 } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.active]);
  useEffect(() => {
    if (phase !== "ending") return;
    // Hanging up: the presence stays where it is and dissolves, softly shrinking a touch, instead of flying off.
    void flight.start({ x: 0, y: 0, opacity: 0, scale: reduced ? 1 : 0.94, transition: { duration: reduced ? 0.12 : 0.32, ease: EASE } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  const headerGroup = groupMotion(phase, 0.38, 4, reduced);
  const controlsGroup = groupMotion(phase, 0.48, 10, reduced);
  const scale = (hasActivity ? 0.72 : 1) * presenceScale(call.state);

  return (
    <AnimatePresence>
      {call.active ? (
        <motion.section
          key="clyra-voice-call"
          ref={sectionRef}
          initial={{ opacity: 0 }}
          animate={{ opacity: phase === "ending" ? 0 : 1 }}
          exit={{ opacity: 0 }}
          transition={phase === "ending" ? { duration: reduced ? 0.1 : 0.3, ease: EASE } : { duration: reduced ? 0.08 : 0.1, ease: "linear" }}
          className="clyra-voice-call"
          data-state={call.state}
          data-low-power={call.lowPowerMode || undefined}
          data-media-mode={shownMode || "none"}
          data-agent-kind={call.activeTask?.kind || "none"}
          aria-label="Clyra voice call"
        >
          <motion.header className="clyra-voice-call__header" animate={headerGroup.animate} transition={headerGroup.transition}>
            <div className="clyra-voice-mode-readout" role="status" aria-live="polite" aria-atomic="true">
              <span className="clyra-voice-mode-readout__dot" aria-hidden="true" />
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={modeStatus}
                  initial={{ opacity: 0, y: reduced ? 0 : 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: reduced ? 0 : -4 }}
                  transition={{ duration: reduced ? 0.06 : 0.18, ease: EASE }}
                >{["thinking", "transcribing", "acting_browser", "acting_computer", "acting_clyra"].includes(call.state) ? <ShimmerText>{modeStatus}</ShimmerText> : modeStatus}</motion.span>
              </AnimatePresence>
            </div>
            <time aria-label={`Call duration ${duration}`}>{duration}</time>
            <div className="clyra-voice-call__media-actions" aria-label="Live media controls">
              <button type="button" aria-label={mediaMode === "camera" ? "Stop camera" : "Start camera"} aria-pressed={mediaMode === "camera"} data-active={mediaMode === "camera"} disabled={call.state === "ending"} onClick={() => onMediaModeChange?.(mediaMode === "camera" ? null : "camera")}><Camera size={17} strokeWidth={1.8} /><span>Camera</span></button>
              <button type="button" aria-label={mediaMode === "screen" ? "Stop screen sharing" : "Start screen sharing"} aria-pressed={mediaMode === "screen"} data-active={mediaMode === "screen"} disabled={call.state === "ending"} onClick={() => onMediaModeChange?.(mediaMode === "screen" ? null : "screen")}><Monitor size={17} strokeWidth={1.8} /><span>Screen</span></button>
              {mediaMode === "camera" ? (
                <button type="button" aria-label={cameraFilter ? "Turn off X-ray filter" : "Turn on X-ray filter"} aria-pressed={cameraFilter} data-active={cameraFilter} onClick={() => setCameraFilter((on) => !on)}><ScanLine size={17} strokeWidth={1.8} /><span>X-ray</span></button>
              ) : null}
              {(call.requiresApproval || (call.activeTask && !call.composerOpen)) ? (
                <>
                  <button type="button" aria-label={call.muted ? "Unmute microphone" : "Mute microphone"} aria-pressed={call.muted} title={call.muted ? "Unmute microphone" : "Mute microphone"} data-active={call.muted} disabled={call.state === "ending"} onClick={call.toggleMute}><MicIcon muted={call.muted} /></button>
                  <button type="button" aria-label="End call" title="End call" disabled={call.state === "ending"} onClick={() => void call.endCall()}><PhoneOff size={17} strokeWidth={1.8} /></button>
                </>
              ) : null}
            </div>
          </motion.header>

          <main className={`clyra-voice-call__main${hasActivity ? " clyra-voice-call__main--activity" : ""}`}>
            <motion.div
              ref={flyRef}
              className="clyra-voice-call__fly"
              layout="position"
              animate={flight}
              initial={{ opacity: 0 }}
              transition={{ layout: { duration: reduced ? 0.01 : 0.42, ease: EASE } }}
              style={{ willChange: "transform" }}
            >
            <motion.div
              layout
              className="clyra-voice-call__presence"
              animate={{ scale }}
              transition={{ duration: reduced ? 0.1 : 0.3, ease: EASE }}
            >
              <VoicePresence state={call.state} micLevel={call.micLevel} botLevel={call.botLevel} muted={call.muted} resting={call.resting} typing={typing} compact={hasActivity} lowPower={call.lowPowerMode} />
            </motion.div>
            </motion.div>

            <AnimatePresence initial={false}>
              {liveSubtitle ? (
                <motion.p
                  key="live-caption"
                  data-testid="voice-live-subtitle"
                  className="clyra-voice-live-subtitle"
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4, filter: "blur(3px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -2, filter: "blur(2px)" }}
                  transition={{ duration: reduced ? 0.08 : 0.22, ease: EASE }}
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {liveSubtitle}
                </motion.p>
              ) : null}
            </AnimatePresence>

            <AnimatePresence mode="wait" initial={false}>
              {mediaMode ? (
                <motion.div
                  key={mediaMode}
                  className="clyra-voice-media-stage"
                  data-mode={mediaMode}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.045, clipPath: "inset(7% 6% 7% 6% round 34px)" }}
                  animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, clipPath: "inset(0% 0% 0% 0% round 0px)" }}
                  exit={reduced ? { opacity: 0, transition: { duration: 0.06 } } : { opacity: 0, scale: 0.985, clipPath: "inset(4% 4% 4% 4% round 28px)", transition: { duration: 0.3, ease: [0.5, 0, 0.75, 0] } }}
                  transition={{ duration: reduced ? 0.08 : 0.62, ease: [0.16, 1, 0.3, 1], opacity: { duration: reduced ? 0.08 : 0.4, ease: "easeOut" } }}
                >
                  <VoiceMediaSurface mode={mediaMode} lowPower={call.lowPowerMode} screenRequest={screenRequest}
                    xray={cameraFilter}
                    onStop={() => onMediaModeChange?.(null)}
                    onCaptureChange={call.registerMediaCapture}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <AnimatePresence mode="popLayout">
              {call.creditsExhausted ? (
                <motion.div key="credits" className="clyra-voice-credits" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: reduced ? 0.08 : 0.4, ease: EASE }}>
                  <CreditsNotice surface="voice" onRecovered={() => call.recoverFromCredits?.()} />
                </motion.div>
              ) : call.activeTask ? (
                <VoiceActivitySurface key={call.activeTask.id} task={call.activeTask} surface={call.activeSurface} failure={call.error} controlling={activeState(call.state) && call.state !== "paused" && call.state !== "user_takeover"} onToggleExpanded={call.toggleSurfaceExpanded} />
              ) : (
                <motion.div className="clyra-voice-call__copy" aria-live="polite" animate={headerGroup.animate} transition={headerGroup.transition}>
                  <motion.p
                    className="clyra-voice-status-line"
                    initial={false}
                    animate={{ opacity: kind === "ready" ? 1 : 0, y: kind === "ready" || reduced ? 0 : 3 }}
                    transition={{ duration: reduced ? 0.08 : 0.24, ease: [0.22, 1, 0.36, 1], delay: kind === "ready" ? 0.09 : 0 }}
                    style={{ color: call.resting ? "rgba(25, 25, 25, .42)" : undefined, pointerEvents: kind === "ready" ? "auto" : "none" }}
                  >
                    {readyText}
                  </motion.p>
                  <motion.p
                    className="clyra-voice-status-line"
                    initial={false}
                    animate={{ opacity: kind === "listening" ? 1 : 0, y: kind === "listening" || reduced ? 0 : 3 }}
                    transition={{ duration: reduced ? 0.08 : 0.24, ease: [0.22, 1, 0.36, 1], delay: kind === "listening" ? 0.09 : 0 }}
                    style={{ pointerEvents: "none" }}
                  >
                    <span className="clyra-voice-listen" data-active={kind === "listening"}><span className="clyra-voice-listen__bars" aria-hidden><i /><i /><i /><i /></span>{listeningText}</span>
                  </motion.p>
                  <motion.p
                    className="clyra-voice-status-line"
                    initial={false}
                    animate={{ opacity: kind === "muted" ? 1 : 0, y: kind === "muted" || reduced ? 0 : 3 }}
                    transition={{ duration: reduced ? 0.08 : 0.24, ease: [0.22, 1, 0.36, 1], delay: kind === "muted" ? 0.09 : 0 }}
                    style={{ pointerEvents: "none" }}
                  >
                    Microphone off
                  </motion.p>
                  <motion.p
                    className="clyra-voice-status-line clyra-voice-thinking-label"
                    initial={false}
                    animate={{ opacity: kind === "thinking" ? 1 : 0, y: kind === "thinking" || reduced ? 0 : 3 }}
                    transition={{ duration: reduced ? 0.08 : 0.24, ease: [0.22, 1, 0.36, 1], delay: kind === "thinking" ? 0.09 : 0 }}
                    style={{ pointerEvents: "none" }}
                  >
                    Thinking
                  </motion.p>
                  <motion.p
                    className="clyra-voice-status-line"
                    initial={false}
                    animate={{ opacity: kind === "aux" ? 1 : 0, y: kind === "aux" || reduced ? 0 : 3 }}
                    transition={{ duration: reduced ? 0.08 : 0.24, ease: [0.22, 1, 0.36, 1], delay: kind === "aux" ? 0.09 : 0 }}
                    style={{ pointerEvents: "none" }}
                  >
                    {auxText}
                  </motion.p>
                  <motion.div
                    data-testid={call.responseText ? "voice-speaking-captions" : undefined}
                    className={call.error ? "clyra-voice-response-line clyra-voice-response-line--error" : "clyra-voice-response-line"}
                    initial={false}
                    animate={{ opacity: response ? 1 : 0, y: response || reduced ? 0 : 8 }}
                    transition={
                      reduced
                        ? { duration: 0.08 }
                        : response
                          ? { duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: 0.14 }
                          : { duration: 0.42, ease: [0.22, 1, 0.36, 1] }
                    }
                    style={{ pointerEvents: response ? "auto" : "none" }}
                  >
                    {response}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </main>

          <motion.footer className="clyra-voice-call__footer" animate={controlsGroup.animate} transition={controlsGroup.transition} style={{ pointerEvents: phase === "ending" ? "none" : "auto" }}>
            <AnimatePresence mode="wait">
              {call.requiresApproval ? <ApprovalPanel key={call.requiresApproval.id} approval={call.requiresApproval} onConfirm={call.confirmApproval} onCancel={call.rejectApproval} /> : call.activeTask && call.activeTask.status !== "complete" && call.activeTask.status !== "failed" && !call.composerOpen ? (
                <VoiceControlBar key="agent-controls" state={call.state} task={call.activeTask} onPause={call.pauseTask} onResume={call.resumeTask} onTakeControl={call.takeControl} onStop={call.stopTask} onChat={call.openComposer} />
              ) : (
                <VoiceComposer key="voice-controls" open={call.composerOpen} muted={call.muted} disabled={call.state === "entering" || call.state === "ending"} onOpen={call.openComposer} onClose={call.closeComposer} onMute={call.toggleMute} onEnd={() => void call.endCall()} onSend={call.sendText} onActivity={() => setLastTypeAt(Date.now())} />
              )}
            </AnimatePresence>
          </motion.footer>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}
