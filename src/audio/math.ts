const MIN_SPEED = 0.5;
const MAX_SPEED = 2.0;
const MIN_PITCH_SEMITONES = -12;
const MAX_PITCH_SEMITONES = 12;
const TARGET_NIGHTCORE_BPM = 165;
const MIN_RECOMMENDED_SPEED = 1.15;
const MAX_RECOMMENDED_SPEED = 1.35;
const DEFAULT_RECOMMENDED_SPEED = 1.25;

/** Clamp a numeric value into `[min, max]`. */
function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Normalize negative zero (`-0`) to `0` so strict equality checks stay consistent. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/** Clamp playback speed to `[0.50, 2.00]` rounded to 2 decimals; non-finite values fall back to `1.0`. */
export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) {
    return 1.0;
  }
  const clamped = clampRange(speed, MIN_SPEED, MAX_SPEED);
  return Math.round(clamped * 100) / 100;
}

/** Clamp pitch shift to `[-12.0, +12.0]` semitones rounded to 1 decimal; non-finite values fall back to `0`. */
export function clampPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) {
    return 0;
  }
  const clamped = clampRange(pitch, MIN_PITCH_SEMITONES, MAX_PITCH_SEMITONES);
  return normalizeZero(Math.round(clamped * 10) / 10);
}

/** Convert a varispeed playback rate to semitones (`12 * log2(speed)`). */
export function speedToPitch(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) {
    return 0;
  }
  return normalizeZero(12 * Math.log2(speed));
}

/** Convert a semitone shift to a varispeed playback rate (`2^(pitch / 12)`), clamped to `[0.5, 2.0]`. */
export function pitchToSpeed(pitch: number): number {
  if (!Number.isFinite(pitch)) {
    return 1.0;
  }
  return clampRange(Math.pow(2, pitch / 12), MIN_SPEED, MAX_SPEED);
}

/** Clamp a canonical source-track position to `[0, durationSeconds]`. */
export function clampSourceTime(timeSeconds: number, durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return 0;
  }
  if (!Number.isFinite(timeSeconds) || timeSeconds <= 0) {
    return 0;
  }
  return Math.min(durationSeconds, timeSeconds);
}

/** Compute transformed track duration after applying playback speed (`duration / speed`). */
export function computeTransformedDuration(durationSeconds: number, speed: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return 0;
  }
  const safeSpeed = Number.isFinite(speed) && speed > 0
    ? clampRange(speed, MIN_SPEED, MAX_SPEED)
    : 1.0;
  return durationSeconds / safeSpeed;
}

/** Compute transformed BPM (`Math.round(originalBpm * speed)`), or `null` if original BPM is unavailable. */
export function computeTransformedBpm(originalBpm: number | null, speed: number): number | null {
  if (originalBpm === null || !Number.isFinite(originalBpm) || originalBpm <= 0) {
    return null;
  }
  const safeSpeed = Number.isFinite(speed) && speed > 0
    ? clampRange(speed, MIN_SPEED, MAX_SPEED)
    : 1.0;
  return Math.round(originalBpm * safeSpeed);
}

/** Recommend a Nightcore speed targeting ~165 BPM, clamped to `[1.15, 1.35]` and rounded to `0.01x`. */
export function recommendNightcoreSpeed(originalBpm: number | null): number {
  if (originalBpm === null || !Number.isFinite(originalBpm) || originalBpm <= 0) {
    return DEFAULT_RECOMMENDED_SPEED;
  }
  const targetRatio = TARGET_NIGHTCORE_BPM / originalBpm;
  const clamped = clampRange(targetRatio, MIN_RECOMMENDED_SPEED, MAX_RECOMMENDED_SPEED);
  return Math.round(clamped * 100) / 100;
}

/** Format a non-negative time in seconds as `MM:SS`. */
export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '00:00';
  }
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
