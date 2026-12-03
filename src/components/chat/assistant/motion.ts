/** One easing curve and one set of durations for the whole assistant surface (seconds).
 *  Aligned to the three Clyra motion categories:
 *    micro 120–180ms · component 180–240ms · workspace 250–350ms
 *  The assistant side never exceeds the component range. */
export const AI_EASE = [0.22, 1, 0.36, 1] as const;

export const AI_DURATION = {
  response: 0.24,
  block: 0.18,
  statusOut: 0.12,
  statusIn: 0.2,
  source: 0.2,
  sourceStagger: 0.03,
  disclosureOpen: 0.2,
  disclosureClose: 0.16,
  chevron: 0.16,
  menuOpen: 0.16,
  menuClose: 0.12,
  editOpen: 0.2,
  editClose: 0.16,
} as const;
