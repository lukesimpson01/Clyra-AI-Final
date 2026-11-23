/** How Task View lays the open apps out: a flat grid, a tight tilted stack, or a centred carousel. Chosen in Settings. */
export type TaskViewMode = "2d" | "stack" | "carousel";
export const TASK_VIEW_MODE_KEY = "clyra.taskview.mode";
export const TASK_VIEW_MODE_EVENT = "clyra:taskview-mode";
export const TASK_VIEW_MODES: Array<{ id: TaskViewMode; label: string; detail: string }> = [
  { id: "2d", label: "Grid", detail: "Every app laid out flat, side by side." },
  { id: "stack", label: "3D stack", detail: "A tight row of tilted apps, the one you are on slightly forward." },
  { id: "carousel", label: "3D carousel", detail: "The app you are on in the middle, the others leaning in." },
];

export function readTaskViewMode(): TaskViewMode {
  try {
    const value = window.localStorage.getItem(TASK_VIEW_MODE_KEY);
    // "3d" was the single 3D layout before there were two; it is the carousel.
    if (value === "3d") return "carousel";
    return value === "stack" || value === "carousel" ? value : "2d";
  } catch {
    return "2d";
  }
}

export function writeTaskViewMode(mode: TaskViewMode) {
  try { window.localStorage.setItem(TASK_VIEW_MODE_KEY, mode); } catch { /* private window: it just is not remembered */ }
  window.dispatchEvent(new CustomEvent(TASK_VIEW_MODE_EVENT, { detail: mode }));
}
