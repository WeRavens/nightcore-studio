export type FadeCurve = 'cosine' | 'linear';

export interface TrimFadeOptions {
  startSec: number;
  endSec: number;
  fadeInSec: number;
  fadeOutSec: number;
  fadeCurve: FadeCurve;
}

const MIN_CLIP_DURATION_SEC = 0.1;
const MAX_FADE_SEC = 10;

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeSample(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return value === 0 ? 0 : value;
}

function computeFadeGain(t: number, curve: FadeCurve): number {
  const clamped = clampRange(t, 0, 1);
  if (curve === 'cosine') {
    return 0.5 * (1 - Math.cos(Math.PI * clamped));
  }
  return clamped;
}

/**
 * Trim multi-channel PCM audio to `[startSec, endSec]` (minimum 0.1s),
 * normalize to stereo `[L, R]`, and apply fade-in / fade-out envelopes.
 */
export function applyTrimAndFade(
  channels: Float32Array[],
  sampleRate: number,
  options: TrimFadeOptions,
): [Float32Array, Float32Array] {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error(`Invalid sampleRate: ${sampleRate}. Must be a positive finite number.`);
  }
  if (!channels || channels.length === 0 || !channels[0]) {
    throw new Error('At least one audio channel is required.');
  }

  const srcL = channels[0];
  const srcR = channels.length === 1 ? channels[0] : channels[1] ?? channels[0];
  const sourceLength = channels.length === 1 ? srcL.length : Math.max(srcL.length, srcR.length);
  const sourceDuration = sourceLength / sampleRate;

  if (sourceLength === 0 || sourceDuration < MIN_CLIP_DURATION_SEC - 1e-9) {
    throw new Error(
      `Source audio duration (${sourceDuration.toFixed(3)}s) must be at least ${MIN_CLIP_DURATION_SEC}s.`,
    );
  }
  if (!Number.isFinite(options.startSec) || !Number.isFinite(options.endSec)) {
    throw new Error('Trim bounds startSec and endSec must be finite numbers.');
  }

  let safeStart = clampRange(options.startSec, 0, sourceDuration);
  let safeEnd = clampRange(options.endSec, 0, sourceDuration);

  if (safeEnd - safeStart < MIN_CLIP_DURATION_SEC) {
    if (safeStart + MIN_CLIP_DURATION_SEC <= sourceDuration) {
      safeEnd = safeStart + MIN_CLIP_DURATION_SEC;
    } else {
      safeEnd = sourceDuration;
      safeStart = Math.max(0, safeEnd - MIN_CLIP_DURATION_SEC);
    }
  }

  const minSamples = Math.min(sourceLength, Math.max(1, Math.round(MIN_CLIP_DURATION_SEC * sampleRate)));
  let startSample = clampRange(Math.round(safeStart * sampleRate), 0, sourceLength);
  let endSample = clampRange(Math.round(safeEnd * sampleRate), 0, sourceLength);

  if (endSample - startSample < minSamples) {
    if (startSample + minSamples <= sourceLength) {
      endSample = startSample + minSamples;
    } else {
      endSample = sourceLength;
      startSample = Math.max(0, sourceLength - minSamples);
    }
  }

  const trimmedLength = endSample - startSample;
  const trimmedDuration = trimmedLength / sampleRate;

  let fadeInSec = Number.isFinite(options.fadeInSec)
    ? clampRange(options.fadeInSec, 0, MAX_FADE_SEC)
    : 0;
  let fadeOutSec = Number.isFinite(options.fadeOutSec)
    ? clampRange(options.fadeOutSec, 0, MAX_FADE_SEC)
    : 0;

  const totalFadeSec = fadeInSec + fadeOutSec;
  if (totalFadeSec > trimmedDuration && totalFadeSec > 0) {
    const scale = trimmedDuration / totalFadeSec;
    fadeInSec *= scale;
    fadeOutSec *= scale;
  }

  let fadeInSamples = Math.round(fadeInSec * sampleRate);
  let fadeOutSamples = Math.round(fadeOutSec * sampleRate);
  if (fadeInSamples + fadeOutSamples > trimmedLength) {
    const overflow = fadeInSamples + fadeOutSamples - trimmedLength;
    if (fadeOutSamples >= fadeInSamples) {
      fadeOutSamples = Math.max(0, fadeOutSamples - overflow);
    } else {
      fadeInSamples = Math.max(0, fadeInSamples - overflow);
    }
  }

  const outL = new Float32Array(trimmedLength);
  const outR = new Float32Array(trimmedLength);
  const fadeOutStart = trimmedLength - fadeOutSamples;
  const curve = options.fadeCurve;

  for (let i = 0; i < trimmedLength; i++) {
    let gain = 1;
    if (i < fadeInSamples) {
      const t = fadeInSamples <= 1 ? 0 : i / (fadeInSamples - 1);
      gain *= computeFadeGain(t, curve);
    }
    if (i >= fadeOutStart && fadeOutSamples > 0) {
      const distFromEnd = trimmedLength - 1 - i;
      const t = fadeOutSamples <= 1 ? 0 : distFromEnd / (fadeOutSamples - 1);
      gain *= computeFadeGain(t, curve);
    }

    const srcIdx = startSample + i;
    const sampleL = sanitizeSample(srcIdx < srcL.length ? srcL[srcIdx] : 0) * gain;
    const sampleR = sanitizeSample(srcIdx < srcR.length ? srcR[srcIdx] : 0) * gain;
    outL[i] = sampleL === 0 ? 0 : sampleL;
    outR[i] = sampleR === 0 ? 0 : sampleR;
  }

  return [outL, outR];
}
