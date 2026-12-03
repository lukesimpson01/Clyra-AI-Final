import { useNativeOcclusion } from "../lib/nativeOcclusion";
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ArrowLeftRight, Bookmark, Check, PanelRightClose, PictureInPicture2, Plus, Trash2, X } from "lucide-react";
import { applyWorkspace, clampFloat, deleteWorkspace, detach, dockApp, floatApp, loadLayout, resolveRoles, saveLayout, saveWorkspace, type Layout, type Role } from "../lib/taskViewLayout";
import { cn } from "../lib/utils";
import { getElectronDesktop } from "../lib/electron-runtime";
import { readTaskViewMode, TASK_VIEW_MODE_EVENT, type TaskViewMode } from "../lib/taskViewMode";
import { BloubPauseContext } from "./bloub/BloubPauseContext";

/** @deprecated: retained temporarily for Electron's native BrowserView bridge. */
export type TaskViewPreview = { src: string; width: number; height: number; nativeLayer?: unknown };

export type TaskViewTab = {
  id: string;
  label: string;
  /** The real mounted Clyra application. Never a re-rendered thumbnail. */
  content: ReactNode;
};

type Rect = { left: number; top: number; width: number; height: number };
type Phase = "closed" | "opening" | "open" | "closing";
type ExitingTab = { tab: TaskViewTab; target: Rect; scale: number };
type Drag = {
  id: string; pointerId: number; startX: number; startY: number; origin: Rect; dx: number; dy: number; moved: boolean;
  /** 3D lift: the grabbed card's arc position and scale, the pointer velocity and the eased tilt it produces. */
  mode3d?: boolean; cx: number; cy: number; s: number; lastX: number; lastY: number; lastT: number; vx: number; vy: number; tx: number; ty: number; tz: number; raf: number;
};
/** Velocity-driven tilt limits (degrees) and the lift above the arc. Subtle: the card stays readable. */
const TILT_Y = 7;
const TILT_X = 5;
const TILT_Z = 2;
const LIFT_Z = 48;
const dragPose3d = (d: Drag, w: number, h: number) => poseTransform({ x: d.cx + d.dx, y: d.cy + d.dy, z: LIFT_Z, rx: d.tx, ry: d.ty, rz: d.tz, s: d.s * 1.04 }, w, h);

/*
 * Task View is one light surface that rearranges itself around what you do. Every window is the real, mounted app
 * at its full size; a single compositor transform places it (index.css, "Task View · light spatial overview"). The
 * zoom out, the reflow after a window closes, drag-to-reorder and the zoom back in all move that one property, so
 * windows travel from where they are to where they go instead of disappearing and reappearing.
 */

// Keep in step with the transform transitions in index.css (open 820 ms + up to 182 ms stagger, close 700 ms, tab close 220 ms fade).
const OPEN_MS = 1010;
const CLOSE_MS = 740;
/** The 3D layouts open in two beats (the app zooms out, then the others fan out from behind it) and close in two (the others
 * fold away, then the app zooms in), so they take longer than the grid. */
const OPEN_3D_MS = 1200;
const CLOSE_3D_MS = 1080;
/** How long the 3D opening keeps animating: the zoom out, then the cards fanning out one after another. */
const INTRO_3D_MS = 2100;
const TAB_CLOSE_MS = 260;
// Switching apps outside Task View: the whole workspace slides as one surface.
// Outgoing travels to -direction×W, incoming from +direction×W, sharing one ease.
const SWITCH_MS = 500;
// A long, weightless macOS-style ease: a gentle ease-in, a steady flowing
// middle and a gradual ease-out, with no snap at either end. Both windows share
// the one curve so they stay in perfect lockstep.
const SWITCH_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const GAP = 36;
const PAD_X = 48;
const PAD_Y = 52;
const PAD_TOP = 48;
const LABEL_H = 28;
const DRAG_THRESHOLD = 5;
const emptyRect: Rect = { left: 0, top: 0, width: 1, height: 1 };
const KNOWN_APPS = ["chat", "vibe", "clip", "browser", "companion", "study", "notes", "spotify", "maps", "bots", "studio", "fake-text", "would-rather", "reddit-story"];

/**
 * The 3D arrangement: the focused app faces you at the centre of a shallow arc and its neighbours recede to either
 * side, turned toward the centre. Each pose is one transform about the window's own centre, so the same real mounted
 * app moves between 2D, 3D and full screen without ever being re-rendered.
 */
export type Pose3D = { transform: string; scale: number; depth: number; x: number; y: number; z: number; angle: number; roll: number };
export type PoseParts = { x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; s: number };
export type TrackStyle = "stack" | "carousel";
/** One fixed function list for every 3D pose, so any two poses (closed, arc, lifted) interpolate part by part. */
export const poseTransform = (p: PoseParts, w: number, h: number) =>
  `translate3d(${p.x}px, ${p.y}px, ${p.z}px) rotateX(${p.rx ?? 0}deg) rotateY(${p.ry ?? 0}deg) rotateZ(${p.rz ?? 0}deg) scale(${p.s}) translate3d(${-w / 2}px, ${-h / 2}px, 0px)`;
/** How far a card is turned in toward the middle (degrees). The centred card faces you; the ones either side lean in. */
const MAX_YAW = 62;
/** The lean of the app in the middle of the carousel (degrees). */
/** Dragging cards to rearrange their order is switched off for now; the code stays so it can be turned back on. */
const REORDER_ENABLED = false;
/**
 * Where one card sits on the 3D track at a (fractional) distance from the centre. Continuous, so a swipe is just `pos`
 * changing. Every card keeps one scale (the apparent size comes from depth), so the browser never has to repaint an app
 * at a new size while the track moves, and the cards lean in and sit close together like a hand of cards.
 */
export function poseAtOffset(offset: number, source: Rect, style: TrackStyle = "carousel", ctx?: { index: number; count: number }): Pose3D {
  if (style === "stack") {
    // One fixed fan, centred on the screen: every app turned the same way (its right edge toward you), packed so each
    // one shows a strip of itself past the one in front, the row leaning a little more toward its ends. The app you are on
    // comes forward and sits on top; moving to another only changes which one that is.
    const count = Math.max(1, ctx?.count ?? 1);
    const index = ctx?.index ?? 0;
    const room = Math.max(180, source.height - PAD_TOP - PAD_Y - LABEL_H);
    const scale = clamp(Math.min(0.48, room / source.height), 0.18, 0.6);
    const cardW = source.width * scale;
    const step = count > 1 ? Math.min(cardW * 0.34, (source.width * 0.9 - cardW * 0.7) / (count - 1)) : 0;
    const fromMiddle = index - (count - 1) / 2;
    const reach = Math.abs(fromMiddle);
    const near = Math.abs(offset);
    const forward = Math.max(0, 1 - near);
    return {
      transform: "",
      scale,
      // Layer order runs left to right: the leftmost app is on top, each one to its right a layer further back.
      depth: forward > 0.5 ? 120 : 90 - index,
      x: source.width / 2 + fromMiddle * step,
      y: PAD_TOP + (room + LABEL_H) / 2 + 6 + fromMiddle * 5,
      z: -index * 30 + forward * 70,
      angle: -(45 + Math.min(reach, 3) * 1.5),
      roll: 0,
    };
  }
  const availH = Math.max(180, source.height - PAD_TOP - PAD_Y - LABEL_H);
  const scale = clamp(Math.min(0.46, availH / source.height), 0.18, 0.6);
  const distance = Math.abs(offset);
  const side = Math.sign(offset);
  const first = Math.min(distance, 1);
  const rest = Math.min(Math.max(distance - 1, 0), 3);
  const x = source.width / 2 + side * (source.width * 0.27 * first + source.width * 0.075 * rest);
  const y = PAD_TOP + (availH + LABEL_H) / 2 + 6;
  const z = -(150 * first + 45 * rest);
  // The app in the middle faces straight on; it only turns as it moves toward the sides.
  const lean = clamp(offset, -1, 1);
  const angle = -lean * MAX_YAW;
  return { transform: "", scale, depth: 100 - Math.round(distance * 10), x, y, z, angle, roll: 0 };
}
/** Where a card's corners land on screen: the CSS transform chain and the host's perspective, worked out by hand. */
function projectCard(pose: Pose3D, w: number, h: number, originX: number, originY: number, distance: number): Array<[number, number]> {
  const rz = (pose.roll * Math.PI) / 180;
  const ry = (pose.angle * Math.PI) / 180;
  return ([[0, 0], [w, 0], [w, h], [0, h]] as Array<[number, number]>).map(([cx, cy]) => {
    let x = (cx - w / 2) * pose.scale;
    let y = (cy - h / 2) * pose.scale;
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
    const z0 = -x * Math.sin(ry);
    x = x * Math.cos(ry);
    x += pose.x; y += pose.y;
    const z = z0 + pose.z;
    const k = distance / Math.max(1, distance - z);
    return [originX + (x - originX) * k, originY + (y - originY) * k] as [number, number];
  });
}
function insideQuad(px: number, py: number, quad: Array<[number, number]>) {
  let sign = 0;
  for (let i = 0; i < 4; i += 1) {
    const [ax, ay] = quad[i];
    const [bx, by] = quad[(i + 1) % 4];
    const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (cross !== 0) { if (sign !== 0 && Math.sign(cross) !== sign) return false; sign = Math.sign(cross); }
  }
  return true;
}
export function computeTaskViewPoses3D(count: number, pos: number, source: Rect, style: TrackStyle = "carousel"): Pose3D[] {
  return Array.from({ length: count }, (_, index) => {
    const pose = poseAtOffset(index - pos, source, style, { index, count });
    return { ...pose, transform: poseTransform({ x: pose.x, y: pose.y, z: pose.z, ry: pose.angle, rz: pose.roll, s: pose.scale }, source.width, source.height) };
  });
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Chooses the grid with the largest live-window scale, retaining its ratio. */
export function computeTaskViewCards(count: number, source: Rect, viewport: Rect): Rect[] {
  if (!count) return [];
  const availableW = Math.max(240, viewport.width - PAD_X * 2);
  const availableH = Math.max(180, viewport.height - PAD_TOP - PAD_Y);
  let best: { columns: number; scale: number } | null = null;
  for (let columns = 1; columns <= Math.min(count, 6); columns += 1) {
    const rows = Math.ceil(count / columns);
    const cellW = (availableW - GAP * (columns - 1)) / columns;
    const cellH = (availableH - GAP * (rows - 1)) / rows - LABEL_H;
    const scale = Math.min(cellW / source.width, cellH / source.height, 1);
    if (!best || scale > best.scale) best = { columns, scale };
  }
  const columns = best?.columns ?? 1;
  const rows = Math.ceil(count / columns);
  const scale = Math.max(0.08, best?.scale ?? 1);
  const width = source.width * scale;
  const height = source.height * scale;
  const cellW = (availableW - GAP * (columns - 1)) / columns;
  const usedH = rows * (height + LABEL_H) + GAP * (rows - 1);
  const top0 = viewport.top + PAD_TOP + Math.max(0, (availableH - usedH) / 2);
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns);
    const col = index % columns;
    // A short last row is centred, the way Mission Control balances an uneven set of windows.
    const inRow = row === rows - 1 ? count - row * columns : columns;
    const rowW = inRow * cellW + GAP * (inRow - 1);
    const left0 = viewport.left + PAD_X + (availableW - rowW) / 2;
    return {
      left: left0 + col * (cellW + GAP) + (cellW - width) / 2,
      top: top0 + row * (height + LABEL_H + GAP),
      width,
      height,
    };
  });
}

export const placed = (rect: Rect, scale: number) => `translate3d(${rect.left}px, ${rect.top}px, 0) scale(${scale})`;
/** A slightly smaller pose about the window's own centre: where a window fades in from and back out to. */
const recessed = (rect: Rect, scale: number) => {
  const shrink = 0.965;
  return `translate3d(${rect.left + (rect.width * (1 - shrink)) / 2}px, ${rect.top + (rect.height * (1 - shrink)) / 2}px, 0) scale(${scale * shrink})`;
};
const FULL = "translate3d(0px, 0px, 0) scale(1)";

export type TaskViewHandle = { closeToActive: () => void; toggle: () => void };

export const WorkspaceTaskView = memo(forwardRef<TaskViewHandle, {
  open: boolean;
  tabs: TaskViewTab[];
  activeId: string;
  /** Slide direction for a normal tab-bar switch: 1 = enter from right, -1 = enter from left, 0 = no slide. */
  switchDirection?: number;
  onSelect: (id: string) => void;
  onClose: () => void;
  onCloseTab: (id: string) => void;
  /** Fires when the user drags a window to a new slot. */
  onReorder?: (orderedIds: string[]) => void;
  /** Every app that can be opened from the side dock, and whether it is open now. */
  launchable?: Array<{ id: string; label: string; open: boolean }>;
  onOpenApp?: (id: string) => void;
  /** The apps the layout keeps on screen (panes, floats, docked peeks), so the shell keeps them mounted and live. */
  onPinnedChange?: (ids: string[]) => void;
}>(function WorkspaceTaskView({ open, tabs, activeId, switchDirection = 0, onSelect, onClose, onCloseTab, onReorder, launchable = [], onOpenApp, onPinnedChange }, ref) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<Rect>(emptyRect);
  // Which layout Task View uses is a setting; it follows the setting live.
  const [mode, setMode] = useState<TaskViewMode>(() => readTaskViewMode());
  useEffect(() => {
    const sync = () => setMode(readTaskViewMode());
    window.addEventListener(TASK_VIEW_MODE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(TASK_VIEW_MODE_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const trackStyle: TrackStyle = mode === "stack" ? "stack" : "carousel";
  const openMsRef = useRef(OPEN_MS);
  const closeMsRef = useRef(CLOSE_MS);
  openMsRef.current = mode === "2d" ? OPEN_MS : OPEN_3D_MS;
  closeMsRef.current = mode === "2d" ? CLOSE_MS : CLOSE_3D_MS;
  const styleRef = useRef<TrackStyle>(trackStyle);
  styleRef.current = trackStyle;
  const modeRef = useRef<TaskViewMode>(mode);
  modeRef.current = mode;
  const is3d = mode !== "2d";
  const [focusIndex, setFocusIndex] = useState(0);
  // The workspace arrangement (split, floating windows, side dock, saved workspaces): one persisted source of truth.
  const [layout, setLayout] = useState<Layout>(() => loadLayout(KNOWN_APPS));
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [layoutMotion, setLayoutMotion] = useState(false);
  const layoutMotionTimer = useRef<number | null>(null);
  /** Applies a layout change, easing apps to their new sizes unless the change is a live drag. */
  const commitLayout = useCallback((update: (current: Layout) => Layout, animate = true) => {
    if (animate) {
      setLayoutMotion(true);
      if (layoutMotionTimer.current != null) window.clearTimeout(layoutMotionTimer.current);
      layoutMotionTimer.current = window.setTimeout(() => setLayoutMotion(false), 520);
    }
    setLayout(update);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => saveLayout(layout), 250);
    return () => window.clearTimeout(timer);
  }, [layout]);
  // Still pictures of the apps, taken while each one is on screen. Cards that are not at the centre of the 3D track show
  // these instead of drawing a live app, which is what keeps a crowd of open apps light.
  const [snaps, setSnaps] = useState<Record<string, string>>({});
  const snapsRef = useRef(snaps);
  snapsRef.current = snaps;
  const [dockOpen, setDockOpen] = useState(false);
  const [workspaceMenu, setWorkspaceMenu] = useState(false);
  const [floatOrder, setFloatOrder] = useState<string[]>([]);
  // Mounts "closed" (the active app exactly as it was on screen), then flips to "opening" once that frame is
  // painted, so the zoom always starts from the real window rather than a blank or pre-placed frame.
  const [phase, setPhase] = useState<Phase>("closed");
  // Native previews and the browser paint above everything, so while Task View moves the windows around they step aside.
  useNativeOcclusion(phase !== "closed");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // True for the length of the 3D opening: the app zooms out first, then the others fan out from behind it. It outlasts the
  // `opening` phase, so interacting with the overview can start while the last cards are still arriving.
  const [intro, setIntro] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [exitingTab, setExitingTab] = useState<ExitingTab | null>(null);
  const [liveOrder, setLiveOrder] = useState<string[] | null>(null);
  // Most recently used first: the app you were just in, then the one before it, and so on. The stack is laid out this way.
  const recentRef = useRef<string[]>([activeId]);
  // Kept up to date while rendering, so the very render that follows a switch already has the new order.
  if (recentRef.current[0] !== activeId) recentRef.current = [activeId, ...recentRef.current.filter((id) => id !== activeId)].slice(0, 24);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const completionRef = useRef<number | null>(null);
  const tabCloseTimerRef = useRef<number | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const suppressClickRef = useRef(false);
  const windowEls = useRef(new Map<string, HTMLDivElement>());
  const domOrderRef = useRef<string[]>([]);
  useEffect(() => { if (phase === "closed") setHoveredId(null); }, [phase]);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  // The in-flight workspace slide: which window is outgoing, which way it
  // travels, and whether the incoming window has been placed at its off-screen
  // start (entering=false) or is now gliding toward 0 (entering=true).
  const [switchAnim, setSwitchAnim] = useState<{ from: string; direction: -1 | 1; entering: boolean } | null>(null);
  const switchDirectionRef = useRef(switchDirection);
  switchDirectionRef.current = switchDirection;
  const previousActiveRef = useRef(activeId);

  // Detect the switch during render (not in an effect) so the outgoing window is
  // committed as "leaving" in the SAME render that changes the active app. An
  // effect runs after paint, which would let the outgoing app flash to its
  // hidden recessed pose for a frame before the slide starts.
  if (previousActiveRef.current !== activeId) {
    const outgoing = previousActiveRef.current;
    previousActiveRef.current = activeId;
    // A selection from Task View has already zoomed the new app to full size; only a normal switch slides.
    if (outgoing !== activeId && phaseRef.current === "closed") {
      const direction = switchDirectionRef.current;
      if (direction === 0) {
        // No slide (Task-View selection): keep the outgoing window a beat so the
        // hand-off is never a blank frame, then release it.
        setLeavingId(outgoing);
      } else {
        setSwitchAnim({ from: outgoing, direction: direction > 0 ? 1 : -1, entering: false });
      }
    }
  }

  // Start the slide on this very frame. The incoming window is already committed
  // off-screen with its transition disabled; force a synchronous layout flush so
  // the browser records that pose, then flip both windows to their targets in the
  // same commit. The browser sees the two poses in separate style passes and runs
  // the transition immediately — no rAF wait, no dead frame before motion.
  useLayoutEffect(() => {
    if (!switchAnim || switchAnim.entering) return;
    if (hostRef.current) void hostRef.current.getBoundingClientRect();
    setSwitchAnim((current) => (current && !current.entering ? { ...current, entering: true } : current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [switchAnim]);

  // Release the switch once the slide has finished so the outgoing window can
  // drop back to its recessed pose and the windows' CSS transitions return to
  // `none` (the latter keeps the compositor layer count and per-frame cost down
  // between switches, instead of leaving the slide transition hot forever).
  useEffect(() => {
    if (!switchAnim?.entering) return;
    const timer = window.setTimeout(() => setSwitchAnim(null), SWITCH_MS + 60);
    return () => window.clearTimeout(timer);
  }, [switchAnim?.entering]);

  useEffect(() => {
    if (!leavingId) return;
    const timer = window.setTimeout(() => setLeavingId(null), 80);
    return () => window.clearTimeout(timer);
  }, [leavingId]);

  const measure = useCallback(() => {
    const rect = hostRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 2 || rect.height < 2) return;
    setSource((current) => (current.width === rect.width && current.height === rect.height ? current : { left: 0, top: 0, width: rect.width, height: rect.height }));
  }, []);
  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (hostRef.current) observer.observe(hostRef.current);
    return () => observer.disconnect();
  }, [measure]);

  // While dragging, neighbours reflow to the in-progress order before the drop.
  const orderedTabs = useMemo(() => {
    if (mode === "stack" || mode === "carousel") {
      // Both 3D layouts go by use. The order is fixed for as long as Task View is open (the app you are on does not change).
      const rank = (id: string) => { const at = recentRef.current.indexOf(id); return at === -1 ? 1000 : at; };
      const byUse = tabs.map((tab, index) => ({ tab, index })).sort((a, b) => rank(a.tab.id) - rank(b.tab.id) || a.index - b.index).map((entry) => entry.tab);
      if (mode === "stack") return byUse;
      // The carousel puts the app you are on in the middle and deals the rest out to either side, the most recent first, so
      // with three or more apps there is always one on each side.
      const right: TaskViewTab[] = [];
      const left: TaskViewTab[] = [];
      byUse.slice(1).forEach((tab, at) => (at % 2 === 0 ? right : left).push(tab));
      return [...left.reverse(), byUse[0], ...right].filter(Boolean);
    }
    if (!liveOrder) return tabs;
    const byId = new Map(tabs.map((tab) => [tab.id, tab]));
    const next = liveOrder.map((id) => byId.get(id)).filter((tab): tab is TaskViewTab => Boolean(tab));
    return next.length === tabs.length ? next : tabs;
  }, [activeId, liveOrder, mode, tabs]);
  const cards = useMemo(() => computeTaskViewCards(orderedTabs.length, source, source), [orderedTabs.length, source]);
  const scale = cards[0] ? cards[0].width / Math.max(1, source.width) : 1;
  const activeIndex = Math.max(0, orderedTabs.findIndex((tab) => tab.id === activeId));
  // Opening Task View in 3D always starts centred on the app you were using.
  const safeFocus = clamp(focusIndex, 0, Math.max(0, orderedTabs.length - 1));

  // The 3D track: one fractional position, moved by a spring. Frames are written straight to the windows (no
  // re-render per frame); React only learns which card is centred. Critically damped, so it eases in and out and
  // never overshoots; light enough to run on every frame with live apps on the track.
  const track = useRef({ pos: 0, vel: 0, target: 0, raf: 0, last: 0, holding: false });
  const sizesRef = useRef(new Map<string, { w: number; h: number }>());
  const orderedIdsRef = useRef<string[]>([]);
  orderedIdsRef.current = orderedTabs.map((tab) => tab.id);
  const centredRef = useRef(0);
  const written = useRef(new Map<string, string>());
  const maxIndex = () => Math.max(0, orderedIdsRef.current.length - 1);
  /** Past either end the track resists, like a rubber band, instead of stopping dead. */
  const rubber = (value: number) => (value < 0 ? value * 0.35 : value > maxIndex() ? maxIndex() + (value - maxIndex()) * 0.35 : value);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const reHover = useRef<() => void>(() => undefined);
  const hoverLive = useRef<string | null>(null);
  const hoverStage = useRef(0);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const selectingIdRef = useRef<string | null>(null);
  selectingIdRef.current = selectingId;
  const phaseNow = useRef(phase);
  phaseNow.current = phase;
  /**
   * Which cards are live and which are a picture. At the centre (or under the pointer, once it has rested there a
   * moment) an app is live; everywhere else it is its last picture, and cards far from the track are not drawn at all.
   * An arriving card is drawn live beneath its picture for a moment first, so nothing blank shows when the picture
   * steps aside. While Task View closes, only the app being opened goes live.
   */
  const applyModes = useCallback(() => {
    const t = track.current;
    const closing = phaseNow.current === "closing";
    const target = closing ? selectingIdRef.current ?? activeIdRef.current : null;
    orderedIdsRef.current.forEach((id, index) => {
      const el = windowEls.current.get(id);
      if (!el) return;
      const distance = Math.abs(index - t.pos);
      let mode: string;
      if (modeRef.current === "2d") {
        // The grid: the app you are on is live, every other app is its picture (or a plain titled card until it has one).
        const front = selectingIdRef.current ?? activeIdRef.current;
        mode = id === front ? "live" : snapsRef.current[id] ? "snap" : "blank";
      } else if (!snapsRef.current[id]) {
        // An app with no picture yet is a plain titled card until the pointer rests on it or it reaches the centre.
        mode = closing ? (id === target ? "live" : "blank") : distance < 0.12 || (hoverLive.current === id && hoverStage.current === 2) ? "live" : hoverLive.current === id && hoverStage.current === 1 ? "warm" : "blank";
      } else if (closing) mode = id === target ? "live" : "snap";
      else if (distance < 0.12 || (hoverLive.current === id && hoverStage.current === 2)) mode = "live";
      else if (hoverLive.current === id && hoverStage.current === 1) mode = "warm";
      else mode = distance <= 0.9 ? "warm" : "snap";
      if (el.dataset.snap !== mode) el.dataset.snap = mode;
      if (closing || modeRef.current === "2d") return;
      // Whole on or whole off: a partly transparent layer needs its own offscreen surface, which is what makes a crowd slow.
      const alpha = styleRef.current !== "stack" && distance > 2.45 ? "0" : "";
      if (el.style.opacity !== alpha) el.style.opacity = alpha;
    });
  }, []);
  const writeTrack = useCallback(() => {
    const t = track.current;
    orderedIdsRef.current.forEach((id, index) => {
      const el = windowEls.current.get(id);
      if (!el || (dragRef.current?.mode3d && dragRef.current.id === id)) return;
      const pose = poseAtOffset(index - t.pos, sourceRef.current, styleRef.current, { index, count: orderedIdsRef.current.length });
      const size = sizesRef.current.get(id) ?? { w: sourceRef.current.width, h: sourceRef.current.height };
      const next = poseTransform({ x: pose.x, y: pose.y, z: pose.z, ry: pose.angle, rz: pose.roll, s: pose.scale }, size.w, size.h);
      // Far cards share one resting place, so most frames only the few near the centre actually change.
      // A plain transform write touches only this element; a custom property would make the browser walk the whole app inside it.
      if (written.current.get(id) !== next) { written.current.set(id, next); el.style.transform = next; el.style.zIndex = String(pose.depth); }
      // Cards well off the track are not drawn at all, so a crowd of open apps costs the same as a handful. They
      // switch on just before they come into view.
    });
    applyModes();
    const nearest = clamp(Math.round(t.pos), 0, maxIndex());
    if (nearest !== centredRef.current) { centredRef.current = nearest; setFocusIndex(nearest); }
  }, []);
  // While the track moves, the apps on it hold their CSS animations still (pausing the running animation objects restyles
  // nothing). Every animated layer would otherwise be repainted at full size on every frame, for every open app.
  const frozen = useRef<Animation[]>([]);
  const freezeApps = useCallback(() => {
    if (frozen.current.length || typeof document.getAnimations !== "function") return;
    frozen.current = document.getAnimations().filter((animation) => animation.playState === "running" && (animation.effect as KeyframeEffect | null)?.target?.closest?.(".clyra-task-view__surface"));
    frozen.current.forEach((animation) => animation.pause());
  }, []);
  const thawApps = useCallback(() => {
    frozen.current.forEach((animation) => { try { animation.play(); } catch { /* the element is gone */ } });
    frozen.current = [];
  }, []);
  const stopTrack = useCallback(() => {
    thawApps();
    const t = track.current;
    if (t.raf) cancelAnimationFrame(t.raf);
    t.raf = 0;
    hostRef.current?.setAttribute("data-swiping", "false");
    reHover.current();
  }, [thawApps]);
  const tick = useCallback((now: number) => {
    const t = track.current;
    const dt = clamp((now - t.last) / 1000, 0.001, 0.034);
    t.last = now;
    if (!t.holding) {
      const stiffness = 90;
      const damping = 2 * Math.sqrt(stiffness);
      t.vel += (-stiffness * (t.pos - t.target) - damping * t.vel) * dt;
      t.pos += t.vel * dt;
      if (Math.abs(t.pos - t.target) < 0.0015 && Math.abs(t.vel) < 0.02) {
        t.pos = t.target;
        t.vel = 0;
        writeTrack();
        stopTrack();
        return;
      }
    }
    writeTrack();
    t.raf = requestAnimationFrame(tick);
  }, [stopTrack, writeTrack]);
  const kickTrack = useCallback(() => {
    const t = track.current;
    // Cards sliding under a still pointer must not churn hover state: one clear, then hover is ignored until it settles.
    if (hostRef.current?.dataset.swiping !== "true") { setHoveredId(null); freezeApps(); hoverTabRef.current = null; hoverLive.current = null; }
    hostRef.current?.setAttribute("data-swiping", "true");
    if (!t.raf) { t.last = performance.now(); t.raf = requestAnimationFrame(tick); }
  }, [freezeApps, tick]);
  const goTo = useCallback((index: number) => {
    track.current.holding = false;
    track.current.target = clamp(Math.round(index), 0, maxIndex());
    kickTrack();
  }, [kickTrack]);
  // Opening in 3D always starts centred on the app you were using.
  useEffect(() => {
    if (!open) return;
    track.current.pos = track.current.target = activeIndex;
    track.current.vel = 0;
    centredRef.current = activeIndex;
    setFocusIndex(activeIndex);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopTrack(), [stopTrack]);
  // React wrote every window's transform in this render, so the frame writer must not trust what it wrote before.
  written.current.clear();
  // The track's culling (opacity) only applies while the 3D overview is open; every other state gets CSS back in charge.
  useEffect(() => {
    if (is3d && phase === "open") { writeTrack(); return; }
    // Opening and closing keep the pictures (and the grid always uses them): the animations then move light cards, not
    // eight live apps.
    if (phase === "opening" || phase === "closing" || (!is3d && phase === "open")) { applyModes(); return; }
    // Back to the plain working view: the apps that are not shown stay fully transparent, so they are ready to fade in
    // when Task View next opens (clearing the track's culling must not make them visible).
    windowEls.current.forEach((el) => {
      const shown = el.classList.contains("is-front") || el.classList.contains("is-leaving") || el.classList.contains("is-peek");
      const want = shown ? "" : "0";
      if (el.style.opacity !== want) el.style.opacity = want;
      delete el.dataset.snap;
    });
  }, [applyModes, is3d, phase, snaps, writeTrack]);
  const capturing = useRef(false);
  /** Resolves true when a usable picture was kept. A near-blank one (the app had not painted yet) is thrown away. */
  const capture = useCallback(async (id: string): Promise<boolean> => {
    const desktop = getElectronDesktop();
    const rect = hostRef.current?.getBoundingClientRect();
    // The browser is a native view the page capture cannot see; a pane the user floated would be baked into the picture.
    if (!desktop?.taskView?.snapshot || !rect || rect.width < 200 || id === "browser" || capturing.current) return true;
    if (Object.keys(layoutRef.current.floats).length || layoutRef.current.docked.length) return true;
    // Only photograph the app itself: not under Settings, a dialog or the launcher, and not while anything is mid-animation
    // (a capture stalls the frame, and a morph caught half way would be baked into the picture).
    if (document.querySelector(".clys-window, [role='dialog'], [aria-modal='true']") || document.documentElement.dataset.launcher) return false;
    if (typeof document.getAnimations === "function" && document.getAnimations().some((animation) => animation.playState === "running" && animation.effect && animation.effect.getComputedTiming().iterations !== Infinity)) return false;
    capturing.current = true;
    try {
      const result = await desktop.taskView.snapshot({ bounds: { x: rect.left, y: rect.top, width: rect.width, height: rect.height }, maxWidth: Math.round(rect.width * 0.9) });
      if (result?.ok && result.src && result.src.length > 20000) { setSnaps((current) => ({ ...current, [id]: result.src as string })); return true; }
      return false;
    } catch { return true; /* a missing picture just means the card stays live */ } finally { capturing.current = false; }
  }, []);
  // Take the picture a moment after an app settles on screen, and again after the person stops using it.
  useEffect(() => {
    if (phase !== "closed" || switchAnim) return;
    let tries = 0;
    const attempt = async () => { const kept = await capture(activeId); if (!kept && tries++ < 9) timer = window.setTimeout(() => void attempt(), 1000); };
    let timer = window.setTimeout(() => void attempt(), 900);
    const again = () => { window.clearTimeout(timer); tries = 0; timer = window.setTimeout(() => void attempt(), 1300); };
    window.addEventListener("pointerup", again, true);
    window.addEventListener("keyup", again, true);
    window.addEventListener("wheel", again, { capture: true, passive: true });
    return () => { window.clearTimeout(timer); window.removeEventListener("pointerup", again, true); window.removeEventListener("keyup", again, true); window.removeEventListener("wheel", again, true); };
  }, [activeId, capture, phase, switchAnim]);
  const trackPos = track.current.pos;
  const poses3d = is3d ? computeTaskViewPoses3D(orderedTabs.length, trackPos, source, trackStyle) : [];
  /** One card is this many pixels of finger travel. */
  const stepPx = () => Math.max(160, styleRef.current === "stack" ? sourceRef.current.width * 0.16 : sourceRef.current.width * 0.27 * 0.9);

  const settle = useCallback((next: Phase, duration: number, complete?: () => void) => {
    if (completionRef.current != null) window.clearTimeout(completionRef.current);
    setPhase(next);
    completionRef.current = window.setTimeout(() => {
      completionRef.current = null;
      complete?.();
    }, duration);
  }, []);

  useEffect(() => {
    if (open) {
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => settle("opening", openMsRef.current, () => setPhase("open")));
      });
      return () => { cancelAnimationFrame(raf1); if (raf2) cancelAnimationFrame(raf2); };
    }
    if (phaseRef.current !== "closed") settle("closing", closeMsRef.current, () => setPhase("closed"));
    return undefined;
  }, [open, settle]);
  const introTimer = useRef(0);
  useEffect(() => {
    if (phase !== "opening" || mode === "2d") return;
    // Not cleared when the phase moves on from `opening`: the intro runs its full length either way.
    window.clearTimeout(introTimer.current);
    setIntro(true);
    introTimer.current = window.setTimeout(() => setIntro(false), INTRO_3D_MS);
  }, [mode, phase]);
  useEffect(() => () => window.clearTimeout(introTimer.current), []);
  useEffect(() => () => {
    if (completionRef.current != null) window.clearTimeout(completionRef.current);
    if (tabCloseTimerRef.current != null) window.clearTimeout(tabCloseTimerRef.current);
  }, []);

  useEffect(() => { if (phase === "closed") thawApps(); }, [phase, thawApps]);
  const closeToActive = useCallback(() => {
    if (phaseRef.current === "closed" || phaseRef.current === "closing") return;
    if (!tabs.length) return;
    settle("closing", closeMsRef.current, () => { setPhase("closed"); onClose(); });
  }, [onClose, settle, tabs.length]);

  const select = useCallback((id: string) => {
    if (phaseRef.current === "closing" || selectingId) return;
    // The apps hold still while the chosen one comes forward; they thaw once Task View is gone.
    freezeApps();
    setSelectingId(id);
    settle("closing", closeMsRef.current, () => { setPhase("closed"); setSelectingId(null); onSelect(id); });
  }, [freezeApps, onSelect, selectingId, settle]);

  const toggle = useCallback(() => {
    // Interruptible: pressing again mid-close sends the windows straight back out from wherever they are.
    if (phaseRef.current === "closing") {
      setSelectingId(null);
      settle("opening", openMsRef.current, () => setPhase("open"));
      return;
    }
    closeToActive();
  }, [closeToActive, settle]);
  useImperativeHandle(ref, () => ({ closeToActive, toggle }), [closeToActive, toggle]);

  const closeTab = useCallback((id: string) => {
    if (phaseRef.current !== "open" || exitingTab) return;
    const index = orderedTabs.findIndex((tab) => tab.id === id);
    const tab = orderedTabs[index];
    const target = cards[index];
    if (!tab || !target) return;
    // The window fades where it stands while its neighbours glide into the space it leaves.
    setExitingTab({ tab, target, scale });
    onCloseTab(id);
    if (tabCloseTimerRef.current != null) window.clearTimeout(tabCloseTimerRef.current);
    tabCloseTimerRef.current = window.setTimeout(() => {
      tabCloseTimerRef.current = null;
      setExitingTab(null);
    }, TAB_CLOSE_MS);
  }, [cards, exitingTab, onCloseTab, orderedTabs, scale]);

  // Keyboard: arrows walk the grid, Enter opens, Escape returns to the active app.
  useEffect(() => {
    if (phase === "closed") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeToActive(); return; }
      if (phaseRef.current !== "open" || !orderedTabs.length) return;
      if (is3d) {
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); goTo(Math.round(track.current.target) - 1); }
        else if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); goTo(Math.round(track.current.target) + 1); }
        else if (event.key === "Enter") { const tab = orderedTabs[clamp(Math.round(track.current.target), 0, maxIndex())]; if (tab) { event.preventDefault(); select(tab.id); } }
        return;
      }
      const columns = Math.max(1, cards.filter((card) => Math.abs(card.top - (cards[0]?.top ?? 0)) < 1).length);
      const current = Math.max(0, orderedTabs.findIndex((tab) => tab.id === (hoveredId ?? activeId)));
      const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
      if (event.key in moves) {
        event.preventDefault();
        setHoveredId(orderedTabs[clamp(current + moves[event.key], 0, orderedTabs.length - 1)]?.id ?? null);
      } else if (event.key === "Enter") {
        const tab = orderedTabs[current];
        if (tab) { event.preventDefault(); select(tab.id); }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [activeId, cards, closeToActive, goTo, hoveredId, is3d, orderedTabs, phase, select]);

  // Trackpad and wheel: the track follows the fingers one to one, then eases to the nearest card when they lift (the
  // trackpad's own momentum keeps the idle timer waiting, so the glide stays continuous).
  useEffect(() => {
    if (!is3d || phase !== "open") return;
    const node = hostRef.current;
    if (!node) return;
    let idle = 0;
    let lastT = performance.now();
    const onWheel = (event: WheelEvent) => {
      if ((event.target as Element | null)?.closest?.(".clyra-tv-menu, .clyra-tv-dock")) return;
      event.preventDefault();
      const t = track.current;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const now = performance.now();
      const step = delta / stepPx();
      t.holding = true;
      t.pos = rubber(t.pos + step);
      t.vel = t.vel * 0.7 + (step / Math.max(8, now - lastT)) * 1000 * 0.3;
      lastT = now;
      kickTrack();
      window.clearTimeout(idle);
      idle = window.setTimeout(() => { t.holding = false; t.target = clamp(Math.round(t.pos + t.vel * 0.12), 0, maxIndex()); kickTrack(); }, 90);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => { node.removeEventListener("wheel", onWheel); window.clearTimeout(idle); };
  }, [is3d, kickTrack, phase]);

  // Drag to reorder. The dragged window follows the pointer 1:1 (its transform is written straight to the element,
  // no transition, no re-render per move); React only re-renders when the slot under it changes, which slides the
  // neighbours aside. On release it eases into its slot.
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const posesRef = useRef(poses3d);
  posesRef.current = poses3d;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const onDragMove = useCallback((event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.dx = event.clientX - drag.startX;
    drag.dy = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(drag.dx, drag.dy) < DRAG_THRESHOLD) return;
      drag.moved = true;
      setDraggingId(drag.id);
    }
    if (drag.mode3d) {
      const now = performance.now();
      const dt = Math.max(8, now - drag.lastT);
      drag.vx += ((event.clientX - drag.lastX) / dt * 1000 - drag.vx) * 0.35;
      drag.vy += ((event.clientY - drag.lastY) / dt * 1000 - drag.vy) * 0.35;
      drag.lastX = event.clientX; drag.lastY = event.clientY; drag.lastT = now;
      // The arc slot whose centre is nearest the card decides where it will land; the arc follows it.
      const centreX = drag.cx + drag.dx;
      const centreY = drag.cy + drag.dy;
      const ids = orderedIdsRef.current;
      let slot = 0;
      let nearestGap = Infinity;
      posesRef.current.forEach((pose, index) => { const gap = Math.abs(pose.x - centreX); if (gap < nearestGap) { nearestGap = gap; slot = index; } });
      setLiveOrder((current) => {
        const base = current ?? tabs.map((tab) => tab.id);
        const from = base.indexOf(drag.id);
        if (from === -1 || from === slot) return current ?? base;
        const next = base.slice();
        next.splice(from, 1);
        next.splice(slot, 0, drag.id);
        return next;
      });
      goTo(slot);
      return;
    }
    const el = windowEls.current.get(drag.id);
    el?.style.setProperty("--tv-t", placed({ ...drag.origin, left: drag.origin.left + drag.dx, top: drag.origin.top + drag.dy }, scaleRef.current));
    const cx = drag.origin.left + drag.dx + drag.origin.width / 2;
    const cy = drag.origin.top + drag.dy + drag.origin.height / 2;
    let nearest = 0;
    let best = Infinity;
    cardsRef.current.forEach((card, index) => {
      const distance = Math.hypot(card.left + card.width / 2 - cx, card.top + card.height / 2 - cy);
      if (distance < best) { best = distance; nearest = index; }
    });
    setLiveOrder((current) => {
      const base = current ?? tabs.map((tab) => tab.id);
      const from = base.indexOf(drag.id);
      if (from === -1 || from === nearest) return current ?? base;
      const next = base.slice();
      next.splice(from, 1);
      next.splice(nearest, 0, drag.id);
      return next;
    });
  }, [goTo, tabs]);
  const liveOrderRef = useRef(liveOrder);
  liveOrderRef.current = liveOrder;
  const onDragEnd = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragEnd);
    if (drag?.raf) cancelAnimationFrame(drag.raf);
    if (!drag?.moved) return;
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    const order = liveOrderRef.current;
    setDraggingId(null);
    setLiveOrder(null);
    if (order && onReorder && order.join("|") !== tabs.map((tab) => tab.id).join("|")) onReorder(order);
  }, [onDragMove, onReorder, tabs]);
  useEffect(() => () => {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragEnd);
  }, [onDragEnd, onDragMove]);
  const startDrag = useCallback((tab: TaskViewTab, index: number, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!REORDER_ENABLED) return;
    if (phaseRef.current !== "open" || selectingId || exitingTab || event.button !== 0) return;
    const pose = is3d ? poses3d[index] : undefined;
    const origin = is3d ? { left: 0, top: 0, width: sourceRef.current.width, height: sourceRef.current.height } : cards[index];
    if (!origin || (is3d && !pose)) return;
    const drag: Drag = { id: tab.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origin, dx: 0, dy: 0, moved: false, mode3d: is3d, cx: pose?.x ?? 0, cy: pose?.y ?? 0, s: pose?.scale ?? 1, lastX: event.clientX, lastY: event.clientY, lastT: performance.now(), vx: 0, vy: 0, tx: 0, ty: 0, tz: 0, raf: 0 };
    dragRef.current = drag;
    if (is3d) {
      // The pointer position is written straight to the card; only the tilt is eased, towards what the velocity asks for.
      const tick = () => {
        if (dragRef.current !== drag) return;
        if (performance.now() - drag.lastT > 40) { drag.vx *= 0.86; drag.vy *= 0.86; }
        const clampTo = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
        drag.ty += (clampTo(drag.vx * 0.016, TILT_Y) - drag.ty) * 0.16;
        drag.tx += (clampTo(-drag.vy * 0.012, TILT_X) - drag.tx) * 0.16;
        drag.tz += (clampTo(drag.vx * 0.003, TILT_Z) - drag.tz) * 0.16;
        if (drag.moved) { const lifted = windowEls.current.get(drag.id); if (lifted) lifted.style.transform = dragPose3d(drag, sourceRef.current.width, sourceRef.current.height); }
        drag.raf = requestAnimationFrame(tick);
      };
      drag.raf = requestAnimationFrame(tick);
    }
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", onDragEnd);
  }, [cards, exitingTab, is3d, onDragEnd, onDragMove, poses3d, selectingId]);

  /** Press on the track: drag sideways to swipe through the apps, or hold a card to lift it for reordering or splitting. */
  const startGesture = useCallback((event: ReactPointerEvent<HTMLElement>, tab?: TaskViewTab, index?: number) => {
    if (!is3d || phaseRef.current !== "open" || selectingId || exitingTab || event.button !== 0) return;
    const t = track.current;
    const startX = event.clientX;
    const startY = event.clientY;
    const startPos = t.pos;
    let mode: "pending" | "swipe" | "lift" = "pending";
    let lastX = startX;
    let lastT = performance.now();
    const detach = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    const hold = REORDER_ENABLED && tab && index != null && styleRef.current !== "stack"
      ? window.setTimeout(() => { if (mode === "pending") { mode = "lift"; detach(); startDrag(tab, index, event as ReactPointerEvent<HTMLButtonElement>); } }, 320)
      : 0;
    function move(e: PointerEvent) {
      if (mode === "lift") return;
      if (mode === "pending") {
        if (Math.abs(e.clientX - startX) < 6 && Math.abs(e.clientY - startY) < 6) return;
        mode = "swipe";
        window.clearTimeout(hold);
        t.holding = true;
        t.vel = 0;
        kickTrack();
      }
      const now = performance.now();
      const dt = Math.max(8, now - lastT);
      t.vel = t.vel * 0.6 + (-(e.clientX - lastX) / stepPx() / dt * 1000) * 0.4;
      t.pos = rubber(startPos - (e.clientX - startX) / stepPx());
      lastX = e.clientX;
      lastT = now;
    }
    function up() {
      detach();
      window.clearTimeout(hold);
      if (mode !== "swipe") return;
      t.holding = false;
      t.target = clamp(Math.round(t.pos + t.vel * 0.2), 0, maxIndex());
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      kickTrack();
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }, [exitingTab, is3d, kickTrack, selectingId, startDrag]);

  const overview = phase === "opening" || phase === "open";
  const frontId = selectingId ?? activeId;
  const frontPose = poses3d[Math.max(0, orderedTabs.findIndex((tab) => tab.id === frontId))];
  const tabIds = useMemo(() => tabs.map((tab) => tab.id), [tabs]);
  const roles = useMemo(() => resolveRoles(layout, tabIds, frontId, source), [frontId, layout, source, tabIds]);
  // Apps the layout keeps on screen stay mounted and live for the shell.
  useEffect(() => {
    const ids = tabIds.filter((id) => { const kind = roles.get(id)?.kind; return kind === "float" || kind === "dock"; });
    onPinnedChange?.(ids);
  }, [onPinnedChange, roles, tabIds]);
  const stageW = Math.max(1, source.width);
  const stageH = Math.max(1, source.height);
  const raiseFloat = useCallback((id: string) => setFloatOrder((order) => [...order.filter((entry) => entry !== id), id]), []);
  const trackPointer = useCallback((move: (event: PointerEvent) => void, done?: (event: PointerEvent) => void) => {
    const up = (event: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      done?.(event);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }, []);
  /** Drag a floating window by its bar. Releasing it against the right edge tucks it into the dock. */
  const startFloatMove = useCallback((id: string, event: ReactPointerEvent<HTMLElement>) => {
    const start = layoutRef.current.floats[id];
    if (!start || event.button !== 0) return;
    event.preventDefault();
    raiseFloat(id);
    const originX = event.clientX;
    const originY = event.clientY;
    trackPointer(
      (move) => commitLayout((current) => (current.floats[id] ? { ...current, floats: { ...current.floats, [id]: clampFloat({ ...start, x: start.x + (move.clientX - originX) / stageW, y: start.y + (move.clientY - originY) / stageH }) } } : current), false),
      (end) => { if (end.clientX > (hostRef.current?.getBoundingClientRect().right ?? Infinity) - 20) commitLayout((current) => dockApp(current, id)); },
    );
  }, [commitLayout, raiseFloat, stageH, stageW, trackPointer]);
  const startFloatResize = useCallback((id: string, event: ReactPointerEvent<HTMLElement>) => {
    const start = layoutRef.current.floats[id];
    if (!start || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    raiseFloat(id);
    const originX = event.clientX;
    const originY = event.clientY;
    trackPointer((move) => commitLayout((current) => (current.floats[id] ? { ...current, floats: { ...current.floats, [id]: clampFloat({ ...start, w: start.w + (move.clientX - originX) / stageW, h: start.h + (move.clientY - originY) / stageH }) } } : current), false));
  }, [commitLayout, raiseFloat, stageH, stageW, trackPointer]);
  // The overview toolbar acts on one app: the centred one in 3D, the hovered one in 2D.
  const targetId = is3d ? orderedTabs[safeFocus]?.id : hoveredId ?? activeId;
  const targetState = targetId ? (layout.floats[targetId] ? "float" : layout.docked.includes(targetId) ? "dock" : "free") : "free";
  const toggleFloat = useCallback(() => { if (targetId) commitLayout((current) => (current.floats[targetId] ? detach(current, targetId) : floatApp(current, targetId))); }, [commitLayout, targetId]);
  const toggleDock = useCallback(() => { if (targetId) commitLayout((current) => (current.docked.includes(targetId) ? detach(current, targetId) : dockApp(current, targetId))); }, [commitLayout, targetId]);
  const [workspaceName, setWorkspaceName] = useState("");
  const [ghost, setGhost] = useState<{ label: string; x: number; y: number } | null>(null);
  /** Drag an app out of the side dock: dropped on the stage it opens as a floating window right there. */
  const startDockDrag = useCallback((item: { id: string; label: string; open: boolean }, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const originX = event.clientX;
    const originY = event.clientY;
    let moved = false;
    trackPointer(
      (move) => {
        if (!moved && Math.hypot(move.clientX - originX, move.clientY - originY) < 5) return;
        moved = true;
        setGhost({ label: item.label, x: move.clientX, y: move.clientY });
      },
      (end) => {
        setGhost(null);
        const rect = hostRef.current?.getBoundingClientRect();
        if (!moved || !rect || end.clientX - rect.left < 260) {
          // A plain click: bring an open app forward, or open a closed one beside the rest.
          if (!moved) { if (item.open) select(item.id); else { onOpenApp?.(item.id); commitLayout((current) => floatApp(current, item.id)); } }
          return;
        }
        if (!item.open) onOpenApp?.(item.id);
        commitLayout((current) => floatApp(current, item.id, clampFloat({ x: (end.clientX - rect.left) / rect.width - 0.18, y: (end.clientY - rect.top) / rect.height - 0.05, w: 0.36, h: 0.46 })));
      },
    );
  }, [commitLayout, onOpenApp, select, trackPointer]);
  // The pager: one dot per app and the name of the app you are on, or the one under the pointer. Written straight to the
  // elements so moving the pointer across the cards never re-renders anything.
  const hoverLiveTimer = useRef(0);
  const pagerRef = useRef<HTMLDivElement>(null);
  const pagerLabelRef = useRef<HTMLDivElement>(null);
  const hoverTabRef = useRef<string | null>(null);
  const labelOf = (id: string | null | undefined) => orderedTabs.find((tab) => tab.id === id)?.label ?? "";
  const paintPager = () => {
    const shown = hoverTabRef.current ?? orderedTabs[safeFocus]?.id ?? null;
    const label = pagerLabelRef.current;
    if (label) {
      const text = labelOf(shown);
      if (label.textContent !== text) label.textContent = text;
      label.dataset.hover = hoverTabRef.current ? "true" : "false";
    }
    pagerRef.current?.querySelectorAll<HTMLElement>("[data-dot-id]").forEach((dot) => { dot.dataset.hover = dot.dataset.dotId === hoverTabRef.current ? "true" : "false"; });
  };
  useEffect(paintPager); // eslint-disable-line react-hooks/exhaustive-deps
  /** Which card the pointer is over, from the cards' own geometry: no browser hit-testing through eight 3D layers. */
  const hitTest = (clientX: number, clientY: number): string | null => {
    const host = hostRef.current;
    if (!host) return null;
    const box = host.getBoundingClientRect();
    const px = clientX - box.left;
    const py = clientY - box.top;
    const src = sourceRef.current;
    const ids = orderedIdsRef.current;
    let best: string | null = null;
    let bestDepth = -Infinity;
    ids.forEach((id, index) => {
      const el = windowEls.current.get(id);
      if (!el || el.style.opacity === "0") return;
      const pose = poseAtOffset(index - track.current.pos, src, styleRef.current, { index, count: ids.length });
      // The card under the pointer in the stack is lifted 16px; test it where it now is, or it would drop away from under the
      // pointer and flicker.
      if (styleRef.current === "stack" && id === hoverTabRef.current) pose.y -= 16;
      const size = sizesRef.current.get(id) ?? { w: src.width, h: src.height };
      if (pose.depth > bestDepth && insideQuad(px, py, projectCard(pose, size.w, size.h, src.width * 0.5, src.height * 0.4, 1500))) { best = id; bestDepth = pose.depth; }
    });
    return best;
  };
  const applyHover = (id: string | null) => {
    if (id === hoverTabRef.current) return;
    hoverTabRef.current = id;
    windowEls.current.forEach((el, key) => { const on = key === id ? "true" : "false"; if (el.dataset.hover !== on) el.dataset.hover = on; });
    paintPager();
    window.clearTimeout(hoverLiveTimer.current);
    if (hoverLive.current) { hoverLive.current = null; hoverStage.current = 0; applyModes(); }
    // In the carousel, resting on a card draws its app live underneath the picture first, then lets the picture fade away, so
    // moving across the row never churns apps and nothing blank ever shows. The grid and the stack stay pictures.
    if (id && styleRef.current === "carousel") {
      hoverLiveTimer.current = window.setTimeout(() => {
        hoverLive.current = hoverTabRef.current;
        hoverStage.current = 1;
        applyModes();
        hoverLiveTimer.current = window.setTimeout(() => { hoverStage.current = 2; applyModes(); }, 320);
      }, 320);
    }
  };
  const applyHoverRef = useRef(applyHover);
  applyHoverRef.current = applyHover;
  const hitTestRef = useRef(hitTest);
  hitTestRef.current = hitTest;
  // One cheap test per frame at most, however fast the pointer moves; cards moving under a resting pointer are re-tested when
  // the track settles.
  useEffect(() => {
    const node = hostRef.current;
    if (!node || !is3d || phase !== "open") return undefined;
    let frame = 0;
    const run = () => {
      frame = 0;
      const at = lastPointer.current;
      if (!at || node.dataset.swiping === "true") { applyHoverRef.current(null); return; }
      applyHoverRef.current(hitTestRef.current(at.x, at.y));
    };
    const move = (event: PointerEvent) => {
      const dot = (event.target as Element | null)?.closest?.("[data-dot-id]") as HTMLElement | null;
      if (dot) { lastPointer.current = null; applyHoverRef.current(dot.dataset.dotId ?? null); return; }
      if ((event.target as Element | null)?.closest?.(".clyra-tv-pager")) { lastPointer.current = null; applyHoverRef.current(null); return; }
      lastPointer.current = { x: event.clientX, y: event.clientY };
      if (!frame) frame = requestAnimationFrame(run);
    };
    const leave = () => { lastPointer.current = null; applyHoverRef.current(null); };
    reHover.current = () => { if (!frame) frame = requestAnimationFrame(run); };
    node.addEventListener("pointermove", move, { passive: true });
    node.addEventListener("pointerleave", leave);
    return () => {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", leave);
      if (frame) cancelAnimationFrame(frame);
      reHover.current = () => undefined;
      applyHoverRef.current(null);
    };
  }, [is3d, phase]);
  const savedNames = Object.keys(layout.saved);
  const visibleTabs = exitingTab ? [...orderedTabs, exitingTab.tab] : orderedTabs;
  // Windows stay in the DOM in the order they first appeared; the visible order is only ever a transform. A keyed
  // reorder would physically move an app's subtree, cancelling its running animations and restyling all of it.
  const domOrder = domOrderRef.current;
  for (const tab of visibleTabs) if (!domOrder.includes(tab.id)) domOrder.push(tab.id);
  for (let i = domOrder.length - 1; i >= 0; i -= 1) if (!visibleTabs.some((tab) => tab.id === domOrder[i])) domOrder.splice(i, 1);
  const slotOf = new Map(visibleTabs.map((tab, index) => [tab.id, index]));
  const stableTabs = domOrder.map((id) => visibleTabs[slotOf.get(id)!]);

  return <div ref={hostRef} className={cn("clyra-task-view", overview && "clyra-task-view--open", phase === "closing" && "clyra-task-view--closing")} data-task-view-phase={phase} data-intro={intro ? "true" : "false"} data-mode={is3d ? "3d" : "2d"} data-style={mode} data-task-view-selecting={selectingId ? "true" : "false"} data-switching={switchAnim ? "true" : "false"} data-layout-motion={layoutMotion ? "true" : "false"} data-swiping="false">
    {/* The backdrop, dismiss layer and close buttons are always in the tree. Inserting them on open would change the
        windows' sibling positions (:last-child and friends), which restyles every element of every app. */}
    <div className="clyra-task-view__backdrop" aria-hidden />
    <button type="button" aria-label="Close Task View" className="clyra-task-view__dismiss" onClick={() => { if (!suppressClickRef.current) closeToActive(); }} onPointerDown={(event) => startGesture(event)} tabIndex={-1} />
    {!tabs.length ? <div className="clyra-task-view__empty">No open apps · Press ⌘K to open one</div> : null}
    {stableTabs.map((tab) => {
      const index = slotOf.get(tab.id)!;
      const isExiting = exitingTab?.tab.id === tab.id;
      const target = isExiting ? exitingTab.target : cards[index] ?? source;
      const cardScale = isExiting ? exitingTab.scale : is3d ? poses3d[index]?.scale ?? scale : scale;
      const isActive = tab.id === activeId;
      const role: Role = roles.get(tab.id) ?? { kind: "hidden" };
      const isLead = tab.id === frontId && !isExiting;
      // Shown in the working view: the active app, a pane of the split, or a floating window.
      const isFront = !isExiting && (role.kind === "full" || role.kind === "float");
      const isPeek = role.kind === "dock";
      const own = role.kind === "float" ? role.rect : null;
      const winW = own?.width ?? source.width;
      const winH = own?.height ?? source.height;
      sizesRef.current.set(tab.id, { w: winW, h: winH });
      const isDragging = draggingId === tab.id;
      const isLeaving = phase === "closed" && (leavingId === tab.id || switchAnim?.from === tab.id) && !isFront;
      // Unseen windows stay fully rendered at opacity 0. Hiding them with visibility or content-visibility looks
      // cheaper but costs far more when Task View reveals them (a full restyle of the app, measured at 0.1–1 s).
      const drag = isDragging ? dragRef.current : null;
      const pose = is3d ? poses3d[index] : undefined;
      // A window with its own size (a pane or float) sits centred in its overview cell.
      const cell = own && !pose ? { ...target, left: target.left + (target.width - winW * cardScale) / 2, top: target.top + (target.height - winH * cardScale) / 2 } : target;
      const openTransform = drag?.mode3d
        ? dragPose3d(drag, winW, winH)
        : pose
        ? poseTransform({ x: pose.x, y: pose.y, z: pose.z, ry: pose.angle, rz: pose.roll, s: pose.scale }, winW, winH)
        : drag
        ? placed({ ...drag.origin, left: drag.origin.left + drag.dx, top: drag.origin.top + drag.dy }, cardScale)
        : placed(cell, cardScale);
      const contentInteractive = !isExiting && phase === "closed" && isFront;
      const hitAreaInteractive = (!isExiting && overview && !selectingId) || (phase === "closed" && isPeek);

      // The two-workspace slide. Both windows travel the full viewport width in
      // opposite directions from one shared eased progress: outgoing goes to
      // -dir×W, incoming arrives from +dir×W. Everything else stays recessed.
      const width = Math.max(1, source.width);
      const sliding = phase === "closed" && switchAnim != null;
      let closedTransform: string;
      let closedTransition: string | undefined;
      let closedWillChange: string | undefined;
      if (sliding && isLead && role.kind === "full") {
        closedWillChange = "transform";
        if (switchAnim.entering) {
          closedTransform = FULL;
        } else {
          // First frame: park the incoming window off-screen with the
          // transition disabled so it never animates from its old recessed pose.
          closedTransform = `translate3d(${switchAnim.direction * width}px, 0, 0)`;
          closedTransition = "none";
        }
      } else if (sliding && isLeaving) {
        closedWillChange = "transform";
        closedTransform = switchAnim.entering ? `translate3d(${-switchAnim.direction * width}px, 0, 0)` : FULL;
      } else {
        const at = own ?? { left: 0, top: 0, width: source.width, height: source.height };
        const flat = poseTransform({ x: at.left + at.width / 2, y: at.top + at.height / 2, z: 0, s: 1 }, winW, winH);
        // Not the app you are on: it waits folded away behind the one that is. Opening, it comes out from behind and fans into
        // place; closing, it folds back behind the app being opened as that app zooms to full screen.
        const sunk = poseTransform({ x: source.width / 2, y: source.height / 2, z: -90, s: 0.94 }, winW, winH);
        if (isPeek) {
          // Docked: a slim sliver of the live app at the right edge, stacked, turned slightly toward the screen.
          const peekScale = 0.2;
          const left = source.width - 26;
          const top = 96 + (role.kind === "dock" ? role.order : 0) * (source.height * peekScale + 16);
          closedTransform = is3d ? poseTransform({ x: left + (winW * peekScale) / 2, y: top + (winH * peekScale) / 2, z: 40, ry: -14, s: peekScale }, winW, winH) : `translate3d(${left}px, ${top}px, 0) scale(${peekScale})`;
        } else if (own) {
          closedTransform = is3d ? flat : `translate3d(${own.left}px, ${own.top}px, 0) scale(1)`;
        } else {
          closedTransform = is3d ? (isFront || isLeaving ? flat : sunk) : isFront || isLeaving ? FULL : recessed(target, cardScale);
        }
      }
      const style = {
        width: winW,
        height: winH,
        zIndex: is3d && overview && poses3d[index] ? poses3d[index].depth : isDragging ? 8 : selectingId === tab.id ? 6 : role.kind === "float" ? 20 + Math.max(0, floatOrder.indexOf(tab.id)) : isPeek ? 30 : isFront ? 3 : isLeaving ? 2 : 1,
        "--tv-i": is3d ? Math.abs(index - activeIndex) : index,
        // Where a card waits while the app zooms out, and where it folds back to: tucked behind the front app, turned the same
        // way, a little deeper and lower. Opening slides it out from there; closing slides it back.
        "--tv-from": is3d && frontPose ? poseTransform({ x: frontPose.x, y: frontPose.y + 14, z: frontPose.z - 150, ry: frontPose.angle, rz: frontPose.roll, s: frontPose.scale * 0.96 }, winW, winH) : undefined,
        "--tv-t": openTransform,
        // In the 3D overview the transform is written directly (by React here, by the swipe engine between renders).
        transform: is3d && phase === "open" ? openTransform : undefined,
        "--tv-closed": closedTransform,
        "--task-view-target-scale": String(cardScale),
        transition: closedTransition,
        willChange: closedWillChange,
        // Both sliding windows stay fully opaque — a clean spatial pass with no
        // cross-fade. The outgoing window is off-screen by the time it snaps to
        // its recessed pose, so the later opacity drop is invisible.
        opacity: isFront || overview || isLeaving || isPeek ? undefined : 0,
      } as CSSProperties;
      return (
        <div
          key={tab.id}
          data-tab-id={tab.id}
          ref={(el) => { if (el) windowEls.current.set(tab.id, el); else windowEls.current.delete(tab.id); }}
          className={cn("clyra-task-view__window", isActive && "is-active", isFront && "is-front", role.kind === "float" && "is-float", isPeek && "is-peek", isLeaving && "is-leaving", hoveredId === tab.id && "is-hovered", selectingId === tab.id && "is-selected", isExiting && "is-closing-tab", isDragging && "is-dragging")}
          style={style}
          onPointerDownCapture={role.kind === "float" && phase === "closed" ? () => raiseFloat(tab.id) : undefined}
          onPointerEnter={overview && !isExiting && !is3d ? () => setHoveredId(tab.id) : undefined}
          onPointerLeave={overview && !isExiting && !is3d ? () => setHoveredId((current) => (current === tab.id ? null : current)) : undefined}
        >
          <span className="clyra-task-view__depth" aria-hidden />
          <button
            type="button"
            aria-label={`Switch to ${tab.label}`}
            aria-current={isActive ? "true" : undefined}
            className="clyra-task-view__hit-area"
            style={{ pointerEvents: hitAreaInteractive ? "auto" : "none" }}
            tabIndex={hitAreaInteractive ? 0 : -1}
            onPointerDown={(event) => { if (hitAreaInteractive && windowEls.current.get(tab.id)?.style.opacity !== "0") { if (is3d) startGesture(event, tab, index); else startDrag(tab, index, event); } }}
            onClick={() => {
              if (suppressClickRef.current || windowEls.current.get(tab.id)?.style.opacity === "0") return;
              if (isPeek && phase === "closed") { commitLayout((current) => floatApp(current, tab.id)); raiseFloat(tab.id); return; }
              /* A side card in the carousel glides to the centre and opens in the same click. */
              if (mode === "carousel" && index !== clamp(Math.round(track.current.target), 0, maxIndex())) { goTo(index); window.setTimeout(() => select(tab.id), 240); }
              else select(tab.id);
            }}
          />
          {/* inert keeps keyboard focus out of apps you can't see. It follows the front app only (not the Task View
              phase), so opening Task View never flips it — flipping it restyles the whole app. */}
          <div className="clyra-task-view__surface" style={{ pointerEvents: contentInteractive ? "auto" : "none" }} inert={!isFront && !isLeaving ? true : undefined}>
            <BloubPauseContext.Provider value={!isActive}>{tab.content}</BloubPauseContext.Provider>
          </div>
          {snaps[tab.id] ? <img className="clyra-task-view__snap" src={snaps[tab.id]} alt="" draggable={false} aria-hidden /> : null}
          <div className="clyra-task-view__blank" aria-hidden>{tab.label}</div>
          <div className="clyra-task-view__label" aria-hidden>{tab.label}{layout.floats[tab.id] ? " · Floating" : layout.docked.includes(tab.id) ? " · Docked" : ""}</div>
          {role.kind === "float" && phase === "closed" ? (
            <>
              <div className="clyra-tv-float-bar" onPointerDown={(event) => startFloatMove(tab.id, event)}>
                <span className="clyra-tv-float-bar__grip" aria-hidden />
                <button type="button" aria-label={`Open ${tab.label} full size`} title="Full size" onPointerDown={(event) => event.stopPropagation()} onClick={() => { commitLayout((current) => detach(current, tab.id)); select(tab.id); }}><ArrowLeftRight aria-hidden /></button>
                <button type="button" aria-label={`Dock ${tab.label}`} title="Tuck into the edge" onPointerDown={(event) => event.stopPropagation()} onClick={() => commitLayout((current) => dockApp(current, tab.id))}><PanelRightClose aria-hidden /></button>
                <button type="button" aria-label={`Stop floating ${tab.label}`} title="Back to the stage" onPointerDown={(event) => event.stopPropagation()} onClick={() => commitLayout((current) => detach(current, tab.id))}><X aria-hidden /></button>
              </div>
              <div className="clyra-tv-float-resize" onPointerDown={(event) => startFloatResize(tab.id, event)} aria-hidden />
            </>
          ) : null}
        </div>
      );
    })}
    <div className="clyra-task-view__chrome">
      <div className="clyra-tv-pager" ref={pagerRef} data-open={phase === "open" && is3d ? "true" : "false"}>
        <div className="clyra-tv-pager__label" ref={pagerLabelRef} aria-live="polite" />
        <div className="clyra-tv-pager__dots" role="tablist" aria-label="Open apps">
          {orderedTabs.map((tab, index) => (
            <button key={tab.id} type="button" role="tab" aria-selected={index === safeFocus} aria-label={tab.label} data-dot-id={tab.id} data-active={index === safeFocus} tabIndex={phase === "open" && is3d ? 0 : -1} onClick={() => goTo(index)} />
          ))}
        </div>
      </div>
      {ghost ? <div className="clyra-tv-ghost" style={{ left: ghost.x, top: ghost.y }}>{ghost.label}</div> : null}
      {is3d ? null : orderedTabs.map((tab, index) => {
        const target = cards[index] ?? source;
        const closeInteractive = phase === "open" && !selectingId && !exitingTab;
        return (
          <button
            key={tab.id}
            type="button"
            className={cn("clyra-task-view__tab-close", hoveredId === tab.id && draggingId !== tab.id && "is-visible")}
            aria-label={`Close ${tab.label}`}
            title={`Close ${tab.label}`}
            style={{ "--tv-close-t": `translate3d(${target.left - 9}px, ${target.top - 9}px, 0)` } as CSSProperties}
            tabIndex={closeInteractive ? 0 : -1}
            onPointerEnter={closeInteractive ? () => setHoveredId(tab.id) : undefined}
            onPointerLeave={closeInteractive ? () => setHoveredId((current) => (current === tab.id ? null : current)) : undefined}
            onClick={(event) => { event.preventDefault(); event.stopPropagation(); closeTab(tab.id); }}
          >
            <X aria-hidden strokeWidth={2.4} />
          </button>
        );
      })}
    </div>
  </div>;
}));
