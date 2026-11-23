import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { computeTaskViewCards, computeTaskViewPoses3D, placed, poseTransform } from "./WorkspaceTaskView";
import type { TaskViewMode } from "../lib/taskViewMode";

const STAGE = { left: 0, top: 0, width: 1280, height: 800 };
const COUNT = 5;
const ACTIVE = 2;
/** The time the enter animation takes to land, so the pause is counted from when the tabs have stopped moving. */
const ENTER_MS = 950;
const HOLD_MS = 2000;
const CLOSE_MS = 950;

/**
 * A miniature of Task View in the chosen layout, drawn from the same pose maths as the real thing: blank tabs stacked
 * behind the front one, fanning out into place, resting for two seconds, then folding back, on a loop.
 */
export function TaskViewModePreview({ mode, width = 136 }: { mode: TaskViewMode; width?: number }) {
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  // Nothing animates while the preview is off screen or the window is hidden.
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)), { threshold: 0.2 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { setOpen(true); return undefined; }
    if (!visible) { setOpen(false); return undefined; }
    let timer = 0;
    const cycle = () => {
      setOpen(false);
      timer = window.setTimeout(() => {
        setOpen(true);
        timer = window.setTimeout(() => {
          setOpen(false);
          timer = window.setTimeout(cycle, CLOSE_MS + 550);
        }, ENTER_MS + HOLD_MS);
      }, 650);
    };
    cycle();
    return () => window.clearTimeout(timer);
  }, [mode, visible]);

  const k = width / STAGE.width;
  const height = Math.round(STAGE.height * k);
  // The stack puts the app you are on at the left and forward; the carousel and the grid centre on the middle one.
  const active = mode === "stack" ? 0 : ACTIVE;
  // The same pose maths as the real Task View, worked out for a 1280x800 stage and then drawn at the preview's own small
  // size, so every card is a few-hundred-pixel layer. The cards are the shape of a real app window, left blank.
  const cards = useMemo(() => {
    const flat = poseTransform({ x: width / 2, y: height / 2, z: 0, s: 1 }, width, height);
    const behind = poseTransform({ x: width / 2, y: height / 2, z: -90 * k, s: 0.94 }, width, height);
    if (mode === "2d") {
      const grid = computeTaskViewCards(COUNT, STAGE, STAGE);
      const scale = grid[0] ? grid[0].width / STAGE.width : 0.3;
      return grid.map((rect, index) => {
        const slot = `translate3d(${rect.left * k}px, ${rect.top * k}px, 0) scale(${scale})`;
        return { open: slot, closed: index === active ? "translate3d(0px, 0px, 0) scale(1)" : `translate3d(${rect.left * k + (rect.width * k * 0.035) / 2}px, ${rect.top * k + (rect.height * k * 0.035) / 2}px, 0) scale(${scale * 0.965})`, depth: index === active ? 9 : 1 };
      });
    }
    const poses = computeTaskViewPoses3D(COUNT, active, STAGE, mode === "stack" ? "stack" : "carousel");
    return poses.map((pose, index) => ({ open: poseTransform({ x: pose.x * k, y: pose.y * k, z: pose.z * k, ry: pose.angle, rz: pose.roll, s: pose.scale }, width, height), closed: index === active ? flat : behind, depth: pose.depth }));
  }, [active, height, k, mode, width]);

  return (
    <div ref={rootRef} className="tvp" style={{ width, height }} aria-hidden>
      <div className="tvp__stage" data-mode={mode} style={{ perspective: Math.round((mode === "carousel" ? 1500 : 1500) * k) }}>
        {cards.map((card, index) => {
          const front = index === active;
          const distance = Math.abs(index - active);
          // The same timing as the real thing: the front app zooms on one long curve, the others slide out from behind it one
          // after another and fold back behind it, fading as they go.
          const style = {
            width,
            height,
            transform: open ? card.open : card.closed,
            opacity: front || open ? 1 : 0,
            zIndex: open ? card.depth : front ? 9 : 1,
            transition: open
              ? `transform ${front ? 880 : 880}ms cubic-bezier(.2, .9, .25, 1) ${front ? 0 : distance * 45}ms, opacity 300ms linear ${front ? 0 : distance * 45}ms`
              : front ? "transform 620ms cubic-bezier(.32, .72, 0, 1), opacity 200ms linear" : `transform 460ms cubic-bezier(.4, 0, .2, 1) ${distance * 20}ms, opacity 200ms linear ${distance * 20}ms`,
          } as CSSProperties;
          return <div key={index} className="tvp__card" style={style} />;
        })}
      </div>
    </div>
  );
}
