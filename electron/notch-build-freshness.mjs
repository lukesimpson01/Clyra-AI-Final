/** Compare the built Notch binary with its Swift/build inputs.
 * A small tolerance avoids needless rebuilds when files are touched together
 * during a clean checkout, while a later git pull always invalidates the old
 * app bundle. */
export function isNotchBuildStale(builtAt, sourceTimes, toleranceMs = 250) {
  if (!Number.isFinite(builtAt) || builtAt <= 0) return true;
  const tolerance = Number.isFinite(toleranceMs) ? Math.max(0, toleranceMs) : 250;
  return sourceTimes.some((time) => Number.isFinite(time) && time > builtAt + tolerance);
}
