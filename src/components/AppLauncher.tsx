import {
  ArrowUpRight,
  BookOpen,
  Clapperboard,
  Clock3,
  Code2,
  Globe2,
  Grid2X2,
  MapPin,
  MessageCircle,
  Music2,
  PenTool,
  Users,
} from "lucide-react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Bloub, type BloubHandle } from "./bloub/Bloub";
import { shortcut } from "../lib/platform";
import { GENERATED_APPS_EVENT, readGeneratedApps, type GeneratedAppShortcut } from "../lib/userGeneratedApps";
export type LauncherToolId =
  | "chat"
  | "vibe"
  | "clip"
  | "browser"
  | "bots"
  | "would-rather"
  | "fake-text"
  | "shorts"
  | "notes"
  | "spotify"
  | "maps"
  | "studio";

interface AppLauncherProps {
  onOpenTool: (tool: LauncherToolId) => void;
  onClose: () => void;
  onOpenGeneratedProject?: (projectId: string) => void;
}

interface LauncherTool {
  id: LauncherToolId;
  label: string;
  shortLabel: string;
  detail: string;
  icon: ComponentType<{ className?: string }>;
  accent: string;
}

const tools: LauncherTool[] = [
  { id: "vibe", label: "Vibe Coder", shortLabel: "Vibe Coder", detail: "Build and preview production applications", icon: Code2, accent: "#0f172a" },
  { id: "chat", label: "Chat", shortLabel: "Chat", detail: "Think, write and reason with Clyra", icon: MessageCircle, accent: "#1e293b" },
  { id: "studio", label: "Creative Studio", shortLabel: "Studio", detail: "Design anything with AI on a real canvas", icon: PenTool, accent: "#0052fb" },
  { id: "shorts", label: "Shorts Studio", shortLabel: "Shorts", detail: "Fake texts, Would You Rather, and AI clips", icon: Clapperboard, accent: "#334155" },
  { id: "browser", label: "AI Browser", shortLabel: "Browser", detail: "Research and act across live websites", icon: Globe2, accent: "#1e293b" },
  { id: "bots", label: "Clyra Bots", shortLabel: "Bots", detail: "An AI team led by Chief — research, build and verify", icon: Users, accent: "#1e6fff" },
  { id: "notes", label: "Clyra Notes", shortLabel: "Notes", detail: "Capture, organise, and review your notes", icon: BookOpen, accent: "#1e293b" },
  { id: "maps", label: "Clyra Maps", shortLabel: "Maps", detail: "Search, get directions, and navigate with AI", icon: MapPin, accent: "#3b82f6" },
  { id: "spotify", label: "Clyra Music", shortLabel: "Music", detail: "Browse, search, and play your music", icon: Music2, accent: "#4169f6" },
  // Dictation is no longer a launcher tile — it is a system-wide background
  // feature (Clyra Anywhere) that runs whether or not this window is open,
  // not a workspace you "open" from here. See electron/dictation-manager.mjs.
];

const CENTER = 320;
const OUTER_RADIUS = 294;
const INNER_RADIUS = 124;
const SLICE_ANGLE = 360 / tools.length;
/** Snappy open: ~220ms, springy but not bouncy. */
const LAUNCHER_OPEN = { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };
const LAUNCHER_CLOSE = { duration: 0.18, ease: [0.4, 0, 1, 1] as const };
/** Cascade only the first visible arc (~top row of the wheel). */
const CASCADE_COUNT = 4;
const CASCADE_STEP = 0.04;
const barActions = ["resume", "open", "chat"] as const;
type BarAction = (typeof barActions)[number];

function point(radius: number, degrees: number) {
  const radians = (degrees - 90) * Math.PI / 180;
  return [CENTER + radius * Math.cos(radians), CENTER + radius * Math.sin(radians)];
}

function normalizeDegrees(degrees: number) {
  return ((degrees % 360) + 360) % 360;
}

function closestRotation(current: number, target: number) {
  const normalized = normalizeDegrees(current);
  let delta = target - normalized;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return current + delta;
}

function wedgePath(start: number, end: number) {
  const [outerStartX, outerStartY] = point(OUTER_RADIUS, start);
  const [outerEndX, outerEndY] = point(OUTER_RADIUS, end);
  const [innerEndX, innerEndY] = point(INNER_RADIUS, end);
  const [innerStartX, innerStartY] = point(INNER_RADIUS, start);
  const largeArc = end - start > 180 ? 1 : 0;
  return [
    `M ${outerStartX} ${outerStartY}`,
    `A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${largeArc} 1 ${outerEndX} ${outerEndY}`,
    `L ${innerEndX} ${innerEndY}`,
    `A ${INNER_RADIUS} ${INNER_RADIUS} 0 ${largeArc} 0 ${innerStartX} ${innerStartY}`,
    "Z",
  ].join(" ");
}

function tileDelay(index: number) {
  if (index >= CASCADE_COUNT) return CASCADE_COUNT * CASCADE_STEP;
  return index * CASCADE_STEP;
}

function readLastTool(): LauncherToolId {
  const stored = localStorage.getItem("clyra-launcher-last-tool") as LauncherToolId | null;
  return tools.some((tool) => tool.id === stored) ? stored! : "chat";
}

export function AppLauncher({ onOpenTool, onClose, onOpenGeneratedProject }: AppLauncherProps) {
  const reduceMotion = useReducedMotion();
  const initialToolIndex = Math.max(0, tools.findIndex((tool) => tool.id === readLastTool()));
  const [activeIndex, setActiveIndex] = useState(initialToolIndex);
  const [generatedApps, setGeneratedApps] = useState<GeneratedAppShortcut[]>(() => readGeneratedApps());
  useEffect(() => {
    const refresh = () => setGeneratedApps(readGeneratedApps());
    window.addEventListener(GENERATED_APPS_EVENT, refresh);
    // Shortcuts must lead to existing projects, not deleted files.
    let mounted = true;
    void fetch("/api/vibe/projects").then((response) => response.ok ? response.json() : null)
      .then((data: { projects?: Array<{ id: string }> } | null) => {
        if (!mounted || !data?.projects) return;
        const ids = new Set(data.projects.map((item) => item.id));
        setGeneratedApps(readGeneratedApps().filter((app) => ids.has(app.projectId)));
      }).catch(() => undefined);
    return () => { mounted = false; window.removeEventListener(GENERATED_APPS_EVENT, refresh); };
  }, []);
  const highlightTarget = useMotionValue(initialToolIndex * SLICE_ANGLE);
  // Tracks the pointer almost exactly: heavily over-damped, so there is no overshoot and only a couple of frames of lag.
  const highlightRotation = useSpring(highlightTarget, { stiffness: 2400, damping: 56, mass: 0.05 });
  // The highlight grows out of the middle of the wheel and folds back into it: the pointer over the hub shrinks it away,
  // and leaving the hub in any direction turns it to that direction first and then grows it out along it.
  const highlightScaleTarget = useMotionValue(1);
  const highlightScale = useSpring(highlightScaleTarget, { stiffness: 620, damping: 44, mass: 0.7 });
  const inHubRef = useRef(false);
  const heldRef = useRef<Animation[]>([]);
  const [hoveredBarAction, setHoveredBarAction] = useState<BarAction | null>(null);
  const activeIndexRef = useRef(initialToolIndex);
  const pointerFrameRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{ x: number; y: number; width: number } | null>(null);
  const blobRef = useRef<BloubHandle | null>(null);
  const activeTool = tools[activeIndex];
  const quickTool = tools.find((tool) => tool.id === (activeTool.id === "chat" ? "browser" : "chat"))!;
  const QuickToolIcon = quickTool.icon;
  const highlightPath = useMemo(() => wedgePath(-SLICE_ANGLE / 2, SLICE_ANGLE / 2), []);
  const motionOff = reduceMotion ? { duration: 0 } : undefined;

  const selectTool = useCallback((index: number, rotation = index * SLICE_ANGLE) => {
    if (activeIndexRef.current !== index) {
      activeIndexRef.current = index;
      setActiveIndex(index);
    }
    highlightTarget.set(closestRotation(highlightTarget.get(), rotation));
  }, [highlightTarget]);

  const followPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    pendingPointerRef.current = {
      x: event.clientX - rect.left - rect.width / 2,
      y: event.clientY - rect.top - rect.height / 2,
      width: rect.width,
    };
    if (pointerFrameRef.current != null) return;
    pointerFrameRef.current = requestAnimationFrame(() => {
      pointerFrameRef.current = null;
      const pointer = pendingPointerRef.current;
      if (!pointer) return;
      // The blob's gaze tracks the raw cursor position every frame — accurate
      // and immediate, not the damped window-relative `followPointer` model
      // Bloub uses elsewhere (that has its own slower settle-in turn, which
      // reads as laggy over a tight radial menu the pointer never leaves).
      const halfW = Math.max(1, pointer.width / 2);
      const nx = Math.max(-1, Math.min(1, pointer.x / halfW));
      const ny = Math.max(-1, Math.min(1, pointer.y / halfW));
      blobRef.current?.setGaze(nx * 22, -ny * 16, 0, 0);
      const angle = normalizeDegrees(Math.atan2(pointer.y, pointer.x) * 180 / Math.PI + 90);
      if (Math.hypot(pointer.x, pointer.y) < pointer.width * (INNER_RADIUS / 640)) {
        if (!inHubRef.current) { inHubRef.current = true; highlightScaleTarget.set(0); }
        return;
      }
      if (inHubRef.current) {
        // Out of the hub: turn the (nearly gone) highlight to face where the pointer went, then let it grow out that way.
        inHubRef.current = false;
        const facing = closestRotation(highlightTarget.get(), angle);
        highlightTarget.set(facing);
        highlightRotation.jump(facing);
        highlightScaleTarget.set(1);
      }
      const index = Math.floor(normalizeDegrees(angle + SLICE_ANGLE / 2) / SLICE_ANGLE) % tools.length;
      // The wedge rotates to the live pointer angle while the selected icon
      // changes only when crossing a wedge boundary. This stays responsive
      // without causing React work on every physical mouse event.
      selectTool(index, angle);
    });
  };

  const openTool = (tool: LauncherTool) => {
    localStorage.setItem("clyra-launcher-last-tool", tool.id);
    onOpenTool(tool.id);
  };
  const openToolRef = useRef(openTool);
  openToolRef.current = openTool;

  // Everything behind the launcher is covered, so it is held still and not drawn: the wheel then gets the whole frame.
  useEffect(() => {
    document.documentElement.dataset.launcher = "open";
    const timer = window.setTimeout(() => {
      const held = document.getAnimations?.().filter((animation) => animation.playState === "running" && !(typeof CSSTransition !== "undefined" && animation instanceof CSSTransition) && !(animation.effect as KeyframeEffect | null)?.target?.closest?.("[aria-label=\"Clyra app launcher\"]")) ?? [];
      held.forEach((animation) => animation.pause());
      heldRef.current = held;
    }, 300);
    return () => {
      window.clearTimeout(timer);
      delete document.documentElement.dataset.launcher;
      heldRef.current.forEach((animation) => { try { animation.play(); } catch { /* the element is gone */ } });
      heldRef.current = [];
    };
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); return; }
      // The wheel turns with the arrow keys (clockwise: right/down) and Return opens what is selected.
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable='true']")) return;
      const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
      if (step) {
        event.preventDefault();
        const next = (activeIndexRef.current + step + tools.length) % tools.length;
        selectTool(next);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        openToolRef.current(tools[activeIndexRef.current]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (pointerFrameRef.current != null) cancelAnimationFrame(pointerFrameRef.current);
    };
  }, [onClose, selectTool]);

  return (
    <motion.div
      className="fixed inset-0 z-[260] overflow-hidden bg-slate-50/95 text-slate-950"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={motionOff ?? LAUNCHER_OPEN}
      role="dialog"
      aria-modal="true"
      aria-label="Clyra app launcher"
      onClick={onClose}
    >
      {/* Light grid — opacity only, not animated */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.28] [background-image:linear-gradient(rgba(15,23,42,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(15,23,42,.035)_1px,transparent_1px)] [background-size:40px_40px]" />

      <div
        className="relative z-10 mx-auto flex h-dvh max-w-[1080px] flex-col items-center px-4 pb-4 pt-6 sm:pt-7"
        onClick={(event) => event.stopPropagation()}
      >
        <motion.header
          initial={{ opacity: 0, y: -4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -3, transition: motionOff ?? LAUNCHER_CLOSE }}
          transition={motionOff ?? LAUNCHER_OPEN}
          className="shrink-0 text-center"
        >
          <h1
            className={
              reduceMotion
                ? "mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.024em] text-slate-950 sm:text-[30px]"
                : "clyra-launcher-title-wash mt-1.5 text-[26px] font-semibold leading-none tracking-[-0.024em] sm:text-[30px]"
            }
          >
            Open an app
          </h1>
          <p className="mt-1.5 text-[12px] text-slate-500 sm:text-[13px]">
            Click one, or turn the wheel with the arrow keys and press Return.
          </p>
        </motion.header>

        <div className="relative flex min-h-0 flex-1 items-center justify-center">
          <motion.div
            className="relative aspect-square w-[min(68vh,660px,92vw)]"
            onPointerMove={followPointer}
            onPointerLeave={() => { inHubRef.current = true; highlightScaleTarget.set(0); }}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98, transition: motionOff ?? LAUNCHER_CLOSE }}
            transition={motionOff ?? LAUNCHER_OPEN}
          >
            <svg
              viewBox="0 0 640 640"
              className="absolute inset-0 h-full w-full overflow-visible"
              aria-hidden="true"
            >
              <circle cx="320" cy="320" r="302" fill="#ffffff" stroke="rgba(148,163,184,.28)" strokeWidth="1" />
              <circle cx="320" cy="320" r={OUTER_RADIUS} fill="rgba(248,250,252,.9)" />
              {tools.map((tool, index) => {
                const start = index * SLICE_ANGLE - SLICE_ANGLE / 2;
                const end = (index + 1) * SLICE_ANGLE - SLICE_ANGLE / 2;
                return (
                  <path
                    key={tool.id}
                    d={wedgePath(start, end)}
                    fill="rgba(255,255,255,.001)"
                    stroke="transparent"
                    strokeWidth="0"
                    onClick={() => openTool(tool)}
                    className="cursor-pointer"
                  />
                );
              })}
              <motion.g
                initial={false}
                style={{ transformBox: "view-box", transformOrigin: "center", pointerEvents: "none", rotate: highlightRotation, scale: highlightScale }}
              >
                <path
                  d={highlightPath}
                  fill="rgba(226,232,240,.55)"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                />
              </motion.g>
              <circle cx="320" cy="320" r="124" fill="#ffffff" stroke="rgba(148,163,184,.22)" strokeWidth="1" />
            </svg>

            {tools.map((tool, index) => {
              const Icon = tool.icon;
              const angle = index * SLICE_ANGLE;
              const [x, y] = point(212, angle);
              const selected = index === activeIndex;
              return (
                <motion.button
                  key={tool.id}
                  type="button"
                  onFocus={() => selectTool(index)}
                  onClick={() => openTool(tool)}
                  initial={{ opacity: 0, scale: 0.92, y: 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{
                    opacity: 0,
                    scale: 0.96,
                    transition: motionOff ?? { ...LAUNCHER_CLOSE, delay: Math.min(index, CASCADE_COUNT - 1) * 0.02 },
                  }}
                  transition={
                    motionOff ?? {
                      ...LAUNCHER_OPEN,
                      delay: 0.06 + tileDelay(index),
                    }
                  }
                  className="absolute z-10 flex w-[110px] -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center outline-none"
                  style={{ left: `${x / 6.4}%`, top: `${y / 6.4}%` }}
                  aria-label={`Open ${tool.label}`}
                >
                  <span
                    className={
                      selected
                        ? "relative grid h-9 w-9 place-items-center text-slate-950 transition-[color,transform] duration-200 ease-out"
                        : "relative grid h-9 w-9 place-items-center text-slate-500 transition-[color,transform] duration-200 ease-out"
                    }
                  >
                    <Icon
                      className={
                        selected
                          ? "h-6 w-6 scale-[1.04] stroke-[2.05] text-slate-900 transition-transform duration-200 ease-out"
                          : "h-6 w-6 stroke-[1.65] transition-transform duration-200 ease-out"
                      }
                    />
                  </span>
                  <span
                    className={
                      selected
                        ? "mt-1 text-[11px] font-bold leading-tight text-slate-950 transition-colors duration-200 sm:text-[12px]"
                        : "mt-1 text-[11px] font-semibold leading-tight text-slate-700 transition-colors duration-200 sm:text-[12px]"
                    }
                  >
                    {tool.shortLabel}
                  </span>
                </motion.button>
              );
            })}

            <div className="absolute left-1/2 top-1/2 z-20 flex h-[24%] w-[24%] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94, transition: motionOff ?? LAUNCHER_CLOSE }}
                transition={motionOff ?? { ...LAUNCHER_OPEN, delay: 0.1 }}
                className="flex flex-col items-center gap-2"
              >
                <Bloub ref={blobRef} state="idle" size={72} color="#3b82f6" background="#ffffff" animateEntrance />
                <span className="max-w-[110px] truncate text-[11px] font-semibold text-slate-700">
                  {activeTool.shortLabel}
                </span>
              </motion.div>
            </div>
          </motion.div>
        </div>

        {generatedApps.length ? (
          <section aria-label="User-generated apps" className="mb-3 w-full max-w-[620px] shrink-0 px-2" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold text-slate-700">My apps</h2>
              <span className="text-[10px] text-slate-400">From Clyra Code</span>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
              {generatedApps.map((app) => (
                <button key={app.projectId} type="button"
                  onClick={() => { onOpenGeneratedProject?.(app.projectId); onClose(); }}
                  className="group flex min-w-[140px] max-w-[200px] shrink-0 flex-col items-start gap-1 rounded-[10px] border border-slate-200/80 bg-white px-3 py-2 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/40">
                  <span className="w-full truncate text-[12px] font-medium text-slate-800">{app.name}</span>
                  <span className="text-[9px] font-medium text-blue-600">User generated</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 3, transition: motionOff ?? LAUNCHER_CLOSE }}
          transition={motionOff ?? { ...LAUNCHER_OPEN, delay: 0.08 }}
          className="mb-2 flex shrink-0 items-center justify-center px-2 py-0.5 text-[10px] font-medium text-slate-400"
        >
          Press{" "}
          <kbd className="mx-1 rounded border border-slate-200/90 bg-white px-1.5 py-0.5 text-[9px] text-slate-600">
            {shortcut("K")}
          </kbd>{" "}
          to close
        </motion.div>

        <motion.nav
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98, transition: motionOff ?? LAUNCHER_CLOSE }}
          transition={motionOff ?? { ...LAUNCHER_OPEN, delay: 0.1 }}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const index = Math.max(
              0,
              Math.min(barActions.length - 1, Math.floor(((event.clientX - rect.left) / rect.width) * barActions.length)),
            );
            setHoveredBarAction(barActions[index]);
          }}
          onPointerLeave={() => setHoveredBarAction(null)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHoveredBarAction(null);
          }}
          className="relative grid w-full max-w-[620px] shrink-0 grid-cols-3 items-center overflow-hidden rounded-full border border-slate-200/90 bg-white p-1 shadow-[0_8px_24px_rgba(15,23,42,.06)]"
        >
          <AnimatePresence>
            {hoveredBarAction ? (
              <motion.div
                className="clyra-workflow-tab__hover pointer-events-none absolute bottom-1 top-1 rounded-full"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1, x: `calc(${barActions.indexOf(hoveredBarAction)} * 100%)` }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 780, damping: 44, mass: 0.1 }
                }
                style={{
                  left: 4,
                  top: 4,
                  bottom: 4,
                  height: "auto",
                  width: "calc((100% - 8px) / 3)",
                  zIndex: 0,
                  translate: "none",
                }}
              />
            ) : null}
          </AnimatePresence>
          <button
            type="button"
            onMouseEnter={() => setHoveredBarAction("resume")}
            onFocus={() => setHoveredBarAction("resume")}
            onClick={() => openTool(tools.find((tool) => tool.id === readLastTool()) || tools[0])}
            className="relative z-10 flex h-10 items-center justify-center gap-2 rounded-full text-[10px] font-semibold text-slate-500 transition-[color,transform] duration-200 hover:text-slate-950 active:scale-[.98]"
          >
            <Clock3 className="h-4 w-4" />
            Resume
          </button>
          <button
            type="button"
            onMouseEnter={() => setHoveredBarAction("open")}
            onFocus={() => setHoveredBarAction("open")}
            onClick={() => openTool(activeTool)}
            className="relative z-10 flex h-10 items-center justify-center gap-2 rounded-full text-[10px] font-semibold text-slate-600 transition-[color,transform] duration-200 hover:text-slate-950 active:scale-[.98]"
          >
            <Grid2X2 className="h-4 w-4" />
            Open {activeTool.shortLabel}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseEnter={() => setHoveredBarAction("chat")}
            onFocus={() => setHoveredBarAction("chat")}
            onClick={() => openTool(quickTool)}
            className="relative z-10 flex h-10 items-center justify-center gap-2 rounded-full text-[10px] font-semibold text-slate-500 transition-[color,transform] duration-200 hover:text-slate-950 active:scale-[.98]"
          >
            <QuickToolIcon className="h-4 w-4" />
            Open {quickTool.shortLabel}
          </button>
        </motion.nav>
      </div>
    </motion.div>
  );
}
