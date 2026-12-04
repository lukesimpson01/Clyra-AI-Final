/**
 * Clyra "Composer" chat shell — ported from the Claude Design Canvas artboard
 * `Clyra Composer (standalone).html` (sidebar, welcome header, composer bar,
 * "/" source palette, effort menu, file chips, dictation waveform, Connections
 * panel). Visual chrome only: every piece of data/behavior is supplied by the
 * caller (src/App.tsx) via props, wired to Clyra's real backend. The message
 * transcript itself is rendered by the caller (AnimatedMessage etc.) and
 * passed in as `transcript` — this component only supplies the surrounding
 * scroll container, welcome state and bubble-entrance animation hook.
 */
import "./composer-files.css";
import React, {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp } from "lucide-react";
import { VoiceWaveIcon } from "../voice/VoiceWaveIcon";
import { ClyraFace } from "../../voice/ClyraFace";
import { setOrbAnchor } from "../../voice/orbAnchor";
import { registerHomeFace, type HomeFaceHandle } from "../../voice/homeFace";
import { FlowComposerOverlay, type FlowSession } from "./FlowComposerOverlay";
import { DictationSteps } from "./DictationSteps";
import type { DictationStep } from "../../lib/dictationSteps";
import { EffortSlider } from "./EffortSlider";
import {
  canStartDictation,
  formatDictationElapsed,
  isDictationHold,
  isDictationSessionOpen,
  type ComposerDictationPhase,
} from "../../lib/composerDictation";
import { shortcut } from "../../lib/platform";
import "../text-engine/TextEngine.css";

export type ChatEffortLevel = "light" | "medium" | "high" | "max";

export interface ComposerEffortOption {
  value: string;
  label: string;
  hint: string;
  /** Levels are named, not pictured: no per-level symbol is drawn. */
  icon?: ReactNode;
  onPick: () => void;
}

export interface ComposerFileItem {
  id: string;
  name: string;
  meta: string;
  thumb?: ReactNode;
  onOpen?: () => void;
  onRemove: () => void;
}

export interface ComposerSource {
  id: string;
  name: string;
  short: string;
  icon: ReactNode;
  disabled?: boolean;
}

export interface ComposerPaletteItem {
  id: string;
  label: string;
  desc: string;
  icon: ReactNode;
  added?: boolean;
  onPick: () => void;
}

/** A command or agent that has been placed in the composer for this turn. */
export interface ComposerSelection {
  id: string;
  label: string;
  icon: ReactNode;
  onRemove: () => void;
}

/** A clickable quick-start on the welcome screen — fills the composer, doesn't send. */
export interface ComposerSuggestion {
  id: string;
  label: string;
  /** A concrete outcome makes the welcome surface useful before a
   * conversation exists. The action still only fills the composer. */
  description?: string;
  icon: ReactNode;
  onPick: () => void;
}

export interface ComposerChatRow {
  id: string;
  group: "Today" | "Previous 7 days" | "Earlier";
  title: string;
  when: string;
  /** Last message in the conversation, trimmed for a one-line preview. */
  preview?: string;
  /** Clyra is working in it now: a spinner shows until it is done. */
  running?: boolean;
}

export interface ComposerConnectionScope {
  id: string;
  name: string;
  icon: ReactNode;
  enabled: boolean;
  onToggle: () => void;
}

export interface ComposerConnectionsState {
  /** True when either the Electron desktop bridge or the server's real web
   *  OAuth (CLYRA_GOOGLE_CLIENT_ID/SECRET configured) can sign the user in. */
  signInAvailable: boolean;
  connected: boolean;
  connecting: boolean;
  /** Shown under the row while connecting — e.g. "A new browser tab was
   *  opened for Google sign-in" for the web OAuth flow. */
  connectNote?: string | null;
  email: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
  scopes: ComposerConnectionScope[];
  webSearchEnabled: boolean;
  onToggleWebSearch: () => void;
}

export interface ComposerDictationState {
  phase: ComposerDictationPhase;
  level: number; // 0..1, real microphone level
  elapsedSeconds: number; // real recording clock, supplied by the capture session
  /** Latest real status or error message from the capture session. */
  detail?: string;
  /** Starts recording (tap, or press-and-hold). */
  onStart: () => void;
  /** Ends recording and transcribes it; the transcript fills the composer. */
  onStop: () => void;
  /** Discards the audio and any partial text; the existing draft is kept. */
  onCancel?: () => void;
  /** Present while the desktop app's Flow engine is driving this dictation (live words, edits, final text). */
  flow?: FlowSession | null;
  /** The stages of this dictation (listening, hearing you stop, transcribing, fixing), shown like a tool run. */
  steps?: DictationStep[];
}

export interface ClyraComposerShellProps {
  userName: string;
  accentColor?: string;

  text: string;
  onTextChange: (value: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onSend: () => void;
  /** Controls pinned over the visible transcript, outside its scroll content. */
  transcriptOverlay?: ReactNode;
  /** Rendered docked above the composer bar (the agent's task list). */
  dockAbove?: ReactNode;
  /** True while a reply streams; the send control then becomes Stop. */
  isResponding?: boolean;
  /** Cancels the reply in progress (the Stop control and Escape). */
  onStop?: () => void;
  /** Enters the full Clyra Voice Call using the same conversation context. */
  onStartVoiceCall?: () => void;
  canSend?: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  placeholder?: string;

  sent: boolean;
  temp: boolean;
  onToggleTemp: () => void;

  efforts: ComposerEffortOption[];
  currentEffort: ChatEffortLevel;

  sources: ComposerSource[];
  activeSourceIds: string[];
  onToggleSource: (id: string) => void;

  paletteOpen: boolean;
  paletteItems: ComposerPaletteItem[];
  paletteQuery: string;
  /** Keyboard-selected (ArrowUp/ArrowDown) palette row; also updated on hover
   *  so the two stay in sync — matches Spotlight/VSCode-style palettes. */
  paletteActiveIndex?: number;
  onPaletteHoverIndex?: (index: number) => void;

  /** Persistent selections live above the input, so multiple agents remain
   * visible, ordered, and individually removable before send. */
  selections?: ComposerSelection[];
  /** A slash command placed inside the text: drawn in blue, with its icon, exactly where it sits in the message. */
  inlineCommand?: { token: string; icon: ReactNode } | null;
  onCaretChange?: (position: number) => void;

  /** Welcome-screen quick-starts, shown under the composer bar until a
   * conversation starts. Each click fills the draft; it never sends. */
  suggestions?: ComposerSuggestion[];
  welcomeActivity?: WelcomeActivity | null;

  files: ComposerFileItem[];
  onPickFiles: () => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onFilesSelected: (event: React.ChangeEvent<HTMLInputElement>) => void;

  dictation: ComposerDictationState;

  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  /** Called whenever the composer morphs into a sheet (Manage/Settings) or
   * back out, so the caller can clear surrounding chrome (docked sidebar,
   * workspace tab switcher) to give the sheet room to breathe. */
  onMorphChange?: (open: boolean) => void;
  /** false hides the shell's own "Chats" drawer and its toggle (Chat uses the app-level sidebar instead). */
  historyPanel?: boolean;
  /** Delays the shell's entrance (sidebar slide + content fade) until true. The
   *  boot loader passes `false` while the progress bar is up, then flips it at
   *  the reveal so the sidebar, tab switcher and content all animate in on one
   *  shared beat instead of finishing behind the splash. Defaults to `true`. */
  introReady?: boolean;
  /** Opens the app-wide settings sheet from the persistent sidebar footer. */
  onOpenSettings: () => void;
  /** Opens settings on the Account section. Retained in the interface for
   *  callers that still pass it — the top-right profile button is retired. */
  onOpenProfile?: () => void;
  /** The settings surface to mount inside the composer morph. When provided,
   * the shell's own Settings button morphs the bar open (like Manage) and
   * renders this inside it instead of calling `onOpenSettings`. */
  settingsSheet?: ReactNode;
  chats: ComposerChatRow[];
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
  sideQuery: string;
  onSideQueryChange: (v: string) => void;

  usage: { count: string; label: string; pct: number } | null;

  connections: ComposerConnectionsState;

  transcript: ReactNode;
  /** Applied to the transcript scroll container so existing
   *  `document.getElementById("chat-container")` scroll-tracking code keeps working unchanged. */
  transcriptContainerId?: string;
  transcriptContainerRef?: RefObject<HTMLDivElement | null>;
}

type WelcomeDaypart = "morning" | "midday" | "afternoon" | "night" | "lateNight";
type WelcomeGreeting = { before: string; highlight: string; after: string };
export interface WelcomeActivity {
  title: string;
  summary: string;
  when: string;
  status: "complete" | "running" | "failed";
}

const WELCOME_GREETINGS: Record<WelcomeDaypart, WelcomeGreeting[]> = {
  morning: [
    { before: "Good ", highlight: "morning", after: ", " },
    { before: "A fresh ", highlight: "start", after: ", " },
    { before: "Ready for a ", highlight: "bright start", after: ", " },
    { before: "Let's build some ", highlight: "momentum", after: ", " },
    { before: "Your next ", highlight: "big idea", after: ", " },
    { before: "A little ", highlight: "morning focus", after: ", " },
    { before: "Time to make something ", highlight: "useful", after: ", " },
    { before: "Let's make this ", highlight: "morning count", after: ", " },
    { before: "Start with one ", highlight: "good move", after: ", " },
    { before: "A new day, a new ", highlight: "possibility", after: ", " },
    { before: "Ready to get ", highlight: "in motion", after: ", " },
    { before: "Let's turn that idea into ", highlight: "progress", after: ", " },
    { before: "Your day, your ", highlight: "direction", after: ", " },
    { before: "Fresh coffee, fresh ", highlight: "thinking", after: ", " },
    { before: "Let's find your ", highlight: "first win", after: ", " },
    { before: "Make room for ", highlight: "something great", after: ", " },
    { before: "Let's get the ", highlight: "important stuff", after: ", " },
    { before: "A calm start, ", highlight: "clear focus", after: ", " },
    { before: "What's worth ", highlight: "building today", after: ", " },
    { before: "Let's make progress feel ", highlight: "easy", after: ", " },
  ],
  midday: [
    { before: "Good ", highlight: "midday", after: ", " },
    { before: "How's the ", highlight: "day going", after: ", " },
    { before: "Ready for a ", highlight: "midday reset", after: ", " },
    { before: "Let's keep the ", highlight: "momentum", after: ", " },
    { before: "Time for the next ", highlight: "important thing", after: ", " },
    { before: "A quick pause, then ", highlight: "progress", after: ", " },
    { before: "What's the next ", highlight: "best move", after: ", " },
    { before: "Let's make the rest of today ", highlight: "count", after: ", " },
    { before: "Still plenty of time for ", highlight: "good work", after: ", " },
    { before: "Ready to clear the ", highlight: "next hurdle", after: ", " },
    { before: "Let's get one more ", highlight: "win", after: ", " },
    { before: "Keep the day ", highlight: "moving forward", after: ", " },
    { before: "Let's turn the plan into ", highlight: "action", after: ", " },
    { before: "A fresh look at the ", highlight: "priorities", after: ", " },
    { before: "What would make today feel ", highlight: "productive", after: ", " },
    { before: "Let's sort the ", highlight: "busy bits", after: ", " },
    { before: "A little clarity goes a ", highlight: "long way", after: ", " },
    { before: "Ready to make the next step ", highlight: "simple", after: ", " },
    { before: "Let's pick up the ", highlight: "pace", after: ", " },
    { before: "Your next idea deserves ", highlight: "attention", after: ", " },
  ],
  afternoon: [
    { before: "Good ", highlight: "afternoon", after: ", " },
    { before: "Let's make this ", highlight: "afternoon count", after: ", " },
    { before: "Ready for a little ", highlight: "momentum", after: ", " },
    { before: "Let's get the ", highlight: "next thing", after: ", " },
    { before: "Time to turn effort into ", highlight: "results", after: ", " },
    { before: "One more ", highlight: "good step", after: ", " },
    { before: "Let's clear some ", highlight: "headspace", after: ", " },
    { before: "A good time to ", highlight: "make progress", after: ", " },
    { before: "What's still on the ", highlight: "wish list", after: ", " },
    { before: "Let's finish something ", highlight: "meaningful", after: ", " },
    { before: "Keep your focus on the ", highlight: "outcome", after: ", " },
    { before: "Let's make the hard part ", highlight: "easier", after: ", " },
    { before: "Ready to move an idea ", highlight: "forward", after: ", " },
    { before: "Let's get a little more ", highlight: "done", after: ", " },
    { before: "A clear next step changes ", highlight: "everything", after: ", " },
    { before: "Let's give the best idea ", highlight: "some attention", after: ", " },
    { before: "Time for a ", highlight: "smart shortcut", after: ", " },
    { before: "Let's turn loose ends into ", highlight: "finished work", after: ", " },
    { before: "A steady pace, a ", highlight: "strong finish", after: ", " },
    { before: "What's your next ", highlight: "small win", after: ", " },
  ],
  night: [
    { before: "Good ", highlight: "evening", after: ", " },
    { before: "Let's wrap the day with ", highlight: "something good", after: ", " },
    { before: "Ready for a quieter ", highlight: "focus", after: ", " },
    { before: "A little evening ", highlight: "inspiration", after: ", " },
    { before: "Let's make space for ", highlight: "what matters", after: ", " },
    { before: "Time to bring an idea ", highlight: "together", after: ", " },
    { before: "What's one thing worth ", highlight: "finishing", after: ", " },
    { before: "Let's keep it ", highlight: "simple tonight", after: ", " },
    { before: "A calm moment for ", highlight: "clear thinking", after: ", " },
    { before: "Let's close a few ", highlight: "open loops", after: ", " },
    { before: "Your next idea can start ", highlight: "right here", after: ", " },
    { before: "Ready to make a little ", highlight: "progress", after: ", " },
    { before: "Let's turn the noise down and ", highlight: "focus", after: ", " },
    { before: "A good evening for ", highlight: "good ideas", after: ", " },
    { before: "Let's get tomorrow one step ", highlight: "ahead", after: ", " },
    { before: "Small steps still ", highlight: "move things", after: ", " },
    { before: "What would make tonight ", highlight: "worthwhile", after: ", " },
    { before: "A thoughtful finish to the ", highlight: "day", after: ", " },
    { before: "Let's make this a ", highlight: "good use of time", after: ", " },
    { before: "Whenever you're ready, ", highlight: "I'm here", after: ", " },
  ],
  lateNight: [
    { before: "Still going? Let's keep it ", highlight: "clear", after: ", " },
    { before: "A quiet hour for ", highlight: "big ideas", after: ", " },
    { before: "Late-night ", highlight: "focus", after: ", " },
    { before: "Let's keep tonight ", highlight: "light and useful", after: ", " },
    { before: "One calm step at a ", highlight: "time", after: ", " },
    { before: "A little room for ", highlight: "curiosity", after: ", " },
    { before: "Let's untangle that ", highlight: "idea", after: ", " },
    { before: "Quiet hours, ", highlight: "clear thinking", after: ", " },
    { before: "Ready to sketch out a ", highlight: "plan", after: ", " },
    { before: "Let's make the next move ", highlight: "simple", after: ", " },
    { before: "A good time to ", highlight: "think things through", after: ", " },
    { before: "Still room for one ", highlight: "small win", after: ", " },
    { before: "Let's turn the late-night spark into ", highlight: "something real", after: ", " },
    { before: "No rush. Just ", highlight: "steady progress", after: ", " },
    { before: "A quiet space to ", highlight: "create", after: ", " },
    { before: "Let's leave the busy bits ", highlight: "behind", after: ", " },
    { before: "One last idea to ", highlight: "explore", after: ", " },
    { before: "Let's make tomorrow a little ", highlight: "easier", after: ", " },
    { before: "A moment for ", highlight: "what's next", after: ", " },
    { before: "Whenever you're ready for a ", highlight: "fresh thought", after: ", " },
  ],
};

function welcomeDaypart(hour: number): WelcomeDaypart {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 14) return "midday";
  if (hour >= 14 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "night";
  return "lateNight";
}

function chooseWelcomeGreeting(previousKey?: string): { greeting: WelcomeGreeting; key: string } {
  const part = welcomeDaypart(new Date().getHours());
  const options = WELCOME_GREETINGS[part];
  const candidates = options.map((greeting, index) => ({ greeting, key: part + "-" + index }))
    .filter((candidate) => candidate.key !== previousKey);
  return candidates[Math.floor(Math.random() * candidates.length)] ?? { greeting: options[0]!, key: part + "-0" };
}

const EASE = "cubic-bezier(.2,.8,.3,1)";
const SHELL_EASE = "cubic-bezier(.32,.72,0,1)";
/** Manage/Settings morph: one duration and one gently springy curve for the bar, the greeting and the sheet, so they move as a single object. */
const MORPH_MS = 460;
const MORPH_EASE = "linear(0, 0.041, 0.14, 0.271, 0.412, 0.55, 0.676, 0.783, 0.87, 0.937, 0.987, 1.02, 1.041, 1.051, 1.054, 1.052, 1.047, 1.04, 1.032, 1.025, 1.018, 1.012, 1.007, 1.003, 1.001, 0.999, 0.998, 0.997, 0.997, 0.997, 0.997, 0.998, 0.998, 0.999, 0.999, 0.999, 1)";
/** The docked sidebar's slide, and the stillness kept on either side of Manage/Settings. */
const SIDEBAR_SLIDE_MS = 320;
const SEQUENCE_PAUSE_MS = 500;
/** Manage/Settings collapsing back to the composer: the 0.7s hold plus the longest grow-back (0.95s). */
const MORPH_COLLAPSE_MS = 520;
/** The docked sidebar slides back while the shell is settling its last stretch, not after a further pause. */
const SIDEBAR_RETURN_MS = 300;

/**
 * The Composer artboard's two easings, exported so other Clyra surfaces move
 * the same way as chat rather than inventing their own curves. `COMPOSER_EASE`
 * is the bar/control curve; `COMPOSER_SHELL_EASE` is the slower shell curve
 * used for panel growth and reply entrances.
 */
export const COMPOSER_EASE = EASE;
export const COMPOSER_SHELL_EASE = SHELL_EASE;

function px(n: number) {
  return `${n}px`;
}

export function chatBubbleStyle(role: "user" | "assistant"): CSSProperties {
  if (role === "user") {
    // Matches the artboard's t.rowStyle exactly — only the user row itself
    // is animated (clyraBubbleIn); the bubble inside just sits still.
    return {
      display: "flex",
      justifyContent: "flex-end",
      width: "100%",
      animation: "clyraBubbleIn 1.15s cubic-bezier(.16,.86,.2,1) both",
    };
  }
  // The artboard's reply row is a PLAIN, un-animated flex row — the
  // animation (clyraReplyIn) lives only on the inner reply content div
  // (see assistantBubbleInnerStyle usage in App.tsx). Animating both here
  // and there doubles the motion, which is exactly what looked "off".
  return {
    display: "flex",
    justifyContent: "flex-start",
    width: "100%",
  };
}

export const userBubbleInnerStyle: CSSProperties = {
  maxWidth: "72%",
  padding: "11px 16px",
  borderRadius: 20,
  background: "rgba(16,18,24,0.055)",
  color: "#15171C",
  fontSize: 14.5,
  lineHeight: 1.5,
  letterSpacing: "-0.01em",
  // Matches the reference artboard's bubbleStyle exactly (`text-wrap:pretty`).
  textWrap: "pretty" as CSSProperties["textWrap"],
};

export const assistantBubbleInnerStyle: CSSProperties = {
  maxWidth: "78%",
  padding: "2px 4px",
  fontSize: 16,
  lineHeight: 1.7,
  letterSpacing: "-0.01em",
  color: "#15171C",
};

/**
 * The small, transportable centre of the Clyra Chat composer.  Surfaces such
 * as Cowork use this rather than redrawing a message input: it keeps the same
 * resize behaviour, motion curve, keyboard contract and focus treatment as
 * the full Clyra Chat shell without importing the shell's own sidebar.
 */
export interface ClyraChatComposerBarProps {
  text: string;
  onTextChange: (text: string) => void;
  onSubmit: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  placeholder?: string;
  disabled?: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  leading?: ReactNode;
  popover?: ReactNode;
}

export function ClyraChatComposerBar({
  text,
  onTextChange,
  onSubmit,
  onKeyDown,
  onFocus,
  onBlur,
  placeholder = "Message Clyra",
  disabled = false,
  textareaRef,
  leading,
  popover,
}: ClyraChatComposerBarProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const ref = textareaRef || internalRef;
  const reduceMotion = useReducedMotion();
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(136, Math.max(24, textarea.scrollHeight))}px`;
  }, [ref, text]);
  return (
    <div className="cc-shared-composer-wrap">
      {popover}
      <motion.div
        className="cc-shared-composer"
        layout
        transition={
          reduceMotion
            ? { duration: 0 }
            : { duration: 0.2, ease: [0.2, 0.8, 0.3, 1] }
        }
      >
        {leading}
        <textarea
          ref={ref}
          rows={1}
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(event) => onTextChange(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onBlur={onBlur}
        />
        <button
          type="button"
          className="cc-shared-composer-send"
          aria-label="Send message"
          disabled={disabled || !text.trim()}
          onClick={onSubmit}
        >
          <ArrowUp size={15} strokeWidth={2.2} />
        </button>
      </motion.div>
    </div>
  );
}

export default function ClyraComposerShell(props: ClyraComposerShellProps) {
  const {
    userName,
    accentColor = "#1E6FFF",
    text,
    onTextChange,
    onKeyDown,
    onSend,
    transcriptOverlay,
    dockAbove,
    isResponding = false,
    onStop,
    onStartVoiceCall,
    canSend = Boolean(text.trim()),
    textareaRef,
    placeholder = "Message Clyra",
    sent,
    temp,
    onToggleTemp,
    efforts,
    currentEffort,
    sources,
    activeSourceIds,
    onToggleSource,
    paletteOpen,
    paletteItems,
    paletteQuery,
    paletteActiveIndex = -1,
    onPaletteHoverIndex,
    selections = [],
    inlineCommand = null,
    onCaretChange,
    suggestions = [],
    welcomeActivity = null,
    files,
    onPickFiles,
    fileInputRef,
    onFilesSelected,
    dictation,
    sidebarOpen,
    historyPanel = true,
    introReady = true,
    onToggleSidebar,
    onMorphChange,
    onOpenSettings,
    settingsSheet,
    chats,
    onNewChat,
    onOpenChat,
    onRenameChat,
    onDeleteChat,
    sideQuery,
    onSideQueryChange,
    usage,
    connections,
    transcript,
    transcriptContainerId,
    transcriptContainerRef,
  } = props;
  const reduceMotion = useReducedMotion();

  // The welcome orb's face is registered so App-level controls (the workspace
  // tab switcher hover, the composer focus) can drive its gaze from anywhere.
  const orbFaceRef = useRef<HomeFaceHandle | null>(null);
  useEffect(() => {
    registerHomeFace(orbFaceRef.current);
    return () => registerHomeFace(null);
  }, []);

  // Plays once, the first time the shell ever paints: the welcome heading,
  // composer bar and source dock rise/fade in with a short stagger instead of
  // snapping straight to their resting state. Stays true for the life of the
  // component afterward, so it never replays when `sent`/`mg` later toggle
  // the welcome block back into view — that transition already has its own
  // choreography (see `backDelay` below).
  const [mounted, setMounted] = useState(false);
  const [welcomeGreeting, setWelcomeGreeting] = useState(() => chooseWelcomeGreeting());
  const previousSentRef = useRef(sent);
  useEffect(() => {
    const previousSent = previousSentRef.current;
    previousSentRef.current = sent;
    if (previousSent && !sent) {
      setWelcomeGreeting((current) => chooseWelcomeGreeting(current.key));
    }
  }, [sent]);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const entrance = (delay: number, distance = 10): CSSProperties =>
    reduceMotion
      ? {}
      : {
          opacity: mounted ? 1 : 0,
          transform: `translateY(${mounted ? 0 : distance}px)`,
          transition: `opacity .6s ${SHELL_EASE} ${delay}s, transform .6s ${SHELL_EASE} ${delay}s`,
        };

  // Microphone intent: a tap toggles recording, a press-and-hold records until release.
  // A press that starts recording sets micIgnoreClickRef so its own click cannot stop it.
  const micPressRef = useRef<{ downAt: number; startedHere: boolean } | null>(null);
  const micIgnoreClickRef = useRef(false);
  const dictationPhase = dictation.phase;
  const dictationBusy = dictationPhase === "starting" || dictationPhase === "listening" || dictationPhase === "transcribing";

  useEffect(() => {
    if (!isDictationSessionOpen(dictationPhase)) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") dictation.onCancel?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // dictation.onCancel is recreated each render; the phase alone scopes the listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dictationPhase]);

  const onMicPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const startsRecording = canStartDictation(dictationPhase);
    micPressRef.current = { downAt: performance.now(), startedHere: startsRecording };
    micIgnoreClickRef.current = startsRecording;
    if (startsRecording) dictation.onStart();
  };

  const endMicPress = (fromPointerLeave: boolean) => {
    const press = micPressRef.current;
    micPressRef.current = null;
    if (!press?.startedHere) return;
    if (isDictationHold(press.downAt, performance.now())) {
      dictation.onStop();
      // Leaving the button means no click follows, so the guard must not linger.
      if (fromPointerLeave) micIgnoreClickRef.current = false;
    }
  };

  const onMicClick = () => {
    if (micIgnoreClickRef.current) {
      micIgnoreClickRef.current = false;
      return;
    }
    // Keyboard activation (Enter/Space) and the second tap of a tap-to-toggle.
    if (dictationPhase === "listening") dictation.onStop();
    else if (dictationPhase === "starting") dictation.onCancel?.();
    else if (canStartDictation(dictationPhase)) dictation.onStart();
  };

  const [effortMenuOpen, setEffortMenuOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  // Settings morphs the composer exactly like Manage: the bar grows to fit
  // the sheet, the compose face slides out, and the sheet slides in.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Mirrors the artboard's `collapsing` state: for 2s after Manage/Settings
  // closes, the surrounding content's grow-back transitions (welcome text,
  // transcript, stage padding) carry a .7s delay so the composer bar finishes
  // shrinking FIRST, then everything else reflows into the freed space —
  // matches the artboard's `closeManage()` sequencing exactly instead of
  // animating both at once.
  const [collapsing, setCollapsing] = useState(false);
  const collapseTimerRef = useRef<number | null>(null);
  const [connectionsStep, setConnectionsStep] = useState<null | "detail">(null);
  const [hoverPill, setHoverPill] = useState<string | null>(null);
  const [hoverChatId, setHoverChatId] = useState<string | null>(null);
  const [editChatId, setEditChatId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [tempNote, setTempNote] = useState(false);
  // Keep the home pill mounted just long enough to play its reference exit,
  // but never leave a visually hidden control in the keyboard tab order.
  const [tempPillMounted, setTempPillMounted] = useState(temp);
  const hasMountedTempToggleRef = useRef(false);
  const [headroom, setHeadroom] = useState(260);
  const barRef = useRef<HTMLDivElement | null>(null);
  const composerRootRef = useRef<HTMLDivElement | null>(null);

  const effortMenuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        effortMenuOpen &&
        effortMenuRef.current &&
        !effortMenuRef.current.contains(e.target as Node)
      ) {
        setEffortMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [effortMenuOpen]);

  useEffect(() => {
    // Re-measured when the window or the composer's surroundings resize (no polling timer); skipped while the
    // app is scaled down inside Task View, where on-screen positions are not the app's own.
    const measure = () => {
      const bar = barRef.current;
      if (!bar || bar.closest(".clyra-task-view--open")) return;
      const r = bar.getBoundingClientRect();
      if (!r.height) return;
      const above = Math.round(r.top - 16);
      if (Math.abs(above - headroom) > 2) setHeadroom(above);
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = new ResizeObserver(measure);
    const host = barRef.current?.offsetParent ?? barRef.current?.parentElement;
    if (host) observer.observe(host);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
    // Also re-measured when the palette opens, since that is the only time the headroom is read.
  }, [headroom, paletteOpen]);

  useEffect(() => {
    // Mirror the Composer artboard: either direction briefly confirms the
    // privacy state ("Temporary" when on, "Saved" when it is turned off).
    // Suppress the initial render so a new chat never announces itself.
    if (!hasMountedTempToggleRef.current) {
      hasMountedTempToggleRef.current = true;
      return;
    }
    setTempNote(true);
    const t = window.setTimeout(() => setTempNote(false), 2800);
    return () => window.clearTimeout(t);
  }, [temp]);

  useEffect(() => {
    if (temp) {
      setTempPillMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setTempPillMounted(false), 500);
    return () => window.clearTimeout(timer);
  }, [temp]);

  const chosenSources = useMemo(
    () => sources.filter((s) => activeSourceIds.includes(s.id)),
    [sources, activeSourceIds],
  );
  const shownPills = chosenSources.slice(0, 3);
  const overflowCount = chosenSources.length - shownPills.length;

  const currentEffortOption =
    efforts.find((e) => e.value === currentEffort) ?? efforts[0];
  const mg = manageOpen;
  const st = settingsOpen;
  const morphOpen = mg || st;
  const dt = connectionsStep === "detail";
  const webOff = !connections.webSearchEnabled;
  // Notify the app shell so it can clear the surrounding chrome (docked
  // sidebar, workspace tab switcher) while a sheet is open and bring it back
  // when the sheet closes.
  // Sidebar choreography around Manage/Settings, one beat at a time:
  //   open : the sidebar slides away -> it is fully closed -> 0.5s of stillness -> the sheet morph begins
  //   close: the sheet morph is finishing its collapse -> the sidebar slides back in (SIDEBAR_RETURN_MS, no extra pause)
  // `sidebarHold` is what the app shell reads: true from the click until the sidebar may return.
  const [sidebarHold, setSidebarHold] = useState(false);
  const sequenceTimerRef = useRef<number | null>(null);
  const clearSequence = () => {
    if (sequenceTimerRef.current != null) window.clearTimeout(sequenceTimerRef.current);
    sequenceTimerRef.current = null;
  };
  useEffect(() => () => clearSequence(), []);
  useEffect(() => {
    onMorphChange?.(sidebarHold || morphOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebarHold, morphOpen]);
  // Matches the artboard's step==="connected" height (384) exactly — the
  // real detail view (email + scope rows) is the same shape as that step.
  const selectionRows = selections.length;
  const mirrorRef = useRef<HTMLDivElement>(null);
  // While Flow dictation covers the card, give it room for live words / edits (more when a selection header shows).
  // The composer keeps its normal size while Flow dictation covers it.
  // Settings gets a taller, wider bar: the sheet keeps its own natural size
  // and the composer grows to frame it.
  const barHeight = st
    ? Math.min(628, Math.max(430, Math.round(window.innerHeight * 0.8)))
    : dt
      ? 384
      : mg
        ? webOff
          ? 292
          : 226
        : 118 + (files.length ? 68 : 0) + selectionRows * 36;
  // Everything moves together on one curve: no staggered holds between the bar and its surroundings.
  const backDelay = "0s";

  /** Opens Manage or Settings. A docked sidebar leaves first; the morph waits for it to be fully gone, plus a beat. */
  const openMorph = (kind: "manage" | "settings") => {
    const apply = () => {
      setManageOpen(kind === "manage");
      setSettingsOpen(kind === "settings");
      setConnectionsStep(null);
    };
    // The sidebar stays where it is; the composer reshapes in place.
    clearSequence();
    apply();
  };

  const closeMorph = () => {
    clearSequence();
    setManageOpen(false);
    setSettingsOpen(false);
    setConnectionsStep(null);
    setCollapsing(true);
    if (collapseTimerRef.current != null)
      window.clearTimeout(collapseTimerRef.current);
    collapseTimerRef.current = window.setTimeout(
      () => setCollapsing(false),
      MORPH_COLLAPSE_MS,
    );
  };
  useEffect(() => {
    return () => {
      if (collapseTimerRef.current != null)
        window.clearTimeout(collapseTimerRef.current);
    };
  }, []);

  // Manage/detail panels are mounted only while visible (rather than always
  // mounted + opacity-toggled): this environment's compositor reliably fails
  // to paint an always-mounted, position:absolute sibling whose opacity
  // transitions after a long delay inside a border-radius+overflow:hidden
  // parent that's also animating height — a real, reproducible blank-panel
  // bug, not just a timing illusion. Conditional mounting sidesteps it
  // entirely. To still get the artboard's "fade out → expand → fade in"
  // sequence: on open, wait for the compose face's fade-out + the bar's full
  // grow (which itself only STARTS after a .7s delay, then takes another
  // .7s — see the barStyle height transition below) before mounting the new
  // panel; on close, play a brief fade-out animation before unmounting.
  // The artboard's own `faceDelay` for content fading in while `mg` is true
  // is .95s (not the .7s it is while closing) — that governs BOTH "opening
  // from compose" and "switching manage <-> detail", since `mg` stays true
  // across that sub-switch too and the bar's height transition carries the
  // same .7s delay every time it moves while mg is true. So both cases use
  // the same 950ms mount delay here, not a quick one for the sub-switch.
  type PanelKind = "manage" | "detail" | "settings" | null;
  const targetPanel: PanelKind = dt ? "detail" : st ? "settings" : mg ? "manage" : null;
  const [mountedPanel, setMountedPanel] = useState<PanelKind>(null);
  const [exitingPanel, setExitingPanel] = useState<PanelKind>(null);
  const panelTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (panelTimerRef.current != null)
      window.clearTimeout(panelTimerRef.current);
    if (targetPanel === mountedPanel) {
      setExitingPanel(null);
      return;
    }
    if (targetPanel) {
      if (mountedPanel) setExitingPanel(mountedPanel);
      panelTimerRef.current = window.setTimeout(() => {
        setMountedPanel(targetPanel);
        setExitingPanel(null);
      }, 240);
    } else {
      setExitingPanel(mountedPanel);
      panelTimerRef.current = window.setTimeout(() => {
        setMountedPanel(null);
        setExitingPanel(null);
      }, 200);
    }
    return () => {
      if (panelTimerRef.current != null)
        window.clearTimeout(panelTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetPanel]);

  // Cross-fading "faces" — exact match to the artboard's face()/slide()
  // helpers. All three panels (compose/manage/detail) stay mounted; only
  // opacity, transform and visibility change. Sequence when opening:
  // current face fades out immediately (.2s/.18s, no delay) while the bar
  // starts growing (.7s) in parallel, then the incoming face fades in
  // (faceDelay) once the bar has finished growing — one surface morphing
  // rather than a hard cut. (The earlier "blank panel" bug was NOT this
  // timing — it was ConnectionsPanel/ConnectionsDetail's own root being
  // double-wrapped with duplicate absolute-position + padding, clipping
  // the rows out of view. That's fixed at the call sites below, so the
  // original artboard timing is restored here unaltered.)
  // On close the compose face waits for the bar to finish shrinking (the same
  // .7s pause + .7s move as the grow) before fading back in, so collapse is
  // the mirror of the open rather than a quick fade.
  const faceDelay = morphOpen ? ".08s" : ".16s";
  const faceStyle = (
    on: boolean,
    y: number,
    hidden?: boolean,
  ): CSSProperties => ({
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    display: "flex",
    flexDirection: "column",
    opacity: on ? 1 : 0,
    transform: `translateY(${on ? 0 : y}px) scale(${on ? 1 : 0.985})`,
    visibility: on ? "visible" : "hidden",
    height: on ? "auto" : 0,
    overflow: on ? (hidden ? "hidden" : "visible") : "hidden",
    pointerEvents: on ? "auto" : "none",
    willChange: "opacity, transform",
    transition: `opacity ${on ? `.26s ease ${faceDelay}` : ".14s ease"}, transform .34s ${SHELL_EASE}, height 0s linear ${on ? "0s" : ".18s"}`,
  });
  const slideStyle = (on: boolean, x: number): CSSProperties => ({
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    display: "flex",
    flexDirection: "column",
    opacity: on ? 1 : 0,
    transform: `translateX(${on ? 0 : x}px)`,
    visibility: on ? "visible" : "hidden",
    height: on ? "auto" : 0,
    overflow: "hidden",
    pointerEvents: on ? "auto" : "none",
    willChange: "opacity, transform",
    transition: `opacity ${on ? `.26s ease ${faceDelay}` : ".14s ease"}, transform .34s ${SHELL_EASE}, height 0s linear ${on ? "0s" : ".18s"}`,
  });

  const dockRef = useRef<HTMLDivElement | null>(null);
  const dockRaf = useRef<number | null>(null);
  const handleDockMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const dockEl = dockRef.current;
    const clientX = e.clientX;
    if (dockRaf.current != null) return;
    dockRaf.current = requestAnimationFrame(() => {
      dockRaf.current = null;
      if (!dockEl) return;
      const kids = dockEl.querySelectorAll<HTMLElement>("[data-dock]");
      kids.forEach((kid) => {
        const r = kid.getBoundingClientRect();
        const t = Math.max(
          0,
          1 - Math.abs(clientX - (r.left + r.width / 2)) / 118,
        );
        const eased = t * t * (3 - 2 * t);
        kid.style.transform = `translateY(${(-7 * eased).toFixed(2)}px) scale(${(1 + 0.46 * eased).toFixed(3)})`;
      });
    });
  };
  const handleDockLeave = () => {
    const kids = dockRef.current?.querySelectorAll<HTMLElement>("[data-dock]");
    kids?.forEach((kid) => {
      kid.style.transform = "translateY(0px) scale(1)";
    });
  };

  const N = 46;
  const wave = useMemo(
    () =>
      Array.from({ length: N }, (_, i) => {
        const t = i / (N - 1);
        const env = Math.pow(Math.sin(Math.PI * t), 0.7);
        const detail = 0.5 + 0.5 * Math.sin(i * 0.9) * Math.sin(i * 0.31 + 1.1);
        const h = 4 + 28 * env * (0.42 + 0.58 * detail);
        return { h, t, env };
      }),
    [],
  );

  const commitRename = (id: string) => {
    const t = editDraft.trim();
    if (t) onRenameChat(id, t);
    setEditChatId(null);
  };

  const groupLabels: ComposerChatRow["group"][] = [
    "Today",
    "Previous 7 days",
    "Earlier",
  ];
  // On wide windows the chat list is a persistent column; on narrow ones it floats over the content.
  const [wideLayout, setWideLayout] = useState(() => (typeof window === "undefined" ? true : window.matchMedia("(min-width: 960px)").matches));
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 960px)");
    const onChange = () => setWideLayout(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const dockSidebar = historyPanel && sidebarOpen && wideLayout;
  // Intro choreography: everything reveals on one shared beat — the welcome
  // content fades in while the sidebar slides in from the left at the same
  // time. Once done, this stays true forever so normal toggles keep their
  // usual behavior.
  const [sidebarIntro, setSidebarIntro] = useState(reduceMotion);
  useEffect(() => {
    if (!introReady) return undefined;
    if (reduceMotion) { setSidebarIntro(true); return undefined; }
    const raf = requestAnimationFrame(() => setSidebarIntro(true));
    return () => cancelAnimationFrame(raf);
  }, [reduceMotion, introReady]);
  const sidebarShown = sidebarOpen && sidebarIntro;
  const filteredChats = useMemo(() => {
    const q = sideQuery.trim().toLowerCase();
    return chats.filter((c) => !q || c.title.toLowerCase().includes(q));
  }, [chats, sideQuery]);

  return (
    <div
      ref={composerRootRef}
      className="clyra-composer-shell"
      data-chat-state={sent ? "conversation" : "welcome"}
      style={{
        position: "relative",
        height: "100%",
        width: "100%",
        display: "flex",
        alignItems: "stretch",
        justifyContent: "center",
        boxSizing: "border-box",
        // Treat the history as an application rail, not a floating card. The
        // conversation therefore centres in the remaining workspace, as it
        // does in a focused chat app, rather than shifting away from both
        // edges when the rail is open.
        paddingLeft: dockSidebar && sidebarIntro ? 272 : 0,
        paddingRight: 0,
        ["--clyra-shell-pad" as string]: "0px",
        transition: `padding-left ${SIDEBAR_SLIDE_MS}ms ${SHELL_EASE}`,
        // Pure white: the welcome reads as one clean canvas. The header blur
        // and the composer's own shadow carry the depth instead of a grey wash.
        background: "#FFFFFF",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', system-ui, sans-serif",
        WebkitFontSmoothing: "antialiased",
        overflow: "hidden",
      }}
    >
      {/* Sidebar toggle */}
      <button
        type="button"
        onClick={onToggleSidebar}
        title="Chat history"
        className="clyra-welcome-corner"
        style={{
          position: "absolute",
          top: 1,
          left: 18,
          zIndex: 48,
          display: historyPanel ? "flex" : "none",
          alignItems: "center",
          justifyContent: "center",
          width: 38,
          height: 38,
          borderRadius: 999,
          border: "none",
          cursor: "pointer",
          color: "#5C6069",
          opacity: sidebarOpen ? 0 : 1,
          transform: sidebarOpen ? "translateX(-10px)" : "translateX(0)",
          pointerEvents: sidebarOpen ? "none" : "auto",
          transition: `background .22s cubic-bezier(.22,1,.36,1), opacity .3s ease, transform .5s ${SHELL_EASE}`,
        }}
      >
        <svg
          key={sidebarOpen ? "open" : "closed"}
          style={{
            animation: "clyraTempTick .46s cubic-bezier(.32,.72,0,1) both",
          }}
          width={17}
          height={17}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path
            d={
              sidebarOpen
                ? "M15 6l-6 6 6 6"
                : "M3.5 6.5h17M3.5 12h17M3.5 17.5h11"
            }
          />
        </svg>
      </button>

      {/* Temporary chat toggle (top-right) */}
      <button
        type="button"
        onClick={onToggleTemp}
        title={temp ? "Temporary chat on" : "Start a temporary chat"}
        className="clyra-composer-temp-toggle"
        style={{
          // This is deliberately viewport-anchored, like the Composer
          // reference: it never rides with the transcript or the composer.
          position: "fixed",
          top: 1,
          right: 18,
          zIndex: 48,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 38,
          height: 38,
          borderRadius: 999,
          border: "none",
          cursor: "pointer",
          color: temp ? "#15171C" : "#5C6069",
          // No inline background: the grey hover chip lives in index.css
          // (.clyra-composer-temp-toggle:hover) so it matches the sidebar
          // toggle and the workspace tab switcher exactly.
          // Same one-beat entrance as the rest of the home screen: a gentle
          // fade + settle, no stagger. Clears away while a sheet is open.
          opacity: reduceMotion || mounted ? (morphOpen ? 0 : 1) : 0,
          pointerEvents: morphOpen ? "none" : "auto",
          transform: reduceMotion || mounted ? "none" : "translateY(-8px)",
          transition: `opacity .6s ${SHELL_EASE}, transform .6s ${SHELL_EASE}, background .22s cubic-bezier(.22,1,.36,1), color .22s ease`,
        }}
      >
        <svg
          key={temp ? "temporary-on" : "temporary-off"}
          style={{
            animation: "clyraTempTick .5s cubic-bezier(.32,.72,0,1) both",
          }}
          width={17}
          height={17}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20.6 11.2a8.7 8.7 0 1 1-7.9-8.6" />
          <path d="M12 7.6V12l3.1 1.9" opacity={0.55} />
          <path d="M18.4 3.6 21.8 7" opacity={0.9} />
        </svg>
      </button>

      <div
        onClick={onToggleSidebar}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 44,
          display: historyPanel && !wideLayout ? "block" : "none",
          background: "transparent",
          pointerEvents: sidebarOpen ? "auto" : "none",
        }}
      />

      {/* Sidebar panel */}
      <aside
        className="clyra-composer-shell__sidebar"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          bottom: 0,
          zIndex: 46,
          display: historyPanel ? "flex" : "none",
          flexDirection: "column",
          width: 272,
          borderRadius: 0,
          background: "#F9F9F9",
          overflow: "hidden",
          boxShadow: "inset -1px 0 0 rgba(16,18,24,0.07)",
          visibility: sidebarShown ? "visible" : "hidden",
          transform: `translateX(${sidebarShown ? 0 : -272}px)`,
          opacity: sidebarShown ? 1 : 0,
          pointerEvents: sidebarShown ? "auto" : "none",
          willChange: "transform",
          transition: `visibility 0s linear ${sidebarShown ? "0s" : `${SIDEBAR_SLIDE_MS}ms`}, transform ${SIDEBAR_SLIDE_MS}ms ${SHELL_EASE}, opacity ${sidebarShown ? SIDEBAR_SLIDE_MS * 0.6 : SIDEBAR_SLIDE_MS * 0.9}ms ease`,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "18px 14px 10px 18px",
          }}
        >
          <span
            style={{
              flex: 1,
              fontSize: 13.5,
              fontWeight: 600,
              letterSpacing: "-0.011em",
              color: "#15171C",
            }}
          >
            Chats
          </span>
          <button
            type="button"
            onClick={onToggleSidebar}
            title="Hide"
            className="clyra-icon-ghost"
            style={iconGhostButtonStyle(30)}
          >
            <svg
              width={14}
              height={14}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.1}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 1,
            padding: "0 10px 10px",
          }}
        >
          <button
            type="button"
            onClick={onNewChat}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              width: "100%",
              height: 36,
              padding: "0 11px",
              borderRadius: 12,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: 13,
              fontWeight: 500,
              letterSpacing: "-0.008em",
              color: "#15171C",
              transition: "background .32s cubic-bezier(.16,1,.3,1)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "rgba(16,18,24,0.03)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
            }}
          >
            <svg
              width={15}
              height={15}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            New chat
          </button>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              height: 36,
              padding: "0 11px",
              borderRadius: 12,
              background: "transparent",
              cursor: "text",
              transition: "background .32s cubic-bezier(.16,1,.3,1), box-shadow .32s cubic-bezier(.16,1,.3,1)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "rgba(16,18,24,0.03)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
            }}
          >
            <svg
              width={15}
              height={15}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              style={{ color: "#7A7E87", flexShrink: 0 }}
            >
              <circle cx={11} cy={11} r={6.6} />
              <path d="M16 16l4 4" />
            </svg>
            <input
              type="text"
              placeholder="Search chats"
              value={sideQuery}
              onChange={(e) => onSideQueryChange(e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                border: "none",
                background: "transparent",
                outline: "none",
                fontFamily: "inherit",
                fontSize: 13,
                letterSpacing: "-0.008em",
                color: "#15171C",
              }}
            />
          </label>
        </div>
        <div
          className="clyra-composer-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            overscrollBehavior: "contain",
            padding: "0 6px 12px 8px",
          }}
        >
          {sideQuery.trim() && filteredChats.length === 0 ? (
            <span
              style={{
                display: "block",
                padding: "14px 10px",
                fontSize: 12.5,
                color: "#63676F",
              }}
            >
              No chats match that search.
            </span>
          ) : null}
          {groupLabels.map((label) => {
            const items = filteredChats.filter((c) => c.group === label);
            if (!items.length) return null;
            return (
              <div
                key={label}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  marginBottom: 4,
                }}
              >
                <span
                  style={{
                    display: "block",
                    padding: "10px 10px 5px",
                    fontSize: 10,
                    fontWeight: 600,
                    letterSpacing: "0.06em",
                    textTransform: "uppercase",
                    color: "#5F636B",
                  }}
                >
                  {label}
                </span>
                {items.map((c) => {
                  const hov = hoverChatId === c.id;
                  const editing = editChatId === c.id;
                  return (
                    <div
                      key={c.id}
                      onMouseEnter={() => setHoverChatId(c.id)}
                      onMouseLeave={() =>
                        setHoverChatId((v) => (v === c.id ? null : v))
                      }
                      onClick={() => !editing && onOpenChat(c.id)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        width: "100%",
                        boxSizing: "border-box",
                        minWidth: 0,
                        padding: "9px 6px 9px 10px",
                        borderRadius: 13,
                        background: hov
                          ? "rgba(16,18,24,0.03)"
                          : "transparent",
                        cursor: "pointer",
                        transition: `background .32s cubic-bezier(.16,1,.3,1)`,
                      }}
                    >
                      {editing ? (
                        <input
                          autoFocus
                          type="text"
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitRename(c.id);
                            }
                            if (e.key === "Escape") setEditChatId(null);
                          }}
                          onBlur={() => commitRename(c.id)}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: 26,
                            padding: "0 8px",
                            border: "none",
                            borderRadius: 8,
                            background: "#FFFFFF",
                            outline: "none",
                            boxShadow:
                              "inset 0 0 0 1.5px rgba(30,111,255,0.55)",
                            fontFamily: "inherit",
                            fontSize: 13,
                            fontWeight: 500,
                            color: "#15171C",
                          }}
                        />
                      ) : (
                        <span
                          style={{
                            flex: 1,
                            minWidth: 0,
                            textAlign: "left",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            fontSize: 13,
                            fontWeight: 500,
                            letterSpacing: "-0.008em",
                            color: "#15171C",
                          }}
                        >
                          {c.title}
                        </span>
                      )}
                      {c.running && !editing ? <span className="clyra-chat-spinner" role="status" aria-label="Working" title="Working" /> : null}
                      <span
                        style={{
                          position: "relative",
                          flexShrink: 0,
                          width: 58,
                          height: 26,
                        }}
                      >
                        <span
                          style={{
                            position: "absolute",
                            right: 0,
                            top: "50%",
                            transform: `translateY(-50%) translateX(${hov || editing ? -4 : 0}px)`,
                            fontSize: 10.5,
                            color: "#63676F",
                            whiteSpace: "nowrap",
                            opacity: hov || editing ? 0 : 1,
                            transition:
                              "opacity .24s cubic-bezier(.16,1,.3,1), transform .24s cubic-bezier(.16,1,.3,1)",
                          }}
                        >
                          {c.when}
                        </span>
                        <span
                          style={{
                            position: "absolute",
                            right: 0,
                            top: "50%",
                            display: "flex",
                            alignItems: "center",
                            gap: 2,
                            transform: `translateY(-50%) translateX(${hov && !editing ? 0 : 8}px)`,
                            opacity: hov && !editing ? 1 : 0,
                            pointerEvents: hov && !editing ? "auto" : "none",
                            transition:
                              "opacity .26s cubic-bezier(.16,1,.3,1), transform .4s cubic-bezier(.16,1,.3,1)",
                          }}
                        >
                          <button
                            type="button"
                            title="Rename"
                            className="clyra-icon-ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditChatId(c.id);
                              setEditDraft(c.title);
                            }}
                            style={iconGhostButtonStyle(26)}
                          >
                            <svg
                              width={13}
                              height={13}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={1.55}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M4 20h4.2L20 8.2a2.1 2.1 0 0 0 0-3l-1.2-1.2a2.1 2.1 0 0 0-3 0L4 15.8z" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            title="Delete"
                            className="clyra-icon-ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteChat(c.id);
                            }}
                            style={iconGhostButtonStyle(26)}
                          >
                            <svg
                              width={13}
                              height={13}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={1.55}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M4.6 7.2h14.8M9.8 4.4h4.4a1 1 0 0 1 1 1v1.8H8.8V5.4a1 1 0 0 1 1-1z" />
                              <path d="M6.9 7.2l.8 11.5a1.6 1.6 0 0 0 1.6 1.5h5.4a1.6 1.6 0 0 0 1.6-1.5l.8-11.5" />
                            </svg>
                          </button>
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        {usage ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              padding: "14px 16px 12px",
              margin: "0 4px",
              borderTop: "1px solid rgba(16,18,24,0.05)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <span
                style={{ fontSize: 11.5, fontWeight: 500, color: "#15171C" }}
              >
                {usage.count}
              </span>
              <span style={{ fontSize: 11, color: "#63676F" }}>
                {usage.label}
              </span>
            </div>
            <span
              style={{
                display: "block",
                width: "100%",
                height: 3,
                borderRadius: 999,
                background: "rgba(16,18,24,0.07)",
                overflow: "hidden",
              }}
            >
              <span
                style={{
                  display: "block",
                  height: "100%",
                  width: `${Math.round(usage.pct * 100)}%`,
                  borderRadius: 999,
                  background: "rgba(16,18,24,0.42)",
                  transition: "width 1s cubic-bezier(.32,.72,0,1) .16s",
                }}
              />
            </span>
          </div>
        ) : null}
        <button
          type="button"
          className="clyra-composer-settings-button"
          onClick={() => {
            if (settingsSheet) {
              if (settingsOpen) closeMorph();
              else openMorph("settings");
            } else {
              onOpenSettings();
            }
          }}
          title="Open settings"
        >
          <span className="clyra-composer-settings-button__icon" aria-hidden>
            <svg
              width={15}
              height={15}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx={12} cy={12} r={3.1} />
              <path d="M19.3 13.5a1.7 1.7 0 0 0 .34 1.88l.06.06-2.2 2.2-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.55V19h-3.1v-.09a1.7 1.7 0 0 0-1.03-1.55 1.7 1.7 0 0 0-1.88.34l-.06.06-2.2-2.2.06-.06a1.7 1.7 0 0 0 .34-1.88 1.7 1.7 0 0 0-1.55-1.03H5v-3.1h.09a1.7 1.7 0 0 0 1.55-1.03 1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.2-2.2.06.06a1.7 1.7 0 0 0 1.88.34 1.7 1.7 0 0 0 1.03-1.55V5h3.1v.09a1.7 1.7 0 0 0 1.03 1.55 1.7 1.7 0 0 0 1.88-.34l.06-.06 2.2 2.2-.06.06a1.7 1.7 0 0 0-.34 1.88 1.7 1.7 0 0 0 1.55 1.03H19v3.1h-.09a1.7 1.7 0 0 0-1.55 1.03Z" />
            </svg>
          </span>
          <span>Settings</span>
          <svg
            className="clyra-composer-settings-button__arrow"
            width={13}
            height={13}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "8px 12px 12px",
          }}
        >
          <span
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 30,
              height: 30,
              borderRadius: 999,
              background: accentColor,
              color: "#FFFFFF",
              fontSize: 12,
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            {userName.charAt(0).toUpperCase()}
          </span>
          <span
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 1,
              flex: 1,
              minWidth: 0,
            }}
          >
            <span style={{ fontSize: 12.5, fontWeight: 500, color: "#15171C" }}>
              {userName}
            </span>
            <span style={{ fontSize: 11, color: "#63676F" }}>Clyra</span>
          </span>
        </div>
      </aside>

      {/* Temp-chat pill (top center, shown briefly) */}
      <div
        style={{
          position: "absolute",
          top: 20,
          left: "50%",
          zIndex: 47,
          display: "flex",
          justifyContent: "center",
          pointerEvents: "none",
          transform: `translate(-50%, ${sent && !morphOpen && tempNote ? 0 : -10}px)`,
          opacity: sent && !morphOpen && tempNote ? 1 : 0,
          transition:
            "opacity .45s ease, transform .55s cubic-bezier(.32,.72,0,1)",
        }}
      >
        <span
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            padding: "8px 15px 8px 13px",
            borderRadius: 999,
            background: "rgba(255,255,255,0.82)",
            backdropFilter: "blur(20px) saturate(180%)",
            WebkitBackdropFilter: "blur(20px) saturate(180%)",
            boxShadow:
              "0 8px 24px -12px rgba(16,18,24,0.28), inset 0 0 0 1px rgba(16,18,24,0.06)",
            fontSize: 12,
            fontWeight: 500,
            color: "#15171C",
            whiteSpace: "nowrap",
            transition: `width .42s ${SHELL_EASE}`,
          }}
        >
          <span
            key={temp ? "temporary-status" : "saved-status"}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 9,
              animation: "clyraSwap .42s ease both",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#63676F",
                flexShrink: 0,
              }}
            >
              {temp ? (
                <svg
                  width={13}
                  height={13}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20.6 11.2a8.7 8.7 0 1 1-7.9-8.6" />
                  <path d="M12 7.6V12l3.1 1.9" opacity={0.55} />
                  <path d="M18.4 3.6 21.8 7" />
                </svg>
              ) : (
                <svg
                  width={13}
                  height={13}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20 6.5 9.4 17.1l-5.4-5.4" />
                </svg>
              )}
            </span>
            {temp
              ? "Temporary — this chat won't be saved"
              : "Saved to your history"}
          </span>
        </span>
      </div>

      {/* Stage */}
      <div
        className="clyra-composer-shell__stage"
        style={{
          width: "100%",
          // The home composition is a centred 640px column. Once a
          // conversation starts, the stage widens to a comfortable reading
          // column instead of stretching edge-to-edge on wide windows.
          maxWidth: st ? 920 : sent && !morphOpen ? 820 : 640,
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: sent && !morphOpen ? 0 : 12,
          height: "100%",
          padding:
            sent && !morphOpen
              ? tempNote
                ? "76px 32px 24px"
                : "40px 32px 24px"
              : "0 32px",
          boxSizing: "border-box",
          justifyContent: sent && !morphOpen ? "flex-end" : "center",
          transition: `padding .42s ${SHELL_EASE} ${backDelay}, gap .42s ${SHELL_EASE} ${backDelay}`,
        }}
      >
        {/* The frame owns the transcript's layout box and is the containing
            block for overlays, so overlays stay pinned to the visible area
            instead of scrolling with the messages. */}
        <div
          className="clyra-composer-scroll-frame"
          style={{
            position: "relative",
            display: "flex",
            flexDirection: "column",
            width: "100%",
            flex: sent && !morphOpen ? "1 1 auto" : "0 0 auto",
            minHeight: 0,
            maxHeight: sent && !morphOpen ? "none" : 0,
            marginBottom: sent && !morphOpen ? 18 : 0,
            opacity: sent && !morphOpen ? 1 : 0,
            transition: `margin-bottom .36s ${SHELL_EASE} ${backDelay}, flex-grow .42s ${SHELL_EASE} ${backDelay}, opacity .22s ease ${backDelay}`,
          }}
        >
          <div
            id={transcriptContainerId}
            ref={transcriptContainerRef}
            className="clyra-composer-scroll"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 12,
              width: "100%",
              padding: "0 2px",
              overflowY: "auto",
              overflowX: "hidden",
              overscrollBehavior: "contain",
              flex: "1 1 auto",
              minHeight: 0,
              position: "relative",
            }}
          >
            {transcript}
          </div>
          {transcriptOverlay}
        </div>

        {!sent ? (
          <div
            className="clyra-composer-shell__welcome"
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              textAlign: "center",
              width: "100%",
              overflow: "hidden",
              padding: "0 8px",
              // Manage keeps the greeting (its panel is short). Settings is a
              // full sheet, so the welcome yields exactly like it does when a
              // conversation starts, then flows back on collapse.
              maxHeight: sent || morphOpen ? 0 : 440,
              marginBottom: sent || morphOpen ? 0 : 26,
              opacity: sent || morphOpen ? 0 : 1,
              transform: sent || morphOpen ? "translateY(-12px)" : "none",
              pointerEvents: sent || morphOpen ? "none" : "auto",
              transition: sent
                ? `max-height .62s ${SHELL_EASE}, margin-bottom .62s ${SHELL_EASE}, opacity .3s ease, transform .62s ${SHELL_EASE}`
                : `max-height ${MORPH_MS}ms ${SHELL_EASE}, margin-bottom ${MORPH_MS}ms ${SHELL_EASE}, opacity ${morphOpen ? ".16s" : ".28s"} ease ${morphOpen ? "0s" : ".08s"}, transform ${MORPH_MS}ms ${SHELL_EASE}`,
            }}
          >
            {/* Clyra's orb: the same living face the voice call uses. It is the
                shared element the call flies out of / back into (see orbAnchor).
                Intro uses the same spring the voice call flies with, then the
                rest of the home screen reveals behind it. */}
            <motion.div
              id="clyra-bloub-home-target"
              ref={setOrbAnchor}
              className="clyra-composer-shell__orb"
              style={{
                position: "relative",
                width: 104,
                height: 104,
                marginBottom: 22,
                flexShrink: 0,
                pointerEvents: "none",
              }}
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : {
                      // The orb fades in on the exact same beat as the heading,
                      // subtitle, composer, tab bar and sidebar — one shared
                      // entrance, no scale, rise or blur choreography.
                      opacity: { duration: 0.6, delay: 0, ease: [0.32, 0.72, 0, 1] },
                    }
              }
            >
              <ClyraFace ref={orbFaceRef} state="ready" muted={false} />
            </motion.div>
            {tempPillMounted ? (
              <button
                type="button"
                onClick={onToggleTemp}
                title="Turn off temporary chat"
                className="clyra-composer-temp-pill"
                aria-hidden={!temp}
                tabIndex={temp ? 0 : -1}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  borderRadius: 999,
                  fontFamily: "inherit",
                  fontSize: 12,
                  fontWeight: 500,
                  letterSpacing: "-0.004em",
                  color: "#63676F",
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  maxHeight: temp ? 28 : 0,
                  padding: temp ? "5px 11px 5px 9px" : "0 11px 0 9px",
                  marginBottom: temp ? 20 : 0,
                  opacity: temp ? 1 : 0,
                  transform: `translateY(${temp ? 0 : -5}px)`,
                  pointerEvents: temp ? "auto" : "none",
                  transition: `max-height .48s ${SHELL_EASE}, padding .48s ${SHELL_EASE}, margin-bottom .48s ${SHELL_EASE}, opacity .3s ease, transform .48s ${SHELL_EASE}, background .24s ${EASE}`,
                }}
              >
                <svg
                  width={13}
                  height={13}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flexShrink: 0, opacity: 0.75 }}
                >
                  <path d="M20.6 11.2a8.7 8.7 0 1 1-7.9-8.6" />
                  <path d="M12 7.6V12l3.1 1.9" opacity={0.55} />
                  <path d="M18.4 3.6 21.8 7" />
                </svg>
                Temporary chat
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginLeft: 2,
                    marginRight: -2,
                    opacity: 0.6,
                  }}
                >
                  <svg
                    width={10}
                    height={10}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.6}
                    strokeLinecap="round"
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </span>
              </button>
            ) : null}
            <span
              className="clyra-composer-shell__heading"
              style={{
                display: "block",
                marginTop: 0,
                fontSize: 38,
                fontWeight: 600,
                letterSpacing: "-0.034em",
                lineHeight: 1.08,
                color: "#15171C",
                ...entrance(0),
              }}
            >
              {welcomeGreeting.greeting.before}
              <span style={{ color: accentColor }}>{welcomeGreeting.greeting.highlight}</span>
              {welcomeGreeting.greeting.after}
              <span style={{ color: accentColor }}>{userName}</span>.
            </span>
            {welcomeActivity ? (
              <div
                className="clyra-composer-shell__subtitle"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "center",
                  gap: 8,
                  marginTop: 13,
                  maxWidth: 560,
                  fontSize: 12.5,
                  lineHeight: 1.48,
                  letterSpacing: "-0.006em",
                  color: "#63676F",
                  ...entrance(0),
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 6, height: 6, flex: "0 0 6px", marginTop: 6,
                    borderRadius: 99,
                    background: welcomeActivity.status === "failed" ? "#C44B43" : welcomeActivity.status === "running" ? accentColor : "#2D9A70",
                  }}
                />
                <span style={{ minWidth: 0, textAlign: "left" }}>
                  <span style={{ color: "#8A8E96", fontWeight: 600 }}>
                    {welcomeActivity.status === "failed" ? "Latest run" : welcomeActivity.status === "running" ? "In progress" : "Last completed"}
                  </span>
                  {" · "}
                  <span style={{ color: "#22252B", fontWeight: 600 }}>{welcomeActivity.title}</span>
                  {welcomeActivity.summary ? <span> — {welcomeActivity.summary}</span> : null}
                  <span style={{ color: "#9A9EA6" }}> · {welcomeActivity.when}</span>
                </span>
              </div>
            ) : (
              <span
                className="clyra-composer-shell__subtitle"
                style={{
                  display: "block",
                  marginTop: 11,
                  maxWidth: 420,
                  fontSize: 14.5,
                  lineHeight: 1.55,
                  letterSpacing: "-0.008em",
                  color: "#63676F",
                  ...entrance(0),
                }}
              >
                Type <span style={{ color: "#0B54D6", fontWeight: 600 }}>/</span>{" "}
                to bring in Drive, Gmail or the live web — or just ask.
              </span>
            )}
          </div>
        ) : null}

        {/* Composer bar */}
        <div
          ref={barRef}
          className="clyra-composer-shell__bar"
          style={{
            position: "relative",
            width: st ? "min(920px, 100%)" : "min(640px, 100%)",
            borderRadius: 32,
            background: "#FFFFFF",
            overflow: mg || dt || st ? "hidden" : "visible",
            height: barHeight,
            flexShrink: 0,
            boxShadow:
              "0 1px 1px rgba(16,18,24,0.03), 0 8px 20px -8px rgba(16,18,24,0.10), 0 30px 60px -28px rgba(16,18,24,0.20), inset 0 0 0 1px rgba(16,18,24,0.055)",
            // The artboard's own barStyle carries a delay on this transition
            // too — height .7s ${shell} + (mg ? ".7s" : "0s") — meaning the
            // bar visibly PAUSES for .7s before it starts growing whenever
            // mg is true (opening Manage, or switching manage <-> detail),
            // and shrinks with the SAME .7s pause when it closes — the bar's
            // height transition is symmetric so collapse is the exact reverse
            // of the grow (pause first, then move), not an instant snap. Only
            // a file/selection edit (neither opening nor collapsing) moves
            // with no delay. Without this the close used to start shrinking
            // at the same instant the panel began fading out, which read as
            // abrupt/too fast next to the open.
            // The opacity/transform clauses only ever animate once, for the
            // shell's first-mount entrance (see `mounted` above); once that
            // finishes they're static no-ops that don't touch the height
            // choreography above.
            transition: reduceMotion
              ? `height .01s linear, max-width .01s linear`
              : `height ${MORPH_MS}ms ${MORPH_EASE}, width ${MORPH_MS}ms ${MORPH_EASE}, max-width .24s ${SHELL_EASE}, opacity .22s ${SHELL_EASE}, transform .22s ${SHELL_EASE}`,
            opacity: reduceMotion ? 1 : mounted ? 1 : 0,
            // Forces a stable compositing layer for this rounded, clipped,
            // height-animating box — mitigates a known Chromium paint glitch
            // where rounded-corner overflow:hidden clipping fails to
            // recomposite newly-mounted absolutely-positioned children.
            transform:
              !reduceMotion && !mounted
                ? "translateZ(0) translateY(14px)"
                : "translateZ(0)",
            WebkitTransform: "translateZ(0)",
            isolation: "isolate",
          }}
        >
          {/* The plan: docked just above the bar, centred, where the agent's progress is read at a glance. */}
          {dockAbove ? <div className="clyra-composer-dock">{dockAbove}</div> : null}
          {dictation.steps?.length ? (
            <div
              style={{
                position: "absolute",
                left: 20,
                bottom: "calc(100% + 10px)",
                zIndex: 30,
                padding: "10px 14px 10px 12px",
                borderRadius: 16,
                background: "#FFFFFF",
                boxShadow: "0 0 0 1px rgba(16,18,24,0.06), 0 12px 28px -14px rgba(16,18,24,0.25)",
                animation: "clyraVoiceIn .35s cubic-bezier(.16,1,.3,1) both",
              }}
            >
              <DictationSteps steps={dictation.steps} />
            </div>
          ) : null}
          {/* Flow dictation: covers the whole composer card (same shape), the controls underneath soften away. */}
          {dictation.flow ? (
            <FlowComposerOverlay flow={dictation.flow} onStop={dictation.onStop} onCancel={() => dictation.onCancel?.()} />
          ) : null}
          {/* Compose face */}
          <div
            className="clyra-composer-shell__face"
            style={{
              ...faceStyle(!morphOpen && !dt, -14, morphOpen || dt),
              flexDirection: "column",
              gap: 8,
              padding: "16px 14px 12px 18px",
              zIndex: 5,
              overflow: mg || dt || st ? "hidden" : "visible",
            }}
          >
            {/* "/" palette */}
            <div
              style={{
                position: "absolute",
                left: -4,
                right: -4,
                bottom: "calc(100% + 12px)",
                padding: 4,
                borderRadius: 22,
                background: "#FFFFFF",
                zIndex: 22,
                boxShadow:
                  "0 1px 1px rgba(16,18,24,0.04), 0 24px 56px -16px rgba(16,18,24,0.28), inset 0 0 0 1px rgba(16,18,24,0.07)",
                opacity: paletteOpen ? 1 : 0,
                transform: `translateY(${paletteOpen ? 0 : 14}px) scale(${paletteOpen ? 1 : 0.97})`,
                pointerEvents: paletteOpen ? "auto" : "none",
                visibility: paletteOpen ? "visible" : "hidden",
                maxHeight: paletteOpen ? Math.max(64, headroom - 46) : 0,
                overflow: paletteOpen ? "auto" : "hidden",
                transition: `opacity .22s ease, transform .3s ${SHELL_EASE}`,
              }}
            >
              <span
                style={{
                  display: "block",
                  padding: "9px 12px 6px",
                  fontSize: 10.5,
                  fontWeight: 600,
                  letterSpacing: "0.05em",
                  textTransform: "uppercase",
                  color: "#5F636B",
                }}
              >
                {paletteQuery
                  ? `Matching “${paletteQuery}”`
                  : "Sources and modes"}
              </span>
              <div
                style={{ display: "flex", flexDirection: "column" }}
                className="clyra-composer-scroll"
              >
                {paletteItems.map((it, index) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={it.onPick}
                    onMouseEnter={() => onPaletteHoverIndex?.(index)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 11,
                      width: "100%",
                      padding: "9px 10px",
                      borderRadius: 16,
                      border: "none",
                      cursor: "pointer",
                      fontFamily: "inherit",
                      textAlign: "left",
                      background:
                        index === paletteActiveIndex
                          ? "rgba(16,18,24,0.055)"
                          : "transparent",
                      transition: "background .12s ease",
                    }}
                  >
                    <span
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 20,
                        flexShrink: 0,
                      }}
                    >
                      {it.icon}
                    </span>
                    <span
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 1,
                        flex: 1,
                        textAlign: "left",
                        minWidth: 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 500,
                          color: "#15171C",
                          letterSpacing: "-0.008em",
                        }}
                      >
                        {it.label}
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          color: "#63676F",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {it.desc}
                      </span>
                    </span>
                    {it.added ? (
                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: 11,
                          fontWeight: 500,
                          color: "#0B54D6",
                        }}
                      >
                        Added
                      </span>
                    ) : null}
                  </button>
                ))}
                {!paletteItems.length ? (
                  <span
                    style={{
                      display: "block",
                      padding: "14px 10px",
                      fontSize: 12.5,
                      color: "#63676F",
                    }}
                  >
                    No matches.
                  </span>
                ) : null}
              </div>
            </div>

            <AnimatePresence initial={false}>
              {selections.length ? (
                <motion.div
                  layout
                  initial={
                    reduceMotion
                      ? { opacity: 0 }
                      : { opacity: 0, height: 0, y: -5 }
                  }
                  animate={
                    reduceMotion
                      ? { opacity: 1 }
                      : { opacity: 1, height: "auto", y: 0 }
                  }
                  exit={
                    reduceMotion
                      ? { opacity: 0 }
                      : { opacity: 0, height: 0, y: -5 }
                  }
                  transition={{ type: "spring", duration: 0.34, bounce: 0 }}
                  aria-label="Selected commands"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                    gap: 6,
                    overflow: "hidden",
                    padding: "0 2px 2px",
                  }}
                >
                  <AnimatePresence initial={false}>
                    {selections.map((selection) => (
                      <motion.span
                        layout
                        key={selection.id}
                        initial={
                          reduceMotion
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.9, y: -6 }
                        }
                        animate={
                          reduceMotion
                            ? { opacity: 1 }
                            : { opacity: 1, scale: 1, y: 0 }
                        }
                        exit={
                          reduceMotion
                            ? { opacity: 0 }
                            : { opacity: 0, scale: 0.9, y: -6 }
                        }
                        transition={{
                          type: "spring",
                          duration: 0.3,
                          bounce: 0,
                        }}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          height: 29,
                          maxWidth: "100%",
                          padding: "0 5px 0 9px",
                          borderRadius: 999,
                          color: "#174ea6",
                          background: "rgba(11,84,214,0.09)",
                          boxShadow: "inset 0 0 0 1px rgba(11,84,214,0.13)",
                        }}
                      >
                        <span
                          style={{
                            display: "flex",
                            flexShrink: 0,
                            alignItems: "center",
                          }}
                        >
                          {selection.icon}
                        </span>
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            fontSize: 12,
                            fontWeight: 600,
                            letterSpacing: "-0.005em",
                          }}
                        >
                          {selection.label}
                        </span>
                        <button
                          type="button"
                          onClick={selection.onRemove}
                          aria-label={`Remove ${selection.label}`}
                          title={`Remove ${selection.label}`}
                          style={{
                            display: "grid",
                            width: 19,
                            height: 19,
                            flexShrink: 0,
                            placeItems: "center",
                            border: "none",
                            borderRadius: 999,
                            color: "#2867bd",
                            background: "transparent",
                            cursor: "pointer",
                          }}
                        >
                          <svg
                            width={10}
                            height={10}
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={2.5}
                            strokeLinecap="round"
                          >
                            <path d="M6 6l12 12M18 6 6 18" />
                          </svg>
                        </button>
                      </motion.span>
                    ))}
                  </AnimatePresence>
                </motion.div>
              ) : null}
            </AnimatePresence>

            {files.length > 0 ? (
              <ul className="clyra-attach-row" aria-label="Attached files">
                {files.map((fl) => (
                  <li key={fl.id} className="clyra-attach-card">
                    <button
                      type="button"
                      className="clyra-attach-card__open"
                      onClick={fl.onOpen}
                      disabled={!fl.onOpen}
                      title={fl.onOpen ? `Preview ${fl.name}` : fl.name}
                      aria-label={`Preview ${fl.name}`}
                    >
                      <span className="clyra-attach-card__thumb">
                        {fl.thumb ?? <span>{fl.name.split(".").pop()?.toUpperCase().slice(0, 4)}</span>}
                      </span>
                      <span className="clyra-attach-card__text">
                        <span className="clyra-attach-card__name">{fl.name}</span>
                        <span className="clyra-attach-card__meta">{fl.meta}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="clyra-attach-card__remove"
                      onClick={fl.onRemove}
                      title="Remove"
                      aria-label={`Remove ${fl.name}`}
                    >
                      <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round">
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {!dictationBusy || dictation.flow ? (
              <div style={{ position: "relative", width: "100%" }}>
              {inlineCommand && text.includes(inlineCommand.token) ? (
                <div
                  ref={mirrorRef}
                  aria-hidden
                  style={{
                    position: "absolute", inset: 0, padding: "0 4px", fontSize: 15.5, lineHeight: "24px", letterSpacing: "-0.011em",
                    fontFamily: "inherit", whiteSpace: "pre-wrap", overflowWrap: "break-word", overflow: "hidden", color: "#15171C", pointerEvents: "none",
                  }}
                >
                  {text.slice(0, text.indexOf(inlineCommand.token))}
                  <span style={{ position: "relative", color: "#1a6bff", fontWeight: 500 }}>
                    <span style={{ position: "absolute", left: 0, top: "50%", transform: "translateY(-50%)", color: "#15171C", display: "inline-flex", width: 15, height: 15 }}>
                      {inlineCommand.icon}
                    </span>
                    {inlineCommand.token}
                  </span>
                  {text.slice(text.indexOf(inlineCommand.token) + inlineCommand.token.length)}
                  {"\u200b"}
                </div>
              ) : null}
              <textarea
                className={`clyra-text-input${dictation.flow?.phase === "closing" ? " clyra-flow-land" : ""}`}
                ref={textareaRef}
                rows={2}
                placeholder={placeholder}
                value={text}
                onChange={(e) => { onTextChange(e.target.value); onCaretChange?.(e.target.selectionStart); }}
                onSelect={(e) => onCaretChange?.(e.currentTarget.selectionStart)}
                onClick={(e) => onCaretChange?.(e.currentTarget.selectionStart)}
                onKeyUp={(e) => onCaretChange?.(e.currentTarget.selectionStart)}
                onScroll={(e) => { if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop; }}
                onKeyDown={onKeyDown}
                style={{
                  width: "100%",
                  border: "none",
                  outline: "none",
                  boxShadow: "none",
                  background: "transparent",
                  resize: "none",
                  fontFamily: "inherit",
                  fontSize: 15.5,
                  lineHeight: "24px",
                  height: 48,
                  color: inlineCommand && text.includes(inlineCommand.token) ? "transparent" : "#15171C",
                  caretColor: "#15171C",
                  position: "relative",
                  scrollbarWidth: inlineCommand ? "none" : undefined,
                  letterSpacing: "-0.011em",
                  padding: "0 4px",
                  boxSizing: "border-box",
                  visibility: dictation.flow && dictation.flow.phase !== "closing" ? "hidden" : "visible",
                }}
              />
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 16,
                  height: 48,
                  padding: "0 4px",
                  animation: "clyraVoiceIn .42s cubic-bezier(.16,1,.3,1) both",
                }}
              >
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12.5,
                    fontWeight: 500,
                    color: "#5F636B",
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{
                      position: "relative",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 8,
                      height: 8,
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        inset: 0,
                        borderRadius: "50%",
                        background: dictationPhase === "listening" ? "#E0483A" : accentColor,
                        opacity: 0.35,
                        animation:
                          dictationPhase === "listening" ? "clyraPulse 1.9s cubic-bezier(.2,.8,.3,1) infinite" : "none",
                      }}
                    />
                    <span
                      style={{
                        position: "relative",
                        display: "block",
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: dictationPhase === "listening" ? "#E0483A" : accentColor,
                      }}
                    />
                  </span>
                  {dictationPhase === "transcribing"
                    ? "Transcribing…"
                    : dictationPhase === "starting"
                      ? "Starting microphone…"
                      : "Listening…"}
                </span>
                <div
                  style={{
                    position: "relative",
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    height: 36,
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 3,
                      width: "100%",
                      height: 36,
                      overflow: "hidden",
                    }}
                  >
                    {dictationPhase === "listening" && wave.map((b, i) => (
                      <span
                        key={i}
                        style={{
                          display: "block",
                          width: 3,
                          borderRadius: 2,
                          flexShrink: 0,
                          height: b.h * (0.6 + dictation.level * 0.6),
                          background: accentColor,
                          opacity: 0.28 + 0.55 * b.env,
                          transition: "height .12s ease",
                        }}
                      />
                    ))}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 500,
                    color: "#5F636B",
                    flexShrink: 0,
                    minWidth: 30,
                    textAlign: "right",
                  }}
                >
                  {dictationPhase === "listening" ? formatDictationElapsed(dictation.elapsedSeconds) : ""}
                </span>
                {isDictationSessionOpen(dictationPhase) && dictation.onCancel ? (
                  <button
                    type="button"
                    onClick={dictation.onCancel}
                    title="Cancel dictation (Esc)"
                    aria-label="Cancel dictation"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      height: 28,
                      padding: "0 10px",
                      borderRadius: 999,
                      border: "none",
                      background: "rgba(16,18,24,0.06)",
                      color: "#3B3F47",
                      fontSize: 12.5,
                      fontWeight: 500,
                      fontFamily: "inherit",
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  >
                    <svg width={9} height={9} viewBox="0 0 10 10" aria-hidden="true">
                      <rect width={10} height={10} rx={2} fill="currentColor" />
                    </svg>
                    Cancel
                  </button>
                ) : null}
              </div>
            )}

            {dictation.phase === "error" && dictation.detail ? (
              <div
                role="alert"
                style={{ fontSize: 12.5, color: "#B42318", padding: "0 4px 6px", lineHeight: 1.4 }}
              >
                {dictation.detail}
              </div>
            ) : null}

            <div
              className="clyra-composer-shell__controls"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="file"
                  multiple
                  ref={fileInputRef}
                  onChange={onFilesSelected}
                  style={{ display: "none" }}
                />
                <button
                  type="button"
                  title="Add files"
                  onClick={onPickFiles}
                  style={roundIconButtonStyle(34, "#5C6069")}
                >
                  <svg
                    width={17}
                    height={17}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.7}
                    strokeLinecap="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </button>

                <div ref={effortMenuRef} style={{ position: "relative" }}>
                  <button
                    type="button"
                    onClick={() => setEffortMenuOpen((v) => !v)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      height: 34,
                      padding: "0 11px",
                      borderRadius: 999,
                      border: "none",
                      fontFamily: "inherit",
                      fontSize: 13,
                      fontWeight: 500,
                      letterSpacing: "-0.006em",
                      cursor: "pointer",
                      color: "#15171C",
                      background: effortMenuOpen ? "#F1F2F4" : "transparent",
                    }}
                  >
                    
                    {currentEffortOption?.label}
                    <svg
                      width={11}
                      height={11}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ opacity: 0.45, marginLeft: 1 }}
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                  <EffortSlider efforts={efforts} current={currentEffort} accentColor={accentColor} open={effortMenuOpen} defaultValue="medium" />
                </div>

                {shownPills.map((s) => {
                  const hov = hoverPill === s.id;
                  return (
                    <span
                      key={s.id}
                      onMouseEnter={() => setHoverPill(s.id)}
                      onMouseLeave={() => setHoverPill(null)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        height: 30,
                        borderRadius: 999,
                        fontFamily: "inherit",
                        fontSize: 12.5,
                        fontWeight: 500,
                        letterSpacing: "-0.005em",
                        color: "#15171C",
                        whiteSpace: "nowrap",
                        background: hov ? "rgba(16,18,24,0.06)" : "transparent",
                        padding: "0 4px 0 8px",
                      }}
                    >
                      <span
                        style={{
                          display: "flex",
                          alignItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        {s.icon}
                      </span>
                      {s.short}
                      <button
                        type="button"
                        onClick={() => onToggleSource(s.id)}
                        title="Remove"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          height: 18,
                          borderRadius: 999,
                          border: "none",
                          cursor: "pointer",
                          flexShrink: 0,
                          color: "#5F636B",
                          overflow: "hidden",
                          padding: 0,
                          background: hov
                            ? "rgba(16,18,24,0.07)"
                            : "transparent",
                          width: hov ? 18 : 0,
                          opacity: hov ? 1 : 0,
                        }}
                      >
                        <svg
                          width={9.5}
                          height={9}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2.6}
                          strokeLinecap="round"
                        >
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </span>
                  );
                })}
                {overflowCount > 0 ? (
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      height: 30,
                      padding: "0 10px",
                      borderRadius: 999,
                      background: "rgba(16,18,24,0.05)",
                      fontSize: 12.5,
                      fontWeight: 500,
                      color: "#5F636B",
                    }}
                  >
                    +{overflowCount}
                  </span>
                ) : null}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <button
                  type="button"
                  className="clyra-dictation-btn"
                  aria-label={
                    dictationPhase === "listening"
                      ? "Stop dictation"
                      : dictationPhase === "starting"
                        ? "Cancel starting dictation"
                        : "Dictate"
                  }
                  aria-pressed={dictationPhase === "listening"}
                  aria-busy={dictationPhase === "transcribing"}
                  title={
                    dictationPhase === "listening"
                      ? "Tap to stop and transcribe"
                      : dictationPhase === "transcribing"
                        ? "Transcribing…"
                        : "Dictate: tap to start, or hold to talk"
                  }
                  onPointerDown={onMicPointerDown}
                  onPointerUp={() => endMicPress(false)}
                  onPointerLeave={() => endMicPress(true)}
                  onPointerCancel={() => endMicPress(true)}
                  onClick={onMicClick}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 34,
                    height: 34,
                    padding: 0,
                    borderRadius: 999,
                    border: "none",
                    background: dictationPhase === "listening" ? accentColor : "transparent",
                    color: dictationPhase === "listening" ? "#FFFFFF" : "#5F636B",
                    cursor: dictationPhase === "transcribing" ? "progress" : "pointer",
                    fontFamily: "inherit",
                    transform: dictationPhase === "listening" ? "scale(1.06)" : "scale(1)",
                    transition: "transform .16s ease, background .16s ease, color .16s ease",
                    touchAction: "none",
                    userSelect: "none",
                  }}
                >
                  <svg
                    width={17}
                    height={17}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ opacity: dictationPhase === "transcribing" ? 0.45 : 1 }}
                  >
                    <rect x={9} y={3} width={6} height={12} rx={3} />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </svg>
                </button>
                <ComposerVoiceSendSlot
                  canSend={canSend}
                  accentColor={accentColor}
                  onSend={onSend}
                  onStartVoiceCall={onStartVoiceCall}
                  isResponding={isResponding}
                  onStop={onStop}
                />
              </div>
            </div>
          </div>

          {/* Connections (manage) face — mounted only while visible or
              mid-exit-fade (see mountedPanel/exitingPanel above). No extra
              padding/inset styling here — ConnectionsPanel/ConnectionsDetail
              already provide their own position:absolute + padding root;
              adding it again here was the earlier "blank panel" bug,
              doubling the inset and clipping the rows out of the bar. */}
          {mountedPanel === "manage" || exitingPanel === "manage" ? (
            <div
              style={{
                animation:
                  exitingPanel === "manage"
                    ? `clyraMorphOut .22s ease both`
                    : `clyraMorphIn .62s ${SHELL_EASE} both`,
              }}
            >
              <ConnectionsPanel
                connections={connections}
                webOff={webOff}
                onClose={closeMorph}
                onOpenDetail={() => setConnectionsStep("detail")}
              />
            </div>
          ) : null}

          {/* Connection detail face */}
          {mountedPanel === "detail" || exitingPanel === "detail" ? (
            <div
              style={{
                animation:
                  exitingPanel === "detail"
                    ? `clyraMorphOut .22s ease both`
                    : `clyraMorphIn .62s ${SHELL_EASE} both`,
              }}
            >
              <ConnectionsDetail
                connections={connections}
                onBack={() => setConnectionsStep(null)}
              />
            </div>
          ) : null}

          {/* Settings face — the composer morphs into the full settings sheet
              with the same grow/slide choreography as Manage. The sheet keeps
              its own natural size; the bar above frames it. */}
          {mountedPanel === "settings" || exitingPanel === "settings" ? (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                animation:
                  exitingPanel === "settings"
                    ? `clyraMorphOut .22s ease both`
                    : `clyraMorphIn .62s ${SHELL_EASE} both`,
              }}
            >
              {settingsSheet
                ? React.cloneElement(settingsSheet as React.ReactElement<{ onClose: () => void }>, { onClose: closeMorph })
                : null}
            </div>
          ) : null}
        </div>

        {/* Source dock — hover-magnifies like a macOS dock, cursor-proximity
            based. Always mounted (never conditionally unmounted): matches the
            artboard's railStyle exactly, which animates max-height/opacity/
            translateY to collapse the dock when Manage opens rather than
            yanking it out of the DOM with no transition. */}
        <div
          className="clyra-composer-shell__source-dock"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: morphOpen || sent ? "hidden" : "visible",
            marginTop: morphOpen || sent ? 0 : 20,
            maxHeight: morphOpen || sent ? 0 : 76,
            opacity: morphOpen || sent ? 0 : 1,
            transform: `translateY(${morphOpen || sent ? -6 : 0}px)`,
            pointerEvents: morphOpen || sent ? "none" : "auto",
            transition: `opacity .2s ease ${backDelay}, transform .3s ${SHELL_EASE} ${backDelay}, max-height .36s ${SHELL_EASE} ${backDelay}, margin-top .36s ${SHELL_EASE} ${backDelay}`,
          }}
        >
          <div
            ref={dockRef}
            className="clyra-composer-shell__source-dock-items"
            onMouseMove={handleDockMove}
            onMouseLeave={handleDockLeave}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "12px 14px",
              borderRadius: 999,
              background: "transparent",
              ...entrance(0),
            }}
          >
            {sources.map((s) => {
              const on = activeSourceIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  data-dock="1"
                  title={s.name}
                  onClick={() => onToggleSource(s.id)}
                  style={{
                    position: "relative",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 32,
                    height: 32,
                    border: "none",
                    borderRadius: 999,
                    background: "transparent",
                    cursor: "pointer",
                    opacity: on ? 1 : activeSourceIds.length ? 0.6 : 0.82,
                    willChange: "transform",
                    transition: "opacity .28s ease, background .26s ease",
                  }}
                >
                  {s.icon}
                  <span
                    style={{
                      position: "absolute",
                      left: "50%",
                      bottom: -1,
                      width: 4,
                      height: 4,
                      marginLeft: -2,
                      borderRadius: "50%",
                      background: accentColor,
                      opacity: on ? 1 : 0,
                      transform: `scale(${on ? 1 : 0.2})`,
                      transition:
                        "opacity .24s ease, transform .34s cubic-bezier(.16,1,.3,1)",
                    }}
                  />
                </button>
              );
            })}
            <div
              style={{
                width: 1,
                height: 16,
                background: "rgba(16,18,24,0.09)",
                margin: "0 5px",
              }}
            />
            <button
              type="button"
              onClick={() => openMorph("manage")}
              style={{
                height: 30,
                padding: "0 12px",
                borderRadius: 999,
                border: "none",
                background: "transparent",
                cursor: "pointer",
                fontFamily: "inherit",
                fontSize: 12.5,
                fontWeight: 500,
                letterSpacing: "-0.005em",
                color: "#5F636B",
              }}
            >
              Manage
            </button>
          </div>
        </div>

        {/* Welcome quick-start pills. Collapses away exactly like the dock. */}
        <div
          className="clyra-welcome-extras"
          aria-hidden={morphOpen || sent}
          style={{
            width: st ? "min(920px, 100%)" : "min(640px, 100%)",
            overflow: "hidden",
            maxHeight: morphOpen || sent ? 0 : 80,
            marginTop: morphOpen || sent ? 0 : 2,
            opacity: morphOpen || sent ? 0 : 1,
            transform: `translateY(${morphOpen || sent ? -6 : 0}px)`,
            pointerEvents: morphOpen || sent ? "none" : "auto",
            transition: `opacity .2s ease ${backDelay}, transform .3s ${SHELL_EASE} ${backDelay}, max-height .36s ${SHELL_EASE} ${backDelay}, margin-top .36s ${SHELL_EASE} ${backDelay}`,
          }}
        >
          {suggestions.length > 0 ? (
            <div
              className="clyra-welcome-pills"
              style={entrance(0)}
            >
              {suggestions.slice(0, 4).map((sg) => (
                <button key={sg.id} type="button" data-pill="1" className="clyra-welcome-pill" onClick={sg.onPick} tabIndex={morphOpen || sent ? -1 : 0}>
                  <span className="clyra-welcome-pill__icon">{sg.icon}</span>
                  {sg.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {/* Global chords — a single quiet line under everything, plain text with
            no pill or background, so the two shortcuts stay discoverable. */}
        <div
          className="clyra-welcome-hotkeys"
          aria-hidden={morphOpen || sent}
          style={{
            width: st ? "min(920px, 100%)" : "min(640px, 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
            maxHeight: morphOpen || sent ? 0 : 30,
            marginTop: morphOpen || sent ? 0 : 14,
            opacity: morphOpen || sent ? 0 : 1,
            transform: `translateY(${morphOpen || sent ? -6 : 0}px)`,
            pointerEvents: morphOpen || sent ? "none" : "auto",
            transition: `opacity .2s ease ${backDelay}, transform .3s ${SHELL_EASE} ${backDelay}, max-height .36s ${SHELL_EASE} ${backDelay}, margin-top .36s ${SHELL_EASE} ${backDelay}`,
          }}
        >
          <span className="clyra-welcome-hotkeys__line">
            <span className="clyra-welcome-hotkeys__key">{shortcut("J")}</span> Task view
            <span className="clyra-welcome-hotkeys__dot" aria-hidden="true">·</span>
            <span className="clyra-welcome-hotkeys__key">{shortcut("K")}</span> App launcher
            <span className="clyra-welcome-hotkeys__dot" aria-hidden="true">·</span>
            <button type="button" className="clyra-welcome-hotkeys__more" onClick={() => window.dispatchEvent(new Event("clyra:hotkeys-open"))} aria-label="Show all hotkeys">
              <span className="clyra-welcome-hotkeys__key">{shortcut("/")}</span> Hotkeys
            </button>
          </span>
        </div>
        <style>{`
          .clyra-welcome-pills { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; padding: 4px 0 6px; }
          .clyra-welcome-pill { display: inline-flex; align-items: center; gap: 7px; height: 32px; padding: 0 13px 0 11px; border: none; border-radius: 999px; background: rgba(16,18,24,0); font-family: inherit; font-size: 13px; font-weight: 500; letter-spacing: -.01em; color: #15171C; cursor: pointer; transition: background .28s cubic-bezier(.22,1,.36,1), transform .45s cubic-bezier(.16,1,.3,1), color .28s ease; will-change: transform; }
          .clyra-welcome-pill:hover { background: rgba(16,18,24,.05); transform: translateY(-2px) scale(1.035); }
          .clyra-welcome-pill:active { transform: translateY(0) scale(.97); transition-duration: .08s; }
          .clyra-welcome-pill:focus-visible { outline: 2px solid rgba(16,18,24,.35); outline-offset: 1px; }
          .clyra-welcome-pill__icon { display: grid; place-items: center; color: #5C6069; transition: color .28s ease, transform .45s cubic-bezier(.16,1,.3,1); }
          .clyra-welcome-pill:hover .clyra-welcome-pill__icon { color: #15171C; transform: translateY(-1px) scale(1.06); }
          .clyra-welcome-pill__icon svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.8; }
          .clyra-welcome-hotkeys__line { display: inline-flex; align-items: baseline; gap: 6px; font-size: 12.5px; font-weight: 400; letter-spacing: -.006em; color: #8A919E; white-space: nowrap; }
          .clyra-welcome-hotkeys__key { color: #5F636B; }
          .clyra-welcome-hotkeys__more { all: unset; cursor: pointer; display: inline-flex; align-items: baseline; gap: 6px; border-radius: 6px; padding: 0 3px; margin: 0 -3px; transition: color .2s ease, background .2s ease; }
          .clyra-welcome-hotkeys__more:hover { background: rgba(16,18,24,.05); color: #15171C; }
          .clyra-welcome-hotkeys__more:focus-visible { outline: 2px solid rgba(16,18,24,.35); outline-offset: 2px; }
          .clyra-welcome-hotkeys__dot { margin: 0 2px; color: #B4BAC4; }
          .clyra-icon-ghost:hover { background: rgba(16,18,24,0.07); color: #1a1c20; }
          .clyra-icon-ghost:active { background: rgba(16,18,24,0.11); }
        `}</style>

      </div>
    </div>
  );
}

function iconGhostButtonStyle(size: number): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: size,
    height: size,
    borderRadius: 999,
    border: "none",
    background: "transparent",
    cursor: "pointer",
    color: "#5F636B",
    transition: "background .22s cubic-bezier(.22,1,.36,1), color .22s ease",
  };
}

/**
 * One control, two states. Empty composer: the voice-call wave. Typed text:
 * the same slot morphs into the send arrow. Both icons stay mounted and
 * cross-fade (opacity + scale + slight rotation), so the change reads as one
 * control transforming rather than a button being swapped out.
 */
function ComposerVoiceSendSlot({
  canSend,
  accentColor,
  onSend,
  onStartVoiceCall,
  isResponding = false,
  onStop,
}: {
  canSend: boolean;
  accentColor: string;
  onSend: () => void;
  onStartVoiceCall?: () => void;
  isResponding?: boolean;
  onStop?: () => void;
}) {
  const canCall = Boolean(onStartVoiceCall);
  // While a reply streams the same control becomes Stop, so cancelling is one
  // press away. With no voice handler and no text there is nothing to call, so
  // the disabled send arrow stays.
  const mode: "stop" | "send" | "voice" = isResponding ? "stop" : canSend || !canCall ? "send" : "voice";
  const disabled = mode === "send" && !canSend;
  const label = mode === "stop" ? "Stop response" : mode === "send" ? "Send message" : "Start a voice call with Clyra";
  const layer = (on: boolean): CSSProperties => ({
    position: "absolute",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    opacity: on ? 1 : 0,
    transform: `scale(${on ? 1 : 0.6}) rotate(${on ? 0 : -35}deg)`,
    transition: "opacity 220ms ease, transform 320ms cubic-bezier(.16,1,.3,1)",
  });
  const background =
    mode === "stop" ? "#15171C" : mode === "send" ? (canSend ? accentColor : "#EDEEF1") : accentColor;
  const color = mode === "stop" ? "#FFFFFF" : mode === "send" ? (canSend ? "#FFFFFF" : "#AFB3BB") : "#FFFFFF";

  return (
    <button
      type="button"
      className="clyra-voice-send-slot"
      data-mode={mode}
      title={mode === "stop" ? "Stop response (Esc)" : label}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        if (mode === "stop") onStop?.();
        else if (mode === "send") onSend();
        else onStartVoiceCall?.();
      }}
      style={{
        position: "relative",
        width: 34,
        height: 34,
        padding: 0,
        marginLeft: 2,
        borderRadius: 999,
        border: "none",
        flexShrink: 0,
        cursor: disabled ? "not-allowed" : "pointer",
        background,
        color,
        boxShadow: mode === "voice" || (mode === "send" && canSend) ? "0 2px 10px -2px rgba(30,111,255,0.55)" : "none",
        transition: "background 240ms cubic-bezier(.2,.8,.3,1), color 240ms ease, box-shadow 240ms ease",
      }}
    >
      <span aria-hidden="true" style={layer(mode === "voice")}>
        <VoiceWaveIcon />
      </span>
      <span aria-hidden="true" style={layer(mode === "send")}>
        <svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V6M6 12l6-6 6 6" />
        </svg>
      </span>
      <span aria-hidden="true" style={layer(mode === "stop")}>
        <svg width={13} height={13} viewBox="0 0 24 24" fill="currentColor">
          <rect x={5} y={5} width={14} height={14} rx={3} />
        </svg>
      </span>
    </button>
  );
}

function roundIconButtonStyle(size: number, color: string): CSSProperties {
  return {
    width: size,
    height: size,
    borderRadius: 999,
    border: "1px solid transparent",
    background: "transparent",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    color,
  };
}

function ConnectionsPanel({
  connections,
  webOff,
  onClose,
  onOpenDetail,
}: {
  connections: ComposerConnectionsState;
  webOff: boolean;
  onClose: () => void;
  onOpenDetail: () => void;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 0,
        padding: "18px 16px 16px 18px",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "2px 2px 14px 6px",
        }}
      >
        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              letterSpacing: "-0.012em",
              color: "#15171C",
            }}
          >
            Connections
          </span>
          <span style={{ fontSize: 11.5, color: "#63676F" }}>
            {connections.connected
              ? "Google Workspace connected"
              : "No apps connected"}
            {webOff ? " · web search off" : ""}
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Collapse"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            height: 30,
            padding: "0 11px",
            borderRadius: 999,
            border: "none",
            background: "rgba(16,18,24,0.05)",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: 12.5,
            fontWeight: 500,
            color: "#15171C",
          }}
        >
          Done
          <svg
            width={11}
            height={11}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.3}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ opacity: 0.5 }}
          >
            <path d="M6 15l6-6 6 6" />
          </svg>
        </button>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 13,
          padding: "11px 12px 11px 11px",
          borderRadius: 18,
        }}
      >
        <span
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 32,
            height: 32,
            borderRadius: 11,
            background: "#FFFFFF",
            boxShadow: "inset 0 0 0 1px rgba(16,18,24,0.07)",
          }}
        >
          <img
            src="https://www.gstatic.com/images/branding/product/2x/drive_48dp.png"
            alt=""
            style={{ width: 18, height: 18, objectFit: "contain" }}
          />
        </span>
        <span
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            flex: 1,
            minWidth: 0,
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 500, color: "#15171C" }}>
            Google Workspace
          </span>
          <span
            style={{
              fontSize: 11.5,
              color: "#63676F",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {connections.connecting
              ? connections.connectNote || "Connecting…"
              : !connections.signInAvailable
                ? "Google sign-in isn't configured"
                : connections.connected
                  ? `${connections.email ?? ""}`
                  : "Sign in with Google to use Drive, Gmail, Docs and more"}
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            if (connections.connected) {
              onOpenDetail();
              return;
            }
            connections.onConnect();
          }}
          disabled={!connections.signInAvailable || connections.connecting}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 2,
            height: 29,
            padding: "0 12px",
            borderRadius: 999,
            border: "none",
            cursor: connections.signInAvailable ? "pointer" : "not-allowed",
            fontFamily: "inherit",
            fontSize: 12.5,
            fontWeight: 500,
            flexShrink: 0,
            background: connections.connected
              ? "rgba(16,18,24,0.06)"
              : "rgba(30,111,255,0.10)",
            color: connections.connected ? "#15171C" : "#0B54D6",
            opacity: connections.signInAvailable ? 1 : 0.55,
          }}
        >
          {connections.connecting
            ? "Connecting…"
            : connections.connected
              ? "Configure"
              : "Sign in"}
        </button>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 13,
          marginTop: 2,
          padding: "11px 12px 11px 11px",
          borderRadius: 18,
        }}
      >
        <span
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 32,
            height: 32,
            borderRadius: 11,
            background: "#FFFFFF",
            boxShadow: "inset 0 0 0 1px rgba(16,18,24,0.07)",
          }}
        >
          <svg
            width={16}
            height={16}
            viewBox="0 0 24 24"
            fill="none"
            stroke="#5F636B"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx={12} cy={12} r={8.5} />
            <path d="M3.5 12h17M12 3.5c2.4 2.5 3.7 5.3 3.7 8.5S14.4 18 12 20.5c-2.4-2.5-3.7-5.3-3.7-8.5S9.6 6 12 3.5z" />
          </svg>
        </span>
        <span
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            flex: 1,
            minWidth: 0,
          }}
        >
          <span style={{ fontSize: 13.5, fontWeight: 500, color: "#15171C" }}>
            Web search
          </span>
          <span style={{ fontSize: 11.5, color: "#63676F" }}>
            {webOff ? "Disabled" : "Live results from the web"}
          </span>
        </span>
        <button
          type="button"
          onClick={connections.onToggleWebSearch}
          title="Toggle web search"
          style={{
            display: "flex",
            alignItems: "center",
            width: 38,
            height: 23,
            borderRadius: 999,
            padding: 2,
            flexShrink: 0,
            boxSizing: "border-box",
            border: "none",
            cursor: "pointer",
            background: webOff ? "rgba(16,18,24,0.16)" : "#1E6FFF",
            justifyContent: webOff ? "flex-start" : "flex-end",
          }}
        >
          <span
            style={{
              display: "block",
              width: 19,
              height: 19,
              borderRadius: 999,
              background: "#FFFFFF",
              boxShadow: "0 1px 3px rgba(16,18,24,0.30)",
            }}
          />
        </button>
      </div>

      {webOff ? (
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            marginTop: 10,
            borderRadius: 14,
            background: "rgba(214,158,32,0.10)",
            padding: "11px 12px",
          }}
        >
          <svg
            width={14}
            height={14}
            viewBox="0 0 24 24"
            fill="none"
            stroke="#9A6B12"
            strokeWidth={1.8}
            strokeLinecap="round"
            style={{ flexShrink: 0, marginTop: 1 }}
          >
            <path d="M12 8.5v5M12 16.8v.2" />
            <circle cx={12} cy={12} r={9} />
          </svg>
          <span style={{ fontSize: 11.5, lineHeight: 1.45, color: "#7A5A12" }}>
            Web search is off. Clyra's information will be very limited and may
            be out of date.
          </span>
        </div>
      ) : null}
    </div>
  );
}

function ConnectionsDetail({
  connections,
  onBack,
}: {
  connections: ComposerConnectionsState;
  onBack: () => void;
}) {
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 0,
        padding: "18px 16px 16px 18px",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "0 2px 12px 2px",
        }}
      >
        <button
          type="button"
          onClick={onBack}
          title="Back"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 30,
            height: 30,
            borderRadius: 999,
            border: "none",
            background: "rgba(16,18,24,0.05)",
            cursor: "pointer",
            color: "#15171C",
          }}
        >
          <svg
            width={13}
            height={13}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
        </button>
        <span
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 1,
            flex: 1,
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              letterSpacing: "-0.012em",
              color: "#15171C",
            }}
          >
            Google Workspace
          </span>
          <span
            style={{
              fontSize: 11.5,
              color: "#63676F",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {connections.email ?? ""}
          </span>
        </span>
        <button
          type="button"
          onClick={() => {
            connections.onDisconnect();
            onBack();
          }}
          style={{
            height: 28,
            padding: "0 12px",
            borderRadius: 999,
            border: "none",
            background: "transparent",
            cursor: "pointer",
            fontFamily: "inherit",
            fontSize: 12.5,
            fontWeight: 500,
            color: "#A03A2C",
          }}
        >
          Disconnect
        </button>
      </div>
      <span
        style={{
          display: "block",
          padding: "0 6px 6px",
          fontSize: 10.5,
          fontWeight: 600,
          letterSpacing: "0.05em",
          textTransform: "uppercase",
          color: "#5F636B",
        }}
      >
        Clyra can access
      </span>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {connections.scopes.map((sc) => (
          <div
            key={sc.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              width: "100%",
              height: 36,
              padding: "0 8px 0 6px",
              borderRadius: 12,
              opacity: sc.enabled ? 1 : 0.62,
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 20,
                flexShrink: 0,
              }}
            >
              {sc.icon}
            </span>
            <span
              style={{
                flex: 1,
                textAlign: "left",
                fontSize: 13,
                fontWeight: 500,
                color: "#15171C",
              }}
            >
              {sc.name}
            </span>
            <span style={{ fontSize: 11.5, color: "#63676F", marginRight: 4 }}>
              {sc.enabled ? "Read" : "No access"}
            </span>
            <button
              type="button"
              onClick={sc.onToggle}
              title="Toggle"
              style={{
                display: "flex",
                alignItems: "center",
                width: 38,
                height: 23,
                borderRadius: 999,
                padding: 2,
                flexShrink: 0,
                boxSizing: "border-box",
                border: "none",
                cursor: "pointer",
                background: sc.enabled ? "#1E6FFF" : "rgba(16,18,24,0.16)",
                justifyContent: sc.enabled ? "flex-end" : "flex-start",
              }}
            >
              <span
                style={{
                  display: "block",
                  width: 19,
                  height: 19,
                  borderRadius: 999,
                  background: "#FFFFFF",
                  boxShadow: "0 1px 3px rgba(16,18,24,0.30)",
                }}
              />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
