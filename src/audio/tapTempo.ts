export const MIN_MANUAL_BPM = 40;
export const MAX_MANUAL_BPM = 240;
export const TAP_RESET_GAP_MS = 2500;
export const MAX_TAP_SAMPLES = 8;

/**
 * Clamps a BPM value to an integer within `[40, 240]`.
 */
export function clampManualBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) {
    return 120;
  }
  return Math.min(MAX_MANUAL_BPM, Math.max(MIN_MANUAL_BPM, Math.round(bpm)));
}

/**
 * Computes BPM from ascending millisecond tap timestamps.
 * Resets the tap sequence whenever adjacent taps are more than `maxGapMs` apart
 * and averages over the most recent `maxTaps` timestamps.
 */
export function computeTapTempoBpm(
  timestampsMs: readonly number[],
  maxGapMs = TAP_RESET_GAP_MS,
  maxTaps = MAX_TAP_SAMPLES,
): number | null {
  const active: number[] = [];

  for (const ts of timestampsMs) {
    if (!Number.isFinite(ts)) {
      continue;
    }
    if (active.length > 0) {
      const prev = active[active.length - 1];
      if (ts <= prev) {
        continue;
      }
      if (ts - prev > maxGapMs) {
        active.length = 0;
      }
    }
    active.push(ts);
  }

  if (active.length < 2) {
    return null;
  }

  const windowStart = Math.max(0, active.length - Math.max(2, maxTaps));
  const recent = active.slice(windowStart);
  const intervalsCount = recent.length - 1;
  const totalSpanMs = recent[recent.length - 1] - recent[0];
  if (intervalsCount <= 0 || totalSpanMs <= 0) {
    return null;
  }

  const avgIntervalMs = totalSpanMs / intervalsCount;
  return clampManualBpm(60000 / avgIntervalMs);
}
